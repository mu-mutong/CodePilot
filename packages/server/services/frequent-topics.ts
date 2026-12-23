import { v4 as uuid } from "uuid";

import { ResponseModel } from "../models/response";
import { ITopicDigest, ITopicItem, TopicDigestModel } from "../models/topic-digest";
import { createModelClient, MODEL_NAME, openai } from "../utils/codex";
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
    topics: ITopicItem[];
    generatedAt: string;
    cached: boolean;
    edited?: boolean;
}

type TopicResult = Omit<FrequentTopicsPayload, "cached">;

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_DOCUMENTS = 500;

/* 同一进程内合并并发生成请求，避免同时重复调用模型 */
const inflight = new Map<string, Promise<{ payload: TopicResult; existing: any }>>();

const toPayload = (digest: any): TopicResult => ({
    range: { from: digest.from, to: digest.to },
    totalQuestions: Number(digest.totalQuestions) || 0,
    uniqueQuestions: Number(digest.uniqueQuestions) || 0,
    topics: (digest.topics || []).map((t: any) => ({
        id: t.id,
        name: t.name,
        summary: t.summary || "",
        count: Number(t.count) || 0,
        pinned: !!t.pinned,
    })),
    generatedAt:
        digest.generatedAt instanceof Date
            ? digest.generatedAt.toISOString()
            : new Date(digest.generatedAt).toISOString(),
    edited: !!digest.editedAt,
});

