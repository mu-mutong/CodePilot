import React, { useCallback, useEffect, useMemo, useState } from "react";

import {
    apiDeleteClass,
    apiDeleteModelKey,
    apiCreateClass,
    apiGetReport,
    apiGetStudents,
    apiGetStudentSummary,
    apiGetModelKey,
    apiGetTrends,
    apiRenameClass,
    apiSaveModelKey,
    apiTestModelKey,
} from "../api/admin-api";
import { downloadText } from "./codepilot/export";
import {
    buildWeeklyReportMarkdown,
    defaultTopicRange,
    detectTopicPreset,
    formatDateInput,
    isValidTopicRange,
    percentChange,
    topicPresetRange,
    type EntryBucket,
    type StudentRow,
    type TopicPreset,
    type TrendPoint,
    type WeeklyReportData,
} from "./dashboard-utils";

type Lang = "zh" | "en";

const splitClasses = (value: string): string[] =>
    value
        .split(/[,，;；\n]/)
        .map((part) => part.replace(/\s+/g, " ").trim())
        .filter(Boolean);

const rangeDefaults = () => {
    const week = defaultTopicRange();
    const now = new Date();
    const monthStart = formatDateInput(
        new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)
    );
    return { week, monthStart };
};

const useRangeControl = (
    lang: Lang,
    classes: string[],
    texts: { from: string; to: string; classLabel: string; classAll: string }
) => {
    const [preset, setPreset] = useState<TopicPreset>("week");
    const [range, setRange] = useState(() => defaultTopicRange());
    const [className, setClassName] = useState("");
    const rangeLabel = {
        week: lang === "en" ? "Weekly" : "每周",
        month: lang === "en" ? "Monthly" : "每月",
    };
    const controls = (
        <div className="dash-topics-controls">
            <div
                className="dash-topics-presets"
                role="group"
                aria-label={lang === "en" ? "Quick date range" : "时间范围快捷选择"}
            >
                {(["week", "month"] as const).map((p) => (
                    <button
                        key={p}
                        type="button"
                        className={
                            "btn-chip dash-preset" +
                            (preset === p ? " is-active" : "")
                        }
                        aria-pressed={preset === p}
                        onClick={() => {
                            const next = topicPresetRange(p);
                            setPreset(p);
                            setRange(next);
                        }}
                    >
                        {rangeLabel[p]}
                    </button>
                ))}
            </div>
            <label className="dash-date-field">
                <span>{texts.from}</span>
                <input
                    type="date"
                    aria-label={texts.from}
                    value={range.from}
                    max={range.to || undefined}
                    onChange={(e) => {
                        setPreset("custom");
                        setRange((prev) => ({ ...prev, from: e.target.value }));
                    }}
                />
            </label>
            <label className="dash-date-field">
                <span>{texts.to}</span>
                <input
                    type="date"
                    aria-label={texts.to}
                    value={range.to}
                    min={range.from || undefined}
                    onChange={(e) => {
                        setPreset("custom");
                        setRange((prev) => ({ ...prev, to: e.target.value }));
                    }}
                />
            </label>
            <label className="dash-date-field dash-class-field">
                <span>{texts.classLabel}</span>
                <select
                    aria-label={texts.classLabel}
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                >
                    <option value="">{texts.classAll}</option>
                    {classes.map((name) => (
                        <option value={name} key={name}>
                            {name}
                        </option>
                    ))}
                </select>
            </label>
        </div>
    );
    return { preset, setPreset, range, className, setRange, controls };
};

/* ==========================================================================
 *  个人大模型 API Key 设置（管理员 / 教师均可用）
 * ========================================================================== */
