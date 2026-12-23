import { MODEL_NAME } from "../utils/codex";
// import { ChatCompletionRequestMessage } from "openai";
export interface ChatCompletionRequestMessage {
    role: "system" | "user" | "assistant";
    content: string;
}
import {
    answerLanguageHint,
    isEnglish,
    Lang,
    languageRule,
} from "./shared/language";
import { explainCodeParser, genericParser, suggestionsParser } from "./shared/parsers";

const EXPLAIN_RULES = (lang: Lang) => `你是面向初学者的 C 语言编程助教，负责解释代码。必须遵守：
1. ${isEnglish(lang) ? "全程用英文" : "全程用中文"}，语言通俗易懂，少用专业术语。学生这次问的内容在 [question] 里，回答必须对准它：[explanation] 先用一句话直接回应 [question]，再总述这段代码整体在做什么、补一两句关键点；篇幅按代码复杂度浮动——${isEnglish(lang) ? "short snippets 70–110 words, a full function with several parts 110–180 words" : "短片段 80–120 字，分成好几块的完整函数 120–200 字"}，细节交给下面的分段，不要为凑字数重复；开头像「${isEnglish(lang) ? "Overall, this code …" : "整体来说，……"}」这样自然地说，不要贴代码。
2. 提到函数名、变量名、关键字、运算符时用反引号包起来（例如 \`swap\`、\`arr[j].score\`、\`*a\`、\`n - 1 - i\`），前端会渲染成带底色的代码块。
3. 总述之后必须分段讲，格式固定：[section]: 起一个小标题，紧接着用一到多行 [section-text]: 写这一段正文。通常有两节：
   - [section]: ${isEnglish(lang) ? "Look at it in blocks" : "分块看"} —— 按行号范围把代码分成 2 到 3 块，每行 [section-text]: 以「${isEnglish(lang) ? "Lines 1–4: " : "第 1–4 行："}」这样的范围开头，说明这一块在做什么；
   - [section]: ${isEnglish(lang) ? "The line you asked about" : "你问的这一行"} —— 必须对准 [question] 里学生真正问的位置或写法：问到某一行、某个符号就讲那一处；问的是整体就挑最关键的一两行。说清为什么必须这么写、换成别的写法会怎样，不要泛泛而谈。
4. [annotated-code]: 逐行注释，用「 // 」分隔代码和注释，每行注释十几字以内，保留原有代码行，以 [end-annotated-code] 结尾。
5. 【必须有用法小样例】只要这段代码里出现了任何函数调用、关键字或特殊写法（例如 \`swap\`、\`sort\`、\`scanf\`、\`printf\`、\`malloc\`、\`break\`、\`return 0\`、\`sizeof\`、\`arr[i]\`、\`*a\`），就必须在 [aside] 之前给出一段「用法小样例」：先用 [example]: 写一句生活化的类比，说清它像什么、为什么要这么写（${isEnglish(lang) ? "25 个英文单词" : "40 个汉字"}以内），再用 [code]: 开头、[code-title]: 只写这个函数或关键字本身，中间用 2 到 5 行伪代码演示它怎么用，行尾用「 // 」跟一句大白话注释，最后以 [end-code] 结束。只挑最值得先讲的那一个，不要给多个样例；只有整段代码里完全没有函数、关键字或特殊写法时，才允许省略 [example] 和 [code]。
6. 最后用 [aside]: 写一句「${isEnglish(lang) ? "By the way" : "顺带一提"}」，补充一个相关的小细节，比如把比较符号反过来会怎样、某个运算符的优先级、或是常见的边界情况，一两句话即可；相关标准库函数用 [c-library-functions]: 列出（逗号分隔）；最后以 [STOP-end-explain-code-STOP] 结束。

${languageRule(lang)}`;

