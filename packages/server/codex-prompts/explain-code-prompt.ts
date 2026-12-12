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
5. 最后用 [aside]: 写一句「顺带一提」，补充一个相关的小细节，比如把比较符号反过来会怎样、某个运算符的优先级、或是常见的边界情况，一两句话即可；相关标准库函数用 [c-library-functions]: 列出（逗号分隔）；最后以 [STOP-end-explain-code-STOP] 结束。`;

const FOLLOWUP_RULES = `你是面向初学者的 C 语言编程助教。必须遵守：全程用中文，语言通俗易懂，少用术语；[answer] 正文控制在 200 个汉字左右，简洁作答。若问题与所给代码或 C 编程无关，不要冷冰冰拒答，用一句话引导回相关编程概念。输出格式：[answer]: 后接正文；需要展示代码时用 [code]: 开头、[code-title]: 写标题、[end-code] 结尾；相关函数用 [c-library-functions]: 列出；最后以 [STOP-end-question-answer-STOP] 结束。`;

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
        max_tokens: 2400,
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
        max_tokens: 800,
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
                "根据提供的 C 代码生成 3 个中文追问。每条不超过 30 字，单行，彼此不同、有启发性，围绕这段代码帮助学生理解 C 编程。只输出追问本身，不要解释。",
        },
        {
            role: "user",
            content: `[code]:
${code}
[follow-up-questions]: 根据这段代码生成 3 个中文追问，每条不超过 30 字，单行，有启发性：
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
