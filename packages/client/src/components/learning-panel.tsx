import React, { useCallback, useEffect, useState } from "react";

import { apiGetBookmarks, apiGetMyStats } from "../api/api";
import { checkQuestionHint } from "./question-hint";

type Lang = "zh" | "en";

const TEXT = {
    zh: {
        profileTitle: "我的学习档案",
        profileHint: "你的累计提问、评分与最近 7 天活跃情况",
        total: "累计回答",
        activeDays: "活跃天数",
        rated: "已评分",
        avgRating: "平均评分",
        low: "低分回答",
        byType: "常问类型",
        reply: "回复",
        bookmarksTitle: "我的收藏",
        bookmarksHint: "点击回答下方的「收藏」即可加入，最多展示 50 条",
        bookmarksEmpty: "还没有收藏的回答",
        refresh: "刷新",
        loadFailed: "加载失败",
        recent7: "最近 7 天",
        typeAsk: "概念问答",
        typeRead: "代码理解",
        typeDiag: "错误诊断",
        typeOther: "其他",
        hintShort: "问题有点短，可以补充代码或具体现象，回答会更准确。",
        hintOfftopic: "这个问题似乎和编程学习无关，建议换成与代码或课程相关的问题。",
        hintSensitive: "如果你正经历困难或情绪低落，建议及时告诉老师、家人或信任的人，也可以联系学校心理老师；这里更擅长帮你解答编程问题。",
    },
    en: {
        profileTitle: "My learning profile",
        profileHint: "Your total questions, ratings and activity in the last 7 days",
        total: "Answers",
        activeDays: "Active days",
        rated: "Rated",
        avgRating: "Avg rating",
        low: "Low-rated",
        byType: "Types",
        reply: "Reply",
        bookmarksTitle: "My bookmarks",
        bookmarksHint: "Tap “Bookmark” under an answer to save it here (up to 50)",
        bookmarksEmpty: "No bookmarked answers yet",
        refresh: "Refresh",
        loadFailed: "Failed to load",
        recent7: "Last 7 days",
        typeAsk: "Concept Q&A",
        typeRead: "Code Reading",
        typeDiag: "Error Diagnosis",
        typeOther: "Other",
        hintShort: "Your question is quite short — add code or details for a better answer.",
        hintOfftopic: "This seems unrelated to programming study. Try asking about code or the course.",
        hintSensitive: "If you are going through a hard time, please reach out to a teacher, family member or school counsellor — I am best at helping with programming questions.",
    },
} as const;

const bucketOf = (type: string): "ask" | "read" | "diag" | "other" => {
    const base = String(type || "").replace(/-v\d+$/, "");
    if (
        base === "ask-question" ||
        base === "ask-question-from-code" ||
        base === "question-from-code" ||
        base === "question-answer" ||
        base === "break-down-steps" ||
        base === "keyword-example"
    )
        return "ask";
    if (base === "explain-code" || base === "explain-code-hover") return "read";
    if (base === "help-fix-code" || base === "fix-code") return "diag";
    return "other";
};

const previewOf = (response: any): string => {
    if (!response || typeof response !== "object") return "";
    if (typeof response.answer === "string" && response.answer.trim())
        return response.answer.trim();
    if (typeof response.explanation === "string" && response.explanation.trim())
        return response.explanation.trim();
    return "";
};

/** 输入框下方的提问质量提示（纯前端规则，不阻止提交） */
export const QuestionHint = ({
    value,
    lang,
}: {
    value: string;
    lang: Lang;
}) => {
    const text = TEXT[lang] || TEXT.zh;
    const result = checkQuestionHint(value);
    if (!result.key || !result.level) return null;
    const message =
        result.key === "sensitive"
            ? text.hintSensitive
            : result.key === "offtopic"
            ? text.hintOfftopic
            : text.hintShort;
    return (
        <div
            className={`question-hint is-${result.level}`}
            role={result.level === "alert" ? "alert" : "status"}
        >
            {message}
        </div>
    );
};

