import test from "node:test";
import assert from "node:assert/strict";

import { groupToMarkdown } from "../src/components/codepilot/export";
import { matchesQuery, recordsToRounds } from "../src/components/codepilot/history";
import type { Round } from "../src/components/codepilot/types";

const baseRound = (over: Partial<Round> = {}): Round => ({
    id: "r1",
    entry: "read",
    question: "这段代码做了什么？",
    code: "int main() { return 0; }",
    time: 1700000000000,
    stream: false,
    finished: true,
    ...over,
});

test("groupToMarkdown 导出问题、代码、回答、逐行说明、样例与追问", () => {
    const main = baseRound({
        explanation: "程序从 main 开始并返回 0。",
        lines: [
            { code: "int main() {", explanation: "程序入口" },
            { code: "}", explanation: "" },
        ],
        sampleCode: "int add(int a, int b) { return a + b; }",
        codeTitle: "add",
        suggestions: ["为什么 return 0？", "头文件是什么？"],
    });
    const reply = baseRound({
        id: "f1",
        reply: true,
        mainId: "r1",
        question: "为什么是 0？",
        explanation: "0 表示程序正常结束。",
    });

    const md = groupToMarkdown(main, [reply], "zh");

    assert.ok(md.includes("# 这段代码做了什么？"));
    assert.ok(md.includes("```c\nint main() { return 0; }\n```"));
    assert.ok(md.includes("程序从 main 开始并返回 0。"));
    assert.ok(md.includes("- `int main() {`：程序入口"));
    assert.ok(!md.includes("- `}`："));
    assert.ok(md.includes("### add"));
    assert.ok(md.includes("int add(int a, int b)"));
    assert.ok(md.includes("- 为什么 return 0？"));
    assert.ok(md.includes("## 追问 1：为什么是 0？"));
    assert.ok(md.includes("0 表示程序正常结束。"));
    assert.ok(!md.includes("undefined"));
});

test("groupToMarkdown 支持英文标题且没有 code 时跳过代码段", () => {
    const md = groupToMarkdown(
        baseRound({ entry: "ask", question: "What is a pointer?", code: undefined, answer: "A variable holding an address." }),
        [],
        "en"
    );

    assert.ok(md.includes("- Concept Q&A"));
    assert.ok(md.includes("## Answer"));
    assert.ok(!md.includes("## Code asked about"));
});

test("matchesQuery 在问题、回答、逐行说明和推荐追问里查找", () => {
    const round = baseRound({
        explanation: "这里用到了指针运算",
        lines: [{ code: "p++", explanation: "移动指针" }],
        suggestions: ["数组和指针的区别"],
    });

    assert.equal(matchesQuery([round], ""), true);
    assert.equal(matchesQuery([round], "指针"), true);
    assert.equal(matchesQuery([round], "P++"), true);
    assert.equal(matchesQuery([round], "数组和指针"), true);
    assert.equal(matchesQuery([round], "递归"), false);
});

test("recordsToRounds 还原主记录、嵌入追问与评分，并过滤空壳记录", () => {
    const records = [
        {
            id: "b",
            type: "ask-question-v2",
            question: "第二个问题",
            time: "2024-01-02T00:00:00.000Z",
            response: { answer: "第二个回答" },
            feedback: { rating: 4 },
            followUps: [
                {
                    id: "b-f1",
                    question: "追问",
                    response: { answer: "追问回答" },
                    feedback: { rating: 5 },
                },
                { id: "b-f2", question: "", response: { answer: "无问题丢弃" } },
            ],
        },
        { id: "shell", type: "ask-question-v2", question: "空壳", response: {} },
        {
            id: "a",
            type: "explain-code-v2",
            question: "第一个问题",
            originalCode: "int x;",
            time: "2024-01-01T00:00:00.000Z",
            response: { explanation: "解释" },
        },
    ];

    const { rounds, ratings } = recordsToRounds(records);

    assert.equal(rounds.ask.length, 2);
    assert.equal(rounds.ask[0].question, "第二个问题");
    assert.equal(rounds.ask[1].id, "b-f1");
    assert.equal(rounds.ask[1].mainId, "b");
    assert.equal(rounds.read.length, 1);
    assert.equal(rounds.read[0].code, "int x;");
    assert.equal(rounds.diag.length, 0);
    assert.deepEqual(ratings, { b: 4, "b-f1": 5 });
});
