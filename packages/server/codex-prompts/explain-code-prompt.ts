// import { ChatCompletionRequestMessage } from "openai";
export interface ChatCompletionRequestMessage {
    role: "system" | "user" | "assistant";
    content: string;
}
import { explainCodeParser, genericParser, suggestionsParser } from "./shared/parsers";

const EXPLAIN_RULES = `你是面向初学者的 C 语言编程助教，负责解释代码。必须遵守：
1. 全程用中文，语言通俗易懂，少用专业术语。[explanation] 先用一句话总述这段代码整体在做什么，再补一两句关键点，合计 200 个汉字左右；开头像「整体来说，……」这样自然地说，不要贴代码。
2. 提到函数名、变量名、关键字、运算符时用反引号包起来（例如 \`swap\`、\`arr[j].score\`、\`*a\`、\`n - 1 - i\`），前端会渲染成带底色的代码块。
3. 总述之后必须分段讲，格式固定：[section]: 起一个小标题，紧接着用一到多行 [section-text]: 写这一段正文。通常有两节：
   - [section]: 分块看 —— 按行号范围把代码分成 2 到 3 块，每行 [section-text]: 以「第 1–4 行：」这样的范围开头，说明这一块在做什么；
   - [section]: 你问的这一行 —— 针对学生问的那一处（或这段代码里最容易卡住的一两行）讲透，说清为什么必须这么写、换成别的写法会怎样。
4. [annotated-code]: 逐行注释，用「 // 」分隔代码和注释，每行注释十几字以内，保留原有代码行，以 [end-annotated-code] 结尾。
5. 如果这段代码用到了一个值得单独讲一下的库函数或关键字（例如 \`scanf\`、\`malloc\`、\`break\`、\`sizeof\`、\`return 0\`），在 [aside] 之前加一段「用法小样例」：先用 [example]: 写一句生活化的类比，说清它像什么、为什么要这么写（40 个汉字以内），再用 [code]: 开头、[code-title]: 只写这个函数或关键字本身，中间用 2 到 5 行伪代码演示它怎么用，行尾用「 // 」跟一句大白话注释，最后以 [end-code] 结束。示例要短、要轻松，像随手写的便签，不要写成完整程序。
   如果这段代码里有好几个这类要素，只挑最值得先讲的那一个，不要给多个样例；如果没有这类具体的函数或关键字，就不要输出 [example] 和 [code]。
6. 最后用 [aside]: 写一句「顺带一提」，补充一个相关的小细节，比如把比较符号反过来会怎样、某个运算符的优先级、或是常见的边界情况，一两句话即可；相关标准库函数用 [c-library-functions]: 列出（逗号分隔）；最后以 [STOP-end-explain-code-STOP] 结束。`;

const FOLLOWUP_RULES = `你是面向初学者的 C 语言编程助教。必须遵守：
1. 【最高优先级·降级】学生要完整代码、源码、「帮我写一个」「给我排序代码」时，绝不给完整可编译代码，并且必须在 [answer] 之后输出一段 [pseudo] 块：先写 [pseudo-title]: 短标题，再写 5 到 10 行伪代码（中文短语 + 大写关键字，不写分号、不写 #include），最后以 [end-pseudo] 结束。只在正文里讲步骤不算完成，漏掉 [pseudo] 块就是不合格回答。
2. 全程用中文，语言通俗易懂，少用术语；[answer] 正文控制在 200 个汉字左右，简洁作答。
3. 【内容锚定】只回答 C 编程与计算机基础。学生跑题时，用一句话说明这超出课程范围，再引回这段代码相关的 C 概念；不要展开游戏、影视、明星、体育、生活琐事，也不要评价任何产品或人。
4. 【敏感话题】如果学生表达的是心理困扰（撑不住、不想活、自伤）、被孤立被霸凌、家庭暴力、歧视或伦理困扰：先放下编程，用两三句真诚、平等的话回应，表达关心、不评判、不追问细节、不提供危险做法，并说明「这条留言会同步给任课老师」；最后用一句轻轻引回课堂。这种情况不要写 [example]、[code] 或 [pseudo]，本条优先于第 1 条。
5. 如果追问正好问到一个具体的库函数或关键字（如 \`scanf\`、\`malloc\`、\`break\`），可以先写 [example]: 一句生活化类比，再用 [code]: + [code-title]: 给 2 到 5 行短代码、行尾「 // 」跟一句注释，[end-code] 结束；没有这类具体要素就不要给代码。
6. 输出格式：[answer]: 后接正文；需要时按第 1、4、5 条给 [pseudo] / [example] / [code]；相关标准库函数用 [c-library-functions]: 列出；最后以 [STOP-end-question-answer-STOP] 结束。`;

export const mainExplainCode = (code: string) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content: EXPLAIN_RULES,
        },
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
}`,
        },
        {
            role: "assistant",
            content: `[explanation]: 整体来说，这段代码从 0 数到 4 并逐行打印出来。main 是程序入口，先定义整数 n 等于 5，再用 for 循环让 i 从 0 走到 4，每次打印当前的值，最后返回 0 表示正常结束。
[section]: 分块看
[section-text]: 第 1 行：引入输入输出库，有了它才能用 printf 往屏幕上打印。
[section-text]: 第 3–8 行：程序主体。第 4 行准备好上限 5，第 5–7 行让 i 每次加 1，逐个打印，第 8 行报告程序正常结束。
[section]: 你问的这一行
[section-text]: i < n 里的 < 决定循环到 4 就停，如果写成 i <= n，就会多打一个 5。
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
        {
            role: "user",
            content: `[code]:
${code}\n请用中文解释，总体说明约200字。`,
        },
    ];

    return {
        messages,
        stop: ["[STOP-end-explain-code-STOP]"],
        model: "deepseek-chat",
        temperature: 0.1,
        max_tokens: 2600,
        parser: (resTxt: string) => explainCodeParser(resTxt),
        raw: (resTxt: string) => `[code]:\n${code}\n${resTxt}`,
    };
};

export const replyExplainCode = (
    code: string,
    prevResponses: string[] | undefined,
    newQuestion: string
) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content: FOLLOWUP_RULES,
        },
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
        content: `[follow-up-question]: ${newQuestion}\n请用中文简洁回答，正文约200字。`,
    });

    return {
        messages,
        stop: ["[STOP-end-question-answer-STOP]"],
        model: "deepseek-chat",
        temperature: 0.15,
        max_tokens: 950,
        parser: (resTxt: string) => genericParser(resTxt),
        raw: (resTxt: string) =>
            `[follow-up-question]: ${newQuestion}\n${resTxt}`,
    };
};

// suggestions: again, something about the code that might be interesting to ask about
export const suggestExplainCode = (code: string) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content:
                "根据提供的 C 代码生成 3 个中文追问。每条不超过 30 字，单行，彼此不同、有启发性，围绕这段代码帮助学生理解 C 编程；禁止涉及游戏、影视、明星、体育、生活琐事或评价任何产品。只输出追问本身，不要解释。",
        },
        {
            role: "user",
            content: `[code]:
${code}
[follow-up-questions]: 根据这段代码生成 3 个中文追问，每条不超过 30 字，单行，有启发性，且必须与这段 C 代码有关：
1.`,
        },
    ];

    return {
        messages,
        stop: ["4."],
        model: "deepseek-chat",
        temperature: 0.3,
        max_tokens: 300,
        parser: (output: string) => suggestionsParser(output),
    };
};
