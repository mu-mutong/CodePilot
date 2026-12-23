/* 看板统计与导出用的纯函数（趋势、类型分桶、回复正文提取），便于单元测试 */

export type EntryBucket = "ask" | "read" | "diag" | "other";

export interface TrendPoint {
    date: string;
    responses: number;
    students: number;
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** 本地日期键 YYYY-MM-DD（与 normalizeDateRange 的本地时区口径一致） */
export const dateKey = (value: Date | string): string => {
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/** 把 YYYY-MM-DD 平移 delta 天，返回同格式日期键 */
export const shiftDateKey = (key: string, deltaDays: number): string => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    if (!m) return key;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    d.setDate(d.getDate() + deltaDays);
    return dateKey(d);
};

/** 列出闭区间 [from, to] 内每一天的日期键（最多 366 天） */
export const eachDay = (from: string, to: string): string[] => {
    const out: string[] = [];
    if (!from || !to || from > to) return out;
    let cur = from;
    let guard = 0;
    while (cur <= to && guard < 366) {
        out.push(cur);
        cur = shiftDateKey(cur, 1);
        guard += 1;
    }
    return out;
};

/** 按天汇总回答数与活跃学生数（同一天内同一学生只算一次） */
export const buildTrendSeries = (
    records: Array<{ time: Date | string; userId?: string }>,
    from: string,
    to: string
): TrendPoint[] => {
    const counts = new Map<string, number>();
    const users = new Map<string, Set<string>>();
    eachDay(from, to).forEach((d) => {
        counts.set(d, 0);
        users.set(d, new Set());
    });

    (records || []).forEach((r) => {
        const key = dateKey(r.time);
        if (!counts.has(key)) return;
        counts.set(key, (counts.get(key) || 0) + 1);
        if (r.userId) users.get(key)!.add(String(r.userId));
    });

    return eachDay(from, to).map((d) => ({
        date: d,
        responses: counts.get(d) || 0,
        students: users.get(d)!.size,
    }));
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

const pushText = (parts: string[], value: unknown) => {
    if (typeof value === "string" && value.trim()) parts.push(value.trim());
};

/**
 * 从回答记录的 data 里提取学生看到的回复正文：
 * 概念问答取 answer，代码理解/错误诊断取 explanation，并带分段、示例与说明；
 * 兼容早期直接存在 data.answer / data.explanation 的旧结构。
 */
export const extractReplyText = (data: any, maxLength: number = 8000): string => {
    const parts: string[] = [];
    const response = data && typeof data === "object" ? data.response : null;
    if (response && typeof response === "object") {
        pushText(parts, response.answer);
        pushText(parts, response.explanation);
        pushText(parts, response.aside);
        const sections = response.sections;
        if (Array.isArray(sections)) {
            sections.forEach((section: any) => {
                if (typeof section === "string") {
                    pushText(parts, section);
                } else if (section && typeof section === "object") {
                    pushText(parts, section.title);
                    pushText(parts, section.content);
                    pushText(parts, section.text);
                    pushText(parts, section.body);
                }
            });
        }
        if (Array.isArray(response.lines)) {
            response.lines.forEach((line: any) => {
                if (!line || typeof line !== "object") return;
                pushText(parts, line.code);
                pushText(parts, line.explanation);
            });
        }
        pushText(parts, response.example);
    }
    if (parts.length === 0) {
        pushText(parts, data?.answer);
        pushText(parts, data?.explanation);
    }
    return Array.from(new Set(parts)).join("\n\n").slice(0, maxLength);
};
