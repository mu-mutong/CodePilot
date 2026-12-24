import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
    apiEditTopics,
    apiGetAlerts,
    apiGetClasses,
    apiGetFeedbackHighlights,
    apiGetFrequentTopics,
    apiGetResponseCount,
    apiGetResponseTypeHistogram,
    apiGetStudentUsage,
    apiGetTeachers,
    apiHandleAlert,
    apiSaveFeedbackNote,
    apiUpdateUserClasses,
} from "../api/admin-api";
import { AuthContext } from "../context";
import { useLang } from "../i18n";
import { downloadText } from "./codepilot/export";
import {
    ClassManagerPanel,
    ModelKeyPanel,
    ReportPanel,
    StudentsPanel,
    TrendsPanel,
} from "./dashboard-panels";
import {
    effectiveDashboardView,
    visibleDashboardGroups,
    type DashboardViewId,
} from "./dashboard-nav";
import {
    bucketOfType,
    buildDashboardCsv,
    buildHighlightsCsv,
    defaultTopicRange,
    detectTopicPreset,
    isValidTopicRange,
    summarizeTypes,
    toCsv,
    topicBarWidth,
    topicPresetRange,
    type AlertRow,
    type EditableTopic,
    type EntryBucket,
    type HighlightItem,
    type TopicPreset,
    type TypeCount,
    type UsageRow,
} from "./dashboard-utils";

const TEXT = {
    zh: {
        title: "教学看板",
        subtitle: "学生使用情况、回答类型、评分回答与需要关注的提问",
        refresh: "刷新数据",
        exportCsv: "导出 CSV",
        exported: "CSV 已导出",
        loading: "正在加载看板数据…",
        loadFailed: "看板数据加载失败，请确认教师或管理员权限后重试",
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
        highlightsTitle: "高分与低分回答",
        highlightsHint: "按学生评分挑选，最多各 3 条；导出可看全部",
        highLabel: "高分回答",
        lowLabel: "低分回答",
        highlightsLoading: "正在加载评分回答…",
        highlightsEmpty: "该时间段暂无已评分回答",
        highlightsFailed: "高分/低分回答加载失败，请稍后重试",
        highlightsMeta: "共 {high} 条高分 · {low} 条低分 · {rated} 条已评分",
        highlightsExport: "导出全部",
        highlightsExporting: "正在导出…",
        highlightsExportDone: "高分/低分回答已导出",
        highlightsExportEmpty: "当前范围内没有可导出的回答",
        highlightsExportFailed: "导出失败，请稍后重试",
        topicsTitle: "高频提问知识点",
        topicsHint: "AI 清洗学生提问后提炼，不展示原提问",
        topicsPresetsLabel: "时间范围快捷选择",
        presetWeek: "每周",
        presetMonth: "每月",
        fromLabel: "开始日期",
        toLabel: "结束日期",
        classLabel: "班级",
        classAll: "全部班级",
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
        buckets: {
            ask: "概念问答",
            read: "代码理解",
            diag: "错误诊断",
            other: "其他类型",
        },
        teachersTitle: "教师与班级",
        teachersHint: "为教师账号分配可查看的班级，保存后立即生效",
        teachersEmpty: "暂无教师账号",
        teachersClassPh: "多个班级用逗号分隔，例如：2023 级 1 班, 2023 级 2 班",
        teachersSave: "保存",
        teachersSaving: "保存中…",
        teachersSaved: "已保存",
        teachersSaveFailed: "保存失败，请稍后重试",
        teachersLoadFailed: "教师列表加载失败，请稍后重试",
        teachersAssigned: "已分配",
        teachersNone: "未分配班级",
        classCatalog: "学生班级",
        classCatalogEmpty: "暂无学生班级",
        alertFilterLabel: "预警级别",
        alertLevelAll: "全部",
        alertLevelHigh: "高优先级",
        alertLevelMedium: "中优先级",
        alertByCategory: "按类型统计",
        exportAlerts: "导出预警",
        alertsExported: "预警已导出",
        replyLabel: "回复",
        replyEmpty: "（无回复正文）",
        topicsEditHint: "可重命名、置顶、删除或合并知识点；修改会保存到该时间段",
        topicPin: "置顶",
        topicUnpin: "取消置顶",
        topicRename: "重命名",
        topicDelete: "删除",
        topicMerge: "合并所选",
        topicAdd: "添加知识点",
        topicAddPh: "手动添加知识点名称",
        topicNamePh: "知识点名称",
        topicSummaryPh: "一句话说明（可选）",
        topicSave: "保存",
        topicCancel: "取消",
        topicEditFailed: "知识点保存失败，请稍后重试",
        topicEditDone: "知识点已更新",
        topicSelectHint: "勾选两个以上可合并",
        navFoot: "左侧按功能分类，右侧只展示当前面板",
        overviewAlertsHint: "最新待处理的敏感提问预警，可前往预警面板查看全部",
        overviewAlertsEmpty: "目前没有待处理的预警",
        viewAll: "查看全部",
    },
    en: {
        title: "Teaching dashboard",
        subtitle: "Student usage, answer types, rated answers and questions that need attention",
        refresh: "Refresh",
        exportCsv: "Export CSV",
        exported: "CSV exported",
        loading: "Loading dashboard data…",
        loadFailed: "Could not load the dashboard — confirm teacher or admin access and retry",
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
        highlightsTitle: "Top & bottom rated answers",
        highlightsHint: "Picked by student ratings, up to 3 each; export to see all",
        highLabel: "High-rated",
        lowLabel: "Low-rated",
        highlightsLoading: "Loading rated answers…",
        highlightsEmpty: "No rated answers in this period",
        highlightsFailed: "Could not load rated answers, please try again",
        highlightsMeta: "{high} high · {low} low · {rated} rated",
        highlightsExport: "Export all",
        highlightsExporting: "Exporting…",
        highlightsExportDone: "Highlights exported",
        highlightsExportEmpty: "Nothing to export in this range",
        highlightsExportFailed: "Export failed, please try again",
        topicsTitle: "Frequent question topics",
        topicsHint: "AI-distilled from cleaned student questions; raw questions are not shown",
        topicsPresetsLabel: "Quick date range",
        presetWeek: "Weekly",
        presetMonth: "Monthly",
        fromLabel: "Start date",
        toLabel: "End date",
        classLabel: "Class",
        classAll: "All classes",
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
        buckets: {
            ask: "Concept Q&A",
            read: "Code Reading",
            diag: "Error Diagnosis",
            other: "Other",
        },
        teachersTitle: "Teachers & classes",
        teachersHint: "Assign classes to teacher accounts; changes apply immediately",
        teachersEmpty: "No teacher accounts yet",
        teachersClassPh: "Separate classes with commas, e.g. Class 1, Class 2",
        teachersSave: "Save",
        teachersSaving: "Saving…",
        teachersSaved: "Saved",
        teachersSaveFailed: "Could not save, please try again",
        teachersLoadFailed: "Could not load teachers, please try again",
        teachersAssigned: "Assigned",
        teachersNone: "No classes assigned",
        classCatalog: "Student classes",
        classCatalogEmpty: "No student classes yet",
        alertFilterLabel: "Alert level",
        alertLevelAll: "All",
        alertLevelHigh: "High priority",
        alertLevelMedium: "Medium priority",
        alertByCategory: "By category",
        exportAlerts: "Export alerts",
        alertsExported: "Alerts exported",
        replyLabel: "Reply",
        replyEmpty: "(no reply text)",
        topicsEditHint: "Rename, pin, delete or merge topics; edits are saved for this period",
        topicPin: "Pin",
        topicUnpin: "Unpin",
        topicRename: "Rename",
        topicDelete: "Delete",
        topicMerge: "Merge selected",
        topicAdd: "Add topic",
        topicAddPh: "Add a topic manually",
        topicNamePh: "Topic name",
        topicSummaryPh: "One-line summary (optional)",
        topicSave: "Save",
        topicCancel: "Cancel",
        topicEditFailed: "Could not save the topic, please try again",
        topicEditDone: "Topic updated",
        topicSelectHint: "Select two or more to merge",
        navFoot: "Pick a section on the left; only the selected panel is shown",
        overviewAlertsHint: "Latest pending sensitive alerts; open Alerts to see all",
        overviewAlertsEmpty: "No pending alerts right now",
        viewAll: "View all",
    },
} as const;

