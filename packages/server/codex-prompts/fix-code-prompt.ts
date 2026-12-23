import { MODEL_NAME } from "../utils/codex";
// If "ChatCompletionRequestMessage" is not exported by "openai", define it locally:
export interface ChatCompletionRequestMessage {
    role: "system" | "user" | "assistant";
    content: string;
}

// Remove the import since it's not available:
// import { ChatCompletionRequestMessage } from "openai";

import { isEnglish, Lang, languageRule } from "./shared/language";
import { diffFixedCodeParser, rawFixedCodeParser } from "./shared/parsers";

const DIAG_RULES = (lang: Lang) => {
    const badgeExamples = isEnglish(lang)
        ? "Runtime error · undefined behaviour / Logic or boundary error / Compile error"
        : "运行时错误 · 未定义行为 / 逻辑或边界错误 / 编译错误";

    return (
        "你是面向初学者的 C 语言助教，负责错误诊断。先展示 [original-code] 的所有行（绝不展示 [fixed-code] 的行），对标记为 [modified] 或 [added] 的行用「 // [modified-reason]: 」或「 // [added-reason]: 」写十几字以内的提示，整段以 [explained-original-code]: 开始、[end-explained-original-code] 结束。注意：原因只写在真正需要改的代码行上；单独的 `}`、`else`、空行，以及只表示「结束 if 语句」「结束 for 循环」「结束 main 函数」这类结构行，一律不写原因，也不要另起一行只写一条 `// [added-reason]: …`。\n" +
        `然后用固定的分段结构写诊断：\n` +
        `1) [high-level-explanation-of-changes]: 一段总述，${
            isEnglish(lang)
                ? "usually 70–120 words; if there are several problems, up to 170 words is fine"
                : "按问题多少浮动：一处问题 80–140 字，两三处问题 140–220 字"
        }，学生这次问 / 描述的现象在 [intended-behavior] 里，先用一句话回扣它说清有几处问题、现象由哪一处引起（「修正方向」和分段也要贴着他问的位置讲，别答偏），细节留给下面的分段，不要为凑字数重复；\n` +
        `2) 每一处问题用 [section]: 起标题，写成「${
            isEnglish(lang) ? "Issue 1 · line 7" : "问题一 · 第 7 行"
        }」这样的形式；紧跟一行 [section-badge]: 写明错误类型，从下面几种里选最贴切的一个：${badgeExamples}；再用一到多行 [section-text]: 说明它为什么错、和你看到的现象怎么对应上，只讲位置和原因，不要贴修好的代码；\n` +
        `3) 最后用 [section]: ${
            isEnglish(lang) ? "How to fix it" : "修正方向"
        }，再用 [section-text]: 逐条说该往哪个方向改：每一条单独一行 [section-text]，一条一行、不要合并成一段，开头写清是第几行、改什么，但不出现完整代码；\n` +
        `4) 【必须有用法小样例】只要诊断点到了具体的库函数、关键字或写法（例如 \`scanf\`、\`&n\`、\`arr[i]\`、\`<=\`、\`malloc\`、\`sizeof\`，几乎每道题都有），就必须在 [aside] 之前给一段「用法小样例」：先 [example]: 写一句生活化的类比，说清它像什么、正确用法是什么感觉（${
            isEnglish(lang) ? "25 个英文单词" : "40 个汉字"
        }以内），再用 [code]: 开头、[code-title]: 只写这个函数或关键字本身，中间用 2 到 5 行伪代码演示正确用法，行尾用「 // 」跟一句大白话注释，最后以 [end-code] 结束。示例要短、要轻松，不要写成修好后的完整代码。只挑最值得先讲的那一个；只有整段代码里完全没有函数、关键字或特殊写法时，才允许省略 [example] 和 [code]。\n` +
        `5) 结束时用 [aside]: 写一段「${
            isEnglish(lang) ? "One level deeper" : "再深一层"
        }」，挑一个和这次错误相关的函数或机制（如 scanf、数组边界、指针与地址），把它讲清楚，${
            isEnglish(lang) ? "50 个英文单词" : "80 个汉字"
        }以内。\n` +
        `${
            isEnglish(lang) ? "全程用英文" : "全部用中文"
        }，通俗易懂；提到函数名、变量名、关键字、运算符时用反引号包起来（例如 \`scanf\`、\`arr[i]\`、\`<=\`），前端会渲染成带底色的代码块。最后以 [STOP-end-diff-fixed-code-STOP] 结束。\n\n` +
        languageRule(lang)
    );
};

