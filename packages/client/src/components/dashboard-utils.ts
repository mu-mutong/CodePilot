/* 管理员看板的纯数据整理（无浏览器依赖，便于单元测试） */

export type EntryBucket = "ask" | "read" | "diag" | "other";

export interface TypeCount {
    _id: string;
    count: number;
}

export interface RatingAverage {
    _id: string;
    average: number | null;
}

export interface UsageRow {
    username: string;
    firstName?: string;
    lastName?: string;
    count: number;
    responses?: Record<string, number>;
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
    ratingAverage: RatingAverage[];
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

    (data.ratingAverage || []).forEach((row) => {
        rows.push([
            "rating",
            row._id,
            "",
            row.average === null || row.average === undefined
                ? ""
                : Number(row.average).toFixed(2),
            "",
        ]);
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
            types,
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