interface TeacherRow {
    id: string;
    username: string;
    firstName: string;
    lastName: string;
    classes: string[];
}

const splitClasses = (value: string): string[] =>
    value
        .split(/[,，;；\n]/)
        .map((part) => part.replace(/\s+/g, " ").trim())
        .filter(Boolean);

export const AdminDashboard = () => {
    const { context } = useContext(AuthContext);
    const { lang } = useLang();
    const text = TEXT[lang] || TEXT.zh;
    const isAdmin = context?.user?.role === "admin";
    const [searchParams, setSearchParams] = useSearchParams();
    /* 当前面板由 URL ?view= 驱动：默认总览，教师看不到仅管理员面板 */
    const activeView = effectiveDashboardView(searchParams.get("view"), isAdmin);
    const navGroups = useMemo(() => visibleDashboardGroups(isAdmin), [isAdmin]);
    const goTo = useCallback(
        (view: DashboardViewId) => {
            const next = new URLSearchParams(searchParams);
            if (view === "overview") next.delete("view");
            else next.set("view", view);
            setSearchParams(next);
        },
        [searchParams, setSearchParams]
    );

    const [students, setStudents] = useState<UsageRow[]>([]);
    const [typeHistogram, setTypeHistogram] = useState<TypeCount[]>([]);
    const [alerts, setAlerts] = useState<AlertRow[]>([]);
    const [alertCounts, setAlertCounts] = useState({
        pending: 0,
        high: 0,
        medium: 0,
        byCategory: [] as Array<{ category: string; count: number }>,
    });
    const [alertLevel, setAlertLevel] = useState<"" | "high" | "medium">("");
    const [summary, setSummary] = useState({ totalCount: 0, ratedCount: 0 });
    const [classes, setClasses] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busyAlert, setBusyAlert] = useState("");

    // 教师与班级（仅管理员）
    const [teachers, setTeachers] = useState<TeacherRow[]>([]);
    const [teacherDrafts, setTeacherDrafts] = useState<Record<string, string>>(
        {}
    );
    const [busyTeacher, setBusyTeacher] = useState("");
    const [teacherNotice, setTeacherNotice] = useState("");
    const [teacherError, setTeacherError] = useState("");

    // 高频提问知识点：默认每周，可切每月或自选起止日期，可按班级筛选
    const [topicRange, setTopicRange] = useState(() => defaultTopicRange());
    const [activePreset, setActivePreset] = useState<TopicPreset>("week");
    const [topicClass, setTopicClass] = useState("");
    const [topicRequest, setTopicRequest] = useState(() => ({
        ...defaultTopicRange(),
        className: "",
        force: false,
        seq: 0,
    }));
    const [topics, setTopics] = useState<EditableTopic[]>([]);
    const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
    const [editingTopic, setEditingTopic] = useState("");
    const [topicDraft, setTopicDraft] = useState({ name: "", summary: "" });
    const [addingTopic, setAddingTopic] = useState("");
    const [topicSaving, setTopicSaving] = useState(false);
    const [topicsMeta, setTopicsMeta] = useState({
        totalQuestions: 0,
        uniqueQuestions: 0,
        generatedAt: "",
    });
    const [topicsLoading, setTopicsLoading] = useState(true);
    const [topicsError, setTopicsError] = useState("");
    const topicSeq = useRef(0);
    const topicLoadSeq = useRef(0);

    // 高分 / 低分回答：同样按时间范围与班级筛选
    const [highlightRange, setHighlightRange] = useState(() =>
        defaultTopicRange()
    );
    const [highlightPreset, setHighlightPreset] =
        useState<TopicPreset>("week");
    const [highlightClass, setHighlightClass] = useState("");
    const [highlightRequest, setHighlightRequest] = useState(() => ({
        ...defaultTopicRange(),
        className: "",
        seq: 0,
    }));
    const [highlights, setHighlights] = useState<{
        high: HighlightItem[];
        low: HighlightItem[];
    }>({ high: [], low: [] });
    const [highlightCounts, setHighlightCounts] = useState({
        high: 0,
        low: 0,
        rated: 0,
    });
    const [highlightsLoading, setHighlightsLoading] = useState(true);
    const [highlightsError, setHighlightsError] = useState("");
    const [exportingHighlights, setExportingHighlights] = useState(false);
    const [highlightNotes, setHighlightNotes] = useState<Record<string, string>>({});
    const [savingNote, setSavingNote] = useState("");
    const highlightSeq = useRef(0);
    const highlightLoadSeq = useRef(0);

    const flashNotice = useCallback((message: string) => {
        setNotice(message);
        window.setTimeout(() => setNotice(""), 2400);
    }, []);

    const load = useCallback(async () => {
        const token = context?.token;
        if (!token) return;
        setLoading(true);
        setError("");
        try {
            const [uRes, hRes, cRes, aRes, classRes] = await Promise.all([
                apiGetStudentUsage(token),
                apiGetResponseTypeHistogram(token),
                apiGetResponseCount(token),
                apiGetAlerts(token, 100, alertLevel),
                apiGetClasses(token),
            ]);
            const [uData, hData, cData, aData, classData] = await Promise.all([
                uRes.json().catch(() => ({})),
                hRes.json().catch(() => ({})),
                cRes.json().catch(() => ({})),
                aRes.json().catch(() => ({})),
                classRes.json().catch(() => ({})),
            ]);

            if (
                !uData?.success &&
                !hData?.success &&
                !cData?.success &&
                !aData?.success
            ) {
                throw new Error("dashboard load failed");
            }

            if (uData?.success) setStudents(uData.responses || []);
            if (hData?.success) setTypeHistogram(hData.histogram || []);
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
                    medium: Number(aData.counts?.medium) || 0,
                    byCategory: Array.isArray(aData.counts?.byCategory)
                        ? aData.counts.byCategory.map((row: any) => ({
                              category: String(row.category || ""),
                              count: Number(row.count) || 0,
                          }))
                        : [],
                });
            }
            if (classData?.success) {
                setClasses(Array.isArray(classData.classes) ? classData.classes : []);
            }

            if (isAdmin) {
                try {
                    const tRes = await apiGetTeachers(token);
                    const tData = await tRes.json().catch(() => ({}));
                    if (tRes.ok && tData?.success) {
                        const rows: TeacherRow[] = (tData.teachers || []).map(
                            (row: any) => ({
                                id: String(row.id || ""),
                                username: row.username || "",
                                firstName: row.firstName || "",
                                lastName: row.lastName || "",
                                classes: Array.isArray(row.classes)
                                    ? row.classes
                                    : [],
                            })
                        );
                        setTeachers(rows);
                        const drafts: Record<string, string> = {};
                        rows.forEach((row) => {
                            drafts[row.id] = row.classes.join(", ");
                        });
                        setTeacherDrafts(drafts);
                        setTeacherError("");
                    } else {
                        setTeacherError(text.teachersLoadFailed);
                    }
                } catch (err) {
                    setTeacherError(text.teachersLoadFailed);
                }
            }
        } catch (err) {
            setError(text.loadFailed);
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [context?.token, lang, isAdmin, alertLevel]);

    const reloadAlerts = useCallback(
        async (level: "" | "high" | "medium") => {
            const token = context?.token;
            if (!token) return;
            setAlertLevel(level);
            try {
                const res = await apiGetAlerts(token, 100, level);
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data?.success) return;
                setAlerts(Array.isArray(data.alerts) ? data.alerts : []);
                setAlertCounts({
                    pending: Number(data.counts?.pending) || 0,
                    high: Number(data.counts?.high) || 0,
                    medium: Number(data.counts?.medium) || 0,
                    byCategory: Array.isArray(data.counts?.byCategory)
                        ? data.counts.byCategory.map((row: any) => ({
                              category: String(row.category || ""),
                              count: Number(row.count) || 0,
                          }))
                        : [],
                });
            } catch (err) {
                /* 保留已有数据 */
            }
        },
        [context?.token]
    );

    useEffect(() => {
        load();
    }, [load]);

    const loadTopics = useCallback(
        async (from: string, to: string, force: boolean, className: string) => {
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
                    className,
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
        loadTopics(
            topicRequest.from,
            topicRequest.to,
            topicRequest.force,
            topicRequest.className
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadTopics, topicRequest]);

    const requestTopics = useCallback(
        (
            range: { from: string; to: string },
            className: string,
            force = false
        ) => {
            topicSeq.current += 1;
            setTopicRequest({
                from: range.from,
                to: range.to,
                className,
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
        requestTopics(range, topicClass, false);
    };

    const submitTopicRange = () => {
        if (!isValidTopicRange(topicRange)) {
            setTopicsError(text.topicsRangeInvalid);
            return;
        }
        setActivePreset(detectTopicPreset(topicRange));
        requestTopics(topicRange, topicClass, false);
    };

    const changeTopicClass = (value: string) => {
        setTopicClass(value);
        if (isValidTopicRange(topicRange)) {
            requestTopics(topicRange, value, false);
        }
    };

    const refreshTopics = () => {
        if (!isValidTopicRange(topicRange)) {
            setTopicsError(text.topicsRangeInvalid);
            return;
        }
        requestTopics(topicRange, topicClass, true);
    };

    // 重试时回到上一次生效的区间与班级，并让控件与结果保持一致
    const retryTopics = () => {
        const applied = {
            from: topicRequest.from,
            to: topicRequest.to,
        };
        setTopicRange(applied);
        setTopicClass(topicRequest.className);
        setActivePreset(detectTopicPreset(applied));
        requestTopics(applied, topicRequest.className, true);
    };

    const editTopic = async (action: Record<string, unknown>) => {
        const token = context?.token;
        if (!token || topicSaving) return false;
        setTopicSaving(true);
        setTopicsError("");
        try {
            const res = await apiEditTopics(token, {
                from: topicRequest.from,
                to: topicRequest.to,
                lang,
                className: topicRequest.className,
                action,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("edit failed");
            setTopics(Array.isArray(data.topics) ? data.topics : []);
            setTopicsMeta({
                totalQuestions: Number(data.totalQuestions) || 0,
                uniqueQuestions: Number(data.uniqueQuestions) || 0,
                generatedAt:
                    typeof data.generatedAt === "string" ? data.generatedAt : "",
            });
            flashNotice(text.topicEditDone);
            return true;
        } catch (err) {
            setTopicsError(text.topicEditFailed);
            return false;
        } finally {
            setTopicSaving(false);
        }
    };

    const toggleTopicSelection = (id: string) => {
        setSelectedTopics((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    };

    const mergeSelectedTopics = async () => {
        if (selectedTopics.length < 2) return;
        const ok = await editTopic({ action: "merge", ids: selectedTopics });
        if (ok) setSelectedTopics([]);
    };

    const saveTopicEdit = async (id: string) => {
        const ok = await editTopic({
            action: "update",
            id,
            name: topicDraft.name,
            summary: topicDraft.summary,
        });
        if (ok) setEditingTopic("");
    };

    const addTopic = async () => {
        const name = addingTopic.trim();
        if (!name) return;
        const ok = await editTopic({ action: "add", name, pinned: true });
        if (ok) setAddingTopic("");
    };

    const exportAlerts = () => {
        const rows: unknown[][] = [
            [
                "category",
                "level",
                "username",
                "question",
                "reason",
                "time",
                "status",
            ],
        ];
        alerts.forEach((alert) => {
            rows.push([
                alert.category || "",
                alert.level || "",
                alert.username || alert.userName || "",
                alert.question || "",
                alert.reason || "",
                alert.time || "",
                alert.handled ? "handled" : "pending",
            ]);
        });
        const stamp = new Date().toISOString().slice(0, 10);
        downloadText(
            `codepilot-alerts-${stamp}.csv`,
            toCsv(rows),
            "text/csv;charset=utf-8"
        );
        flashNotice(text.alertsExported);
    };

    const loadHighlights = useCallback(
        async (from: string, to: string, className: string) => {
            const token = context?.token;
            if (!token) return;
            const requestId = ++highlightLoadSeq.current;
            const messages = TEXT[lang] || TEXT.zh;
            setHighlightsLoading(true);
            setHighlightsError("");
            try {
                const res = await apiGetFeedbackHighlights(token, {
                    from,
                    to,
                    className,
                });
                const data = await res.json().catch(() => ({}));
                if (requestId !== highlightLoadSeq.current) return;
                if (!res.ok || !data?.success) {
                    const code =
                        typeof data?.message === "string" ? data.message : "";
                    if (
                        code === "INVALID_DATE" ||
                        code === "INVALID_RANGE" ||
                        code === "RANGE_TOO_LARGE"
                    ) {
                        setHighlights({ high: [], low: [] });
                        setHighlightsError(messages.topicsRangeInvalid);
                        return;
                    }
                    throw new Error(code || "highlights failed");
                }
                setHighlights({
                    high: Array.isArray(data.high) ? data.high : [],
                    low: Array.isArray(data.low) ? data.low : [],
                });
                setHighlightCounts({
                    high: Number(data.counts?.high) || 0,
                    low: Number(data.counts?.low) || 0,
                    rated: Number(data.counts?.rated) || 0,
                });
            } catch (err) {
                if (requestId !== highlightLoadSeq.current) return;
                setHighlights({ high: [], low: [] });
                setHighlightsError(messages.highlightsFailed);
            } finally {
                if (requestId === highlightLoadSeq.current) {
                    setHighlightsLoading(false);
                }
            }
        },
        [context?.token, lang]
    );

    useEffect(() => {
        loadHighlights(
            highlightRequest.from,
            highlightRequest.to,
            highlightRequest.className
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadHighlights, highlightRequest]);

    const requestHighlights = useCallback(
        (range: { from: string; to: string }, className: string) => {
            highlightSeq.current += 1;
            setHighlightRequest({
                from: range.from,
                to: range.to,
                className,
                seq: highlightSeq.current,
            });
        },
        []
    );

    const applyHighlightPreset = (preset: "week" | "month") => {
        const range = topicPresetRange(preset);
        setHighlightPreset(preset);
        setHighlightRange(range);
        requestHighlights(range, highlightClass);
    };

    const submitHighlightRange = () => {
        if (!isValidTopicRange(highlightRange)) {
            setHighlightsError(text.topicsRangeInvalid);
            return;
        }
        setHighlightPreset(detectTopicPreset(highlightRange));
        requestHighlights(highlightRange, highlightClass);
    };

    const changeHighlightClass = (value: string) => {
        setHighlightClass(value);
        if (isValidTopicRange(highlightRange)) {
            requestHighlights(highlightRange, value);
        }
    };

    const retryHighlights = () => {
        const applied = {
            from: highlightRequest.from,
            to: highlightRequest.to,
        };
        setHighlightRange(applied);
        setHighlightClass(highlightRequest.className);
        setHighlightPreset(detectTopicPreset(applied));
        requestHighlights(applied, highlightRequest.className);
    };

    const exportHighlights = async () => {
        const token = context?.token;
        if (!token || exportingHighlights) return;
        setExportingHighlights(true);
        try {
            const res = await apiGetFeedbackHighlights(token, {
                from: highlightRequest.from,
                to: highlightRequest.to,
                className: highlightRequest.className,
                full: true,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("export failed");
            const high: HighlightItem[] = Array.isArray(data.high)
                ? data.high
                : [];
            const low: HighlightItem[] = Array.isArray(data.low)
                ? data.low
                : [];
            if (high.length === 0 && low.length === 0) {
                flashNotice(text.highlightsExportEmpty);
                return;
            }
            const csv = buildHighlightsCsv({
                high,
                low,
                from: highlightRequest.from,
                to: highlightRequest.to,
                className: highlightRequest.className,
            });
            downloadText(
                `codepilot-highlights-${highlightRequest.from}_${highlightRequest.to}.csv`,
                csv,
                "text/csv;charset=utf-8"
            );
            flashNotice(text.highlightsExportDone);
        } catch (err) {
            flashNotice(text.highlightsExportFailed);
        } finally {
            setExportingHighlights(false);
        }
    };

    const saveHighlightNote = async (item: HighlightItem) => {
        const token = context?.token;
        if (!token || savingNote) return;
        const note = (highlightNotes[item.id] ?? item.note ?? "").trim();
        setSavingNote(item.id);
        try {
            const res = await apiSaveFeedbackNote(
                token,
                item.id,
                note,
                highlightRequest.className
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("save note failed");
            const patch = (list: HighlightItem[]) =>
                list.map((row) =>
                    row.id === item.id ? { ...row, note } : row
                );
            setHighlights((prev) => ({
                high: patch(prev.high),
                low: patch(prev.low),
            }));
            flashNotice(text.topicEditDone);
        } catch (err) {
            flashNotice(text.highlightsFailed);
        } finally {
            setSavingNote("");
        }
    };

    const saveTeacherClasses = async (teacher: TeacherRow) => {
        const token = context?.token;
        if (!token || busyTeacher) return;
        setBusyTeacher(teacher.id);
        setTeacherNotice("");
        setTeacherError("");
        try {
            const draft = teacherDrafts[teacher.id] || "";
            const nextClasses = splitClasses(draft);
            const res = await apiUpdateUserClasses(
                token,
                teacher.id,
                nextClasses
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("save failed");
            const saved: string[] = Array.isArray(data.user?.classes)
                ? data.user.classes
                : nextClasses;
            setTeachers((prev) =>
                prev.map((row) =>
                    row.id === teacher.id ? { ...row, classes: saved } : row
                )
            );
            setTeacherDrafts((prev) => ({
                ...prev,
                [teacher.id]: saved.join(", "),
            }));
            setTeacherNotice(text.teachersSaved);
            window.setTimeout(() => setTeacherNotice(""), 2400);
        } catch (err) {
            setTeacherError(text.teachersSaveFailed);
        } finally {
            setBusyTeacher("");
        }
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
                ...prev,
                pending: Math.max(0, prev.pending - 1),
                high:
                    alert.level === "high"
                        ? Math.max(0, prev.high - 1)
                        : prev.high,
                medium:
                    alert.level === "medium"
                        ? Math.max(0, prev.medium - 1)
                        : prev.medium,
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
            alerts,
            pendingAlerts: alertCounts.pending,
            highAlerts: alertCounts.high,
        });
        const stamp = new Date().toISOString().slice(0, 10);
        downloadText(`codepilot-dashboard-${stamp}.csv`, csv, "text/csv;charset=utf-8");
        flashNotice(text.exported);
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
    const highlightMetaText = text.highlightsMeta
        .replace("{high}", String(highlightCounts.high))
        .replace("{low}", String(highlightCounts.low))
        .replace("{rated}", String(highlightCounts.rated));

    const renderClassSelect = (
        value: string,
        onChange: (value: string) => void,
        ariaLabel: string
    ) => (
        <label className="dash-date-field dash-class-field">
            <span>{text.classLabel}</span>
            <select
                aria-label={ariaLabel}
                value={value}
                onChange={(e) => onChange(e.target.value)}
            >
                <option value="">{text.classAll}</option>
                {classes.map((name) => (
                    <option value={name} key={name}>
                        {name}
                    </option>
                ))}
            </select>
        </label>
    );

    const renderHighlightGroup = (
        group: "high" | "low",
        items: HighlightItem[]
    ) => (
        <div className={`dash-hl-group is-${group}`}>
            <div className="dash-hl-group-head">
                <span className={`dash-hl-label is-${group}`}>
                    {group === "high" ? text.highLabel : text.lowLabel}
                </span>
                <span className="dash-hl-count">
                    {group === "high"
                        ? highlightCounts.high
                        : highlightCounts.low}
                </span>
            </div>
            {items.length === 0 ? (
                <div className="dash-hl-empty">{text.empty}</div>
            ) : (
                <div className="dash-hl-list">
                    {items.map((item) => {
                        const bucket = bucketOfType(item.type || "");
                        const studentName = `${item.firstName || ""} ${
                            item.lastName || ""
                        }`.trim();
                        return (
                            <div className="dash-hl-item" key={item.id}>
                                <div className="dash-hl-top">
                                    <span className={`dash-hl-score is-${group}`}>
                                        {Number(item.rating) || 0} ★
                                    </span>
                                    <span className={`dash-badge is-${bucket}`}>
                                        {text.buckets[bucket]}
                                    </span>
                                    <span
                                        className="dash-hl-user"
                                        title={
                                            studentName
                                                ? `${item.username} · ${studentName}`
                                                : item.username || ""
                                        }
                                    >
                                        {item.username || studentName || ""}
                                        {item.className
                                            ? ` · ${item.className}`
                                            : ""}
                                    </span>
                                </div>
                                <p className="dash-hl-q">
                                    {item.question || "—"}
                                </p>
                                {group ? (
                                    <details className="dash-hl-answer">
                                        <summary>
                                            {text.replyLabel}
                                            {item.answer
                                                ? ` · ${item.answer
                                                      .replace(/\s+/g, " ")
                                                      .slice(0, 80)}${
                                                      item.answer.length > 80 ? "…" : ""
                                                  }`
                                                : ` · ${text.replyEmpty}`}
                                        </summary>
                                        {item.answer ? (
                                            <pre>{item.answer}</pre>
                                        ) : (
                                            <span>{text.replyEmpty}</span>
                                        )}
                                    </details>
                                ) : null}
                                {item.reason && (
                                    <p className="dash-hl-comment">
                                        “{item.reason}”
                                    </p>
                                )}
                                <div className="dash-model-key-row">
                                    <input
                                        type="text"
                                        className="dash-teacher-input"
                                        aria-label={`${text.replyLabel} · ${item.id}`}
                                        placeholder={lang === "en" ? "Teacher note (optional)" : "教师批注（可选）"}
                                        value={highlightNotes[item.id] ?? item.note ?? ""}
                                        onChange={(e) =>
                                            setHighlightNotes((prev) => ({
                                                ...prev,
                                                [item.id]: e.target.value,
                                            }))
                                        }
                                    />
                                    <button
                                        type="button"
                                        className="btn-chip"
                                        disabled={savingNote === item.id}
                                        onClick={() => saveHighlightNote(item)}
                                    >
                                        {text.topicSave}
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );

    /* 预警条目：总览摘要与预警面板共用 */
    const renderAlertItem = (alert: AlertRow) => (
        <div
            className={
                "dash-alert" + (alert.level === "high" ? " is-high" : "")
            }
            key={alert.id}
        >
            <div className="dash-alert-top">
                <span className="dash-alert-cat">
                    {alert.category || alert.entry}
                </span>
                <span className="dash-alert-level">{alert.level}</span>
                <span className="dash-alert-user">
                    {alert.username || alert.userName}
                </span>
                <span className="dash-alert-time">
                    {alert.time
                        ? new Date(alert.time).toLocaleString()
                        : ""}
                </span>
            </div>
            <div className="dash-alert-q">{alert.question}</div>
            {alert.reason && (
                <div className="dash-alert-reason">{alert.reason}</div>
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
    );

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
                    <div className="dash-shell-body">
                        <aside
                            className="dash-nav"
                            aria-label={lang === "en" ? "Dashboard sections" : "看板功能导航"}
                        >
                            {navGroups.map((group) => (
                                <div className="dash-nav-group" key={group.id}>
                                    <div className="dash-nav-group-title">
                                        {lang === "en" ? group.en : group.zh}
                                    </div>
                                    {group.items.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className={
                                                "dash-nav-item" +
                                                (activeView === item.id
                                                    ? " is-active"
                                                    : "")
                                            }
                                            aria-current={
                                                activeView === item.id
                                                    ? "page"
                                                    : undefined
                                            }
                                            data-view={item.id}
                                            onClick={() => goTo(item.id)}
                                        >
                                            <span>
                                                {lang === "en" ? item.en : item.zh}
                                            </span>
                                            {item.id === "alerts" &&
                                                alertCounts.pending > 0 && (
                                                    <span className="dash-nav-badge">
                                                        {alertCounts.pending}
                                                    </span>
                                                )}
                                        </button>
                                    ))}
                                </div>
                            ))}
                            <div className="dash-nav-foot">{text.navFoot}</div>
                        </aside>

                        <div className="dash-main">
                            {activeView === "overview" && (
                                <div className="dash-view is-two">
                            <div className="dash-kpis dash-span">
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
                                <TrendsPanel
                                    token={context?.token}
                                    lang={lang}
                                    classes={classes}
                                />
                                    <section className="dash-card dash-overview-alerts">
                                        <div className="dash-card-head">
                                            <h2>{text.alertsTitle}</h2>
                                            <span>{text.overviewAlertsHint}</span>
                                        </div>
                                        {pendingAlerts.length === 0 ? (
                                            <div className="dash-empty">
                                                {text.overviewAlertsEmpty}
                                            </div>
                                        ) : (
                                            <>
                                                <div className="dash-alert-list">
                                                    {pendingAlerts
                                                        .slice(0, 3)
                                                        .map(renderAlertItem)}
                                                </div>
                                                <div className="dash-overview-more">
                                                    <button
                                                        type="button"
                                                        className="btn-chip"
                                                        onClick={() => goTo("alerts")}
                                                    >
                                                        {text.viewAll} (
                                                        {alertCounts.pending})
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </section>
                                </div>
                            )}

                            {activeView === "students" && (
                                <div className="dash-view">
                                <StudentsPanel
                                    token={context?.token}
                                    lang={lang}
                                    classes={classes}
                                />
                                </div>
                            )}

                            {activeView === "active" && (
                                <div className="dash-view">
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
                                                            {student.className
                                                                ? ` · ${student.className}`
                                                                : ""}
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
                                </div>
                            )}

                            {activeView === "types" && (
                                <div className="dash-view">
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
                                </div>
                            )}

                            {activeView === "highlights" && (
                                <div className="dash-view">
                                <section className="dash-card dash-highlights">
                                    <div className="dash-card-head">
                                        <h2>{text.highlightsTitle}</h2>
                                        <span>{text.highlightsHint}</span>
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
                                                    (highlightPreset === "week"
                                                        ? " is-active"
                                                        : "")
                                                }
                                                aria-pressed={highlightPreset === "week"}
                                                onClick={() => applyHighlightPreset("week")}
                                            >
                                                {text.presetWeek}
                                            </button>
                                            <button
                                                type="button"
                                                className={
                                                    "btn-chip dash-preset" +
                                                    (highlightPreset === "month"
                                                        ? " is-active"
                                                        : "")
                                                }
                                                aria-pressed={highlightPreset === "month"}
                                                onClick={() => applyHighlightPreset("month")}
                                            >
                                                {text.presetMonth}
                                            </button>
                                        </div>
                                        <label className="dash-date-field">
                                            <span>{text.fromLabel}</span>
                                            <input
                                                type="date"
                                                aria-label={text.fromLabel}
                                                value={highlightRange.from}
                                                max={highlightRange.to || undefined}
                                                onChange={(e) => {
                                                    setHighlightPreset("custom");
                                                    const value = e.target.value;
                                                    setHighlightRange((prev) => ({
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
                                                value={highlightRange.to}
                                                min={highlightRange.from || undefined}
                                                onChange={(e) => {
                                                    setHighlightPreset("custom");
                                                    const value = e.target.value;
                                                    setHighlightRange((prev) => ({
                                                        ...prev,
                                                        to: value,
                                                    }));
                                                }}
                                            />
                                        </label>
                                        {renderClassSelect(
                                            highlightClass,
                                            changeHighlightClass,
                                            text.classLabel
                                        )}
                                        <button
                                            type="button"
                                            className="btn-chip dash-topics-apply"
                                            onClick={submitHighlightRange}
                                            disabled={highlightsLoading}
                                        >
                                            {text.queryTopics}
                                        </button>
                                        <button
                                            type="button"
                                            className="btn-chip"
                                            onClick={exportHighlights}
                                            disabled={
                                                exportingHighlights || highlightsLoading
                                            }
                                        >
                                            {exportingHighlights
                                                ? text.highlightsExporting
                                                : text.highlightsExport}
                                        </button>
                                    </div>
                                    {highlightsLoading ? (
                                        <div className="dash-empty">
                                            {text.highlightsLoading}
                                        </div>
                                    ) : highlightsError ? (
                                        <div
                                            className="dash-empty dash-topics-error"
                                            role="alert"
                                        >
                                            <span>{highlightsError}</span>
                                            <button
                                                type="button"
                                                className="btn-chip"
                                                onClick={retryHighlights}
                                            >
                                                {text.topicsRetry}
                                            </button>
                                        </div>
                                    ) : highlights.high.length === 0 &&
                                      highlights.low.length === 0 ? (
                                        <div className="dash-empty">
                                            {text.highlightsEmpty}
                                        </div>
                                    ) : (
                                        <>
                                            <div className="dash-hl-columns">
                                                {renderHighlightGroup(
                                                    "high",
                                                    highlights.high
                                                )}
                                                {renderHighlightGroup(
                                                    "low",
                                                    highlights.low
                                                )}
                                            </div>
                                            <div className="dash-topics-meta">
                                                {highlightMetaText}
                                            </div>
                                        </>
                                    )}
                                </section>
                                </div>
                            )}

                            {activeView === "topics" && (
                                <div className="dash-view">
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
                                        {renderClassSelect(
                                            topicClass,
                                            changeTopicClass,
                                            text.classLabel
                                        )}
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
                                        <button
                                            type="button"
                                            className="btn-chip"
                                            onClick={mergeSelectedTopics}
                                            disabled={
                                                topicSaving || selectedTopics.length < 2
                                            }
                                            title={text.topicSelectHint}
                                        >
                                            {text.topicMerge} ({selectedTopics.length})
                                        </button>
                                    </div>
                                    <div className="dash-topic-add">
                                        <input
                                            type="text"
                                            className="dash-teacher-input"
                                            aria-label={text.topicAdd}
                                            placeholder={text.topicAddPh}
                                            value={addingTopic}
                                            onChange={(e) =>
                                                setAddingTopic(e.target.value)
                                            }
                                        />
                                        <button
                                            type="button"
                                            className="btn-chip"
                                            disabled={topicSaving || !addingTopic.trim()}
                                            onClick={addTopic}
                                        >
                                            {text.topicAdd}
                                        </button>
                                        <span className="dash-topic-summary">
                                            {text.topicsEditHint}
                                        </span>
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
                                                {topics.map((topic, index) => {
                                                    const id = String(topic.id || `topic-${index}`);
                                                    const isEditing = editingTopic === id;
                                                    return (
                                                        <div
                                                            className="dash-topic"
                                                            key={id}
                                                        >
                                                            <div className="dash-topic-top">
                                                                {topic.id && (
                                                                    <input
                                                                        type="checkbox"
                                                                        aria-label={`${text.topicMerge}: ${topic.name}`}
                                                                        checked={selectedTopics.includes(id)}
                                                                        onChange={() =>
                                                                            toggleTopicSelection(id)
                                                                        }
                                                                    />
                                                                )}
                                                                <span className="dash-topic-rank">
                                                                    {index + 1}
                                                                </span>
                                                                {isEditing ? (
                                                                    <>
                                                                        <input
                                                                            type="text"
                                                                            className="dash-teacher-input"
                                                                            aria-label={text.topicNamePh}
                                                                            placeholder={text.topicNamePh}
                                                                            value={topicDraft.name}
                                                                            onChange={(e) =>
                                                                                setTopicDraft((prev) => ({
                                                                                    ...prev,
                                                                                    name: e.target.value,
                                                                                }))
                                                                            }
                                                                        />
                                                                        <button
                                                                            type="button"
                                                                            className="btn-chip"
                                                                            disabled={topicSaving}
                                                                            onClick={() => saveTopicEdit(id)}
                                                                        >
                                                                            {text.topicSave}
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            className="btn-chip"
                                                                            onClick={() => setEditingTopic("")}
                                                                        >
                                                                            {text.topicCancel}
                                                                        </button>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        {topic.pinned && (
                                                                            <span className="dash-badge is-high">
                                                                                ★
                                                                            </span>
                                                                        )}
                                                                        <strong className="dash-topic-name">
                                                                            {topic.name}
                                                                        </strong>
                                                                        <span className="dash-topic-count">
                                                                            {Number(topic.count) || 0}{" "}
                                                                            {text.topicQuestions}
                                                                        </span>
                                                                        {topic.id && (
                                                                            <>
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn-chip"
                                                                                    disabled={topicSaving}
                                                                                    onClick={() =>
                                                                                        editTopic({
                                                                                            action: "pin",
                                                                                            id,
                                                                                            pinned: !topic.pinned,
                                                                                        })
                                                                                    }
                                                                                >
                                                                                    {topic.pinned
                                                                                        ? text.topicUnpin
                                                                                        : text.topicPin}
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn-chip"
                                                                                    disabled={topicSaving}
                                                                                    onClick={() => {
                                                                                        setEditingTopic(id);
                                                                                        setTopicDraft({
                                                                                            name: topic.name,
                                                                                            summary: topic.summary || "",
                                                                                        });
                                                                                    }}
                                                                                >
                                                                                    {text.topicRename}
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn-chip"
                                                                                    disabled={topicSaving}
                                                                                    onClick={() =>
                                                                                        editTopic({
                                                                                            action: "delete",
                                                                                            id,
                                                                                        })
                                                                                    }
                                                                                >
                                                                                    {text.topicDelete}
                                                                                </button>
                                                                            </>
                                                                        )}
                                                                    </>
                                                                )}
                                                            </div>
                                                            {isEditing && (
                                                                <input
                                                                    type="text"
                                                                    className="dash-teacher-input"
                                                                    aria-label={text.topicSummaryPh}
                                                                    placeholder={text.topicSummaryPh}
                                                                    value={topicDraft.summary}
                                                                    onChange={(e) =>
                                                                        setTopicDraft((prev) => ({
                                                                            ...prev,
                                                                            summary: e.target.value,
                                                                        }))
                                                                    }
                                                                />
                                                            )}
                                                            {topic.summary && !isEditing && (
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
                                                    );
                                                })}
                                            </div>
                                            <div className="dash-topics-meta">
                                                {topicMetaText}
                                            </div>
                                        </>
                                    )}
                                </section>
                                </div>
                            )}

                            {activeView === "alerts" && (
                                <div className="dash-view">
                                <section className="dash-card dash-alerts">
                                    <div className="dash-card-head">
                                        <h2>{text.alertsTitle}</h2>
                                        <span>{text.alertsHint}</span>
                                    </div>
                                    <div className="dash-topics-controls">
                                        <label className="dash-date-field">
                                            <span>{text.alertFilterLabel}</span>
                                            <select
                                                aria-label={text.alertFilterLabel}
                                                value={alertLevel}
                                                onChange={(e) =>
                                                    reloadAlerts(
                                                        e.target.value as
                                                            | ""
                                                            | "high"
                                                            | "medium"
                                                    )
                                                }
                                            >
                                                <option value="">
                                                    {text.alertLevelAll} ({alertCounts.pending})
                                                </option>
                                                <option value="high">
                                                    {text.alertLevelHigh} ({alertCounts.high})
                                                </option>
                                                <option value="medium">
                                                    {text.alertLevelMedium} ({alertCounts.medium})
                                                </option>
                                            </select>
                                        </label>
                                        <button
                                            type="button"
                                            className="btn-chip"
                                            onClick={exportAlerts}
                                            disabled={alerts.length === 0}
                                        >
                                            {text.exportAlerts}
                                        </button>
                                    </div>
                                    {alertCounts.byCategory.length > 0 && (
                                        <div className="dash-raw-types">
                                            <span className="dash-topic-summary">
                                                {text.alertByCategory}:
                                            </span>
                                            {alertCounts.byCategory.map((row) => (
                                                <span
                                                    className="dash-tag"
                                                    key={row.category || "other"}
                                                >
                                                    {row.category || "other"}
                                                    <b>{row.count}</b>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    {pendingAlerts.length === 0 ? (
                                        <div className="dash-empty">{text.noAlerts}</div>
                                    ) : (
                                        <div className="dash-alert-list">
                                            {pendingAlerts.slice(0, 20).map(renderAlertItem)}
                                        </div>
                                    )}
                                </section>
                                </div>
                            )}

                            {activeView === "report" && (
                                <div className="dash-view">
                                <ReportPanel
                                    token={context?.token}
                                    lang={lang}
                                    classes={classes}
                                />
                                </div>
                            )}

                            {activeView === "modelkey" && (
                                <div className="dash-view">
                                <ModelKeyPanel token={context?.token} lang={lang} />
                                </div>
                            )}

                            {activeView === "classes" && isAdmin && (
                                <div className="dash-view">
                                    <ClassManagerPanel
                                        token={context?.token}
                                        lang={lang}
                                        classes={classes}
                                        onChanged={(next) => {
                                            setClasses(next);
                                            if (topicClass && !next.includes(topicClass)) {
                                                setTopicClass("");
                                            }
                                            if (
                                                highlightClass &&
                                                !next.includes(highlightClass)
                                            ) {
                                                setHighlightClass("");
                                            }
                                        }}
                                    />
                                </div>
                            )}

                            {activeView === "teachers" && isAdmin && (
                                <div className="dash-view">
                                    <section className="dash-card dash-teachers">
                                        <div className="dash-card-head">
                                            <h2>{text.teachersTitle}</h2>
                                            <span>{text.teachersHint}</span>
                                        </div>
                                        <div className="dash-class-catalog">
                                            <span>{text.classCatalog}:</span>
                                            {classes.length === 0 ? (
                                                <span className="dash-class-empty">
                                                    {text.classCatalogEmpty}
                                                </span>
                                            ) : (
                                                classes.map((name) => (
                                                    <span className="dash-tag" key={name}>
                                                        {name}
                                                    </span>
                                                ))
                                            )}
                                        </div>
                                        {teacherError && (
                                            <div className="dash-error" role="alert">
                                                {teacherError}
                                            </div>
                                        )}
                                        {teacherNotice && (
                                            <span className="dash-notice">
                                                {teacherNotice}
                                            </span>
                                        )}
                                        {teachers.length === 0 ? (
                                            <div className="dash-empty">
                                                {text.teachersEmpty}
                                            </div>
                                        ) : (
                                            <div className="dash-teacher-list">
                                                {teachers.map((teacher) => {
                                                    const name = `${teacher.firstName || ""} ${teacher.lastName || ""}`.trim();
                                                    return (
                                                        <div
                                                            className="dash-teacher-row"
                                                            key={teacher.id}
                                                        >
                                                            <div className="dash-teacher-who">
                                                                <strong>
                                                                    {teacher.username}
                                                                </strong>
                                                                {name && (
                                                                    <span>{name}</span>
                                                                )}
                                                                <span className="dash-teacher-assigned">
                                                                    {teacher.classes.length
                                                                        ? `${text.teachersAssigned}: ${teacher.classes.join(", ")}`
                                                                        : text.teachersNone}
                                                                </span>
                                                            </div>
                                                            <input
                                                                type="text"
                                                                className="dash-teacher-input"
                                                                aria-label={`${text.classLabel} · ${teacher.username}`}
                                                                placeholder={
                                                                    text.teachersClassPh
                                                                }
                                                                value={
                                                                    teacherDrafts[
                                                                        teacher.id
                                                                    ] || ""
                                                                }
                                                                onChange={(e) =>
                                                                    setTeacherDrafts(
                                                                        (prev) => ({
                                                                            ...prev,
                                                                            [teacher.id]:
                                                                                e.target
                                                                                    .value,
                                                                        })
                                                                    )
                                                                }
                                                            />
                                                            <button
                                                                type="button"
                                                                className="btn-chip"
                                                                disabled={
                                                                    busyTeacher ===
                                                                    teacher.id
                                                                }
                                                                onClick={() =>
                                                                    saveTeacherClasses(
                                                                        teacher
                                                                    )
                                                                }
                                                            >
                                                                {busyTeacher ===
                                                                teacher.id
                                                                    ? text.teachersSaving
                                                                    : text.teachersSave}
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </section>
                                </div>
                            )}

                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

