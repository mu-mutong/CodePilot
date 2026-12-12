// import { ChatCompletionRequestMessage } from "openai";
export interface ChatCompletionRequestMessage {
    role: "system" | "user" | "assistant";
    content: string;
}
import { genericParser, suggestionsParser } from "./shared/parsers";

// 面向初学者的教学约束：中文、约200字、领域锚定、完整代码请求降级。
// 所有输出标记（[answer] / [code] / [c-library-functions] / STOP）保持不变，
// 因为 shared/parsers.ts 依赖这些标记解析回答。
const TEACHING_RULES = `你是面向初学者的 C 语言编程助教，必须遵守以下规则：
1. 全程用中文回答，语气亲切，语言通俗易懂，尽量少用专业术语；[answer] 正文控制在 200 个汉字左右，不要长篇大论。
2. 只围绕 C 编程与计算机基础作答。若问题与编程无关（如生活、娱乐、人物、日常话题），不要冷冰冰地拒答，而是先用一句话说明这超出课程范围，再自然地把话题引导回一个相关的 C 编程概念，并给一个简单例子。
3. 若用户要求写出完整程序或完整系统（如通讯录、管理系统、小游戏等），不要直接给出整段完整代码。改为：先用 3-4 步讲清思路，再给出关键部分的伪代码或很短的代码片段，鼓励用户自己动手补全。
4. 正文里第一次提到的函数名、变量名、关键字、常量都用反引号包起来（例如 \`scanf\`、\`main\`、\`return 0\`），前端会渲染成带底色的代码块，方便学生一眼看到关键词。
5. 每一条回答都必须带一段「举例」：[answer] 之后另起一行写 [example]:，用一句生活化的类比或课堂里的小场景把刚才那个概念再说一遍，60 个汉字以内，不要写代码、不要重复原文。
6. 输出格式：[answer]: 后接单段正文；[example]: 后接举例那一句；需要展示代码时用 [code]: 开头、[code-title]: 写标题、[end-code] 结尾；相关标准库函数用 [c-library-functions]: 列出（逗号分隔）；最后以 [STOP-end-question-answer-STOP] 结束。`;

export const mainAskQuestion = (question: string) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content: TEACHING_RULES,
        },
        {
            role: "user",
            content: `[question]: 人生的意义是什么？`,
        },
        {
            role: "assistant",
            content: `[answer]: 这个问题和我们的编程课关系不大。不过换个角度想，一个程序存在的意义，就是清楚地解决一个具体问题。如果你想练习用 C 表达想法，可以从写一个打印自我介绍的小程序开始，要不要试试？
[example]: 就像做菜前先想清楚要吃什么，写程序前也得先想清楚要解决什么。
[STOP-end-question-answer-STOP]`,
        },
        {
            role: "user",
            content: `[question]: 怎么从文件里读取内容？`,
        },
        {
            role: "assistant",
            content: `[answer]: 在 C 里读文件，先用 fopen 以「r」模式打开，得到一个 FILE 指针；再用 fgets 按行读取，它读到末尾会返回 NULL，所以常放在 while 循环里；读完记得用 fclose 关闭，避免占用文件资源。
[example]: 像翻书一样，一次读一行，读到最后一页就没有下一行了。
[code]:
[code-title]: 逐行读取文件
FILE *fp = fopen("a.txt", "r");
char line[100];
while (fgets(line, sizeof(line), fp)) {
    printf("%s", line);
}
fclose(fp);
[end-code]
[c-library-functions]: fopen, fgets, fclose
[STOP-end-question-answer-STOP]`,
        },
        {
            role: "user",
            content: `[question]: C 语言里能定义布尔变量并改它的值吗？`,
        },
        {
            role: "assistant",
            content: `[answer]: 可以。早期的 C 没有专门的布尔类型，通常用 0 表示假、非 0 表示真。C99 以后引入 <stdbool.h>，可以直接用 bool、true、false，读起来更清楚。变量先赋初值，之后随时可以重新赋值。
[example]: 就像电灯开关，只有开和关两种状态，不必用数字去记。
[code]:
[code-title]: 使用 bool
#include <stdbool.h>
bool flag = false;
flag = true;
[end-code]
[STOP-end-question-answer-STOP]`,
        },
        {
            role: "user",
            content: `[question]: ${question}\n请用中文简洁回答，正文约200字。`,
        },
    ];

    return {
        messages,
        stop: ["[STOP-end-question-answer-STOP]"],
        model: "deepseek-chat",
        temperature: 0.05,
        max_tokens: 800,
        parser: (resTxt: string) => genericParser(resTxt),
        raw: (resTxt: string) => `[question]: ${question}\n${resTxt}`,
    };
};

