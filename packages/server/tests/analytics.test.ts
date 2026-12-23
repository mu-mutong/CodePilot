import test from "node:test";
import assert from "node:assert/strict";

import {
    bucketOfType,
    buildTrendSeries,
    dateKey,
    eachDay,
    extractReplyText,
    shiftDateKey,
} from "../utils/analytics";

test("dateKey / shiftDateKey 使用本地日期并可跨月跨年", () => {
    assert.equal(dateKey(new Date(2025, 0, 31, 10, 30)), "2025-01-31");
    assert.equal(dateKey("invalid"), "");
    assert.equal(shiftDateKey("2025-01-31", 1), "2025-02-01");
    assert.equal(shiftDateKey("2025-12-31", 1), "2026-01-01");
    assert.equal(shiftDateKey("2025-03-01", -1), "2025-02-28");
    assert.equal(shiftDateKey("bad-key", 1), "bad-key");
});

test("eachDay 生成闭区间日期键", () => {
    assert.deepEqual(eachDay("2025-01-01", "2025-01-03"), [
        "2025-01-01",
        "2025-01-02",
        "2025-01-03",
    ]);
    assert.deepEqual(eachDay("2025-01-03", "2025-01-01"), []);
    assert.deepEqual(eachDay("", "2025-01-01"), []);
});

test("buildTrendSeries 按天统计回答数与去重活跃学生数", () => {
    const series = buildTrendSeries(
        [
            { time: new Date(2025, 2, 1, 9), userId: "u1" },
            { time: new Date(2025, 2, 1, 10), userId: "u1" },
            { time: new Date(2025, 2, 1, 11), userId: "u2" },
            { time: new Date(2025, 2, 2, 9), userId: "u2" },
            // 区间外的记录被忽略
            { time: new Date(2025, 2, 5, 9), userId: "u3" },
        ],
        "2025-03-01",
        "2025-03-03"
    );

    assert.equal(series.length, 3);
    assert.deepEqual(series[0], { date: "2025-03-01", responses: 3, students: 2 });
    assert.deepEqual(series[1], { date: "2025-03-02", responses: 1, students: 1 });
    assert.deepEqual(series[2], { date: "2025-03-03", responses: 0, students: 0 });
});

test("bucketOfType 归并类型并兼容 -vN 后缀", () => {
    assert.equal(bucketOfType("ask-question"), "ask");
    assert.equal(bucketOfType("ask-question-v2"), "ask");
    assert.equal(bucketOfType("explain-code"), "read");
    assert.equal(bucketOfType("help-fix-code"), "diag");
    assert.equal(bucketOfType("fix-code-v3"), "diag");
    assert.equal(bucketOfType("something-else"), "other");
    assert.equal(bucketOfType(""), "other");
});

test("extractReplyText 提取各类型回复正文并去重截断", () => {
    assert.equal(
        extractReplyText({ response: { answer: "指针就是地址" } }),
        "指针就是地址"
    );
    assert.equal(
        extractReplyText({
            response: { explanation: "先看主函数", aside: "注意边界" },
        }),
        "先看主函数\n\n注意边界"
    );
    assert.equal(
        extractReplyText({
            response: {
                sections: [
                    { title: "第一步", content: "读入数据" },
                    { title: "第一步", content: "读入数据" },
                ],
                example: "for (int i = 0; ...)",
            },
        }),
        "第一步\n\n读入数据\n\nfor (int i = 0; ...)"
    );
    assert.equal(
        extractReplyText({
            response: { lines: [{ code: "int *p;", explanation: "声明指针" }] },
        }),
        "int *p;\n\n声明指针"
    );
    // 兼容旧结构
    assert.equal(extractReplyText({ answer: "旧结构回答" }), "旧结构回答");
    assert.equal(extractReplyText({}), "");
    assert.equal(extractReplyText(null), "");
    assert.equal(
        extractReplyText({ response: { answer: "abcdefghij" } }, 5),
        "abcde"
    );
});
