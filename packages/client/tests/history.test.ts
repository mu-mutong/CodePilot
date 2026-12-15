import test from "node:test";
import assert from "node:assert/strict";

import {
    entryOfType,
    cleanLines,
    contentOfResponse,
    hasRestorableContent,
} from "../src/components/codepilot/history";

test("entryOfType 把历史记录类型映射到界面入口", () => {
    assert.equal(entryOfType("ask-question"), "ask");
    assert.equal(entryOfType("ask-question-v2"), "ask");
    assert.equal(entryOfType("explain-code"), "read");
    assert.equal(entryOfType("help-fix-code"), "diag");
    assert.equal(entryOfType("fix-code"), null);
    assert.equal(entryOfType(""), null);
    assert.equal(entryOfType(undefined as any), null);
});

test("cleanLines 过滤只有结构行或缺少解释的条目", () => {
    const kept = cleanLines([
        { code: "int a = 1;", explanation: "初始化" },
        { code: "   ", explanation: "结束判断" },
        { code: "int b = 2;", explanation: "  " },
        { code: "", explanation: "空代码" },
        null,
    ]);

    assert.deepEqual(kept, [{ code: "int a = 1;", explanation: "初始化" }]);
    assert.equal(cleanLines([]), undefined);
    assert.equal(cleanLines("not-array"), undefined);
});

test("contentOfResponse 还原字段并清洗追问建议", () => {
    const content = contentOfResponse({
        answer: "  回答内容  ",
        rawCode: "int main() {}",
        codeTitle: "示例",
        suggestions: ["1. 继续解释一下？", ""],
        blank: "   ",
    });

    assert.equal(content.answer, "  回答内容  ");
    assert.equal(content.sampleCode, "int main() {}");
    assert.equal(content.codeTitle, "示例");
    assert.deepEqual(content.suggestions, ["继续解释一下？"]);
    assert.equal(content.example, undefined);
    assert.equal((content as any).blank, undefined);
});

test("hasRestorableContent 丢弃空壳记录", () => {
    assert.equal(hasRestorableContent({}), false);
    assert.equal(hasRestorableContent({ answer: "   ", lines: [] }), false);
    assert.equal(hasRestorableContent({ answer: "有内容" }), true);
    assert.equal(hasRestorableContent({ explanation: "有解释" }), true);
    assert.equal(
        hasRestorableContent({ lines: [{ code: "x", explanation: "y" }] }),
        true
    );
    assert.equal(hasRestorableContent({ suggestions: ["只有建议"] }), false);
});