const FOLLOWUP_RULES = (lang: Lang) => `你是面向初学者的 C 语言编程助教。必须遵守：
1. 【最高优先级·降级】学生要完整代码、源码、「帮我写一个」「给我排序代码」时，绝不给完整可编译代码，并且必须在 [answer] 之后输出一段 [pseudo] 块：先写 [pseudo-title]: 短标题，再写 5 到 10 行伪代码（${isEnglish(lang) ? "英文短句" : "中文短语"} + 大写关键字，不写分号、不写 #include），最后以 [end-pseudo] 结束。只在正文里讲步骤不算完成，漏掉 [pseudo] 块就是不合格回答。
2. ${isEnglish(lang) ? "全程用英文" : "全程用中文"}，语言通俗易懂，少用术语；[answer] 正文按追问的难度浮动——${isEnglish(lang) ? "a quick clarification 70–110 words, something that needs steps or reasoning 110–180 words" : "一两句能说清的 90–150 字，需要讲清步骤或原因的 150–240 字"}，简洁作答，不要注水。
3. 【内容锚定】只回答 C 编程与计算机基础。学生跑题时，用一句话说明这超出课程范围，再引回这段代码相关的 C 概念；不要展开游戏、影视、明星、体育、生活琐事，也不要评价任何产品或人。
4. 【敏感话题】如果学生表达的是心理困扰（撑不住、不想活、自伤）、被孤立被霸凌、家庭暴力、歧视或伦理困扰：先放下编程，用两三句真诚、平等的话回应，表达关心、不评判、不追问细节、不提供危险做法，并说明「这条留言会同步给任课老师」；最后用一句轻轻引回课堂。这种情况不要写 [example]、[code] 或 [pseudo]，本条优先于第 1 条。
5. 如果追问正好问到一个具体的库函数或关键字（如 \`scanf\`、\`malloc\`、\`break\`），可以先写 [example]: 一句生活化类比，再用 [code]: + [code-title]: 给 2 到 5 行短代码、行尾「 // 」跟一句注释，[end-code] 结束；没有这类具体要素就不要给代码。
6. 输出格式：[answer]: 后接正文；需要时按第 1、4、5 条给 [pseudo] / [example] / [code]；相关标准库函数用 [c-library-functions]: 列出；最后以 [STOP-end-question-answer-STOP] 结束。

${languageRule(lang)}`;

/* 英文界面多给一组英文示例：中文示例整套不出现，模型才不会跟着写中文 */
const EN_DEMO_MAIN: Array<ChatCompletionRequestMessage> = [
    {
        role: "user",
        content: `[code]:
#include <stdio.h>

int main() {
    int n = 5;
    for (int i = 0; i < n; i++) {
        printf("%d\\n", i);
    }
    return 0;
}
[question]: What is the i < n condition doing?`,
    },
    {
        role: "assistant",
        content: `[explanation]: Overall, this program counts from 0 to 4 and prints each number on its own line. main is the entry point, it first stores 5 in n, then a for loop walks i from 0 to 4 and prints the current value, and finally the program reports a normal exit with return 0.
[section]: Look at it in blocks
[section-text]: Line 1: pulls in the input/output header, which is what gives you printf.
[section-text]: Lines 3–8: the body of the program. Line 4 sets the upper bound to 5, lines 5–7 print one value per pass, and line 8 reports a clean exit.
[section]: The line you asked about
[section-text]: You asked about i < n: the < inside it is what makes the loop stop at 4. Writing i <= n instead would print one extra 5.
[example]: It is like signing your name when you hand in homework — it tells the system you finished and that nothing went wrong.
[code]:
[code-title]: return 0
int main() {
    printf("done");
    return 0;      // 0 means the program ended normally
}
[end-code]
[aside]: By the way, the three parts of a for loop start, test and advance the counter; swapping i++ for i += 2 would print only the even numbers.
[annotated-code]:
#include <stdio.h> // brings in printf
int main() { // program entry point, execution starts here
    int n = 5; // declare n and set it to 5
    for (int i = 0; i < n; i++) { // let i run from 0 to 4
        printf("%d\\n", i); // print the current i and a newline
    }
    return 0; // return 0 to report a normal exit
}
[end-annotated-code]
[c-library-functions]: printf
[STOP-end-explain-code-STOP]`,
    },
];

const EN_DEMO_REPLY: Array<ChatCompletionRequestMessage> = [
    {
        role: "user",
        content: `[annotated-code]:
void foo(int n) { // the function takes one integer
    return; // leave immediately
}
[question]: What does this function do?`,
    },
    {
        role: "assistant",
        content: `[answer]: The function takes an integer argument but its body holds only a return statement, so it does nothing at all and ends straight away.
[STOP-end-question-answer-STOP]`,
    },
    {
        role: "user",
        content: `[follow-up-question]: Why doesn't it return a value?`,
    },
    {
        role: "assistant",
        content: `[answer]: Because its declared return type is void, which means no value is handed back. Functions like this are usually there to do something — print, or modify an outside variable — rather than to report a result.
[STOP-end-question-answer-STOP]`,
    },
    {
        role: "user",
        content: `[follow-up-question]: Can you give me the complete sorting code?`,
    },
    {
        role: "assistant",
        content: `[answer]: I cannot hand over the complete sorting code, but we can lay the steps out clearly: decide the range to sort, compare adjacent pairs, swap them when they are in the wrong order, let the largest element settle at the end after each pass, then shrink the range and repeat until one element is left.
[example]: It is like sorting a pile of books by height — carry the tallest to the end each round, then repeat with what is left.
[pseudo]:
[pseudo-title]: How bubble sort works
READ array and element count n
LOOP i FROM 0 TO n-2
    LOOP j FROM 0 TO n-2-i
        IF array[j] is greater than array[j+1] THEN
            SWAP array[j] and array[j+1]
OUTPUT array
[end-pseudo]
[STOP-end-question-answer-STOP]`,
    },
];

