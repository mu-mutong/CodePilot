import { ResponseModel } from "../models/response";
import { openai } from "../utils/codex";
import {
    buildFrequentTopicsMessages,
    collectFrequentQuestions,
    parseFrequentTopics,
    type DateRange,
    type KnowledgeTopic,
} from "../utils/frequent-topics";

export interface FrequentTopicsPayload {
    range: { from: string; to: string };
    totalQuestions: number;
    uniqueQuestions: number;
    topics: KnowledgeTopic[];
    generatedAt: string;
    cached: boolean;
}

type TopicResult = Omit<FrequentTopicsPayload, "cached">;

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 40;
const MAX_DOCUMENTS = 500;

const cache = new Map<string, { payload: TopicResult; expiresAt: number }>();
const inflight = new Map<string, Promise<TopicResult>>();

const readCache = (key: string): TopicResult | null => {
    const hit = cache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
        cache.delete(key);
        return null;
    }
    // 触达一次就移到末尾，淘汰时优先扔掉最久没用的
    cache.delete(key);
    cache.set(key, hit);
    return hit.payload;
};

const writeCache = (key: string, payload: TopicResult) => {
    cache.delete(key);
    cache.set(key, { payload, expiresAt: Date.now() + CACHE_TTL_MS });
    while (cache.size > MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
    }
};

const generateTopics = async (
    range: DateRange,
    lang: "zh" | "en",
    userIds: string[] | null
): Promise<TopicResult> => {
    /* userIds 为 null 表示全校；空数组表示该范围内没有可统计的学生 */
    const filter: any = {
        time: { $gte: range.fromDate, $lte: range.toDate },
    };
    if (userIds !== null) {
        filter.userId = { $in: userIds };
    }

    const docs = await ResponseModel.find(filter)
        .select("data.question followUps.question")
        .sort({ time: -1 })
        .limit(MAX_DOCUMENTS)
        .lean()
        .exec();

    const collected = collectFrequentQuestions(docs);
    const generatedAt = new Date().toISOString();
    const base = {
        range: { from: range.from, to: range.to },
        totalQuestions: collected.totalQuestions,
        uniqueQuestions: collected.uniqueQuestions,
        generatedAt,
    };

    // 区间内没有提问就不调用模型，直接返回空列表
    if (collected.totalQuestions === 0) {
        return { ...base, topics: [] };
    }

    const completion = await openai.chat.completions.create(
        {
            model: "deepseek-flash",
            messages: buildFrequentTopicsMessages(
                collected.questions,
                lang,
                collected.totalQuestions
            ) as any,
            temperature: 0.2,
            max_tokens: 700,
            response_format: { type: "json_object" },
        },
        { timeout: 25000 }
    );

    const raw = completion.choices?.[0]?.message?.content || "";
    const parsed = parseFrequentTopics(raw);
    if (parsed.length === 0) {
        throw new Error("model returned no usable topics");
    }

    const topics = parsed.map((topic) => ({
        ...topic,
        count: Math.min(collected.totalQuestions, Math.max(0, topic.count)),
    }));

    return { ...base, topics };
};

export const getFrequentTopics = async (params: {
    range: DateRange;
    lang: "zh" | "en";
    refresh?: boolean;
    /** null = 全校；否则只统计这些学生（班级范围） */
    userIds?: string[] | null;
    /** 缓存键里的范围标识（如班级名或 all / none） */
    scopeKey?: string;
}): Promise<FrequentTopicsPayload> => {
    const { range, lang, refresh } = params;
    const userIds = params.userIds === undefined ? null : params.userIds;
    const scopeKey = params.scopeKey || "all";
    const key = `${range.from}|${range.to}|${lang}|${scopeKey}`;

    if (!refresh) {
        const cached = readCache(key);
        if (cached) return { ...cached, cached: true };
        const running = inflight.get(key);
        if (running) {
            const payload = await running;
            return { ...payload, cached: true };
        }
    }

    const task = generateTopics(range, lang, userIds);
    inflight.set(key, task);
    try {
        const payload = await task;
        // 空区间不缓存，避免刚有数据进来还读到旧空结果；正常结果缓存 10 分钟
        if (payload.totalQuestions > 0) writeCache(key, payload);
        return { ...payload, cached: false };
    } finally {
        if (inflight.get(key) === task) inflight.delete(key);
    }
};