export const ModelKeyPanel = ({
    token,
    lang,
}: {
    token?: string | null;
    lang: Lang;
}) => {
    const t =
        lang === "en"
            ? {
                  title: "Personal model API key",
                  hint: "Used for your own generations and topic distillation when set; otherwise the platform key is used",
                  hasKey: "Configured",
                  noKey: "Not configured",
                  placeholder: "Paste your DeepSeek API key",
                  save: "Save key",
                  saving: "Saving…",
                  test: "Test connection",
                  testing: "Testing…",
                  remove: "Remove key",
                  saved: "Key saved",
                  removed: "Key removed",
                  saveFailed: "Could not save the key — check its format (8–200 chars, no spaces)",
                  testOk: "Connection OK · {model} · {ms} ms",
                  testFailed: "Connection failed — check the key or network",
                  loadFailed: "Could not load key status",
                  empty: "Enter an API key first",
                  masked: "Stored key: {preview}",
                  updated: "Updated at {time}",
              }
            : {
                  title: "个人大模型 API Key",
                  hint: "配置后你发起的生成与知识点提炼会优先使用个人 Key，否则使用平台 Key",
                  hasKey: "已配置",
                  noKey: "未配置",
                  placeholder: "粘贴你的 DeepSeek API Key",
                  save: "保存 Key",
                  saving: "保存中…",
                  test: "测试连通性",
                  testing: "测试中…",
                  remove: "清除 Key",
                  saved: "Key 已保存",
                  removed: "Key 已清除",
                  saveFailed: "保存失败，请检查格式（8-200 位且不含空白字符）",
                  testOk: "连接成功 · {model} · {ms} ms",
                  testFailed: "连接失败，请检查 Key 是否有效或网络是否可达",
                  loadFailed: "Key 状态加载失败",
                  empty: "请先填写 API Key",
                  masked: "已保存：{preview}",
                  updated: "更新于 {time}",
              };
    const [loading, setLoading] = useState(true);
    const [hasKey, setHasKey] = useState(false);
    const [preview, setPreview] = useState("");
    const [updatedAt, setUpdatedAt] = useState<string | null>(null);
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState<"" | "save" | "test" | "remove" | "load">(
        ""
    );
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");

    const apply = (data: any) => {
        setHasKey(!!data?.hasKey);
        setPreview(typeof data?.preview === "string" ? data.preview : "");
        setUpdatedAt(data?.updatedAt || null);
    };

    const load = useCallback(async () => {
        if (!token) return;
        setBusy("load");
        setError("");
        try {
            const res = await apiGetModelKey(token);
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("load failed");
            apply(data);
        } catch (err) {
            setError(t.loadFailed);
        } finally {
            setBusy("");
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, lang]);

    useEffect(() => {
        load();
    }, [load]);

    const flash = (message: string) => {
        setNotice(message);
        window.setTimeout(() => setNotice(""), 2600);
    };

    const save = async () => {
        if (!token || busy) return;
        setError("");
        if (!draft.trim()) {
            setError(t.empty);
            return;
        }
        setBusy("save");
        try {
            const res = await apiSaveModelKey(token, draft.trim());
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("save failed");
            apply(data);
            setDraft("");
            flash(t.saved);
        } catch (err) {
            setError(t.saveFailed);
        } finally {
            setBusy("");
        }
    };

    const test = async () => {
        if (!token || busy) return;
        setError("");
        setBusy("test");
        try {
            const res = await apiTestModelKey(token, draft.trim() || undefined);
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("test failed");
            flash(
                t.testOk
                    .replace("{model}", String(data?.model || "model"))
                    .replace("{ms}", String(data?.latencyMs || 0))
            );
        } catch (err) {
            setError(t.testFailed);
        } finally {
            setBusy("");
        }
    };

    const remove = async () => {
        if (!token || busy) return;
        setError("");
        setBusy("remove");
        try {
            const res = await apiDeleteModelKey(token);
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("remove failed");
            apply(data);
            flash(t.removed);
        } catch (err) {
            setError(t.saveFailed);
        } finally {
            setBusy("");
        }
    };

    return (
        <section className="dash-card dash-model-key">
            <div className="dash-card-head">
                <h2>{t.title}</h2>
                <span>{t.hint}</span>
            </div>
            {loading ? (
                <div className="dash-empty">{lang === "en" ? "Loading…" : "加载中…"}</div>
            ) : (
                <>
                    <div className="dash-model-key-status">
                        <span
                            className={
                                "dash-badge " + (hasKey ? "is-high" : "is-other")
                            }
                        >
                            {hasKey ? t.hasKey : t.noKey}
                        </span>
                        {hasKey && preview && (
                            <span className="dash-topic-summary">
                                {t.masked.replace("{preview}", preview)}
                            </span>
                        )}
                        {hasKey && updatedAt && (
                            <span className="dash-topic-summary">
                                {t.updated
                                    .replace("{time}", new Date(updatedAt).toLocaleString())}
                            </span>
                        )}
                        {notice && <span className="dash-notice">{notice}</span>}
                    </div>
                    {error && (
                        <div className="dash-error" role="alert">
                            {error}
                        </div>
                    )}
                    <div className="dash-model-key-row">
                        <input
                            type="password"
                            className="dash-teacher-input"
                            aria-label={t.title}
                            autoComplete="off"
                            placeholder={t.placeholder}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                        />
                        <button
                            type="button"
                            className="btn-chip"
                            disabled={!!busy}
                            onClick={save}
                        >
                            {busy === "save" ? t.saving : t.save}
                        </button>
                        <button
                            type="button"
                            className="btn-chip"
                            disabled={!!busy}
                            onClick={test}
                        >
                            {busy === "test" ? t.testing : t.test}
                        </button>
                        {hasKey && (
                            <button
                                type="button"
                                className="btn-chip"
                                disabled={!!busy}
                                onClick={remove}
                            >
                                {t.remove}
                            </button>
                        )}
                    </div>
                </>
            )}
        </section>
    );
};

/* ==========================================================================
 *  班级实体管理（仅管理员）：新建 / 改名 / 删除
 * ========================================================================== */
export const ClassManagerPanel = ({
    token,
    lang,
    classes,
    onChanged,
}: {
    token?: string | null;
    lang: Lang;
    classes: string[];
    onChanged: (classes: string[]) => void;
}) => {
    const t =
        lang === "en"
            ? {
                  title: "Class management",
                  hint: "Create, rename or delete classes; renaming updates students and teachers",
                  placeholder: "New class name",
                  add: "Add class",
                  rename: "Rename",
                  save: "Save",
                  cancel: "Cancel",
                  remove: "Delete",
                  added: "Class added",
                  renamed: "Class renamed",
                  removed: "Class deleted",
                  failed: "Operation failed — the class may still be in use or already exist",
                  empty: "No classes yet",
              }
            : {
                  title: "班级管理",
                  hint: "新建、改名或删除班级；改名会同步更新学生与教师",
                  placeholder: "新班级名称",
                  add: "新建班级",
                  rename: "改名",
                  save: "保存",
                  cancel: "取消",
                  remove: "删除",
                  added: "班级已新建",
                  renamed: "班级已改名",
                  removed: "班级已删除",
                  failed: "操作失败：班级可能仍被占用或已存在",
                  empty: "暂无班级",
              };
    const [newName, setNewName] = useState("");
    const [editing, setEditing] = useState("");
    const [editValue, setEditValue] = useState("");
    const [busy, setBusy] = useState("");
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");

    const flash = (message: string) => {
        setNotice(message);
        window.setTimeout(() => setNotice(""), 2400);
    };

    const run = async (
        key: string,
        request: () => Promise<Response>,
        successMessage: string
    ) => {
        if (!token || busy) return;
        setBusy(key);
        setError("");
        try {
            const res = await request();
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("failed");
            if (Array.isArray(data.classes)) onChanged(data.classes);
            flash(successMessage);
            return true;
        } catch (err) {
            setError(t.failed);
            return false;
        } finally {
            setBusy("");
        }
    };

    const add = async () => {
        const name = newName.trim();
        if (!name) return;
        const ok = await run(
            "add",
            () => apiCreateClass(token, name),
            t.added
        );
        if (ok) setNewName("");
    };

    const saveRename = async (from: string) => {
        const to = editValue.trim();
        if (!to || to === from) {
            setEditing("");
            return;
        }
        const ok = await run(
            `rename:${from}`,
            () => apiRenameClass(token, from, to),
            t.renamed
        );
        if (ok) setEditing("");
    };

    return (
        <section className="dash-card dash-classes-admin">
            <div className="dash-card-head">
                <h2>{t.title}</h2>
                <span>{t.hint}</span>
            </div>
            {error && (
                <div className="dash-error" role="alert">
                    {error}
                </div>
            )}
            {notice && <span className="dash-notice">{notice}</span>}
            <div className="dash-model-key-row">
                <input
                    type="text"
                    className="dash-teacher-input"
                    aria-label={t.placeholder}
                    placeholder={t.placeholder}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                />
                <button
                    type="button"
                    className="btn-chip"
                    disabled={!!busy || !newName.trim()}
                    onClick={add}
                >
                    {t.add}
                </button>
            </div>
            {classes.length === 0 ? (
                <div className="dash-empty">{t.empty}</div>
            ) : (
                <div className="dash-teacher-list">
                    {classes.map((name) => (
                        <div className="dash-teacher-row" key={name}>
                            {editing === name ? (
                                <>
                                    <input
                                        type="text"
                                        className="dash-teacher-input"
                                        aria-label={`${t.rename} ${name}`}
                                        value={editValue}
                                        onChange={(e) => setEditValue(e.target.value)}
                                    />
                                    <button
                                        type="button"
                                        className="btn-chip"
                                        disabled={!!busy}
                                        onClick={() => saveRename(name)}
                                    >
                                        {t.save}
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-chip"
                                        onClick={() => setEditing("")}
                                    >
                                        {t.cancel}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <div className="dash-teacher-who">
                                        <strong>{name}</strong>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn-chip"
                                        disabled={!!busy}
                                        onClick={() => {
                                            setEditing(name);
                                            setEditValue(name);
                                        }}
                                    >
                                        {t.rename}
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-chip"
                                        disabled={!!busy}
                                        onClick={() =>
                                            run(
                                                `remove:${name}`,
                                                () => apiDeleteClass(token, name),
                                                t.removed
                                            )
                                        }
                                    >
                                        {t.remove}
                                    </button>
                                </>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
};

/* ==========================================================================
 *  看板趋势（按天折线 + 较上期对比）
 * ========================================================================== */
const buildPolyline = (values: number[], width: number, height: number) => {
    const max = Math.max(1, ...values);
    if (values.length === 0) return "";
    if (values.length === 1) return `0,${height / 2} ${width},${height / 2}`;
    return values
        .map((v, i) => {
            const x = (i / (values.length - 1)) * width;
            const y = height - (v / max) * (height - 6) - 3;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
};

export const TrendsPanel = ({
    token,
    lang,
    classes,
}: {
    token?: string | null;
    lang: Lang;
    classes: string[];
}) => {
    const t =
        lang === "en"
            ? {
                  title: "Usage trend",
                  hint: "Answers and active students per day, compared with the previous period",
                  from: "Start date",
                  to: "End date",
                  classLabel: "Class",
                  classAll: "All classes",
                  responses: "Answers",
                  students: "Active students",
                  previous: "Previous period",
                  loading: "Loading trend…",
                  failed: "Could not load the trend",
                  invalid: "Pick a valid date range",
                  empty: "No data in this range",
              }
            : {
                  title: "使用趋势",
                  hint: "按天统计回答数与活跃学生数，并与上一等长周期对比",
                  from: "开始日期",
                  to: "结束日期",
                  classLabel: "班级",
                  classAll: "全部班级",
                  responses: "回答数",
                  students: "活跃学生",
                  previous: "较上期",
                  loading: "正在加载趋势…",
                  failed: "趋势数据加载失败",
                  invalid: "请选择有效的起止日期",
                  empty: "该时间段暂无数据",
              };
    const { range, className, controls } = useRangeControl(lang, classes, t);
    const [days, setDays] = useState<TrendPoint[]>([]);
    const [totals, setTotals] = useState({ responses: 0, students: 0 });
    const [previous, setPrevious] = useState({ responses: 0, students: 0 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        if (!token) return;
        if (!isValidTopicRange(range)) {
            setError(t.invalid);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const res = await apiGetTrends(token, {
                from: range.from,
                to: range.to,
                className,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("failed");
            setDays(Array.isArray(data.days) ? data.days : []);
            setTotals({
                responses: Number(data.totals?.responses) || 0,
                students: Number(data.totals?.students) || 0,
            });
            setPrevious({
                responses: Number(data.previous?.responses) || 0,
                students: Number(data.previous?.students) || 0,
            });
        } catch (err) {
            setError(t.failed);
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, lang, range.from, range.to, className]);

    useEffect(() => {
        load();
    }, [load]);

    const responseLine = useMemo(
        () => buildPolyline(days.map((d) => Number(d.responses) || 0), 320, 110),
        [days]
    );
    const studentLine = useMemo(
        () => buildPolyline(days.map((d) => Number(d.students) || 0), 320, 110),
        [days]
    );
    const responseChange = percentChange(totals.responses, previous.responses);
    const studentChange = percentChange(totals.students, previous.students);
    const hasData = days.some((d) => d.responses > 0 || d.students > 0);

    const renderChange = (value: number | null) => {
        if (value === null) return "—";
        const cls = value > 0 ? "is-up" : value < 0 ? "is-down" : "";
        return (
            <span className={`dash-trend-change ${cls}`}>
                {value > 0 ? `+${value}%` : `${value}%`}
            </span>
        );
    };

    return (
        <section className="dash-card dash-trends">
            <div className="dash-card-head">
                <h2>{t.title}</h2>
                <span>{t.hint}</span>
            </div>
            {controls}
            {loading ? (
                <div className="dash-empty">{t.loading}</div>
            ) : error ? (
                <div className="dash-empty dash-topics-error" role="alert">
                    {error}
                </div>
            ) : (
                <>
                    <div className="dash-trend-summary">
                        <div className="dash-trend-stat">
                            <span>{t.responses}</span>
                            <strong>{totals.responses}</strong>
                            <span className="dash-trend-prev">
                                {t.previous}: {previous.responses} {renderChange(responseChange)}
                            </span>
                        </div>
                        <div className="dash-trend-stat">
                            <span>{t.students}</span>
                            <strong>{totals.students}</strong>
                            <span className="dash-trend-prev">
                                {t.previous}: {previous.students} {renderChange(studentChange)}
                            </span>
                        </div>
                    </div>
                    {!hasData ? (
                        <div className="dash-empty">{t.empty}</div>
                    ) : (
                        <div className="dash-trend-chart">
                            <svg
                                viewBox="0 0 320 110"
                                role="img"
                                aria-label={t.title}
                                preserveAspectRatio="none"
                            >
                                <polyline
                                    className="dash-trend-line is-responses"
                                    fill="none"
                                    points={responseLine}
                                />
                                <polyline
                                    className="dash-trend-line is-students"
                                    fill="none"
                                    points={studentLine}
                                />
                            </svg>
                            <div className="dash-trend-axis">
                                <span>{days[0]?.date || ""}</span>
                                <span>{days[days.length - 1]?.date || ""}</span>
                            </div>
                        </div>
                    )}
                </>
            )}
        </section>
    );
};

/* ==========================================================================
 *  学生明细下钻
 * ========================================================================== */
export const StudentsPanel = ({
    token,
    lang,
    classes,
}: {
    token?: string | null;
    lang: Lang;
    classes: string[];
}) => {
    const t =
        lang === "en"
            ? {
                  title: "Students",
                  hint: "Click a student to see their activity, ratings and recent questions",
                  from: "Start date",
                  to: "End date",
                  classLabel: "Class",
                  classAll: "All classes",
                  answers: "answers",
                  rated: "rated",
                  low: "low-rated",
                  alerts: "pending alerts",
                  loading: "Loading students…",
                  failed: "Could not load students",
                  invalid: "Pick a valid date range",
                  empty: "No students",
                  summary: "Student detail",
                  avgRating: "Average rating",
                  byType: "Answer types",
                  recent: "Recent questions",
                  noAnswer: "No answer",
                  close: "Close",
              }
            : {
                  title: "学生明细",
                  hint: "点击学生查看其使用统计、评分与最近提问",
                  from: "开始日期",
                  to: "结束日期",
                  classLabel: "班级",
                  classAll: "全部班级",
                  answers: "条回答",
                  rated: "已评分",
                  low: "低分",
                  alerts: "待处理预警",
                  loading: "正在加载学生列表…",
                  failed: "学生列表加载失败",
                  invalid: "请选择有效的起止日期",
                  empty: "暂无学生",
                  summary: "学生详情",
                  avgRating: "平均评分",
                  byType: "回答类型",
                  recent: "最近提问",
                  noAnswer: "未回答",
                  close: "关闭",
              };
    const { range, className, controls } = useRangeControl(lang, classes, t);
    const [rows, setRows] = useState<StudentRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [selected, setSelected] = useState<StudentRow | null>(null);
    const [detail, setDetail] = useState<any | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);

    const load = useCallback(async () => {
        if (!token) return;
        if (!isValidTopicRange(range)) {
            setError(t.invalid);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const res = await apiGetStudents(token, {
                from: range.from,
                to: range.to,
                className,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) throw new Error("failed");
            setRows(Array.isArray(data.students) ? data.students : []);
        } catch (err) {
            setError(t.failed);
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, lang, range.from, range.to, className]);

    useEffect(() => {
        load();
    }, [load]);

    const openStudent = async (row: StudentRow) => {
        if (!token) return;
        setSelected(row);
        setDetail(null);
        setDetailLoading(true);
        try {
            const res = await apiGetStudentSummary(token, row.id, {
                from: range.from,
                to: range.to,
                className,
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data?.success) setDetail(data);
        } catch (err) {
            setDetail(null);
        } finally {
            setDetailLoading(false);
        }
    };

    return (
        <section className="dash-card dash-students">
            <div className="dash-card-head">
                <h2>{t.title}</h2>
                <span>{t.hint}</span>
            </div>
            {controls}
            {loading ? (
                <div className="dash-empty">{t.loading}</div>
            ) : error ? (
                <div className="dash-empty dash-topics-error" role="alert">
                    {error}
                </div>
            ) : rows.length === 0 ? (
                <div className="dash-empty">{t.empty}</div>
            ) : (
                <div className="dash-student-table">
                    {rows.slice(0, 40).map((row) => {
                        const name = `${row.firstName || ""} ${row.lastName || ""}`.trim();
                        return (
                            <button
                                type="button"
                                key={row.id}
                                className={
                                    "dash-student-row" +
                                    (selected?.id === row.id ? " is-active" : "")
                                }
                                onClick={() => openStudent(row)}
                            >
                                <span className="dash-student-who">
                                    <strong>{row.username}</strong>
                                    {name ? ` · ${name}` : ""}
                                    {row.className ? ` · ${row.className}` : ""}
                                </span>
                                <span className="dash-student-meta">
                                    {row.total} {t.answers} · {t.rated}{" "}
                                    {row.ratedCount || 0} · {t.low} {row.lowCount || 0}
                                    {row.alertsPending
                                        ? ` · ${t.alerts} ${row.alertsPending}`
                                        : ""}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}
            {selected && (
                <div className="dash-student-detail">
                    <div className="dash-student-detail-head">
                        <strong>
                            {t.summary}: {selected.username}
                        </strong>
                        <button
                            type="button"
                            className="btn-chip"
                            onClick={() => {
                                setSelected(null);
                                setDetail(null);
                            }}
                        >
                            {t.close}
                        </button>
                    </div>
                    {detailLoading ? (
                        <div className="dash-empty">{t.loading}</div>
                    ) : detail ? (
                        <>
                            <div className="dash-trend-summary">
                                <div className="dash-trend-stat">
                                    <span>{t.answers}</span>
                                    <strong>{detail.stats?.total || 0}</strong>
                                </div>
                                <div className="dash-trend-stat">
                                    <span>{t.rated}</span>
                                    <strong>{detail.stats?.ratedCount || 0}</strong>
                                </div>
                                <div className="dash-trend-stat">
                                    <span>{t.avgRating}</span>
                                    <strong>{detail.stats?.avgRating || 0}</strong>
                                </div>
                                <div className="dash-trend-stat">
                                    <span>{t.alerts}</span>
                                    <strong>{detail.stats?.pendingAlerts || 0}</strong>
                                </div>
                            </div>
                            {Array.isArray(detail.stats?.byType) &&
                                detail.stats.byType.length > 0 && (
                                    <div className="dash-raw-types">
                                        {detail.stats.byType.map((row: any) => (
                                            <span className="dash-tag" key={row.type}>
                                                {row.type}
                                                <b>{row.count}</b>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            {Array.isArray(detail.recent) && detail.recent.length > 0 && (
                                <ul className="dash-recent-list">
                                    {detail.recent.map((item: any) => (
                                        <li key={item.id}>
                                            <span className="dash-recent-time">
                                                {item.time
                                                    ? new Date(item.time).toLocaleString()
                                                    : ""}
                                            </span>
                                            <span className="dash-recent-q">
                                                {item.question || "—"}
                                            </span>
                                            <span className="dash-recent-rating">
                                                {item.rating
                                                    ? `${item.rating}★`
                                                    : t.noAnswer}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </>
                    ) : (
                        <div className="dash-empty">{t.failed}</div>
                    )}
                </div>
            )}
        </section>
    );
};

/* ==========================================================================
 *  周报生成与导出
 * ========================================================================== */
export const ReportPanel = ({
    token,
    lang,
    classes,
}: {
    token?: string | null;
    lang: Lang;
    classes: string[];
}) => {
    const t =
        lang === "en"
            ? {
                  title: "Weekly report",
                  hint: "Generate a summary for the selected range and download it as Markdown",
                  from: "Start date",
                  to: "End date",
                  classLabel: "Class",
                  classAll: "All classes",
                  generate: "Generate report",
                  generating: "Generating…",
                  download: "Download Markdown",
                  failed: "Could not generate the report",
                  invalid: "Pick a valid date range",
                  ready: "Report ready",
                  preview: "Preview",
              }
            : {
                  title: "教学周报",
                  hint: "按所选时间范围与班级生成周报摘要，可下载为 Markdown",
                  from: "开始日期",
                  to: "结束日期",
                  classLabel: "班级",
                  classAll: "全部班级",
                  generate: "生成周报",
                  generating: "生成中…",
                  download: "下载 Markdown",
                  failed: "周报生成失败",
                  invalid: "请选择有效的起止日期",
                  ready: "周报已生成",
                  preview: "预览",
              };
    const { range, className, controls } = useRangeControl(lang, classes, t);
    const [data, setData] = useState<WeeklyReportData | null>(null);
    const [markdown, setMarkdown] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const generate = async () => {
        if (!token || loading) return;
        if (!isValidTopicRange(range)) {
            setError(t.invalid);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const res = await apiGetReport(token, {
                from: range.from,
                to: range.to,
                className,
                lang,
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json?.success || !json.report) throw new Error("failed");
            const report: WeeklyReportData = json.report;
            setData(report);
            setMarkdown(buildWeeklyReportMarkdown(report, lang));
            setNotice(t.ready);
            window.setTimeout(() => setNotice(""), 2400);
        } catch (err) {
            setError(t.failed);
        } finally {
            setLoading(false);
        }
    };

    const download = () => {
        if (!markdown) return;
        downloadText(
            `codepilot-report-${range.from}_${range.to}.md`,
            markdown,
            "text/markdown;charset=utf-8"
        );
    };

    return (
        <section className="dash-card dash-report">
            <div className="dash-card-head">
                <h2>{t.title}</h2>
                <span>{t.hint}</span>
            </div>
            {controls}
            <div className="dash-topics-controls">
                <button
                    type="button"
                    className="btn-chip dash-topics-apply"
                    disabled={loading}
                    onClick={generate}
                >
                    {loading ? t.generating : t.generate}
                </button>
                <button
                    type="button"
                    className="btn-chip"
                    disabled={!markdown}
                    onClick={download}
                >
                    {t.download}
                </button>
                {notice && <span className="dash-notice">{notice}</span>}
            </div>
            {error && (
                <div className="dash-error" role="alert">
                    {error}
                </div>
            )}
            {data && markdown && (
                <ReportPreview report={data} lang={lang} onDownload={download} />
            )}
        </section>
    );
};

/* ==========================================================================
 *  教学周报可视化预览：只展示精选内容，完整明细通过 Markdown 导出
 * ========================================================================== */
const ReportPreview = ({
    report,
    lang,
    onDownload,
}: {
    report: WeeklyReportData;
    lang: Lang;
    onDownload: () => void;
}) => {
    const zh = lang !== "en";
    const s = report.summary;
    const buckets = report.buckets || ({} as Record<EntryBucket, number>);
    const bucketKeys: EntryBucket[] = ["ask", "read", "diag", "other"];
    const bucketLabel: Record<EntryBucket, string> = zh
        ? {
              ask: "概念问答",
              read: "代码理解",
              diag: "错误诊断",
              other: "其他类型",
          }
        : {
              ask: "Concept Q&A",
              read: "Code Reading",
              diag: "Error Diagnosis",
              other: "Other",
          };
    const maxBucket = Math.max(
        1,
        ...bucketKeys.map((k) => Number(buckets[k]) || 0)
    );
    const days = report.days || [];
    const responseLine = buildPolyline(
        days.map((d) => Number(d.responses) || 0),
        320,
        96
    );
    const highItems = report.highlights?.high || [];
    const lowItems = report.highlights?.low || [];
    const alerts = report.alerts || [];
    const topics = report.topics?.topics || [];
    const maxTopic = Math.max(1, ...topics.map((t) => Number(t.count) || 0));
    const generatedAt = report.generatedAt
        ? new Date(report.generatedAt).toLocaleString(
              zh ? "zh-CN" : "en-US",
              { hour: "2-digit", minute: "2-digit" }
          )
        : "";
    const shortTime = (value?: string) =>
        value
            ? new Date(value).toLocaleDateString(zh ? "zh-CN" : "en-US")
            : "";

    return (
        <div className="dash-report-preview">
            <div className="rp-hero">
                <div>
                    <h3>
                        {zh ? "CodePilot 教学周报" : "CodePilot Weekly Teaching Report"}
                    </h3>
                    <p>
                        {report.range.from} ~ {report.range.to} ·{" "}
                        {report.class || (zh ? "全部班级" : "All classes")}
                    </p>
                </div>
                <div className="rp-hero-meta">
                    <span className="rp-hero-chip">
                        {zh ? "回答" : "Answers"} {s.total}
                    </span>
                    <span className="rp-hero-chip">
                        {zh ? "活跃学生" : "Active"} {s.activeStudents}
                    </span>
                    {generatedAt && (
                        <span className="rp-hero-chip">
                            {zh ? "生成于" : "Generated"} {generatedAt}
                        </span>
                    )}
                </div>
            </div>

            <div className="rp-kpis">
                <div className="rp-kpi">
                    <span>{zh ? "回答总数" : "Total answers"}</span>
                    <strong>{s.total}</strong>
                    <em>
                        {zh ? "活跃学生" : "Active students"} {s.activeStudents}
                    </em>
                </div>
                <div className="rp-kpi">
                    <span>{zh ? "平均评分" : "Average rating"}</span>
                    <strong>{s.avgRating}</strong>
                    <em>
                        {s.rated} {zh ? "条已评分" : "rated"}
                    </em>
                </div>
                <div className="rp-kpi">
                    <span>{zh ? "高分 / 低分" : "High / low rated"}</span>
                    <strong>
                        {s.high} / {s.low}
                    </strong>
                    <em>{zh ? "4-5 星 / 1-2 星" : "4-5 stars / 1-2 stars"}</em>
                </div>
                <div className="rp-kpi">
                    <span>{zh ? "待处理预警" : "Pending alerts"}</span>
                    <strong>{s.pendingAlerts}</strong>
                    <em>
                        {zh ? "高优先级" : "High priority"} {s.highAlerts}
                    </em>
                </div>
            </div>

            <div className="rp-grid">
                <section className="rp-section">
                    <h4>
                        {zh ? "回答类型分布" : "Answer types"}
                        <span>{zh ? "全部入口" : "All entries"}</span>
                    </h4>
                    <div className="rp-bars">
                        {bucketKeys.map((key, index) => {
                            const value = Number(buckets[key]) || 0;
                            return (
                                <div className="rp-bar-row" key={key}>
                                    <span>{bucketLabel[key]}</span>
                                    <span className="rp-bar-track">
                                        <span
                                            className={
                                                "rp-bar-fill" +
                                                (index === 1
                                                    ? " is-teal"
                                                    : index === 2
                                                    ? " is-amber"
                                                    : index === 3
                                                    ? " is-violet"
                                                    : "")
                                            }
                                            style={{
                                                width: `${Math.max(
                                                    3,
                                                    (value / maxBucket) * 100
                                                )}%`,
                                            }}
                                        />
                                    </span>
                                    <b>{value}</b>
                                </div>
                            );
                        })}
                    </div>
                </section>

                <section className="rp-section">
                    <h4>
                        {zh ? "每日趋势" : "Daily trend"}
                        <span>{zh ? "回答数" : "Answers"}</span>
                    </h4>
                    {days.length > 0 ? (
                        <div className="rp-trend">
                            <svg
                                viewBox="0 0 320 96"
                                role="img"
                                aria-label={zh ? "每日趋势" : "Daily trend"}
                                preserveAspectRatio="none"
                            >
                                <polyline
                                    className="dash-trend-line is-responses"
                                    fill="none"
                                    points={responseLine}
                                />
                            </svg>
                            <div className="rp-trend-axis">
                                <span>{days[0]?.date || ""}</span>
                                <span>
                                    {days[days.length - 1]?.date || ""}
                                </span>
                            </div>
                        </div>
                    ) : (
                        <div className="rp-empty">
                            {zh ? "该时间段暂无数据" : "No data in this range"}
                        </div>
                    )}
                </section>

                <section className="rp-section">
                    <h4>
                        {zh ? "活跃学生 Top 5" : "Top 5 active students"}
                        <span>{zh ? "按回答数" : "By answers"}</span>
                    </h4>
                    {report.topStudents && report.topStudents.length > 0 ? (
                        <div className="rp-list">
                            {report.topStudents.slice(0, 5).map((st, i) => (
                                <div className="rp-list-row" key={i}>
                                    <span className="rp-list-rank">{i + 1}</span>
                                    <strong>
                                        {st.username || st.name || "—"}
                                    </strong>
                                    {st.className && (
                                        <span className="rp-list-code">
                                            {st.className}
                                        </span>
                                    )}
                                    <span className="rp-list-count">
                                        {st.count} {zh ? "条回答" : "answers"}
                                    </span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="rp-empty">
                            {zh ? "暂无活跃学生" : "No active students"}
                        </div>
                    )}
                </section>

                {(highItems.length > 0 || lowItems.length > 0) && (
                    <section className="rp-section">
                        <h4>
                            {zh ? "高分 / 低分精选" : "Selected rated answers"}
                            <span>
                                {zh ? "最多各 2 条" : "Up to 2 each"}
                            </span>
                        </h4>
                        <div className="rp-hl">
                            {highItems.slice(0, 2).map((item, i) => (
                                <div className="rp-hl-item" key={`h-${i}`}>
                                    <div className="rp-hl-head">
                                        <span className="rp-hl-score">
                                            ★ {item.rating}
                                        </span>
                                        <span>
                                            {item.username || "—"}
                                            {item.className
                                                ? ` · ${item.className}`
                                                : ""}
                                        </span>
                                    </div>
                                    <div className="rp-hl-q">
                                        {item.question || "—"}
                                    </div>
                                    {item.reason && (
                                        <div className="rp-hl-comment">
                                            “{item.reason}”
                                        </div>
                                    )}
                                </div>
                            ))}
                            {lowItems.slice(0, 2).map((item, i) => (
                                <div className="rp-hl-item" key={`l-${i}`}>
                                    <div className="rp-hl-head">
                                        <span className="rp-hl-score is-low">
                                            ★ {item.rating}
                                        </span>
                                        <span>
                                            {item.username || "—"}
                                            {item.className
                                                ? ` · ${item.className}`
                                                : ""}
                                        </span>
                                    </div>
                                    <div className="rp-hl-q">
                                        {item.question || "—"}
                                    </div>
                                    {item.reason && (
                                        <div className="rp-hl-comment">
                                            “{item.reason}”
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {alerts.length > 0 && (
                    <section className="rp-section">
                        <h4>
                            {zh ? "待处理预警" : "Pending alerts"}
                            <span>
                                {alerts.length} {zh ? "条" : "items"}
                            </span>
                        </h4>
                        <div className="rp-list">
                            {alerts.slice(0, 3).map((a, i) => (
                                <div className="rp-alert" key={i}>
                                    <div className="rp-alert-head">
                                        <span className="rp-tag is-amber">
                                            {a.category || a.entry || "—"}
                                        </span>
                                        <span>
                                            {a.username || a.userName || "—"}
                                        </span>
                                        <span>{shortTime(a.time)}</span>
                                    </div>
                                    <div className="rp-alert-q">
                                        {a.question || "—"}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {topics.length > 0 && (
                    <section className="rp-section">
                        <h4>
                            {zh ? "高频知识点" : "Frequent topics"}
                            <span>
                                {report.topics?.totalQuestions || 0}{" "}
                                {zh ? "条提问" : "questions"}
                            </span>
                        </h4>
                        <div className="rp-bars">
                            {topics.slice(0, 5).map((topic, i) => (
                                <div className="rp-bar-row" key={i}>
                                    <span title={topic.name}>{topic.name}</span>
                                    <span className="rp-bar-track">
                                        <span
                                            className="rp-bar-fill is-violet"
                                            style={{
                                                width: `${Math.max(
                                                    3,
                                                    ((Number(topic.count) || 0) /
                                                        maxTopic) *
                                                        100
                                                )}%`,
                                            }}
                                        />
                                    </span>
                                    <b>{Number(topic.count) || 0}</b>
                                </div>
                            ))}
                        </div>
                    </section>
                )}
            </div>

            <div className="rp-foot">
                <span>
                    {zh
                        ? "以上为周报精选内容；完整明细（全部高亮与预警、表格与全部知识点）请导出 Markdown 查看。"
                        : "This is a curated preview; export the Markdown for the complete details (all highlights, alerts, tables and topics)."}
                </span>
                <button type="button" className="btn-chip" onClick={onDownload}>
                    {zh ? "导出完整 Markdown" : "Export full Markdown"}
                </button>
            </div>
        </div>
    );
};

/* 供后续可能复用的工具导出 */
export { splitClasses, detectTopicPreset, rangeDefaults };
