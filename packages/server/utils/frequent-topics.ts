/* 看板「高频提问知识点」的纯数据工具：日期范围、清洗去重、提示词与结果解析。
   不依赖数据库、OpenAI SDK 或环境变量，便于单元测试。 */

export interface DateRange {
    from: string;
    to: string;
    fromDate: Date;
    toDate: Date;
}

export type DateRangeResult =
    | { ok: true; range: DateRange }
    | { ok: false; error: "INVALID_DATE" | "INVALID_RANGE" | "RANGE_TOO_LARGE" };

export interface QuestionEntry {
    question: string;
    count: number;
}

export interface KnowledgeTopic {
    name: string;
    summary: string;
    count: number;
}

export interface ChatMessage {
    role: "system" | "user";
    content: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;
const DEFAULT_TOPIC_DAYS = 7;
const DEFAULT_MAX_UNIQUE = 120;
const DEFAULT_MAX_TOPICS = 6;

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

export const formatLocalDate = (date: Date): string =>
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

interface DateParts {
    y: number;
    m: number;
    d: number;
}

const parseDateParts = (value: string): DateParts | null => {
    const match = DATE_RE.exec(value);
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const probe = new Date(y, m - 1, d);
    if (
        probe.getFullYear() !== y ||
        probe.getMonth() !== m - 1 ||
        probe.getDate() !== d
    ) {
        return null;
    }
    return { y, m, d };
};

/**
 * 把查询参数归一成闭区间的起止日期。
 * 缺省为「最近 7 天」（含今天与 6 天前）；单边缺省时另一端按今天补齐。
 * 日期字符串按服务器本地时区解释，起止分别覆盖当天 00:00:00 与 23:59:59.999。
 */
export const normalizeDateRange = (
    input: { from?: unknown; to?: unknown },
    now: Date = new Date()
): DateRangeResult => {
    const rawFrom = typeof input.from === "string" ? input.from.trim() : "";
    const rawTo = typeof input.to === "string" ? input.to.trim() : "";

    if (rawFrom && !parseDateParts(rawFrom)) {
        return { ok: false, error: "INVALID_DATE" };
    }
    if (rawTo && !parseDateParts(rawTo)) {
        return { ok: false, error: "INVALID_DATE" };
    }

    const today = formatLocalDate(now);
    const to = rawTo || today;
    let from = rawFrom;

    if (!from) {
        const toParts = parseDateParts(to) as DateParts;
        const base = new Date(toParts.y, toParts.m - 1, toParts.d);
        base.setDate(base.getDate() - (DEFAULT_TOPIC_DAYS - 1));
        from = formatLocalDate(base);
    }

    if (from > to) {
        return { ok: false, error: "INVALID_RANGE" };
    }

    const fromParts = parseDateParts(from) as DateParts;
    const toParts = parseDateParts(to) as DateParts;
    const spanDays =
        (Date.UTC(toParts.y, toParts.m - 1, toParts.d) -
            Date.UTC(fromParts.y, fromParts.m - 1, fromParts.d)) /
        DAY_MS;

    if (spanDays > MAX_RANGE_DAYS) {
        return { ok: false, error: "RANGE_TOO_LARGE" };
    }

    return {
        ok: true,
        range: {
            from,
            to,
            fromDate: new Date(
                fromParts.y,
                fromParts.m - 1,
                fromParts.d,
                0,
                0,
                0,
                0
            ),
            toDate: new Date(
                toParts.y,
                toParts.m - 1,
                toParts.d,
                23,
                59,
                59,
                999
            ),
        },
    };
};

/** 清洗单条提问：去控制字符、去代码块、压缩空白、截断过长文本 */
export const sanitizeQuestion = (
    value: unknown,
    maxLength: number = 120
): string => {
    if (typeof value !== "string") return "";
    let text = value
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (maxLength > 0 && text.length > maxLength) {
        text = text.slice(0, maxLength).trim();
    }
    return text;
};

const isMeaningfulQuestion = (text: string): boolean => {
    const alnum = text.match(/[\p{L}\p{N}]/gu);
    return (alnum ? alnum.length : 0) >= 2;
};

/** 从响应记录里提取主问题与卡内追问，清洗、去重并统计出现次数 */
export const collectFrequentQuestions = (
    docs: any[],
    options: { maxUnique?: number } = {}
): { totalQuestions: number; uniqueQuestions: number; questions: QuestionEntry[] } => {
    const maxUnique = Math.max(1, options.maxUnique ?? DEFAULT_MAX_UNIQUE);
    const counts = new Map<string, QuestionEntry>();
    let totalQuestions = 0;

    const add = (raw: unknown) => {
        const question = sanitizeQuestion(raw);
        if (!question || !isMeaningfulQuestion(question)) return;
        const key = question.toLowerCase();
        totalQuestions += 1;
        const hit = counts.get(key);
        if (hit) {
            hit.count += 1;
        } else {
            counts.set(key, { question, count: 1 });
        }
    };

    for (const doc of docs || []) {
        if (!doc) continue;
        add(doc?.data?.question);
        const followUps = Array.isArray(doc?.followUps) ? doc.followUps : [];
        for (const followUp of followUps) {
            add(followUp?.question);
        }
    }

    const unique = Array.from(counts.values()).sort(
        (a, b) => b.count - a.count
    );
    return {
        totalQuestions,
        uniqueQuestions: unique.length,
        questions: unique.slice(0, maxUnique),
    };
};

/** 生成调用模型清洗/提炼知识点用的对话消息 */
export const buildFrequentTopicsMessages = (
    questions: QuestionEntry[],
    lang: string,
    totalQuestions: number
): ChatMessage[] => {
    const english = lang === "en";
    const lines = questions
        .map((q) => `- (x${q.count}) ${q.question}`)
        .join("\n");

    if (english) {
        const system = [
            "You are a teaching-data analyst for an introductory C programming course. You receive a cleaned, deduplicated list of questions students asked a programming assistant, with occurrence counts.",
            "Group them into a few high-frequency knowledge points / common stumbling blocks for a teacher dashboard.",
            "Rules:",
            "1. Never list or quote the students' original questions; never reveal names, accounts or any personal information.",
            "2. Keep only C-programming learning points. Ignore off-topic, test-like or pure requests for complete source code; if fewer than 3 real points remain, return fewer.",
            "3. Merge synonymous questions. Name each knowledge point in 3-8 English words (e.g. 'Pointers and arrays', 'scanf format specifiers').",
            "4. Add one short sentence per point describing where students usually get stuck (<= 18 words).",
            "5. Sort by estimated number of related questions, highest first. The number of points should float with the data: usually around 3, at most 6; return fewer when data is thin instead of padding.",
            "6. Reply with JSON only, no Markdown fences or commentary: {\"topics\":[{\"name\":\"...\",\"summary\":\"...\",\"count\":3}]} where count estimates how many questions belong to that point.",
        ].join("\n");
        const user = `Total questions in this period: ${totalQuestions}. Deduplicated list (occurrences in parentheses):\n${lines}`;
        return [
            { role: "system", content: system },
            { role: "user", content: user },
        ];
    }

    const system = [
        "你是 C 语言课程的教学数据分析助手，会收到一段时间内学生向编程助教提出的问题（已清洗、去重并标注出现次数）。",
        "请把这些提问归类提炼成若干「高频知识点 / 常见卡点」，用于教师看板展示。",
        "规则：",
        "1. 不要罗列或复述学生原问题，不要输出任何学生姓名、账号或其他个人信息；",
        "2. 只保留 C 语言学习相关的知识卡点；忽略跑题、测试性质或单纯索要完整源码的请求；真实知识点不足时返回更少的条目；",
        "3. 合并同义或相近的问题，每个知识点用 4–14 个字概括（如「指针与数组传参」「scanf 格式符」）；",
        "4. 每个知识点配一句说明，指出学生通常卡在哪里或最容易犯的错误（不超过 30 字）；",
        "5. 按涉及提问数量从高到低排序；知识点数量随数据浮动，一般 3 个左右，最多 6 个，数据少就少给，不要凑数；",
        "6. 只输出 JSON，不要 Markdown 代码块或多余解释，格式：{\"topics\":[{\"name\":\"知识点\",\"summary\":\"常见卡点\",\"count\":3}]}，count 为估算的归入该知识点的提问条数。",
    ].join("\n");
    const user = `时间范围内的提问共 ${totalQuestions} 条，去重后的提问如下（括号内为出现次数）：\n${lines}`;
    return [
        { role: "system", content: system },
        { role: "user", content: user },
    ];
};

const tryParseJson = (text: string): any => {
    try {
        return JSON.parse(text);
    } catch (err) {
        return undefined;
    }
};

/** 解析模型返回的知识点 JSON，容错代码块/前后缀说明/数组形式，并去重截断 */
export const parseFrequentTopics = (
    raw: unknown,
    maxTopics: number = DEFAULT_MAX_TOPICS
): KnowledgeTopic[] => {
    if (typeof raw !== "string") return [];
    let text = raw.trim();
    if (!text) return [];
    text = text
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/```\s*$/i, "")
        .trim();

    let parsed: any = tryParseJson(text);
    if (parsed === undefined) {
        const start = text.indexOf("{");
        const end = text.lastIndexOf("}");
        if (start >= 0 && end > start) {
            parsed = tryParseJson(text.slice(start, end + 1));
        }
    }
    if (parsed === undefined) {
        const start = text.indexOf("[");
        const end = text.lastIndexOf("]");
        if (start >= 0 && end > start) {
            parsed = tryParseJson(text.slice(start, end + 1));
        }
    }
    if (parsed === undefined || parsed === null) return [];

    const rawList = Array.isArray(parsed)
        ? parsed
        : parsed.topics ?? parsed.knowledgePoints ?? parsed.points;
    if (!Array.isArray(rawList)) return [];

    const out: KnowledgeTopic[] = [];
    const seen = new Set<string>();
    const limit = Math.max(1, maxTopics);

    for (const item of rawList) {
        let name = "";
        let summary = "";
        let count = 0;

        if (typeof item === "string") {
            name = item;
        } else if (item && typeof item === "object") {
            name =
                typeof item.name === "string"
                    ? item.name
                    : typeof item.topic === "string"
                    ? item.topic
                    : typeof item.title === "string"
                    ? item.title
                    : "";
            summary =
                typeof item.summary === "string"
                    ? item.summary
                    : typeof item.description === "string"
                    ? item.description
                    : typeof item.hint === "string"
                    ? item.hint
                    : "";
            const numeric = Number(
                item.count ?? item.frequency ?? item.freq ?? 0
            );
            count =
                Number.isFinite(numeric) && numeric > 0
                    ? Math.round(numeric)
                    : 0;
        }

        name = name.replace(/\s+/g, " ").trim().slice(0, 60);
        summary = summary.replace(/\s+/g, " ").trim().slice(0, 140);
        if (!name) continue;

        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ name, summary, count });
        if (out.length >= limit) break;
    }

    return out;
};
