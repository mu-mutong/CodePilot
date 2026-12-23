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
    /** 学生看到的回复正文（评分对象是回复，导出时需一并带出） */
    answer?: string;
    username?: string;
    firstName?: string;
    lastName?: string;
    className?: string;
    /** 教师批注（可选） */
    note?: string;
}

export interface TrendPoint {
    date: string;
    responses: number;
    students: number;
}

export interface StudentRow {
    id: string;
    username: string;
    firstName?: string;
    lastName?: string;
    className?: string;
    total: number;
    lastActiveAt?: string | null;
    ratedCount?: number;
    lowCount?: number;
    alertsPending?: number;
}

/** 可编辑的高频知识点（带 id 与置顶标记） */
export interface EditableTopic extends KnowledgeTopic {
    id?: string;
    pinned?: boolean;
}

/** 较上期变化百分比；上期为 0 时返回 null（无法计算比例） */
export const percentChange = (
    current: number,
    previous: number
): number | null => {
    const cur = Number(current) || 0;
    const prev = Number(previous) || 0;
    if (prev <= 0) return null;
    return Math.round(((cur - prev) / prev) * 100);
};

const formatChange = (value: number | null): string => {
    if (value === null) return "—";
    if (value > 0) return `+${value}%`;
    if (value < 0) return `${value}%`;
    return "0%";
};