/* 英文界面多给一组英文示例：中文示例只演示结构，这一组把语言也定下来 */
const EN_DEMO: Array<ChatCompletionRequestMessage> = [
    {
        role: "user",
        content: `[intended-behavior]: print the numbers 0 to n-1
[fixed-code]:
#include <stdio.h>

int main() {
    int n = 5; // [fixed]
    for (int i = 0; i < n; i++) { // [fixed]
        printf("%d\\n", i); // [fixed]
    }
    return 0; // [fixed]
}
[end-fixed-code]
[original-code]:
#include <stdio.h>

int main() {
    int n; // [modified]
    for (int i = 0; i <= n; i++) { // [modified]
        printf("%d\\n", i); // [modified]
    }
    return 0;
}
[end-original-code]`,
    },
    {
        role: "assistant",
        content: `[explained-original-code]:
#include <stdio.h>

int main() {
    int n; // [modified-reason]: n is never given a value
    for (int i = 0; i <= n; i++) { // [modified-reason]: <= runs one step too far
        printf("%d\\n", i); // [modified-reason]: prints whatever i ends at
    }
    return 0;
}
[end-explained-original-code]
[high-level-explanation-of-changes]: There are two problems here. One makes the loop count an unknown number of times, the other makes it print one value too many. What you see — output that stops at some random point or never stops — comes from the first one.
[section]: Issue 1 · line 4
[section-badge]: Logic error · uninitialised variable
[section-text]: n is declared but never assigned, so its value is whatever happened to be in that memory. The loop condition compares i against garbage, which is why the number of passes is unpredictable.
[section]: Issue 2 · line 5
[section-badge]: Logic / boundary error
[section-text]: With <= the loop still runs when i equals n, so it prints one extra number. With < it stops right before n, which is what "0 to n-1" means.
[section]: How to fix it
[section-text]: Give n a value before the loop, for example int n = 5 on line 4.
[section-text]: Then change the loop condition on line 5 to i < n so it stops at n-1.
[example]: Reading an uninitialised variable is like opening a drawer you never filled — you get whatever someone else left there.
[code]:
[code-title]: scanf
int n;
scanf("%d", &n);   // read a number into n, note the &
[end-code]
[aside]: One level deeper: scanf needs the address of the variable because it has to write into it. Passing n instead of &n hands over a copy of the value, so scanf writes into memory it does not own.
[STOP-end-diff-fixed-code-STOP]`,
    },
];

// the process:
// 1. format and clean the code + remove any existing comments
// 2. generate the [fixed-code] from the provided [code] and [intended-behavior]
// 3. generate [diff-code] by comparing the [fixed-code] to the original [code], and tagging each line with [fixed] if it was changed
// 4. generate [pseudo-code] from the [fixed-code] for the user to read.
// produces [fixed-code] as c code
export const mainFixCode = (behavior: string, code: string) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content:
                "你是严谨的 C 语言助手。根据 [intended-behavior] 修复 [code]，尽量保持原有结构和命名，重点处理段错误、逻辑错误和内存泄漏。只输出修复后的代码，放在 [fixed-code]: 与 [STOP-end-fixed-code-STOP] 之间，不要输出解释文字。",
        },
        {
            role: "user",
            content: `[code]:
void fib(int **arr, int count) {
    *arr = malloc(count * sizeof(int));
    
    if (count == 0) {
        *arr[0] = 0;
    } else if (count == 1) {
        *arr[0] = 0;
        *arr[1] = 1;
    }

    for (int i = 2; i < count; i++) {
        *arr[i] = *arr[i - 1] + *arr[i - 2];
    }

    return arr;
}
[intended-behavior]: take in an int n, and generates the first n elements of the Fibonacci sequence.`,
        },
        {
            role: "assistant",
            content: `[fixed-code]:
void fib(int **arr, int count) {
    *arr = malloc(count * sizeof(int));

    if (count > 0) {
        (*arr)[0] = 0;
    }

    if (count > 1) {
        (*arr)[1] = 1;
    }
    
    for (int i = 2; i < count; i++) {
        (*arr)[i] = (*arr)[i - 1] + (*arr)[i - 2];
    }
}
[STOP-end-fixed-code-STOP]`,
        },
        {
            role: "user",
            content: `[code]:
${code}
[intended-behavior]: ${behavior}`,
        },
    ];

    return {
        messages,
        stop: ["[STOP-end-fixed-code-STOP]"],
        model: MODEL_NAME,
        temperature: 0.05,
        max_tokens: 2000,
        parser: (resTxt: string) => rawFixedCodeParser(resTxt),
        raw: (resTxt: string) =>
            `[code]:\n${code}\n[intended-behavior]: ${behavior}\n${resTxt}`,
    };
};