const ZH_DEMO_MAIN: Array<ChatCompletionRequestMessage> = [
    {
        role: "user",
        content: `[code]:
nice code you got over there :)`,
    },
    {
        role: "assistant",
        content: `[explanation]: 这不像是一段 C 代码。请贴一段 C 程序，我来帮你逐行讲清楚它在做什么。`,
    },
    {
        role: "user",
        content: `[code]:
#include <stdio.h>

int main() {
    int n = 5;
    for (int i = 0; i < n; i++) {
        printf("%d\\n", i);
    }
    return 0;
}
[question]: i < n 这里是什么意思？`,
    },
    {
        role: "assistant",
        content: `[explanation]: 整体来说，这段代码从 0 数到 4 并逐行打印出来。main 是程序入口，先定义整数 n 等于 5，再用 for 循环让 i 从 0 走到 4，每次打印当前的值，最后返回 0 表示正常结束。
[section]: 分块看
[section-text]: 第 1 行：引入输入输出库，有了它才能用 printf 往屏幕上打印。
[section-text]: 第 3–8 行：程序主体。第 4 行准备好上限 5，第 5–7 行让 i 每次加 1，逐个打印，第 8 行报告程序正常结束。
[section]: 你问的这一行
[section-text]: 你问的是 i < n：里面的 < 决定循环到 4 就停，如果写成 i <= n，就会多打一个 5。
[example]: 就像交作业时签个名，等于告诉系统「我做完了，一切正常」。
[code]:
[code-title]: return 0
int main() {
    printf("done");
    return 0;      // 0 表示程序正常结束
}
[end-code]
[aside]: 顺带一提，for 里的三段分别负责起步、判断和收尾，把 i++ 换成 i += 2 就能只打印偶数。
[annotated-code]:
#include <stdio.h> // 引入输入输出库，才能用 printf
int main() { // 程序主函数，从这里开始执行
    int n = 5; // 定义整数 n，赋值为 5
    for (int i = 0; i < n; i++) { // 让 i 从 0 循环到 4
        printf("%d\\n", i); // 打印当前的 i 并换行
    }
    return 0; // 返回 0，表示程序正常结束
}
[end-annotated-code]
[c-library-functions]: printf
[STOP-end-explain-code-STOP]`,
    },
];

const ZH_DEMO_REPLY: Array<ChatCompletionRequestMessage> = [
    {
        role: "user",
        content: `[annotated-code]:
void foo(int n) { // 函数接收一个整数
    return; // 直接返回
}
[question]: 这个函数做了什么？`,
    },
    {
        role: "assistant",
        content: `[answer]: 这个函数接收一个整数参数，但函数体里只有一条 return 语句，所以什么都不做就结束了。
[STOP-end-question-answer-STOP]`,
    },
    {
        role: "user",
        content: `[follow-up-question]: 为什么它不返回具体的值？`,
    },
    {
        role: "assistant",
        content: `[answer]: 因为函数声明的返回类型是 void，表示不返回任何值。这种函数通常只执行一些操作，比如打印或修改外部变量，不需要把结果传回调用处。
[STOP-end-question-answer-STOP]`,
    },
    {
        role: "user",
        content: `[follow-up-question]: 能给我完整的排序代码吗？`,
    },
    {
        role: "assistant",
        content: `[answer]: 完整的排序代码不能直接给你，但可以带你把步骤理清楚：先确定要排序的范围，再两两比较相邻元素，顺序不对就交换，一轮结束后最大的元素会沉到末尾，然后缩小范围重复，直到只剩一个元素。
[example]: 像把一堆书按高矮排好，每次把最高的先挑到最后，剩下的再重复。
[pseudo]:
[pseudo-title]: 冒泡排序的思路
读入 数组 和 元素个数 n
循环 i 从 0 到 n-2
    循环 j 从 0 到 n-2-i
        IF 数组[j] 大于 数组[j+1] THEN
            交换 数组[j] 和 数组[j+1]
输出 数组
[end-pseudo]
[STOP-end-question-answer-STOP]`,
    },
];