export interface WeeklyReportData {
    range: { from: string; to: string };
    class?: string;
    generatedAt?: string;
    summary: {
        total: number;
        activeStudents: number;
        rated: number;
        avgRating: number;
        low: number;
        high: number;
        pendingAlerts: number;
        highAlerts: number;
    };
    buckets: Record<EntryBucket, number>;
    days: TrendPoint[];
    topStudents: Array<{
        username: string;
        name?: string;
        className?: string;
        count: number;
    }>;
    highlights?: {
        high: HighlightItem[];
        low: HighlightItem[];
    };
    alerts?: AlertRow[];
    topics?: {
        generatedAt?: string;
        totalQuestions?: number;
        uniqueQuestions?: number;
        topics: EditableTopic[];
    } | null;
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

/** 高分 / 低分回答导出：按分组列出评分、类型、原始问题、回复正文、评价、学生与班级 */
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
            "answer",
            "comment",
            "note",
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
            item.answer || "",
            item.reason || "",
            item.note || "",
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

/** 把看板周报数据转成可下载的 Markdown 文本（中英文按 lang 分别输出） */
export const buildWeeklyReportMarkdown = (
    report: WeeklyReportData,
    lang: "zh" | "en" = "zh"
): string => {
    const zh = lang !== "en";
    const lines: string[] = [];
    const title = zh ? "CodePilot 教学周报" : "CodePilot Weekly Teaching Report";
    lines.push(`# ${title}`);
    lines.push("");
    lines.push(
        `${zh ? "统计范围" : "Range"}: ${report.range.from} ~ ${report.range.to}${
            report.class ? ` · ${zh ? "班级" : "Class"}: ${report.class}` : ""
        }`
    );
    if (report.generatedAt) {
        lines.push(
            `${zh ? "生成时间" : "Generated at"}: ${new Date(
                report.generatedAt
            ).toLocaleString()}`
        );
    }
    lines.push("");

    lines.push(`## ${zh ? "核心指标" : "Key metrics"}`);
    lines.push("");
    lines.push(`| ${zh ? "指标" : "Metric"} | ${zh ? "数值" : "Value"} |`);
    lines.push("| --- | --- |");
    const s = report.summary;
    const rows: Array<[string, string | number]> = zh
        ? [
              ["回答总数", s.total],
              ["活跃学生数", s.activeStudents],
              ["已评分回答", s.rated],
              ["平均评分", s.avgRating],
              ["高分回答（4-5 星）", s.high],
              ["低分回答（1-2 星）", s.low],
              ["待处理预警", s.pendingAlerts],
              ["高优先级预警", s.highAlerts],
          ]
        : [
              ["Total answers", s.total],
              ["Active students", s.activeStudents],
              ["Rated answers", s.rated],
              ["Average rating", s.avgRating],
              ["High-rated (4-5★)", s.high],
              ["Low-rated (1-2★)", s.low],
              ["Pending alerts", s.pendingAlerts],
              ["High-priority alerts", s.highAlerts],
          ];
    rows.forEach(([k, v]) => lines.push(`| ${k} | ${v} |`));
    lines.push("");

    lines.push(`## ${zh ? "回答类型分布" : "Answer types"}`);
    lines.push("");
    const bucketLabel: Record<EntryBucket, string> = zh
        ? { ask: "概念问答", read: "代码理解", diag: "错误诊断", other: "其他类型" }
        : { ask: "Concept Q&A", read: "Code Reading", diag: "Error Diagnosis", other: "Other" };
    (["ask", "read", "diag", "other"] as EntryBucket[]).forEach((key) => {
        lines.push(`- ${bucketLabel[key]}: ${Number(report.buckets?.[key]) || 0}`);
    });
    lines.push("");

    if (report.days && report.days.length > 0) {
        lines.push(`## ${zh ? "每日趋势" : "Daily trend"}`);
        lines.push("");
        lines.push(
            `| ${zh ? "日期" : "Date"} | ${zh ? "回答数" : "Answers"} | ${
                zh ? "活跃学生" : "Students"
            } |`
        );
        lines.push("| --- | --- | --- |");
        report.days.forEach((d) => {
            lines.push(`| ${d.date} | ${d.responses} | ${d.students} |`);
        });
        lines.push("");
    }

    if (report.topStudents && report.topStudents.length > 0) {
        lines.push(`## ${zh ? "活跃学生 Top 5" : "Top 5 active students"}`);
        lines.push("");
        report.topStudents.forEach((st, i) => {
            const extra = [st.name, st.className].filter(Boolean).join(" · ");
            lines.push(
                `${i + 1}. ${st.username}${extra ? ` (${extra})` : ""} — ${
                    st.count
                } ${zh ? "条回答" : "answers"}`
            );
        });
        lines.push("");
    }

    if (report.topics && report.topics.topics.length > 0) {
        lines.push(`## ${zh ? "高频知识点" : "Frequent topics"}`);
        lines.push("");
        report.topics.topics.forEach((t, i) => {
            lines.push(
                `${i + 1}. ${t.name}${t.summary ? `：${t.summary}` : ""}（${
                    Number(t.count) || 0
                }）`
            );
        });
        lines.push("");
    }

    if (report.highlights) {
        const block = (
            label: string,
            items: HighlightItem[]
        ) => {
            if (!items || items.length === 0) return;
            lines.push(`### ${label}`);
            lines.push("");
            items.forEach((item) => {
                const who = `${item.username || ""}${
                    item.className ? ` · ${item.className}` : ""
                }`;
                lines.push(
                    `- ${item.rating}★ ${item.type || ""} · ${who}${
                        item.question ? ` — ${zh ? "问题" : "Q"}: ${item.question}` : ""
                    }`
                );
                if (item.answer) lines.push(`  - ${zh ? "回复" : "Answer"}: ${item.answer.replace(/\s+/g, " ").slice(0, 200)}`);
                if (item.reason) lines.push(`  - ${zh ? "学生评价" : "Feedback"}: ${item.reason}`);
            });
            lines.push("");
        };
        lines.push(`## ${zh ? "回答质量亮点" : "Response quality highlights"}`);
        lines.push("");
        block(zh ? "高分回答" : "High-rated", report.highlights.high);
        block(zh ? "低分回答" : "Low-rated", report.highlights.low);
    }

    if (report.alerts && report.alerts.length > 0) {
        lines.push(`## ${zh ? "待处理预警" : "Pending alerts"}`);
        lines.push("");
        report.alerts.forEach((a) => {
            lines.push(
                `- [${a.level || ""}] ${a.category || ""} · ${
                    a.username || a.userName || ""
                }: ${a.question || ""}${a.reason ? ` (${a.reason})` : ""}`
            );
        });
        lines.push("");
    }

    return lines.join("\n");
};
