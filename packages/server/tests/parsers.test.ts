import test from "node:test";
import assert from "node:assert/strict";

import {
    genericParser,
    explainCodeParser,
    diffFixedCodeParser,
} from "../codex-prompts/shared/parsers";

test("genericParser 正常读取 [answer] 与代码块", () => {
    const r = [
        "[answer]: 这是标准回答",
        "[code]:",
        "int main() {",
        "  return 0;",
        "}",
        "[end-code]",
    ].join("\n");

    const parsed: any = genericParser(r);

    assert.equal(parsed.answer, "这是标准回答");
    assert.equal(parsed.rawCode, "int main() {\n  return 0;\n}");
});

test("genericParser 缺少 [answer] 时用正文兜底，且不吞掉代码块", () => {
    const r = [
        "这是没有按标记输出的一段说明。",
        "[code]:",
        "const secretCodeLine = 1;",
        "[end-code]",
    ].join("\n");

    const parsed: any = genericParser(r);

    assert.equal(parsed.answer, "这是没有按标记输出的一段说明。");
    assert.equal(parsed.rawCode, "const secretCodeLine = 1;");
    assert.ok(
        !parsed.answer.includes("secretCodeLine"),
        "兜底正文不应包含代码块内容"
    );
});

test("explainCodeParser 正常读取逐行批注与总述", () => {
    const r = [
        "[annotated-code]:",
        "int x = 1; // 初始化变量",
        "[end-annotated-code]",
        "[explanation]: 这段代码初始化了一个变量。",
    ].join("\n");

    const parsed: any = explainCodeParser(r);

    assert.equal(parsed.explanation, "这段代码初始化了一个变量。");
    assert.equal(parsed.lines.length, 1);
    assert.equal(parsed.lines[0].code, "int x = 1;");
    assert.equal(parsed.lines[0].explanation, "初始化变量");
});

test("explainCodeParser 缺少标记时用正文兜底", () => {
    const r = [
        "这个函数先读取输入，然后检查长度。",
        "[annotated-code]:",
        "char *s = get(); // 读取输入",
        "[end-annotated-code]",
    ].join("\n");

    const parsed: any = explainCodeParser(r);

    assert.equal(parsed.explanation, "这个函数先读取输入，然后检查长度。");
    assert.ok(!parsed.explanation.includes("get()"));
    assert.equal(parsed.lines.length, 1);
});

test("diffFixedCodeParser 缺少总述标记时用正文兜底", () => {
    const txt = [
        "这段代码把变量重命名并删除了多余的分支。",
    ].join("\n");

    const parsed: any = diffFixedCodeParser(txt);

    assert.equal(parsed.explanation, "这段代码把变量重命名并删除了多余的分支。");
});

test("diffFixedCodeParser 只保留有代码且有原因的行", () => {
    const txt = [
        "int a = 1; // [modified-reason]: 修改初值",
        " // [added-reason]: 结束判断",
    ].join("\n");

    const parsed: any = diffFixedCodeParser(txt);

    assert.equal(parsed.lines.length, 1);
    assert.equal(parsed.lines[0].code, "int a = 1;");
    assert.equal(parsed.lines[0].explanation, "修改初值");
});