/** 左侧栏：学生个人学习档案 + 收藏列表 */
export const LearningPanel = ({
    token,
    lang,
    refreshKey,
}: {
    token?: string | null;
    lang: Lang;
    refreshKey?: number;
}) => {
    const text = TEXT[lang] || TEXT.zh;
    const [stats, setStats] = useState<any | null>(null);
    const [bookmarks, setBookmarks] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [tick, setTick] = useState(0);

    const load = useCallback(async () => {
        if (!token) return;
        setLoading(true);
        setError("");
        try {
            const [sRes, bRes] = await Promise.all([
                apiGetMyStats(token),
                apiGetBookmarks(token),
            ]);
            const sData = await sRes.json().catch(() => ({}));
            const bData = await bRes.json().catch(() => ({}));
            if (sData?.success) setStats(sData.stats || null);
            if (bData?.success)
                setBookmarks(
                    Array.isArray(bData.bookmarks) ? bData.bookmarks : []
                );
            if (!sData?.success && !bData?.success) throw new Error("failed");
        } catch (err) {
            setError(text.loadFailed);
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, lang]);

    useEffect(() => {
        load();
    }, [load, refreshKey, tick]);

    const typeLabel = (key: string) => {
        const bucket = bucketOf(key);
        if (bucket === "ask") return text.typeAsk;
        if (bucket === "read") return text.typeRead;
        if (bucket === "diag") return text.typeDiag;
        return text.typeOther;
    };

    const byTypeEntries: Array<[string, number]> = stats?.byType
        ? Object.entries(stats.byType as Record<string, number>).sort(
              (a, b) => Number(b[1]) - Number(a[1])
          )
        : [];

    return (
        <>
            <div
                className="surface-card"
                style={{
                    padding: 20,
                    background: "linear-gradient(135deg, #FFFDF5, #fff)",
                }}
            >
                <div className="learning-head">
                    <h4
                        style={{
                            fontSize: 14,
                            margin: 0,
                            color: "var(--accent-primary)",
                        }}
                    >
                        {text.profileTitle}
                    </h4>
                    <button
                        type="button"
                        className="btn-chip"
                        onClick={() => setTick((v) => v + 1)}
                        disabled={loading}
                    >
                        {text.refresh}
                    </button>
                </div>
                <p className="learning-hint">{text.profileHint}</p>
                {error && <div className="learning-error">{error}</div>}
                {stats && (
                    <>
                        <div className="learning-stats">
                            <div>
                                <strong>{Number(stats.total) || 0}</strong>
                                <span>{text.total}</span>
                            </div>
                            <div>
                                <strong>{Number(stats.activeDays) || 0}</strong>
                                <span>{text.activeDays}</span>
                            </div>
                            <div>
                                <strong>{Number(stats.ratedCount) || 0}</strong>
                                <span>{text.rated}</span>
                            </div>
                            <div>
                                <strong>{Number(stats.avgRating) || 0}</strong>
                                <span>{text.avgRating}</span>
                            </div>
                            <div>
                                <strong>{Number(stats.lowCount) || 0}</strong>
                                <span>{text.low}</span>
                            </div>
                        </div>
                        {byTypeEntries.length > 0 && (
                            <div className="learning-types">
                                <span className="learning-hint">{text.byType}:</span>
                                {byTypeEntries.slice(0, 5).map(([key, count]) => (
                                    <span className="dash-tag" key={key}>
                                        {typeLabel(key)}
                                        <b>{Number(count) || 0}</b>
                                    </span>
                                ))}
                            </div>
                        )}
                        {Array.isArray(stats.recent) && (
                            <div className="learning-recent" aria-label={text.recent7}>
                                <span className="learning-hint">{text.recent7}</span>
                                <div className="learning-bars">
                                    {stats.recent.map((d: any) => {
                                        const value = Number(d.responses) || 0;
                                        const max = Math.max(
                                            1,
                                            ...stats.recent.map(
                                                (x: any) => Number(x.responses) || 0
                                            )
                                        );
                                        return (
                                            <span
                                                key={d.date}
                                                className="learning-bar"
                                                title={`${d.date}: ${value}`}
                                                style={{
                                                    height: `${Math.max(
                                                        value > 0 ? 4 : 1,
                                                        (value / max) * 100
                                                    )}%`,
                                                }}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </>
                )}
                {!stats && !error && loading && (
                    <div className="learning-hint">…</div>
                )}
            </div>

            <div
                className="surface-card"
                style={{
                    padding: 20,
                    background: "linear-gradient(135deg, #FFFDF5, #fff)",
                }}
            >
                <h4
                    style={{
                        fontSize: 14,
                        marginBottom: 8,
                        color: "var(--accent-primary)",
                    }}
                >
                    {text.bookmarksTitle}
                </h4>
                <p className="learning-hint">{text.bookmarksHint}</p>
                {bookmarks.length === 0 ? (
                    <div
                        className="history-item"
                        style={{
                            fontSize: 13,
                            color: "var(--text-secondary)",
                        }}
                    >
                        {text.bookmarksEmpty}
                    </div>
                ) : (
                    bookmarks.map((bookmark) => {
                        const preview = previewOf(bookmark.response);
                        return (
                            <div
                                className="bookmark-item"
                                key={bookmark.id}
                                title={bookmark.question}
                            >
                                <div className="bookmark-q">
                                    <span className="bookmark-type">
                                        {typeLabel(bookmark.type)}
                                    </span>
                                    {bookmark.question || "—"}
                                </div>
                                {preview && (
                                    <div className="bookmark-a">
                                        {text.reply}:{" "}
                                        {preview.replace(/\s+/g, " ").slice(0, 160)}
                                        {preview.length > 160 ? "…" : ""}
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}
            </div>
        </>
    );
};
