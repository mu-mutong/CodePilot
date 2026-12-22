/* 管理员看板的纯数据整理（无浏览器依赖，便于单元测试） */

export type EntryBucket = "ask" | "read" | "diag" | "other";

export interface TypeCount {
    _id: string;
    count: number;
}

export interface UsageRow {
    username: string;
    firstName?: string;
    lastName?: string;
    className?: string;
    count: number;
    responses?: Record<string, number>;
}

/** 看板「高分 / 低分回答」条目 */
export interface HighlightItem {
    id: string;
    time?: string;
    type?: string;
    rating: number;
    reason?: string;
    question?: string;
    username?: string;
    firstName?: string;
    lastName?: string;
    className?: string;
}

export interface HighlightCounts {
    high: number;
    low: number;
    rated: number;
}

export interface AlertRow {
    id: string;
    time?: string;
    userName?: string;
    username?: string;
    entry?: string;
    question?: string;
    category?: string;
    level?: string;
    reason?: string;
    handled?: boolean;
}

/** 把后端的回答类型归到三个入口（错误诊断也在这里一起统计） */
export interface KnowledgeTopic {
    name: string;
    summary?: string;
    count: number;
}

export type TopicPreset = "week" | "month" | "custom";

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** 转成 <input type="date"> 需要的本地日期字符串（不能用 toISOString，避免时区偏移） */
export const formatDateInput = (date: Date): string =>
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/** 快捷时间范围：每周 = 最近 7 天，每月 = 最近 30 天（均含今天） */
export const topicPresetRange = (
    preset: "week" | "month",
    now: Date = new Date()
): { from: string; to: string } => {
    const days = preset === "month" ? 30 : 7;
    const start = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - (days - 1)
    );
    return { from: formatDateInput(start), to: formatDateInput(now) };
};

/** 看板默认时间跨度：每周（最近 7 天） */
export const defaultTopicRange = (
    now: Date = new Date()
): { from: string; to: string } => topicPresetRange("week", now);

/** 判断某个起止日期是否正好等于快捷预设，用于高亮对应按钮 */
export const detectTopicPreset = (
    range: { from: string; to: string },
    now: Date = new Date()
): TopicPreset => {
    const week = topicPresetRange("week", now);
    if (range.from === week.from && range.to === week.to) return "week";
    const month = topicPresetRange("month", now);
    if (range.from === month.from && range.to === month.to) return "month";
    return "custom";
};

export const isValidTopicRange = (range: {
    from: string;
    to: string;
}): boolean => {
    const re = /^\d{4}-\d{2}-\d{2}$/;
    if (!re.test(range.from) || !re.test(range.to)) return false;
    return range.from <= range.to;
};

/** 知识点条形宽度：非零至少给一点宽度，便于一眼看出占比 */
export const topicBarWidth = (count: number, max: number): string => {
    const value = Number(count) || 0;
    const top = Number(max) || 0;
    if (value <= 0 || top <= 0) return "0%";
    return `${Math.max(6, Math.min(100, Math.round((value / top) * 100)))}%`;
};

export const bucketOfType = (type: string): EntryBucket => {
    const base = String(type || "").replace(/-v\d+$/, "");
    if (
        base === "ask-question" ||
        base === "ask-question-from-code" ||
        base === "question-from-code" ||
        base === "question-answer" ||
        base === "break-down-steps" ||
        base === "keyword-example"
    ) {
        return "ask";
    }
    if (base === "explain-code" || base === "explain-code-hover") {
        return "read";
    }
    if (base === "help-fix-code" || base === "fix-code") {
        return "diag";
    }
    return "other";
};

export const summarizeTypes = (histogram: TypeCount[]) => {
    const buckets: Record<EntryBucket, number> = {
        ask: 0,
        read: 0,
        diag: 0,
        other: 0,
    };
    const rows = (histogram || [])
        .filter((row) => row && typeof row._id === "string")
        .map((row) => {
            const bucket = bucketOfType(row._id);
            const count = Number(row.count) || 0;
            buckets[bucket] += count;
            return { type: row._id, count, bucket };
        })
        .sort((a, b) => b.count - a.count);

    const total = buckets.ask + buckets.read + buckets.diag + buckets.other;

    return { buckets, rows, total };
};

const csvCell = (value: unknown) => {
    const text =
        value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = (rows: unknown[][]): string =>
    "\uFEFF" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n";

export const buildDashboardCsv = (data: {
    totalCount: number;
    ratedCount: number;
    students: UsageRow[];
    typeHistogram: TypeCount[];
    alerts: AlertRow[];
    pendingAlerts: number;
    highAlerts: number;
}): string => {
    const rows: unknown[][] = [
        ["section", "key", "name", "value", "extra"],
        ["summary", "totalResponses", "", data.totalCount, ""],
        [
            "summary",
            "activeStudents",
            "",
            data.students.filter((s) => (Number(s.count) || 0) > 0).length,
            "",
        ],
        ["summary", "ratedResponses", "", data.ratedCount, ""],
        ["summary", "pendingAlerts", "", data.pendingAlerts, ""],
        ["summary", "highAlerts", "", data.highAlerts, ""],
    ];

    const summary = summarizeTypes(data.typeHistogram);
    ["ask", "read", "diag", "other"].forEach((bucket) => {
        rows.push([
            "type",
            bucket,
            "",
            summary.buckets[bucket as EntryBucket],
            "",
        ]);
    });
    summary.rows.forEach((row) => {
        rows.push(["typeDetail", row.type, "", row.count, row.bucket]);
    });

    (data.students || []).forEach((student) => {
        const name = `${student.firstName || ""} ${student.lastName || ""}`.trim();
        const types = Object.entries(student.responses || {})
            .map(([type, count]) => `${type}:${count}`)
            .join("; ");
        rows.push([
            "student",
            student.username || "",
            name,
            Number(student.count) || 0,
            [student.className ? `class:${student.className}` : "", types]
                .filter(Boolean)
                .join(" | "),
        ]);
    });

    (data.alerts || []).forEach((alert) => {
        rows.push([
            "alert",
            alert.category || "",
            alert.username || alert.userName || "",
            alert.level || "",
            [
                alert.time || "",
                alert.entry || "",
                alert.question || "",
                alert.reason || "",
                alert.handled ? "handled" : "pending",
            ].join(" | "),
        ]);
    });

    return toCsv(rows);
};

/** 高分 / 低分回答导出：按分组列出评分、类型、问题、评价、学生与班级 */
export const buildHighlightsCsv = (data: {
    high: HighlightItem[];
    low: HighlightItem[];
    counts?: HighlightCounts;
    from?: string;
    to?: string;
    className?: string;
}): string => {
    const rows: unknown[][] = [
        [
            "group",
            "rating",
            "type",
            "question",
            "comment",
            "username",
            "name",
            "class",
            "time",
        ],
    ];

    const push = (group: string, item: HighlightItem) => {
        const name = `${item.firstName || ""} ${item.lastName || ""}`.trim();
        rows.push([
            group,
            Number(item.rating) || 0,
            item.type || "",
            item.question || "",
            item.reason || "",
            item.username || "",
            name,
            item.className || "",
            item.time || "",
        ]);
    };

    (data.high || []).forEach((item) => push("high", item));
    (data.low || []).forEach((item) => push("low", item));

    return toCsv(rows);
};