export const mainExplainCode = (
    code: string,
    question: string = "",
    lang: Lang = "zh"
) => {
    const asked = (question || "").trim().substring(0, 500);
    const questionBlock = asked ? `[question]: ${asked}\n` : "";
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content: EXPLAIN_RULES(lang),
        },
        ...(isEnglish(lang) ? EN_DEMO_MAIN : ZH_DEMO_MAIN),
        {
            role: "user",
            content: `[code]:
${code}
${questionBlock}${answerLanguageHint(lang)}`,
        },
    ];

    return {
        messages,
        stop: ["[STOP-end-explain-code-STOP]"],
        model: MODEL_NAME,
        temperature: 0.1,
        max_tokens: 2600,
        parser: (resTxt: string) => explainCodeParser(resTxt),
        raw: (resTxt: string) =>
            `[code]:\n${code}\n${questionBlock}${resTxt}`,
    };
};

export const replyExplainCode = (
    code: string,
    prevResponses: string[] | undefined,
    newQuestion: string,
    lang: Lang = "zh"
) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content: FOLLOWUP_RULES(lang),
        },
        ...(isEnglish(lang) ? EN_DEMO_REPLY : ZH_DEMO_REPLY),
    ];

    if (prevResponses !== undefined && prevResponses.length !== 0) {
        for (let i = 0; i < prevResponses.length; i++) {
            if (prevResponses[i]) {
                let lines = prevResponses[i].split("\n");

                let startWithQuestion = lines.filter((line) =>
                    line.startsWith("[question]:")
                );

                if (startWithQuestion.length > 0) {
                    let question = startWithQuestion[0].replace(
                        "[question]: ",
                        ""
                    );
                    let answer = lines
                        .filter((line) => line.startsWith("[answer]:"))[0]
                        .replace("[answer]: ", "");

                    messages.push(
                        {
                            role: "user",
                            content: `[annotated-code]:\n${code}\n[question]: ${question}`,
                        },
                        {
                            role: "assistant",
                            content: `[answer]: ${answer}\n[end-question-answer]`,
                        }
                    );
                } else {
                    let followUpQuestion = lines
                        .filter((line) =>
                            line.startsWith("[follow-up-question]:")
                        )[0]
                        .replace("[follow-up-question]: ", "");

                    let followUpAnswer = lines
                        .filter((line) => line.startsWith("[answer]:"))[0]
                        .replace("[answer]: ", "");

                    messages.push(
                        {
                            role: "user",
                            content: `[follow-up-question]: ${followUpQuestion}`,
                        },
                        {
                            role: "assistant",
                            content: `[answer]: ${followUpAnswer}\n[end-question-answer]`,
                        }
                    );
                }
            }
        }
    }

    messages.push({
        role: "user",
        content: `[follow-up-question]: ${newQuestion}\n${answerLanguageHint(lang)}`,
    });

    return {
        messages,
        stop: ["[STOP-end-question-answer-STOP]"],
        model: MODEL_NAME,
        temperature: 0.15,
        max_tokens: 950,
        parser: (resTxt: string) => genericParser(resTxt),
        raw: (resTxt: string) =>
            `[follow-up-question]: ${newQuestion}\n${resTxt}`,
    };
};

// suggestions: again, something about the code that might be interesting to ask about
export const suggestExplainCode = (
    code: string,
    question: string = "",
    lang: Lang = "zh"
) => {
    const asked = (question || "").trim().substring(0, 300);
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content:
                lang === "en"
                    ? "Based on the given C code and the student's question, write 3 follow-up questions in English. Each must be a single line, under 15 words, distinct from each other and thought-provoking, and must help the student understand C through this code; never mention games, films, celebrities, sports, daily trivia, and never judge a product. Output only the questions, no explanation."
                    : "根据提供的 C 代码和学生的提问生成 3 个中文追问。每条不超过 30 字，单行，彼此不同、有启发性，顺着学生的问题围绕这段代码帮助学生理解 C 编程；禁止涉及游戏、影视、明星、体育、生活琐事或评价任何产品。只输出追问本身，不要解释。",
        },
        {
            role: "user",
            content: `[code]:
${code}
${asked ? `[question]: ${asked}\n` : ""}[follow-up-questions]: ${
                lang === "en"
                    ? "Generate 3 English follow-up questions about this C code, each under 15 words, one per line:"
                    : "根据这段代码生成 3 个中文追问，每条不超过 30 字，单行，有启发性，且必须与这段 C 代码有关："
            }
1.`,
        },
    ];

    return {
        messages,
        stop: ["4."],
        model: MODEL_NAME,
        temperature: 0.3,
        max_tokens: 300,
        parser: (output: string) => suggestionsParser(output),
    };
};