const generateTopics = async (
    range: DateRange,
    lang: "zh" | "en",
    userIds: string[] | null,
    apiKey?: string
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

    const client = apiKey ? createModelClient(apiKey, 25000) : openai;
    const completion = await client.chat.completions.create(
        {
            model: MODEL_NAME,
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

    const topics: ITopicItem[] = parsed.map((topic) => ({
        id: uuid(),
        name: topic.name,
        summary: topic.summary || "",
        count: Math.min(collected.totalQuestions, Math.max(0, topic.count)),
        pinned: false,
    }));

    return { ...base, topics };
};

/**
 * 读取（或重新生成）某范围的高频知识点。
 * 结果持久化在 TopicDigest 集合里：10 分钟内命中缓存，refresh=1 强制重算；
 * 重算时保留之前的置顶项；管理员/教师传入个人 API Key 时用个人 Key 调用模型。
 */
export const getFrequentTopics = async (params: {
    range: DateRange;
    lang: "zh" | "en";
    refresh?: boolean;
    /** null = 全校；否则只统计这些学生（班级范围） */
    userIds?: string[] | null;
    /** 缓存键里的范围标识（如班级名或 all / none） */
    scopeKey?: string;
    /** 请求里指定的单个班级（用于编辑权限与展示），空串表示全部班级 */
    classTag?: string;
    /** 个人 API Key（可选） */
    apiKey?: string;
}): Promise<FrequentTopicsPayload> => {
    const { range, lang, refresh } = params;
    const userIds = params.userIds === undefined ? null : params.userIds;
    const scopeKey = params.scopeKey || "all";
    const classTag = params.classTag || "";
    const key = `${range.from}|${range.to}|${lang}|${scopeKey}`;

    const existing = await TopicDigestModel.findOne({ key }).lean().exec();
    if (
        !refresh &&
        existing &&
        Date.now() - new Date(existing.generatedAt).getTime() < CACHE_TTL_MS
    ) {
        return { ...toPayload(existing), cached: true };
    }

    const running = inflight.get(key);
    if (!refresh && running) {
        const { payload } = await running;
        return { ...payload, cached: true };
    }

    const task = (async () => {
        const fresh = await generateTopics(range, lang, userIds, params.apiKey);
        const previousPinned: ITopicItem[] = (existing?.topics || [])
            .filter((t: any) => t.pinned)
            .map((t: any) => ({
                id: t.id || uuid(),
                name: t.name,
                summary: t.summary || "",
                count: Number(t.count) || 0,
                pinned: true,
            }));

        let topics: ITopicItem[] = fresh.topics;
        if (fresh.totalQuestions > 0) {
            const freshNames = new Set(topics.map((t) => t.name));
            topics = [
                ...previousPinned.filter((p) => !freshNames.has(p.name)),
                ...topics,
            ];
        } else if (previousPinned.length > 0) {
            // 区间暂时没有提问时保留教师置顶的知识点
            topics = previousPinned;
        }

        const doc = await TopicDigestModel.findOneAndUpdate(
            { key },
            {
                $set: {
                    key,
                    scopeKey,
                    classTag,
                    from: range.from,
                    to: range.to,
                    lang,
                    topics,
                    totalQuestions: fresh.totalQuestions,
                    uniqueQuestions: fresh.uniqueQuestions,
                    generatedAt: new Date(),
                    editedAt: null,
                    editedBy: "",
                },
            },
            { upsert: true, new: true }
        )
            .lean()
            .exec();

        return { payload: toPayload(doc), existing };
    })();

    inflight.set(key, task);
    try {
        const { payload } = await task;
        return { ...payload, cached: false };
    } finally {
        if (inflight.get(key) === task) inflight.delete(key);
    }
};

export type TopicAction =
    | { action: "update"; id: string; name?: string; summary?: string; count?: number }
    | { action: "pin"; id: string; pinned: boolean }
    | { action: "delete"; id: string }
    | { action: "merge"; ids: string[]; name?: string; summary?: string }
    | { action: "add"; name: string; summary?: string; count?: number; pinned?: boolean };

const clampText = (value: unknown, max: number) =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * 对某个区间（digest）执行知识点编辑动作，返回更新后的完整列表。
 * 找不到 digest 时返回 null（调用方回 409）。
 */
export const updateFrequentTopics = async (params: {
    range: DateRange;
    lang: "zh" | "en";
    scopeKey: string;
    classTag?: string;
    editedBy: string;
    action: TopicAction;
}): Promise<FrequentTopicsPayload | null> => {
    const key = `${params.range.from}|${params.range.to}|${params.lang}|${params.scopeKey}`;
    const doc: ITopicDigest | null = await TopicDigestModel.findOne({ key }).exec();
    if (!doc) return null;

    const action = params.action;
    let topics: ITopicItem[] = (doc.topics || []).map((t: any) => ({
        id: t.id,
        name: t.name,
        summary: t.summary || "",
        count: Number(t.count) || 0,
        pinned: !!t.pinned,
    }));

    if (action.action === "update") {
        const item = topics.find((t) => t.id === action.id);
        if (item) {
            if (action.name !== undefined) {
                const name = clampText(action.name, 60);
                if (name) item.name = name;
            }
            if (action.summary !== undefined) item.summary = clampText(action.summary, 300);
            if (action.count !== undefined) {
                const count = Number(action.count);
                if (Number.isFinite(count)) {
                    item.count = Math.max(0, Math.min(1000000, Math.round(count)));
                }
            }
        }
    } else if (action.action === "pin") {
        const item = topics.find((t) => t.id === action.id);
        if (item) item.pinned = !!action.pinned;
    } else if (action.action === "delete") {
        topics = topics.filter((t) => t.id !== action.id);
    } else if (action.action === "merge") {
        const ids = Array.isArray(action.ids)
            ? action.ids.filter((id) => typeof id === "string")
            : [];
        const picked = topics.filter((t) => ids.includes(t.id));
        if (picked.length >= 2) {
            const firstIndex = topics.findIndex((t) => t.id === picked[0].id);
            const mergedName =
                clampText(action.name, 60) ||
                clampText(picked.map((t) => t.name).join(" / "), 60);
            const mergedSummary =
                clampText(action.summary, 300) ||
                clampText(
                    Array.from(new Set(picked.map((t) => t.summary).filter(Boolean))).join("；"),
                    300
                );
            const merged: ITopicItem = {
                id: uuid(),
                name: mergedName || picked[0].name,
                summary: mergedSummary,
                count: picked.reduce((sum, t) => sum + (Number(t.count) || 0), 0),
                pinned: picked.some((t) => t.pinned),
            };
            const removeIds = new Set(picked.map((t) => t.id));
            const next = topics.filter((t) => !removeIds.has(t.id));
            next.splice(Math.max(0, Math.min(firstIndex, next.length)), 0, merged);
            topics = next;
        }
    } else if (action.action === "add") {
        const name = clampText(action.name, 60);
        if (name) {
            const count = Number(action.count);
            topics.push({
                id: uuid(),
                name,
                summary: clampText(action.summary, 300),
                count:
                    Number.isFinite(count) && count > 0
                        ? Math.min(1000000, Math.round(count))
                        : 0,
                pinned: action.pinned !== false,
            });
        }
    }

    doc.topics = topics;
    doc.editedAt = new Date();
    doc.editedBy = params.editedBy || "";
    if (params.classTag !== undefined) doc.classTag = params.classTag || doc.classTag || "";
    await doc.save();

    return { ...toPayload(doc), cached: false };
};