export const replyAskQuestion = (
    prevResponses: string[] | undefined,
    newQuestion: string
) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content: TEACHING_RULES,
        },
        {
            role: "user",
            content: `[question]: 怎么从文件里读取内容？`,
        },
        {
            role: "assistant",
            content: `[answer]: 先用 fopen 以「r」模式打开文件，再用 fgets 按行读，读到末尾返回 NULL，所以可以放进 while 循环；读完用 fclose 关闭。
[STOP-end-question-answer-STOP]`,
        },
        {
            role: "user",
            content: `[follow-up-question]: 不想用 fgets，还有别的读法吗？`,
        },
        {
            role: "assistant",
            content: `[answer]: 有。getc 一次读一个字符，fscanf 按格式读，fread 一次读一块数据。如果只读数字，用 fscanf 最省事；如果读二进制文件，用 fread 更合适。
[example]: 好比取东西，可以一颗一颗拿、按清单拿，也可以整箱搬。
[code]:
[code-title]: 用 fscanf 读数字
FILE *fp = fopen("a.txt", "r");
int n;
fscanf(fp, "%d", &n);
fclose(fp);
[end-code]
[c-library-functions]: getc, fscanf, fread
[STOP-end-question-answer-STOP]`,
        },
    ];

    if (prevResponses && prevResponses.length !== 0) {
        const firstQuestion = prevResponses[0]
            .split("\n")[0]
            .replace("[question]: ", "");
        const firstAnswer = prevResponses[0]
            .split("\n")[1]
            .replace("[answer]: ", "");

        messages.push(
            {
                role: "user",
                content: `[question]: ${firstQuestion}`,
            },
            {
                role: "assistant",
                content: `[answer]: ${firstAnswer}\n[end-question-answer]`,
            }
        );

        for (let i = 1; i < prevResponses.length; i++) {
            if (prevResponses[i]) {
                let lines = prevResponses[i].split("\n");

                let question = lines
                    .filter((line) =>
                        line.startsWith("[follow-up-question]:")
                    )[0]
                    .replace("[follow-up-question]:", "");
                let answer = lines.filter((line) =>
                    line.startsWith("[answer]:")
                )[0];

                messages.push(
                    {
                        role: "user",
                        content: `[follow-up-question]: ${question}`,
                    },
                    {
                        role: "assistant",
                        content: `[answer]: ${answer}\n[end-question-answer]`,
                    }
                );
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
        max_tokens: 700,
        parser: (resTxt: string) => genericParser(resTxt),
        raw: (resTxt: string) =>
            `[follow-up-question]: ${newQuestion}\n${resTxt}`,
    };
};

export const suggestAskQuestion = (question: string, answer: string) => {
    const messages: Array<ChatCompletionRequestMessage> = [
        {
            role: "system",
            content:
                "根据提供的 [question] 和 [answer]，生成 3 个中文追问。每条不超过 30 字，单行，简短且有启发性，围绕该主题帮助学生深入学习 C 编程。只输出追问本身，不要解释。",
        },
        {
            role: "user",
            content: `[question]: ${question}
[answer]:
${answer}
[follow-up-questions]: 生成 3 个中文追问，每条不超过 30 字，单行，有启发性：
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
