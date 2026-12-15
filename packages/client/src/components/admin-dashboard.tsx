import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import {
    apiGetAlerts,
    apiGetAverageRatingByType,
    apiGetFrequentTopics,
    apiGetResponseCount,
    apiGetResponseTypeHistogram,
    apiGetStudentUsage,
    apiHandleAlert,
} from "../api/admin-api";
import { AuthContext } from "../context";
import { useLang } from "../i18n";
import { downloadText } from "./codepilot/export";
import {
    buildDashboardCsv,
    defaultTopicRange,
    detectTopicPreset,
    isValidTopicRange,
    summarizeTypes,
    topicBarWidth,
    topicPresetRange,
    type AlertRow,
    type EntryBucket,
    type KnowledgeTopic,
    type RatingAverage,
    type TopicPreset,
    type TypeCount,
    type UsageRow,
} from "./dashboard-utils";

const TEXT = {
    zh: {
        title: "教学看板",
        subtitle: "学生使用情况、回答类型、评分与需要关注的提问",
        refresh: "刷新数据",
        exportCsv: "导出 CSV",
        exported: "CSV 已导出",
        loading: "正在加载看板数据…",
        loadFailed: "看板数据加载失败，请确认管理员权限后重试",
        handleFailed: "标记预警失败，请稍后再试",
        empty: "暂无数据",
        totalResponses: "累计回答",
        activeStudents: "使用过的学生",
        ratedResponses: "已评分回答",
        pendingAlerts: "待处理预警",
        highAlerts: "高优先级",
        activeTitle: "活跃用户",
        activeHint: "按回答数量排序",
        typesTitle: "回答类型分布",
        typesHint: "含错误诊断等全部入口",
        ratingsTitle: "评分汇总",
        ratingsHint: "各类型平均评分（1–5 分）",
        topicsTitle: "高频提问知识点",
        topicsHint: "AI 清洗学生提问后提炼，不展示原提问",
        topicsPresetsLabel: "时间范围快捷选择",
        presetWeek: "每周",
        presetMonth: "每月",
        fromLabel: "开始日期",
        toLabel: "结束日期",
        queryTopics: "统计",
        refreshTopics: "重新提炼",
        topicsLoading: "正在提炼该时间段的高频知识点…",
        topicsEmpty: "该时间段暂无学生提问",
        topicsFailed: "知识点提炼失败，请稍后重试",
        topicsRangeInvalid: "请选择有效的起止日期（开始不能晚于结束）",
        topicsRetry: "重试",
        topicQuestions: "条相关提问",
        topicsMeta: "基于 {total} 条学生提问（去重后 {unique} 条）提炼 · 更新于 {time}",
        alertsTitle: "敏感提问预警",
        alertsHint: "点击「已处理」后不再出现在待处理里",
        noAlerts: "目前没有待处理的预警",
        handled: "已处理",
        markHandled: "标记已处理",
        handledTag: "已处理",
        responses: "条回答",
        avg: "平均",
        ratings: "条评分",
        buckets: {
            ask: "概念问答",
            read: "代码理解",
            diag: "错误诊断",
            other: "其他类型",
        },
    },
    en: {
        title: "Teaching dashboard",
        subtitle: "Student usage, answer types, ratings and questions that need attention",
        refresh: "Refresh",
        exportCsv: "Export CSV",
        exported: "CSV exported",
        loading: "Loading dashboard data…",
        loadFailed: "Could not load the dashboard — confirm admin access and retry",
        handleFailed: "Could not update the alert, please try again",
        empty: "No data yet",
        totalResponses: "Total answers",
        activeStudents: "Active students",
        ratedResponses: "Rated answers",
        pendingAlerts: "Pending alerts",
        highAlerts: "High priority",
        activeTitle: "Active users",
        activeHint: "Sorted by number of answers",
        typesTitle: "Answer types",
        typesHint: "All entries, including error diagnosis",
        ratingsTitle: "Rating summary",
        ratingsHint: "Average rating per type (1–5)",
        topicsTitle: "Frequent question topics",
        topicsHint: "AI-distilled from cleaned student questions; raw questions are not shown",
        topicsPresetsLabel: "Quick date range",
        presetWeek: "Weekly",
        presetMonth: "Monthly",
        fromLabel: "Start date",
        toLabel: "End date",
        queryTopics: "Apply",
        refreshTopics: "Re-distill",
        topicsLoading: "Distilling knowledge points for this period…",
        topicsEmpty: "No student questions in this period",
        topicsFailed: "Could not distill knowledge points, please try again",
        topicsRangeInvalid: "Pick a valid date range (start cannot be after end)",
        topicsRetry: "Retry",
        topicQuestions: "related questions",
        topicsMeta: "Distilled from {total} student questions ({unique} after dedupe) · updated {time}",
        alertsTitle: "Sensitive-question alerts",
        alertsHint: "Marking as handled removes it from the pending list",
        noAlerts: "No pending alerts",
        handled: "Handled",
        markHandled: "Mark handled",
        handledTag: "Handled",
        responses: "answers",
        avg: "avg",
        ratings: "ratings",
        buckets: {
            ask: "Concept Q&A",
            read: "Code Reading",
            diag: "Error Diagnosis",
            other: "Other",
        },
    },
} as const;