// receives a code, behavior, and fixed code, and annotates the lines that were fixed
export const mainDiffFixedCode = (
    labeledOriginalCode: string,
    labeledFixedCode: string,
    behavior: string,
    lang: Lang = "zh"
) => {
    /* 中文示例：只在中文界面下喂给模型 */
    const demos: Array<ChatCompletionRequestMessage> = [
        {
            role: "user",
            content: `[intended-behavior]: implement split_array (odd and even)
[fixed-code]:
int **split_array(const int *s, int length) {
    int **arr = malloc(sizeof(int *) * 2); // [fixed]

    arr[0] = malloc(sizeof(int) * (length / 2)); // [fixed]
    arr[1] = malloc(sizeof(int) * (length / 2 + (length % 2))); // [fixed]
    for (int i = 0; i < length; i++) { // [fixed]
        if (i % 2 == 0) { // [fixed]
            arr[0][i / 2] = s[i]; // [fixed]
        } else { // [fixed]
            arr[1][i / 2] = s[i]; // [fixed]
        } // [fixed]
    } // [fixed]
    return arr; // [fixed]
}
[end-fixed-code]
[original-code]:
int **split_array(const int *s, int length) {
    // [added]

    // [added]
    // [added]
    // [added]
        // [added]
            // [added]
        // [added]
            // [added]
        // [added]
    // [added]
    // [added]
}
[end-original-code]
show all the lines of [original-code] (do not show any of the lines from [fixed-code]), and for each line in [original-code] that is tagged with [modified] or [added], explain in mostly *plain English* all the required changes to make [original-code] match the above [fixed-code]`,
        },
        {
            role: "assistant",
            content: `[explained-original-code]:
int **split_array(const int *s, int length) {
    // [added-reason]: 先分配两个数组的指针

    // [added-reason]: 为偶数数组分配空间
    // [added-reason]: 为奇数数组分配空间
    // [added-reason]: 遍历原数组每个元素
        // [added-reason]: 判断下标是否为偶数
            // [added-reason]: 偶数放进第一个数组
        // [added-reason]: 否则是奇数
            // [added-reason]: 奇数放进第二个数组
        // [added-reason]: 奇数放进第二个数组
    // [added-reason]: 返回结果数组
}
[end-explained-original-code]
[high-level-explanation-of-changes]: 原来的函数只是个空壳，没有真正把奇偶数分开，也没有给两个数组分配空间。你看到的现象不是崩溃，而是结果对不上。
[section]: 问题一 · 第 1 行
[section-badge]: 逻辑错误 · 未实现
[section-text]: 函数声明说要返回两个数组，但函数体里既没有分配外层指针，也没有分配 arr[0]、arr[1] 的空间，后面往里写就没有落脚点。
[section]: 问题二 · 第 3–10 行
[section-badge]: 逻辑错误 · 缺遍历
[section-text]: 没有遍历原数组，所以奇数和偶数都还留在原来的位置，两个结果数组是空的。
[section]: 修正方向
[section-text]: 先给外层指针和两个内层数组分配空间，长度分别是 length / 2 和 length / 2 + length % 2。
[section-text]: 再遍历一遍原数组，按下标奇偶分别放进 arr[0] 和 arr[1]，最后返回 arr。
[aside]: 再深一层：malloc 只给空间、不给内容，所以分配之后要先判断返回的指针是不是 NULL，再决定往里写什么。
[STOP-end-diff-fixed-code-STOP]`,
        },
        {
            role: "user",
            content: `[intended-behavior]: take in an int n, and generates the first n elements of the Fibonacci sequence.
[fixed-code]:
void fib(int **arr, int count) {
    *arr = malloc(count * sizeof(int));

    if (count < 2) { // [fixed]
        return; // [fixed]
    } // [fixed]
    (*arr)[0] = 0; // [fixed]
    (*arr)[1] = 1; // [fixed]

    for (int i = 2; i < count; i++) {
        (*arr)[i] = (*arr)[i - 1] + (*arr)[i - 2]; // [fixed]
    }
}
[end-fixed-code]
[original-code]:
void fib(int **arr, int count) {
    *arr = malloc(count * sizeof(int));

    // [added]
        // [added]
    // [added]
    // [added]
    *arr[0] = 0; // [modified]
    *arr[1] = 1; // [modified]

    for (int i = 2; i < count; i++) {
        *arr[i] = *arr[i - 1] + *arr[i - 2]; // [modified]
    }
    return arr; // [modified]
}
[end-original-code]
show all the lines of [original-code] (do not show any of the lines from [fixed-code]), and for each line in [original-code] that is tagged with [modified] or [added], explain in mostly *plain English* all the required changes to make [original-code] match the above [fixed-code]`,
        },
        {
            role: "assistant",
            content: `[explained-original-code]:
void fib(int **arr, int count) {
    *arr = malloc(count * sizeof(int));

    // [added-reason]: 补上 count 小于 2 的判断
        // [added-reason]: 这种情况直接返回

    *arr[0] = 0; // [modified-reason]: 加括号先解引用再取下标
    *arr[1] = 1; // [modified-reason]: 同上，修正运算优先级

    for (int i = 2; i < count; i++) {
        *arr[i] = *arr[i - 1] + *arr[i - 2]; // [modified-reason]: 同样加括号修正优先级
    }
    return arr; // [modified-reason]: 结果已写回 arr，不需要返回值
}
[end-explained-original-code]
[high-level-explanation-of-changes]: 这段代码有两处问题：一处会让程序当场崩溃，一处会在元素个数很小时算出错的结果。你看到的「什么都没打印」，是第一处造成的。
[section]: 问题一 · 第 5 行
[section-badge]: 运行时错误 · 未定义行为
[section-text]: *arr[0] 的写法先取了下标、再去解引用，实际访问的是 arr 这块内存后面的位置；而且 malloc 之后没有判断是否分配成功，也没有先给前两个元素赋值就进入循环，所以崩溃就发生在这一行。
[section]: 问题二 · 第 3–4 行
[section-badge]: 逻辑 / 边界错误
[section-text]: 用 count == 0 和 count == 1 分别判断，会漏掉 count 更大的正常情况之前该补的前两个值；count 小于 2 时应该先铺好开头两位再返回。
[section]: 修正方向
[section-text]: 先把 *arr[i] 改成 (*arr)[i]，先解引用再取下标，动的才是数组里的元素。
[section-text]: 再判断 count 的大小：小于 2 时补好前两个元素就结束，正常情况才进入循环。
[example]: malloc 像去仓库借一块空地，只给你地址，里面有什么得你自己管。
[code]:
[code-title]: malloc
int *p = malloc(10 * sizeof(int));   // 借 10 个 int 大小的空间
if (p == NULL) return;               // 没借到就别往里写
p[0] = 1;                            // 借到了才能放心用
[end-code]
[aside]: 再深一层：malloc 只负责给一块空间，里面的内容是不确定的；分配之后先判空、再决定写什么，这是使用动态内存的固定顺序。
[STOP-end-diff-fixed-code-STOP]`,
        },
    ];

    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content: DIAG_RULES(lang),
        },
        /* 英文界面下中文示例整套换成英文，否则模型会跟着示例写中文 */
        ...(isEnglish(lang) ? EN_DEMO : demos),
    ];

    messages.push({
        role: "user",
        content: `[intended-behavior]: ${behavior}
[fixed-code]:
${labeledFixedCode}
[end-fixed-code]
[original-code]:
${labeledOriginalCode}
[end-original-code]
${
    isEnglish(lang)
        ? `Explain line by line, in English, what has to change in the lines of [original-code] tagged [modified] or [added]. Show only the original code lines, never the fixed ones. Keep the summary under 120 words, then break the problems down with [section]: / [section-badge]: / [section-text]:, and finish with [aside]: as "One level deeper".`
        : `请用简短中文逐行说明 [original-code] 里标记 [modified] 或 [added] 的行需要做什么改动，只展示原始代码行、不要展示修复后的代码；总述控制在 200 字以内，然后按 [section]: / [section-badge]: / [section-text]: 分问题说明，最后用 [aside]: 补一段「再深一层」。`
}`,
    });

    return {
        messages,
        stop: ["[STOP-end-diff-fixed-code-STOP]"],
        model: MODEL_NAME,
        temperature: 0.05,
        max_tokens: 2000,
        parser: (resTxt: string) => diffFixedCodeParser(resTxt),
        raw: (resTxt: string) => `[code]:
${labeledOriginalCode}
[intended-behavior]: ${behavior}
[fixed-code]:
${labeledFixedCode}
[explained-fixed-lines]:
${resTxt}`,
    };
};

// export const verifyIntendedBehavior = (code: string) => {
//     return {
//         prompt: `
// [code]:
// ${code}
// [prompt]: below, write a concise summary of what the above [code] does in "plain English" (include inputs/output if is a function)
// [description]:`,
//         stop: ["\n"],
//         model: "text-davinci-003",
//         temperature: 0.3,
//         max_tokens: 512,
//     };
// };
