import test from "node:test";
import assert from "node:assert/strict";

import {
    escapeHtml,
    inlineHtml,
    leadBoldHtml,
    answerToHtml,
    normalizeSuggestions,
} from "../src/components/codepilot/text";

test("escapeHtml 转义标签，避免 HTML 注入", () => {
    assert.equal(
        escapeHtml('<img src=x onerror="alert(1)">'),
        '&lt;img src=x onerror="alert(1)"&gt;'
    );
    assert.equal(escapeHtml("a & b < c > d"), "a &amp; b &lt; c &gt; d");
});

test("inlineHtml 先转义再套用行内格式", () => {
    const html = inlineHtml("执行 `<script>alert(1)</script>` 与 **重点**");

    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes("<code>&lt;script&gt;alert(1)&lt;/script&gt;</code>"));
    assert.ok(html.includes("<strong>重点</strong>"));
});

test("leadBoldHtml 把行号开头加粗并保持其余内容安全", () => {
    const html = leadBoldHtml("第 1–4 行：<b>内容</b>");

    assert.ok(html.startsWith('<strong class="lead">第 1–4 行：</strong>'));
    assert.ok(!html.includes("<b>"));
    assert.ok(html.includes("&lt;b&gt;内容&lt;/b&gt;"));
});

test("answerToHtml 渲染代码块、标题、列表与段落并全部转义", () => {
    const html = answerToHtml(
        [
            "## 小标题",
            "",
            "段落 <script>alert(1)</script>",
            "",
            "- 第一项",
            "- 第二项 <img src=x onerror=alert(1)>",
            "",
            "```js",
            "const x = '<script>';",
            "```",
        ].join("\n")
    );

    assert.ok(!html.includes("<script>"));
    assert.ok(!html.includes("<img"));
    assert.ok(html.includes('<div class="section-label">小标题</div>'));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes("<ul"));
    assert.ok(html.includes("<li>第一项</li>"));
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
    assert.ok(html.includes('<div class="code-block">'));
    assert.ok(html.includes("const x = &#39;") || html.includes("const x = '"));
});

test("normalizeSuggestions 清洗序号、拆分连写问题并限制为 3 条", () => {
    const result = normalizeSuggestions([
        "1. 第一个问题是什么？2. 第二个问题是什么？",
        "“第三个问题？”",
        "好",
        "4. 第四个问题？",
    ]);

    assert.deepEqual(result, [
        "第一个问题是什么？",
        "第二个问题是什么？",
        "第三个问题？",
    ]);
});

test("normalizeSuggestions 处理空输入", () => {
    assert.deepEqual(normalizeSuggestions(undefined), []);
    assert.deepEqual(normalizeSuggestions([]), []);
    assert.deepEqual(normalizeSuggestions(["", "  "]), []);
});