export const AdminDashboard = () => {
    const { context } = useContext(AuthContext);
    const { lang } = useLang();
    const text = TEXT[lang] || TEXT.zh;

    const [students, setStudents] = useState<UsageRow[]>([]);
    const [typeHistogram, setTypeHistogram] = useState<TypeCount[]>([]);
    const [ratingAverage, setRatingAverage] = useState<RatingAverage[]>([]);
    const [alerts, setAlerts] = useState<AlertRow[]>([]);
    const [alertCounts, setAlertCounts] = useState({ pending: 0, high: 0 });
    const [summary, setSummary] = useState({ totalCount: 0, ratedCount: 0 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busyAlert, setBusyAlert] = useState("");

    // 高频提问知识点：默认每周，可切每月或自选起止日期
    const [topicRange, setTopicRange] = useState(() => defaultTopicRange());
    const [activePreset, setActivePreset] = useState<TopicPreset>("week");
    const [topicRequest, setTopicRequest] = useState(() => ({
        ...defaultTopicRange(),
        force: false,
        seq: 0,
    }));
    const [topics, setTopics] = useState<KnowledgeTopic[]>([]);
    const [topicsMeta, setTopicsMeta] = useState({
        totalQuestions: 0,
        uniqueQuestions: 0,
        generatedAt: "",
    });
    const [topicsLoading, setTopicsLoading] = useState(true);
    const [topicsError, setTopicsError] = useState("");
    const topicSeq = useRef(0);
    const topicLoadSeq = useRef(0);

    const load = useCallback(async () => {
        const token = context?.token;
        if (!token) return;
        setLoading(true);
        setError("");
        try {
            const [uRes, hRes, rRes, cRes, aRes] = await Promise.all([
                apiGetStudentUsage(token),
                apiGetResponseTypeHistogram(token),
                apiGetAverageRatingByType(token),
                apiGetResponseCount(token),
                apiGetAlerts(token, 100),
            ]);
            const [uData, hData, rData, cData, aData] = await Promise.all([
                uRes.json().catch(() => ({})),
                hRes.json().catch(() => ({})),
                rRes.json().catch(() => ({})),
                cRes.json().catch(() => ({})),
                aRes.json().catch(() => ({})),
            ]);

            if (
                !uData?.success &&
                !hData?.success &&
                !rData?.success &&
                !cData?.success &&
                !aData?.success
            ) {
                throw new Error("dashboard load failed");
            }

            if (uData?.success) setStudents(uData.responses || []);
            if (hData?.success) setTypeHistogram(hData.histogram || []);
            if (rData?.success) setRatingAverage(rData.average || []);
            if (cData?.success) {
                setSummary({
                    totalCount: Number(cData.totalCount) || 0,
                    ratedCount: Number(cData.countJustRating) || 0,
                });
            }
            if (aData?.success) {
                setAlerts(aData.alerts || []);
                setAlertCounts({
                    pending: Number(aData.counts?.pending) || 0,
                    high: Number(aData.counts?.high) || 0,
                });
            }
        } catch (err) {
            setError(text.loadFailed);
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [context?.token, lang]);

    useEffect(() => {
        load();
    }, [load]);

    const loadTopics = useCallback(
        async (from: string, to: string, force: boolean) => {
            const token = context?.token;
            if (!token) return;
            const requestId = ++topicLoadSeq.current;
            const messages = TEXT[lang] || TEXT.zh;
            setTopicsLoading(true);
            setTopicsError("");
            try {
                const res = await apiGetFrequentTopics(token, {
                    from,
                    to,
                    lang,
                    refresh: force,
                });
                const data = await res.json().catch(() => ({}));
                if (requestId !== topicLoadSeq.current) return;
                if (!res.ok || !data?.success) {
                    const code =
                        typeof data?.message === "string" ? data.message : "";
                    if (
                        code === "INVALID_DATE" ||
                        code === "INVALID_RANGE" ||
                        code === "RANGE_TOO_LARGE"
                    ) {
                        setTopics([]);
                        setTopicsError(messages.topicsRangeInvalid);
                        return;
                    }
                    throw new Error(code || "topics failed");
                }
                setTopics(Array.isArray(data.topics) ? data.topics : []);
                setTopicsMeta({
                    totalQuestions: Number(data.totalQuestions) || 0,
                    uniqueQuestions: Number(data.uniqueQuestions) || 0,
                    generatedAt:
                        typeof data.generatedAt === "string"
                            ? data.generatedAt
                            : "",
                });
            } catch (err) {
                if (requestId !== topicLoadSeq.current) return;
                setTopics([]);
                setTopicsError(messages.topicsFailed);
            } finally {
                if (requestId === topicLoadSeq.current) {
                    setTopicsLoading(false);
                }
            }
        },
        [context?.token, lang]
    );

    useEffect(() => {
        loadTopics(topicRequest.from, topicRequest.to, topicRequest.force);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadTopics, topicRequest]);

    const requestTopics = useCallback(
        (range: { from: string; to: string }, force = false) => {
            topicSeq.current += 1;
            setTopicRequest({
                from: range.from,
                to: range.to,
                force,
                seq: topicSeq.current,
            });
        },
        []
    );

    const applyTopicPreset = (preset: "week" | "month") => {
        const range = topicPresetRange(preset);
        setActivePreset(preset);
        setTopicRange(range);
        requestTopics(range, false);
    };

    const submitTopicRange = () => {
        if (!isValidTopicRange(topicRange)) {
            setTopicsError(text.topicsRangeInvalid);
            return;
        }
        setActivePreset(detectTopicPreset(topicRange));
        requestTopics(topicRange, false);
    };

    const refreshTopics = () => {
        if (!isValidTopicRange(topicRange)) {
            setTopicsError(text.topicsRangeInvalid);
            return;
        }
        requestTopics(topicRange, true);
    };

    // 重试时回到上一次生效的区间，并让日期输入框与结果保持一致
    const retryTopics = () => {
        const applied = {
            from: topicRequest.from,
            to: topicRequest.to,
        };
        setTopicRange(applied);
        setActivePreset(detectTopicPreset(applied));
        requestTopics(applied, true);
    };

    const typeSummary = useMemo(
        () => summarizeTypes(typeHistogram),
        [typeHistogram]
    );

    const activeStudents = useMemo(
        () =>
            students
                .filter((s) => (Number(s.count) || 0) > 0)
                .slice()
                .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0)),
        [students]
    );

    const pendingAlerts = useMemo(
        () => alerts.filter((a) => !a.handled),
        [alerts]
    );

    const maxStudentCount = Math.max(
        1,
        ...activeStudents.map((s) => Number(s.count) || 0)
    );

    const handleAlert = async (alert: AlertRow) => {
        const token = context?.token;
        if (!token || busyAlert) return;
        setBusyAlert(alert.id);
        try {
            const res = await apiHandleAlert(token, alert.id, true);
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("failed");

            setAlerts((prev) =>
                prev.map((a) =>
                    a.id === alert.id ? { ...a, handled: true } : a
                )
            );
            setAlertCounts((prev) => ({
                pending: Math.max(0, prev.pending - 1),
                high:
                    alert.level === "high"
                        ? Math.max(0, prev.high - 1)
                        : prev.high,
            }));
        } catch (err) {
            setError(text.handleFailed);
        } finally {
            setBusyAlert("");
        }
    };

    const exportCsv = () => {
        const csv = buildDashboardCsv({
            totalCount: summary.totalCount,
            ratedCount: summary.ratedCount,
            students,
            typeHistogram,
            ratingAverage,
            alerts,
            pendingAlerts: alertCounts.pending,
            highAlerts: alertCounts.high,
        });
        const stamp = new Date().toISOString().slice(0, 10);
        downloadText(`codepilot-dashboard-${stamp}.csv`, csv, "text/csv;charset=utf-8");
        setNotice(text.exported);
        window.setTimeout(() => setNotice(""), 2200);
    };

    const bucketKeys: EntryBucket[] = ["ask", "read", "diag", "other"];
    const maxTypeCount = Math.max(1, typeSummary.total);

    const maxTopicCount = topics.reduce(
        (max, topic) => Math.max(max, Number(topic.count) || 0),
        0
    );
    const topicUpdatedAt = topicsMeta.generatedAt
        ? new Date(topicsMeta.generatedAt).toLocaleTimeString(
              lang === "en" ? "en-US" : "zh-CN",
              { hour: "2-digit", minute: "2-digit" }
          )
        : "";
    const topicMetaText = text.topicsMeta
        .replace("{total}", String(topicsMeta.totalQuestions))
        .replace("{unique}", String(topicsMeta.uniqueQuestions))
        .replace("{time}", topicUpdatedAt);

    return (
        <div className="dash-root">
            <div className="dash-head">
                <div>
                    <h1 className="dash-title">{text.title}</h1>
                    <p className="dash-subtitle">{text.subtitle}</p>
                </div>
                <div className="dash-head-actions">
                    {notice && <span className="dash-notice">{notice}</span>}
                    <button
                        type="button"
                        className="btn-chip"
                        onClick={load}
                        disabled={loading}
                    >
                        {text.refresh}
                    </button>
                    <button
                        type="button"
                        className="btn btn-primary dash-export"
                        onClick={exportCsv}
                        disabled={loading}
                    >
                        {text.exportCsv}
                    </button>
                </div>
            </div>

            {error && (
                <div className="dash-error" role="alert">
                    {error}
                </div>
            )}

            {loading && students.length === 0 ? (
                <div className="dash-loading">{text.loading}</div>
            ) : (
                <>
                    <div className="dash-kpis">
                        <div className="dash-kpi">
                            <span className="dash-kpi-label">{text.totalResponses}</span>
                            <strong>{summary.totalCount}</strong>
                        </div>
                        <div className="dash-kpi">
                            <span className="dash-kpi-label">{text.activeStudents}</span>
                            <strong>{activeStudents.length}</strong>
                        </div>
                        <div className="dash-kpi">
                            <span className="dash-kpi-label">{text.ratedResponses}</span>
                            <strong>{summary.ratedCount}</strong>
                        </div>
                        <div className="dash-kpi">
                            <span className="dash-kpi-label">{text.pendingAlerts}</span>
                            <strong>{alertCounts.pending}</strong>
                            <span className="dash-kpi-sub">
                                {text.highAlerts}: {alertCounts.high}
                            </span>
                        </div>
                    </div>

                    <div className="dash-grid">
                        <section className="dash-card">
                            <div className="dash-card-head">
                                <h2>{text.activeTitle}</h2>
                                <span>{text.activeHint}</span>
                            </div>
                            {activeStudents.length === 0 ? (
                                <div className="dash-empty">{text.empty}</div>
                            ) : (
                                <div className="dash-list">
                                    {activeStudents.slice(0, 10).map((student) => {
                                        const count = Number(student.count) || 0;
                                        const name = `${student.firstName || ""} ${student.lastName || ""}`.trim();
                                        return (
                                            <div
                                                className="dash-bar-row"
                                                key={student.username}
                                            >
                                                <span className="dash-bar-name">
                                                    {student.username}
                                                    {name ? ` · ${name}` : ""}
                                                </span>
                                                <span className="dash-bar-track">
                                                    <span
                                                        className="dash-bar-fill"
                                                        style={{
                                                            width: `${Math.max(
                                                                4,
                                                                (count / maxStudentCount) * 100
                                                            )}%`,
                                                        }}
                                                    />
                                                </span>
                                                <span className="dash-bar-value">
                                                    {count} {text.responses}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </section>

                        <section className="dash-card">
                            <div className="dash-card-head">
                                <h2>{text.typesTitle}</h2>
                                <span>{text.typesHint}</span>
                            </div>
                            <div className="dash-buckets">
                                {bucketKeys.map((key) => {
                                    const count = typeSummary.buckets[key];
                                    return (
                                        <div className="dash-bucket" key={key}>
                                            <span className={`dash-badge is-${key}`}>
                                                {text.buckets[key]}
                                            </span>
                                            <strong>{count}</strong>
                                            <span className="dash-bar-track">
                                                <span
                                                    className={`dash-bar-fill is-${key}`}
                                                    style={{
                                                        width: `${(count / maxTypeCount) * 100}%`,
                                                    }}
                                                />
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                            {typeSummary.rows.length > 0 && (
                                <div className="dash-raw-types">
                                    {typeSummary.rows.map((row) => (
                                        <span className="dash-tag" key={row.type}>
                                            {row.type}
                                            <b>{row.count}</b>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </section>

                        <section className="dash-card">
                            <div className="dash-card-head">
                                <h2>{text.ratingsTitle}</h2>
                                <span>{text.ratingsHint}</span>
                            </div>
                            {ratingAverage.length === 0 ? (
                                <div className="dash-empty">{text.empty}</div>
                            ) : (
                                <div className="dash-list">
                                    {ratingAverage.map((row) => {
                                        const avg = Number(row.average) || 0;
                                        return (
                                            <div className="dash-bar-row" key={row._id}>
                                                <span className="dash-bar-name">
                                                    {row._id}
                                                </span>
                                                <span className="dash-bar-track">
                                                    <span
                                                        className="dash-bar-fill is-rating"
                                                        style={{
                                                            width: `${Math.max(
                                                                0,
                                                                Math.min(100, (avg / 5) * 100)
                                                            )}%`,
                                                        }}
                                                    />
                                                </span>
                                                <span className="dash-bar-value">
                                                    {avg.toFixed(2)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </section>

                        <section className="dash-card dash-topics">
                            <div className="dash-card-head">
                                <h2>{text.topicsTitle}</h2>
                                <span>{text.topicsHint}</span>
                            </div>
                            <div className="dash-topics-controls">
                                <div
                                    className="dash-topics-presets"
                                    role="group"
                                    aria-label={text.topicsPresetsLabel}
                                >
                                    <button
                                        type="button"
                                        className={
                                            "btn-chip dash-preset" +
                                            (activePreset === "week"
                                                ? " is-active"
                                                : "")
                                        }
                                        aria-pressed={activePreset === "week"}
                                        onClick={() => applyTopicPreset("week")}
                                    >
                                        {text.presetWeek}
                                    </button>
                                    <button
                                        type="button"
                                        className={
                                            "btn-chip dash-preset" +
                                            (activePreset === "month"
                                                ? " is-active"
                                                : "")
                                        }
                                        aria-pressed={activePreset === "month"}
                                        onClick={() => applyTopicPreset("month")}
                                    >
                                        {text.presetMonth}
                                    </button>
                                </div>
                                <label className="dash-date-field">
                                    <span>{text.fromLabel}</span>
                                    <input
                                        type="date"
                                        aria-label={text.fromLabel}
                                        value={topicRange.from}
                                        max={topicRange.to || undefined}
                                        onChange={(e) => {
                                            setActivePreset("custom");
                                            const value = e.target.value;
                                            setTopicRange((prev) => ({
                                                ...prev,
                                                from: value,
                                            }));
                                        }}
                                    />
                                </label>
                                <label className="dash-date-field">
                                    <span>{text.toLabel}</span>
                                    <input
                                        type="date"
                                        aria-label={text.toLabel}
                                        value={topicRange.to}
                                        min={topicRange.from || undefined}
                                        onChange={(e) => {
                                            setActivePreset("custom");
                                            const value = e.target.value;
                                            setTopicRange((prev) => ({
                                                ...prev,
                                                to: value,
                                            }));
                                        }}
                                    />
                                </label>
                                <button
                                    type="button"
                                    className="btn-chip dash-topics-apply"
                                    onClick={submitTopicRange}
                                    disabled={topicsLoading}
                                >
                                    {text.queryTopics}
                                </button>
                                <button
                                    type="button"
                                    className="btn-chip"
                                    onClick={refreshTopics}
                                    disabled={topicsLoading}
                                >
                                    {text.refreshTopics}
                                </button>
                            </div>
                            {topicsLoading ? (
                                <div className="dash-empty">
                                    {text.topicsLoading}
                                </div>
                            ) : topicsError ? (
                                <div
                                    className="dash-empty dash-topics-error"
                                    role="alert"
                                >
                                    <span>{topicsError}</span>
                                    <button
                                        type="button"
                                        className="btn-chip"
                                        onClick={retryTopics}
                                    >
                                        {text.topicsRetry}
                                    </button>
                                </div>
                            ) : topics.length === 0 ? (
                                <div className="dash-empty">
                                    {text.topicsEmpty}
                                </div>
                            ) : (
                                <>
                                    <div className="dash-topic-list">
                                        {topics.map((topic, index) => (
                                            <div
                                                className="dash-topic"
                                                key={`${topic.name}-${index}`}
                                            >
                                                <div className="dash-topic-top">
                                                    <span className="dash-topic-rank">
                                                        {index + 1}
                                                    </span>
                                                    <strong className="dash-topic-name">
                                                        {topic.name}
                                                    </strong>
                                                    <span className="dash-topic-count">
                                                        {Number(topic.count) || 0}{" "}
                                                        {text.topicQuestions}
                                                    </span>
                                                </div>
                                                {topic.summary && (
                                                    <p className="dash-topic-summary">
                                                        {topic.summary}
                                                    </p>
                                                )}
                                                <span className="dash-bar-track">
                                                    <span
                                                        className="dash-bar-fill is-topic"
                                                        style={{
                                                            width: topicBarWidth(
                                                                Number(topic.count) || 0,
                                                                maxTopicCount
                                                            ),
                                                        }}
                                                    />
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="dash-topics-meta">
                                        {topicMetaText}
                                    </div>
                                </>
                            )}
                        </section>

                        <section className="dash-card dash-alerts">
                            <div className="dash-card-head">
                                <h2>{text.alertsTitle}</h2>
                                <span>{text.alertsHint}</span>
                            </div>
                            {pendingAlerts.length === 0 ? (
                                <div className="dash-empty">{text.noAlerts}</div>
                            ) : (
                                <div className="dash-alert-list">
                                    {pendingAlerts.slice(0, 20).map((alert) => (
                                        <div
                                            className={
                                                "dash-alert" +
                                                (alert.level === "high"
                                                    ? " is-high"
                                                    : "")
                                            }
                                            key={alert.id}
                                        >
                                            <div className="dash-alert-top">
                                                <span className="dash-alert-cat">
                                                    {alert.category || alert.entry}
                                                </span>
                                                <span className="dash-alert-level">
                                                    {alert.level}
                                                </span>
                                                <span className="dash-alert-user">
                                                    {alert.username || alert.userName}
                                                </span>
                                                <span className="dash-alert-time">
                                                    {alert.time
                                                        ? new Date(alert.time).toLocaleString()
                                                        : ""}
                                                </span>
                                            </div>
                                            <div className="dash-alert-q">
                                                {alert.question}
                                            </div>
                                            {alert.reason && (
                                                <div className="dash-alert-reason">
                                                    {alert.reason}
                                                </div>
                                            )}
                                            <div className="dash-alert-actions">
                                                <button
                                                    type="button"
                                                    className="btn-chip"
                                                    disabled={busyAlert === alert.id}
                                                    onClick={() => handleAlert(alert)}
                                                >
                                                    {text.markHandled}
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </section>
                    </div>
                </>
            )}
        </div>
    );
};
