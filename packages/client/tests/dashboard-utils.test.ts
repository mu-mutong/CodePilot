import test from "node:test";
import assert from "node:assert/strict";

import {
    bucketOfType,
    summarizeTypes,
    toCsv,
    buildDashboardCsv,
    buildHighlightsCsv,
    buildWeeklyReportMarkdown,
    percentChange,
    defaultTopicRange,
    topicPresetRange,
    detectTopicPreset,
    isValidTopicRange,
    topicBarWidth,
} from "../src/components/dashboard-utils";

test("bucketOfType 把回答类型归到三个入口，版本后缀不影响结果", () => {
    assert.equal(bucketOfType("ask-question-v2"), "ask");
    assert.equal(bucketOfType("question-from-code-v2"), "ask");
    assert.equal(bucketOfType("explain-code-v2"), "read");
    assert.equal(bucketOfType("help-fix-code-v2"), "diag");
    assert.equal(bucketOfType("fix-code"), "diag");
    assert.equal(bucketOfType("write-code-v2"), "other");
    assert.equal(bucketOfType(""), "other");
});

test("summarizeTypes 汇总各入口数量并按数量排序明细", () => {
    const summary = summarizeTypes([
        { _id: "ask-question-v2", count: 52 },
        { _id: "explain-code-v2", count: 4 },
        { _id: "help-fix-code-v2", count: 1 },
        { _id: "write-code-v2", count: 1 },
        { _id: "question-from-code-v2", count: 2 },
    ]);

    assert.deepEqual(summary.buckets, { ask: 54, read: 4, diag: 1, other: 1 });
    assert.equal(summary.total, 60);
    assert.equal(summary.rows[0].type, "ask-question-v2");
    assert.equal(summary.rows[0].bucket, "ask");
});

test("toCsv 处理逗号、引号和换行", () => {
    const csv = toCsv([
        ["a", "b"],
        ["含,逗号", '含"引号"'],
        ["换\n行", null],
    ]);

    assert.ok(csv.startsWith("\uFEFF"));
    assert.ok(csv.includes('"含,逗号","含""引号"""'));
    assert.ok(csv.includes('"换\n行",'));
});

test("buildDashboardCsv 包含汇总、类型、学生和预警各段，学生行带班级", () => {
    const csv = buildDashboardCsv({
        totalCount: 60,
        ratedCount: 12,
        students: [
            {
                username: "s1",
                firstName: "小明",
                lastName: "",
                className: "2023 级 1 班",
                count: 30,
                responses: { "ask-question-v2": 30 },
            },
            { username: "s2", count: 0 },
        ],
        typeHistogram: [
            { _id: "ask-question-v2", count: 40 },
            { _id: "explain-code-v2", count: 20 },
        ],
        alerts: [
            {
                id: "a1",
                username: "s1",
                category: "心理",
                level: "high",
                question: "测试问题,带逗号",
                handled: false,
            },
        ],
        pendingAlerts: 1,
        highAlerts: 1,
    });

    assert.ok(csv.includes("summary,totalResponses,,60,"));
    assert.ok(csv.includes("summary,activeStudents,,1,"));
    assert.ok(csv.includes("summary,pendingAlerts,,1,"));
    assert.ok(csv.includes("type,ask,,40,"));
    assert.ok(csv.includes("type,read,,20,"));
    assert.ok(csv.includes("typeDetail,ask-question-v2,,40,ask"));
    assert.ok(!csv.includes("rating,"));
    assert.ok(
        csv.includes(
            "student,s1,小明,30,class:2023 级 1 班 | ask-question-v2:30"
        )
    );
    assert.ok(csv.includes('" |  | 测试问题,带逗号 |  | pending"'));
    assert.ok(csv.includes("alert,心理,s1,high,"));
});

test("看板高频提问的时间范围默认每周，可切每月或自选", () => {
    const now = new Date(2026, 2, 1, 9, 0, 0); // 2026-03-01，跨月边界
    assert.deepEqual(defaultTopicRange(now), {
        from: "2026-02-23",
        to: "2026-03-01",
    });
    assert.deepEqual(topicPresetRange("month", now), {
        from: "2026-01-31",
        to: "2026-03-01",
    });

    assert.equal(detectTopicPreset(defaultTopicRange(now), now), "week");
    assert.equal(detectTopicPreset(topicPresetRange("month", now), now), "month");
    assert.equal(
        detectTopicPreset({ from: "2026-08-01", to: "2026-08-03" }, now),
        "custom"
    );

    assert.equal(isValidTopicRange({ from: "2026-09-01", to: "2026-09-30" }), true);
    assert.equal(isValidTopicRange({ from: "2026-09-30", to: "2026-09-01" }), false);
    assert.equal(isValidTopicRange({ from: "", to: "2026-09-01" }), false);
    assert.equal(isValidTopicRange({ from: "2026-9-1", to: "2026-09-02" }), false);

    assert.equal(topicBarWidth(0, 5), "0%");
    assert.equal(topicBarWidth(5, 5), "100%");
    assert.equal(topicBarWidth(1, 50), "6%");
    assert.equal(topicBarWidth(2, 4), "50%");
});

test("buildHighlightsCsv 按高分组与低分组导出，包含评分、评价与班级", () => {
    const csv = buildHighlightsCsv({
        from: "2026-12-15",
        to: "2026-12-22",
        className: "2023 级 1 班",
        counts: { high: 5, low: 2, rated: 9 },
        high: [
            {
                id: "h1",
                rating: 5,
                type: "ask-question-v2",
                question: "return 0 有什么用？",
                answer: "return 0 表示程序正常结束。\n\n例如主函数末尾写 return 0;",
                reason: "讲得很清楚, 例子好",
                username: "lin",
                firstName: "林",
                lastName: "同学",
                className: "2023 级 1 班",
                time: "2026-12-20T08:00:00.000Z",
            },
        ],
        low: [
            {
                id: "l1",
                rating: 1,
                type: "help-fix-code-v2",
                question: "为什么数组越界？",
                reason: "",
                username: "chen",
                className: "2023 级 1 班",
            },
        ],
    });

    const lines = csv.trim().split("\r\n");
    assert.ok(csv.startsWith("\uFEFF"));
    assert.equal(
        lines[0],
        "group,rating,type,question,answer,comment,note,username,name,class,time"
    );
    assert.ok(
        lines[1].startsWith("high,5,ask-question-v2,return 0 有什么用？,\"return 0 表示程序正常结束。")
    );
    assert.ok(lines[1].includes('"讲得很清楚, 例子好"'));
    assert.ok(lines[1].includes("lin,林 同学,2023 级 1 班"));
    assert.ok(
        lines[2].startsWith("low,1,help-fix-code-v2,为什么数组越界？,,")
    );
    assert.ok(lines[2].includes("chen,,2023 级 1 班,"));
});

test("buildHighlightsCsv 只有表头时也能正常导出", () => {
    const csv = buildHighlightsCsv({ high: [], low: [] });
    const lines = csv.trim().split("\r\n");
    assert.equal(lines.length, 1);
    assert.equal(
        lines[0],
        "group,rating,type,question,answer,comment,note,username,name,class,time"
    );
});

test("percentChange 计算较上期变化，上期为 0 返回 null", () => {
    assert.equal(percentChange(12, 10), 20);
    assert.equal(percentChange(8, 10), -20);
    assert.equal(percentChange(10, 10), 0);
    assert.equal(percentChange(5, 0), null);
    assert.equal(percentChange(0, 0), null);
});

test("buildWeeklyReportMarkdown 输出核心指标、趋势、高分低分回复正文与预警", () => {
    const md = buildWeeklyReportMarkdown({
        range: { from: "2026-12-15", to: "2026-12-22" },
        class: "2023 级 1 班",
        generatedAt: "2026-12-22T08:00:00.000Z",
        summary: {
            total: 30,
            activeStudents: 6,
            rated: 10,
            avgRating: 4.2,
            low: 2,
            high: 7,
            pendingAlerts: 1,
            highAlerts: 0,
        },
        buckets: { ask: 20, read: 6, diag: 3, other: 1 },
        days: [{ date: "2026-12-15", responses: 5, students: 3 }],
        topStudents: [{ username: "lin", name: "林 同学", className: "2023 级 1 班", count: 12 }],
        highlights: {
            high: [
                {
                    id: "h1",
                    rating: 5,
                    type: "ask-question-v2",
                    question: "return 0 有什么用？",
                    answer: "return 0 表示程序正常结束。",
                    reason: "讲得清楚",
                    username: "lin",
                },
            ],
            low: [
                {
                    id: "l1",
                    rating: 1,
                    type: "help-fix-code-v2",
                    question: "为什么越界？",
                    answer: "检查数组下标。",
                    username: "chen",
                },
            ],
        },
        alerts: [
            {
                id: "a1",
                category: "心理",
                level: "high",
                username: "chen",
                question: "不想活了",
            },
        ],
        topics: {
            totalQuestions: 30,
            uniqueQuestions: 20,
            topics: [{ name: "指针", summary: "指针与地址", count: 8, pinned: true }],
        },
    });

    assert.ok(md.startsWith("# CodePilot 教学周报"));
    assert.ok(md.includes("2026-12-15 ~ 2026-12-22"));
    assert.ok(md.includes("| 回答总数 | 30 |"));
    assert.ok(md.includes("- 概念问答: 20"));
    assert.ok(md.includes("| 2026-12-15 | 5 | 3 |"));
    assert.ok(md.includes("1. lin (林 同学 · 2023 级 1 班) — 12 条回答"));
    assert.ok(md.includes("1. 指针：指针与地址（8）"));
    assert.ok(md.includes("学生评价: 讲得清楚"));
    assert.ok(md.includes("回复: return 0 表示程序正常结束。"));
    assert.ok(md.includes("[high] 心理 · chen: 不想活了"));

    const en = buildWeeklyReportMarkdown(
        {
            range: { from: "2026-12-15", to: "2026-12-22" },
            summary: {
                total: 1,
                activeStudents: 1,
                rated: 1,
                avgRating: 5,
                low: 0,
                high: 1,
                pendingAlerts: 0,
                highAlerts: 0,
            },
            buckets: { ask: 1, read: 0, diag: 0, other: 0 },
            days: [],
            topStudents: [],
        },
        "en"
    );
    assert.ok(en.startsWith("# CodePilot Weekly Teaching Report"));
    assert.ok(en.includes("| Total answers | 1 |"));
});
