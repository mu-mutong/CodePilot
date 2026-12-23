import React, {
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import {
    apiDeleteResponse,
    apiInitFollowUp,
    apiInitResponse,
    apiGetBookmarks,
    apiRecentResponses,
    apiSetBookmark,
    apiSetFeedback,
    authLogout,
} from "../api/api";
import { AuthContext, SocketContext } from "../context";
import { Link, useNavigate } from "react-router-dom";

import { Dictionary, Lang, useLang } from "../i18n";
import { LangSwitch } from "./lang-switch";
import { LearningPanel, QuestionHint } from "./learning-panel";
import { DisclaimerComponent } from "./utils/disclaimer";

/* =========================================================================
 * CodePilot 主界面
 * 结构与视觉严格对齐论文原型 demo/dashboard.html：
 *   navbar / dashboard-container / left-panel / main-panel
 *   view-ask | view-read | view-diag + thread + round 卡片
 * 区别只有一点：回答内容来自真实后端（Socket.IO codex 事件 + DeepSeek），
 * 不再使用原型里的静态回答池。
 * ========================================================================= */

import type { Entry, LineNote, RecentItem, Round, Section } from "./codepilot/types";
import {
    answerToHtml,
    escapeHtml,
    inlineHtml,
    leadBoldHtml,
    normalizeSuggestions,
} from "./codepilot/text";
import { highlightCode } from "./codepilot/code";

/* 编辑器体积较大，只有点「编辑代码」时再加载 */
const CodeEditor = React.lazy(() =>
    import("./codepilot/code-editor").then((mod) => ({
        default: mod.CodeEditor,
    }))
);
import {
    matchesQuery,
    recordsToRounds,
} from "./codepilot/history";
import { downloadText, groupToMarkdown } from "./codepilot/export";
import {
    CommentBox,
    InlineComposer,
    PseudoCard,
    RoundCode,
    SampleShowcase,
    StarRating,
    Tips,
} from "./codepilot/widgets";

/* ------------------------------ 入口配置 ------------------------------ */

const ENTRIES: Entry[] = ["ask", "read", "diag"];

const INIT_TYPE: Record<Entry, string> = {
    ask: "ask-question-v2",
    read: "explain-code-v2",
    diag: "help-fix-code-v2",
};

const SOCKET_TYPE: Record<Entry, string> = {
    ask: "ask-question",
    read: "explain-code",
    diag: "fix-code",
};

const REPLY_TYPE: Record<Entry, string> = {
    ask: "ask-question-reply",
    read: "explain-code-reply",
    diag: "",
};

const ENTRY_META_ICONS: Record<
    Entry,
    { iconColor: string; iconPath: string }
> = {
    ask: {
        iconColor: "var(--accent-primary)",
        iconPath:
            "M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z",
    },
    read: {
        iconColor: "#2F5597",
        iconPath: "M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4",
    },
    diag: {
        iconColor: "var(--error)",
        iconPath:
            "M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z",
    },
};

/** 入口文案随界面语言走，图标和配色不变 */
const buildEntryMeta = (copy: Dictionary) => {
    const meta = {} as Record<
        Entry,
        {
            label: string;
            hint: string;
            title: string;
            submitHint: string;
            button: string;
            prompt?: string;
            placeholder: string;
            iconColor: string;
            iconPath: string;
        }
    >;

    ENTRIES.forEach((entry) => {
        meta[entry] = { ...copy.entries[entry], ...ENTRY_META_ICONS[entry] };
    });

    return meta;
};

/* 示例代码：中文界面里 printf 的提示语也用中文，英文界面换成英文 */
const defaultCode = (lang: Lang): Record<"read" | "diag", string> => ({
    read: `typedef struct {
    char name[20];
    int score;
} Student;

void swap(Student *a, Student *b) {
    Student t = *a;
    *a = *b;
    *b = t;
}

void sort(Student arr[], int n) {
    for (int i = 0; i < n - 1; i++)
        for (int j = 0; j < n - 1 - i; j++)
            if (arr[j].score < arr[j + 1].score)
                swap(&arr[j], &arr[j + 1]);
}`,
    diag: `#include <stdio.h>

int main() {
    int n;
    int arr[5];
    printf("${
        lang === "en" ? "How many numbers? " : "请输入数字个数："
    }");
    scanf("%d", n);
    for (int i = 0; i <= n; i++) {
        scanf("%d", &arr[i]);
    }
    return 0;
}`,
});

/* ------------------------------ 主体组件 ------------------------------ */

export const CodePilotAssistant = () => {
    const { context, setContext } = useContext(AuthContext);
    const { socket, setSocket } = useContext(SocketContext);
    const { t, copy, lang } = useLang();
    const navigate = useNavigate();

    /* 退出登录：先通知服务端移除刷新令牌，再断开连接、清空本地登录态 */
    const logoutHandler = () => {
        authLogout(context?.token).finally(() => {
            try {
                socket?.disconnect?.();
            } catch (err) {
                /* 连接已断开时忽略 */
            }
            setSocket?.(null);
            setContext({ token: null, user: null });
            navigate("/login", { replace: true });
        });
    };

    /* 入口文案跟着界面语言走；语言切回来时，没动过的默认输入也跟着换 */
    const ENTRY_META = useMemo(() => buildEntryMeta(copy), [copy]);

    const [active, setActive] = useState<Entry>("ask");
    const [rounds, setRounds] = useState<Record<Entry, Round[]>>({
        ask: [],
        read: [],
        diag: [],
    });
    const [inputs, setInputs] = useState<Record<Entry, string>>({
        ask: copy.defaults.ask,
        read: copy.defaults.read,
        diag: copy.defaults.diag,
    });
    const [codes, setCodes] = useState<Record<Entry, string>>({
        ask: "",
        read: defaultCode(lang).read,
        diag: defaultCode(lang).diag,
    });
    const [folded, setFolded] = useState<Record<string, boolean>>({});
    const [ratings, setRatings] = useState<Record<string, number>>({});
    /* 评分下面的一次性文字评价：写自己的话，不强制 */
    const [comments, setComments] = useState<Record<string, string>>({});
    const [commentDone, setCommentDone] = useState<Record<string, boolean>>({});
    /** 代码区默认按原型只读展示（带语法着色），点「编辑代码」才切成输入框 */
    const [editing, setEditing] = useState<Record<Entry, boolean>>({
        ask: false,
        read: false,
        diag: false,
    });
    /** 每个轮次卡内追问框的草稿（受控），推荐问题点击后写到这里 */
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const [bookmarks, setBookmarks] = useState<Record<string, boolean>>({});
    const [bookmarkBusy, setBookmarkBusy] = useState("");
    const [bookmarkVersion, setBookmarkVersion] = useState(0);
    const [toast, setToast] = useState("");

    const toastTimer = useRef<number | null>(null);
    const handlers = useRef<Map<string, (payload: any) => void>>(new Map());
    const pendingTimers = useRef<number[]>([]);

    /* 切语言时：还没动过的默认输入、默认示例代码跟着换；
       已经打过字或改过代码的，保持用户自己的内容不动 */
    const prevDefaults = useRef(copy.defaults);
    useEffect(() => {
        const before = prevDefaults.current;
        const after = copy.defaults;

        setInputs((prev) => {
            const next = { ...prev };
            ENTRIES.forEach((entry) => {
                if (prev[entry] === before[entry]) next[entry] = after[entry];
            });
            return next;
        });

        prevDefaults.current = after;
    }, [copy.defaults]);

    /* 示例代码里的提示语也有中文（printf 的文案），语言一换就跟着换；
       学生自己改过的代码不覆盖 */
    const prevCodeDefaults = useRef(defaultCode(lang));
    useEffect(() => {
        const before = prevCodeDefaults.current;
        const after = defaultCode(lang);

        setCodes((prev) => {
            const next = { ...prev };
            (["read", "diag"] as const).forEach((entry) => {
                if (prev[entry] === before[entry]) next[entry] = after[entry];
            });
            return next;
        });

        prevCodeDefaults.current = after;
    }, [lang]);

    const showToast = useCallback((message: string) => {
        setToast(message);
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(""), 2200);
    }, []);

    /* 历史记录：登录（或刷新页面）后，把自己数据库里的记录全部还原成对话流。
       默认折叠成一行问题，点开就是当时那份完整回答——不重新请求模型。 */
    const restoredFor = useRef<string | null>(null);
    const [historyCursor, setHistoryCursor] = useState<string | null>(null);
    const [historyHasMore, setHistoryHasMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [search, setSearch] = useState("");

    useEffect(() => {
        let alive = true;
        const token = context?.token;

        if (!token || restoredFor.current === token) return;

        apiRecentResponses(token, { limit: 100 })
            .then(async (res) => {
                const data = await res.json();
                if (!alive || !data?.success || !Array.isArray(data.responses)) {
                    return;
                }

                const { rounds: next, ratings: nextRatings } =
                    recordsToRounds(data.responses);
                const nextFolded: Record<string, boolean> = {};

                /* 历史轮次一律折叠，只留问题那一行 */
                (Object.keys(next) as Entry[]).forEach((entry) => {
                    next[entry].forEach((round) => {
                        nextFolded[round.mainId || round.id] = true;
                    });
                });

                restoredFor.current = token;

                setRounds(next);
                setFolded(nextFolded);
                setRatings((prev) => ({ ...nextRatings, ...prev }));
                setHistoryCursor(data.nextCursor || null);
                setHistoryHasMore(!!data.hasMore);
            })
            .catch(() => {});

        return () => {
            alive = false;
        };
        // 只在拿到 token（登录状态确定）时还原一次，切语言不重新拉
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [context?.token]);

    /* 收藏状态：登录后拉一次，用于在回答下方显示已收藏 */
    useEffect(() => {
        const token = context?.token;
        if (!token) return;
        let alive = true;
        apiGetBookmarks(token)
            .then((res) => res.json())
            .then((data) => {
                if (!alive || !data?.success || !Array.isArray(data.bookmarks)) return;
                const map: Record<string, boolean> = {};
                data.bookmarks.forEach((b: any) => {
                    if (b?.id) map[String(b.id)] = true;
                });
                setBookmarks(map);
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [context?.token]);

    const toggleBookmark = useCallback(
        async (round: Round) => {
            const token = context?.token;
            if (!token || round.reply || bookmarkBusy === round.id) return;
            const next = !bookmarks[round.id];
            setBookmarkBusy(round.id);
            try {
                const res = await apiSetBookmark(token, round.id, next);
                const data = await res.json().catch(() => ({}));
                if (res.ok && data?.success) {
                    setBookmarks((prev) => ({ ...prev, [round.id]: next }));
                    setBookmarkVersion((v) => v + 1);
                    showToast(t(next ? "thread.bookmarked" : "thread.unbookmarked"));
                } else {
                    showToast(t("thread.bookmarkFailed"));
                }
            } catch (err) {
                showToast(t("thread.bookmarkFailed"));
            } finally {
                setBookmarkBusy("");
            }
        },
        [context?.token, bookmarks, bookmarkBusy, showToast, t]
    );

    /* 一个统一的 codex 监听：按 componentId 分发给对应轮次 */
    useEffect(() => {
        if (!socket) return;

        const onCodex = (payload: any) => {
            if (!payload || !payload.componentId) return;
            const handler = handlers.current.get(payload.componentId);
            if (handler) handler(payload);
        };

        socket.on("codex", onCodex);
        return () => {
            socket.off("codex", onCodex);
        };
    }, [socket]);

    useEffect(
        () => () => {
            pendingTimers.current.forEach((t) => window.clearTimeout(t));
        },
        []
    );

    const patchRound = useCallback(
        (entry: Entry, id: string, patch: Partial<Round>) => {
            setRounds((prev) => ({
                ...prev,
                [entry]: prev[entry].map((r) =>
                    r.id === id ? { ...r, ...patch } : r
                ),
            }));
        },
        []
    );

    /* 刚登录/刷新时 socket 可能还没就绪，等它一下再发请求 */
    const socketRef = useRef<any>(socket);
    useEffect(() => {
        socketRef.current = socket;
    }, [socket]);

    const waitForSocket = useCallback(
        (timeout = 8000) =>
            new Promise<any>((resolve) => {
                const startedAt = Date.now();
                const tick = () => {
                    const current = socketRef.current;
                    if (current) return resolve(current);
                    if (Date.now() - startedAt > timeout) return resolve(null);
                    window.setTimeout(tick, 200);
                };
                tick();
            }),
        []
    );

    /** 注册本轮的事件处理器并发出真实请求（每轮只发一次） */
    const startRound = useCallback(
        async (
            entry: Entry,
            round: Round,
            socketType: string,
            payload: any
        ) => {
            handlers.current.set(round.id, (msg: any) => {
                if (msg.type === "response" && msg.data) {
                    const data = msg.data;
                    // 只覆盖本次真的带了的字段：诊断是分几段流回来的，
                    // 后一段没有 explanation/lines 时不能把前一段冲掉
                    const patch: Partial<Round> = {};
                    if (data.answer !== undefined) patch.answer = data.answer;
                    if (data.example !== undefined) patch.example = data.example;
                    if (data.aside !== undefined) patch.aside = data.aside;
                    if (data.sections !== undefined)
                        patch.sections = data.sections;
                    if (data.explanation !== undefined)
                        patch.explanation = data.explanation;
                    if (data.lines !== undefined) patch.lines = data.lines;
                    if (data.rawCode !== undefined)
                        patch.sampleCode = data.rawCode;
                    if (data.codeTitle !== undefined)
                        patch.codeTitle = data.codeTitle;
                    if (data.pseudo !== undefined) patch.pseudo = data.pseudo;
                    if (data.pseudoTitle !== undefined)
                        patch.pseudoTitle = data.pseudoTitle;
                    if (data.codeParts !== undefined)
                        patch.codeParts = data.codeParts;
                    if (data.suggestions !== undefined)
                        patch.suggestions = normalizeSuggestions(
                            data.suggestions
                        );
                    if (Object.keys(patch).length > 0)
                        patchRound(entry, round.id, patch);
                } else if (msg.type === "cancelled") {
                    handlers.current.delete(round.id);
                    patchRound(entry, round.id, {
                        stream: false,
                        finished: true,
                        error: t("round.cancelled"),
                    });
                } else if (msg.type === "error") {
                    handlers.current.delete(round.id);
                    patchRound(entry, round.id, {
                        stream: false,
                        finished: true,
                        error: msg.message || t("toast.generateFailed"),
                    });
                } else if (msg.type === "done") {
                    handlers.current.delete(round.id);
                    patchRound(entry, round.id, {
                        stream: false,
                        finished: true,
                    });
                }
            });

            // 刚登录时连接可能还在建立，等一会儿再发，别让这一轮空转
            const live = socket || (await waitForSocket());
            if (!live) {
                handlers.current.delete(round.id);
                patchRound(entry, round.id, {
                    stream: false,
                    finished: true,
                    error: t("toast.noSocket"),
                });
                showToast(t("toast.noSocket"));
                return;
            }

            live.emit("codex", {
                data: { ...payload, lang },
                type: socketType,
                id: round.id,
                from: live.id,
                userId: context?.user?.id,
                lang,
            });

            // 兜底：模型超时/出错时后端不发 done，这里收口，避免一直转圈
            const timer = window.setTimeout(() => {
                const still = handlers.current.get(round.id);
                if (!still) return;
                handlers.current.delete(round.id);
                patchRound(entry, round.id, {
                    stream: false,
                    finished: true,
                    error: t("toast.generateTimeout"),
                });
            }, 180000);
            pendingTimers.current.push(timer);
        },
        [socket, context?.user?.id, patchRound, showToast, waitForSocket, t, lang]
    );

    const addRound = (entry: Entry, round: Round) => {
        const gid = round.mainId || round.id;
        setRounds((prev) => ({ ...prev, [entry]: [...prev[entry], round] }));
        setFolded((prev) => {
            const next: Record<string, boolean> = {};
            Object.keys(prev).forEach((key) => {
                next[key] = true;
            });
            // 同一轮里的追问不另开窗口：只展开它所属的那一组
            next[gid] = false;
            return next;
        });
        window.setTimeout(() => {
            document
                .getElementById(`round-${round.id}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
    };

    /** 建一条新记录并开始流式生成；重试和顶部提交共用 */
    const launchRound = async (
        entry: Entry,
        question: string,
        codeValue: string | undefined,
        clearInput: boolean
    ) => {
        try {
            const res = await apiInitResponse(context?.token, INIT_TYPE[entry]);
            const data = await res.json();
            if (!data.success) {
                showToast(t("toast.initFailed"));
                return;
            }

            const round: Round = {
                id: data.id,
                entry,
                question,
                code: entry === "ask" ? undefined : codeValue,
                time: Date.now(),
                stream: true,
                finished: false,
            };

            addRound(entry, round);
            if (clearInput) {
                setInputs((prev) => ({ ...prev, [entry]: "" }));
            }
            startRound(
                entry,
                round,
                SOCKET_TYPE[entry],
                entry === "ask"
                    ? { question }
                    : { question, code: codeValue }
            );
            showToast(t("toast.submitted"));
        } catch (error) {
            showToast(t("toast.submitFailed"));
        }
    };

    /** 失败/停止的一轮：删掉旧记录，用同样的提问和代码重新发起一轮 */
    const retryRound = (entry: Entry, round: Round) => {
        setRounds((prev) => ({
            ...prev,
            [entry]: prev[entry].filter((r) => r.id !== round.id),
        }));
        launchRound(
            entry,
            round.question,
            round.entry === "ask" ? undefined : round.code || codes[entry],
            false
        );
    };

    /** 停止当前入口所有正在生成的回答 */
    const stopRounds = (entry: Entry) => {
        const live = socketRef.current || socket;
        const streaming = rounds[entry].filter((r) => r.stream);
        if (streaming.length === 0) return;

        streaming.forEach((r) => {
            handlers.current.delete(r.id);
            live?.emit("codex-cancel", { componentId: r.id });
            patchRound(entry, r.id, {
                stream: false,
                finished: true,
                error: t("round.cancelled"),
            });
        });
        showToast(t("round.cancelled"));
    };

    /** 把样例代码回填到当前入口的编辑器里，方便接着改 */
    const applySample = (entry: Entry, sample: string) => {
        if (!sample.trim()) return;
        setCodes((prev) => ({ ...prev, [entry]: sample }));
        setEditing((prev) => ({ ...prev, [entry]: false }));
        showToast(t("sample.used"));
        document
            .getElementById(`view-${entry}`)
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    /* ------------------------------ 顶部提问 ------------------------------ */

    const submitTop = async (entry: Entry) => {
        const question = (inputs[entry] || "").replace(/\s+/g, " ").trim();

        if (!question) {
            showToast(t("toast.needQuestion"));
            return;
        }
        if (entry !== "ask" && !(codes[entry] || "").trim()) {
            showToast(t("toast.needCode"));
            return;
        }

        // 原型行为：同一入口里问过的同一个问题不重复生成，直接展开那一轮
        // （代码理解 / 错误诊断还要求代码一样：改了代码再问同一个问题是新问题，
        //   历史还原之后更明显，不能因为问法相同就跳回旧答案）
        const norm = (t: string) => t.replace(/\s+/g, "").toLowerCase();
        const codeNow = entry === "ask" ? "" : (codes[entry] || "").trim();
        const dupIndex = rounds[entry].findIndex(
            (r) =>
                norm(r.question) === norm(question) &&
                (entry === "ask" || (r.code || "").trim() === codeNow)
        );
        if (dupIndex > -1) {
            const target = rounds[entry][dupIndex];
            const gid = target.mainId || target.id;
            const groupNo = groupIdsOf(entry).indexOf(gid) + 1;
            setFolded((prev) => ({ ...prev, [gid]: false }));
            showToast(t("toast.duplicated", { n: groupNo }));
            document
                .getElementById(`round-${target.id}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            return;
        }

        await launchRound(
            entry,
            question,
            entry === "ask" ? undefined : codes[entry],
            true
        );
    };

    /* ------------------------------ 卡内追问 ------------------------------ */

    const follow = async (entry: Entry, parent: Round, question: string) => {
        try {
            if (entry === "diag") {
                // 后端没有 fix-code-reply，追问作为一次新的真实诊断提交，
                // 但前端仍把它归到当前这一轮窗口里（mainId 指向本轮主问题）
                const res = await apiInitResponse(
                    context?.token,
                    INIT_TYPE.diag
                );
                const data = await res.json();
                if (!data.success) {
                    showToast(t("toast.followFailed"));
                    return;
                }
                const round: Round = {
                    id: data.id,
                    mainId: parent.mainId || parent.id,
                    reply: true,
                    standalone: true,
                    entry,
                    question,
                    code: parent.code,
                    time: Date.now(),
                    stream: true,
                    finished: false,
                };
                addRound(entry, round);
                /* parentId 让后端记住这条属于哪一轮，刷新后历史才归得回去 */
                startRound(entry, round, "fix-code", {
                    question,
                    code: parent.code || "",
                    parentId: parent.mainId || parent.id,
                });
                showToast(t("toast.followSent"));
                return;
            }

            const mainId = parent.mainId || parent.id;
            const count = rounds[entry].filter(
                (r) => (r.mainId || r.id) === mainId && r.id !== mainId
            ).length;

            const res = await apiInitFollowUp(
                context?.token,
                mainId,
                count
            );
            const data = await res.json();
            if (!data.success) {
                showToast(t("toast.followNoRecord"));
                return;
            }

            const round: Round = {
                id: data.id,
                mainId,
                reply: true,
                entry,
                question,
                code: parent.code,
                time: Date.now(),
                stream: true,
                finished: false,
            };

            addRound(entry, round);
            startRound(entry, round, REPLY_TYPE[entry], {
                mainId,
                question,
            });
            showToast(t("toast.followSent"));
        } catch (error) {
            showToast(t("toast.followFailed"));
        }
    };

    /* ------------------------------ 折叠逻辑 ------------------------------ */

    /** 同一轮的窗口 id：主问题自己的 id 就是分组 id */
    const groupIdOf = (round: Round) => round.mainId || round.id;

    const groupIdsOf = (entry: Entry) => {
        const ids: string[] = [];
        rounds[entry].forEach((r) => {
            const gid = groupIdOf(r);
            if (ids.indexOf(gid) === -1) ids.push(gid);
        });
        return ids;
    };

    const isFolded = (id: string) => !!folded[id];

    const toggleRound = (id: string) =>
        setFolded((prev) => ({ ...prev, [id]: !prev[id] }));

    const allFolded = (entry: Entry) => {
        const ids = groupIdsOf(entry);
        return ids.length > 0 && ids.every((id) => !!folded[id]);
    };

    const collapseAll = (entry: Entry) => {
        const target = !allFolded(entry);
        setFolded((prev) => {
            const next: Record<string, boolean> = { ...prev };
            groupIdsOf(entry).forEach((id) => {
                next[id] = target;
            });
            return next;
        });
    };

    const newTopic = (entry: Entry) => {
        setFolded((prev) => {
            const next: Record<string, boolean> = { ...prev };
            groupIdsOf(entry).forEach((id) => {
                next[id] = true;
            });
            return next;
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
        const el = document.getElementById(`${entry}-input`);
        if (el) (el as HTMLTextAreaElement).focus();
    };

    /* ------------------------------ 评分 ------------------------------ */

    const rate = async (round: Round, rating: number) => {
        setRatings((prev) => ({ ...prev, [round.id]: rating }));

        // 诊断追问在后端是独立记录，评分写它自己的 id
        const mainId = round.standalone ? round.id : round.mainId || round.id;
        const followUpId = round.reply && !round.standalone ? round.id : null;

        try {
            await apiSetFeedback(
                context?.token,
                mainId,
                followUpId,
                rating,
                ""
            );
            showToast(t("toast.rated"));
        } catch (error) {
            showToast(t("toast.rateFailed"));
        }
    };

    /* 评分下面那句文字评价，走同一个接口的 reason 字段 */
    const sendComment = async (round: Round) => {
        const text = (comments[round.id] || "").trim();

        if (!text) {
            showToast(t("toast.commentEmpty"));
            return;
        }

        if (!ratings[round.id]) {
            showToast(t("toast.commentNeedRate"));
            return;
        }

        const mainId = round.standalone ? round.id : round.mainId || round.id;
        const followUpId = round.reply && !round.standalone ? round.id : null;

        try {
            await apiSetFeedback(
                context?.token,
                mainId,
                followUpId,
                ratings[round.id],
                text.slice(0, 200)
            );
            setCommentDone((prev) => ({ ...prev, [round.id]: true }));
            showToast(t("toast.commentSent"));
        } catch (error) {
            showToast(t("toast.commentFailed"));
        }
    };

    /* ------------------------------ 渲染 ------------------------------ */

    const currentRounds = rounds[active];
    const meta = ENTRY_META[active];

    /* 演示账号的 firstName 是占位值，别直接显示在右上角 */
    const displayName = useMemo(() => {
        const name = (context?.user?.firstName || "").trim();
        if (!name || /yourfirst/i.test(name)) return t("nav.defaultName");
        return name;
    }, [context?.user?.firstName, t]);

    /* 诊断过的行在上方代码区加底纹（原型里的 .code-line.hit）。
       只认跟代码区当前内容对得上的那一轮，否则看过历史后底纹会串到别的代码上 */
    const hitLines = useMemo(() => {
        const set = new Set<string>();
        if (active !== "diag") return set;

        const current = (codes.diag || "").trim();
        rounds.diag.forEach((round) => {
            if (current && (round.code || "").trim() !== current) return;
            (round.lines || []).forEach((line) => {
                const code = (line.code || "").trim();
                if (code && (line.explanation || "").trim()) set.add(code);
            });
        });
        return set;
    }, [active, rounds.diag, codes.diag]);

    const placeholderFor = (round: Round) => {
        const first = round.suggestions && round.suggestions[0];
        return first
            ? t("thread.examplePrefix") + first.replace(/`/g, "")
            : t("thread.placeholderEmpty");
    };

    const renderAnswer = (round: Round) => {
        if (round.error) {
            return (
                <div className="answer-error">
                    <div className="answer-loading">{round.error}</div>
                    <button
                        type="button"
                        className="btn-chip answer-retry"
                        onClick={() => retryRound(round.entry, round)}
                    >
                        {t("round.retry")}
                    </button>
                </div>
            );
        }

        const hasContent =
            !!round.answer ||
            !!round.explanation ||
            !!round.example ||
            !!round.aside ||
            !!round.sampleCode ||
            !!round.pseudo ||
            (round.sections && round.sections.length > 0) ||
            (round.lines && round.lines.length > 0);

        if (!hasContent) {
            // 已经收口却还是没有内容：不要一直转圈，给一句可操作的提示
            if (round.finished) {
                return (
                    <div className="answer-loading">{t("round.empty")}</div>
                );
            }
            return <div className="answer-loading">{t("round.loading")}</div>;
        }

        /* ---------------- 概念问答：正文 + 举个例子 ---------------- */
        if (round.entry === "ask") {
            return (
                <>
                    <div
                        className="answer-lead"
                        dangerouslySetInnerHTML={{
                            __html: answerToHtml(round.answer || ""),
                        }}
                    />
                    {round.pseudo && (
                        <PseudoCard
                            title={round.pseudoTitle}
                            code={round.pseudo}
                        />
                    )}

                    {round.sampleCode ? (
                        <SampleShowcase
                            title={round.codeTitle}
                            note={round.example}
                            code={round.sampleCode}
                        />
                    ) : (
                        round.example && (
                            <Tips
                                title={t("tips.example")}
                                content={round.example}
                                bulb
                            />
                        )
                    )}
                </>
            );
        }

        /* ---------------- 代码理解 / 错误诊断：总述 + 分段 + 补充 ----------------
           原型里这两类回答不是逐行列表，而是「总述 → 分块看 / 你问的这一行 /
           问题一 · 第 7 行 → 修正方向」这样的分段长文。这里严格按分段渲染，
           只有模型没给分段时才退回逐行说明。 */
        const sections = round.sections || [];

        if (sections.length > 0) {
            return (
                <>
                    {/* 追问链路返回的是 answer，主链路返回的是 explanation，
                        两者都要能显示，否则追问会只剩一个空壳 */}
                    {(round.explanation || round.answer) && (
                        <div
                            className="answer-lead"
                            dangerouslySetInnerHTML={{
                                __html: answerToHtml(
                                    round.explanation || round.answer || ""
                                ),
                            }}
                        />
                    )}

                    {sections.map((section, sIndex) => (
                        <div className="section-block" key={sIndex}>
                            {section.label && (
                                <div className="section-label">
                                    {section.label}
                                </div>
                            )}
                            {section.badge && (
                                <div className="section-badge-row">
                                    <span
                                        className={
                                            "section-badge" +
                                            (/运行时|编译|崩溃|runtime|compile|undefined|memory/i.test(
                                                section.badge
                                            )
                                                ? " is-error"
                                                : " is-warn")
                                        }
                                    >
                                        {section.badge}
                                    </span>
                                </div>
                            )}
                            {section.paragraphs.map((text, pIndex) => (
                                <p
                                    key={pIndex}
                                    className="section-text"
                                    dangerouslySetInnerHTML={{
                                        __html: leadBoldHtml(text),
                                    }}
                                />
                            ))}
                        </div>
                    ))}

                    {round.pseudo && (
                        <PseudoCard
                            title={round.pseudoTitle}
                            code={round.pseudo}
                        />
                    )}

                    {round.sampleCode && (
                        <SampleShowcase
                            title={round.codeTitle}
                            note={round.example}
                            code={round.sampleCode}
                        />
                    )}

                    {round.aside && (
                        <Tips
                            title={
                                round.entry === "diag"
                                    ? t("tips.deeper")
                                    : t("tips.aside")
                            }
                            content={round.aside}
                            bulb={round.entry !== "diag"}
                        />
                    )}

                    {round.entry === "diag" && round.finished && (
                        <Tips
                            warn
                            title={t("tips.diagBoundary")}
                            content={t("tips.diagBoundaryText")}
                        />
                    )}
                </>
            );
        }

        const visibleLines =
            round.entry === "diag"
                ? (round.lines || []).filter(
                      (line) =>
                          (line.explanation || "").trim().length > 0 &&
                          // 逐行说明只留真正有代码的行：模型有时会给
                          // 「结束 if 语句」「结束 main 函数」这类结构行单独写原因，
                          // 甚至只写一行注释、没有代码，这些都不该出现在「要改的位置」里
                          (line.code || "").trim().length > 0
                  )
                : round.lines || [];

        /* 诊断的正文以 [section] 分段为准。流式时 [explained-original-code]
           会先到、分段后到，如果这时先渲染逐行列表，分段一到整块消失，
           看起来就是「闪一下没了」。所以诊断只在收口后、且模型确实没给分段时，
           才回退到逐行列表；流式期间只跟着总述出字。 */
        if (round.entry === "diag" && !round.finished) {
            const intro = round.explanation || round.answer || "";
            return intro ? (
                <div
                    className="answer-lead"
                    dangerouslySetInnerHTML={{ __html: answerToHtml(intro) }}
                />
            ) : (
                <div className="answer-loading">{t("round.loading")}</div>
            );
        }

        return (
            <div>
                {(round.explanation || round.answer) && (
                    <div
                        className="answer-lead"
                        dangerouslySetInnerHTML={{
                            __html: answerToHtml(
                                round.explanation || round.answer || ""
                            ),
                        }}
                    />
                )}

                {visibleLines.length > 0 && (
                    <>
                        <div className="section-label">
                            {round.entry === "diag"
                                ? t("head.lineNotesDiag")
                                : t("head.lineNotesRead")}
                        </div>
                        <div className="line-notes">
                            {visibleLines.map((line, index) => (
                                <div className="line-note" key={index}>
                                    {(line.code || "").trim() && (
                                        <code>{line.code}</code>
                                    )}
                                    <span>{line.explanation}</span>
                                </div>
                            ))}
                        </div>
                    </>
                )}

                {round.pseudo && (
                    <PseudoCard
                        title={round.pseudoTitle}
                        code={round.pseudo}
                    />
                )}

                {round.sampleCode && (
                    <SampleShowcase
                        title={round.codeTitle}
                        note={round.example}
                        code={round.sampleCode}
                        onUse={() =>
                            applySample(round.entry, round.sampleCode || "")
                        }
                    />
                )}

                {round.aside && (
                    <Tips
                        title={
                            round.entry === "diag"
                                ? t("tips.deeper")
                                : t("tips.aside")
                        }
                        content={round.aside}
                        bulb={round.entry !== "diag"}
                    />
                )}
            </div>
        );
    };

    const responseHeader = (entry: Entry) => {
        if (entry === "read") {
            return {
                color: "#2F5597",
                borderColor: "#2F5597",
                label: t("head.read"),
                icon: (
                    <path d="M4 19.5A2.5 2.5 0 016.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
                ),
            };
        }
        if (entry === "diag") {
            return {
                color: "var(--error)",
                borderColor: "var(--error)",
                label: t("head.diag"),
                icon: (
                    <>
                        <circle cx="11" cy="11" r="7" />
                        <path d="M21 21l-4.3-4.3M11 8v4M11 15h.01" />
                    </>
                ),
            };
        }
        return {
            color: "var(--success)",
            borderColor: "var(--success)",
            label: t("head.ask"),
            icon: <polyline points="20 6 9 17 4 12" />,
        };
    };

    /* 同一轮 = 一个折叠窗口：顶部提问是主问题，卡内追问全部挂在它下面。
       只有顶部新提问才会产生新的窗口。 */
    const groupsOf = (entry: Entry) => {
        const list: Array<{ id: string; main: Round; replies: Round[] }> = [];
        const index: Record<string, number> = {};

        rounds[entry].forEach((r) => {
            const gid = r.mainId || r.id;
            if (index[gid] === undefined) {
                index[gid] = list.length;
                list.push({ id: gid, main: r, replies: [] });
            } else if (r.id !== gid) {
                list[index[gid]].replies.push(r);
            }
        });

        return list;
    };

    /* 只带代码的那条记录没有文字提问，展示时按当前语言补一句占位 */
    const questionText = (round: Round) =>
        round.question ||
        t("thread.codeOnly", { label: ENTRY_META[round.entry].label });

    /* 左栏「最近对话」：从所有入口的窗口里按时间取最近的几条。
       直接由 rounds 推出来，所以新问的一轮会立刻出现在最上面；
       点一条会切到对应入口、展开那个窗口并滚过去。 */
    const recentList = useMemo<RecentItem[]>(() => {
        const items: RecentItem[] = [];

        ENTRIES.forEach((entry) => {
            groupsOf(entry).forEach((group) => {
                items.push({
                    id: group.id,
                    entry,
                    question: group.main.question,
                    time: group.main.time || 0,
                });
            });
        });

        return items.sort((a, b) => b.time - a.time).slice(0, 6);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rounds]);

    const openFromHistory = (item: RecentItem) => {
        setActive(item.entry);
        setFolded((prev) => ({ ...prev, [item.id]: false }));

        window.setTimeout(() => {
            const el = document.getElementById(`group-${item.id}`);
            if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 60);
    };

    /** 加载更早的历史分页，按时间顺序并到当前列表前面 */
    const loadMoreHistory = async () => {
        const token = context?.token;
        if (!token || !historyCursor || loadingMore) return;

        setLoadingMore(true);
        try {
            const res = await apiRecentResponses(token, {
                limit: 100,
                before: historyCursor,
            });
            const data = await res.json();
            if (!data?.success || !Array.isArray(data.responses)) return;

            const page = recordsToRounds(data.responses);
            setRounds((prev) => {
                const next = { ...prev };
                (["ask", "read", "diag"] as Entry[]).forEach((entry) => {
                    const known = new Set(prev[entry].map((r) => r.id));
                    const older = page.rounds[entry].filter(
                        (r) => !known.has(r.id)
                    );
                    next[entry] = [...older, ...prev[entry]];
                });
                return next;
            });
            setFolded((prev) => {
                const next = { ...prev };
                (["ask", "read", "diag"] as Entry[]).forEach((entry) => {
                    page.rounds[entry].forEach((r) => {
                        const key = r.mainId || r.id;
                        if (next[key] === undefined) next[key] = true;
                    });
                });
                return next;
            });
            setRatings((prev) => ({ ...page.ratings, ...prev }));
            setHistoryCursor(data.nextCursor || null);
            setHistoryHasMore(!!data.hasMore);
        } catch (error) {
            /* 保留原游标，用户可再点一次 */
        } finally {
            setLoadingMore(false);
        }
    };

    const exportGroup = (group: { id: string; main: Round; replies: Round[] }) => {
        const markdown = groupToMarkdown(group.main, group.replies, lang);
        const stamp = new Date(group.main.time || Date.now())
            .toISOString()
            .slice(0, 10);
        downloadText(
            `codepilot-${group.id.slice(0, 8)}-${stamp}.md`,
            markdown
        );
        showToast(t("thread.exported"));
    };

    const deleteGroup = async (
        entry: Entry,
        group: { id: string; main: Round; replies: Round[] }
    ) => {
        const token = context?.token;
        if (!token) return;
        if (!window.confirm(t("thread.confirmDelete"))) return;

        /* 正在生成的轮次先停掉，避免删完又收到流式片段 */
        [group.main, ...group.replies]
            .filter((r) => r.stream)
            .forEach((r) => {
                handlers.current.delete(r.id);
                (socketRef.current || socket)?.emit("codex-cancel", {
                    componentId: r.id,
                });
            });

        try {
            const res = await apiDeleteResponse(token, group.id);
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) {
                showToast(t("thread.deleteFailed"));
                return;
            }

            const ids = new Set<string>([
                group.id,
                group.main.id,
                ...group.replies.map((r) => r.id),
            ]);
            setRounds((prev) => ({
                ...prev,
                [entry]: prev[entry].filter(
                    (r) => !ids.has(r.id) && r.mainId !== group.id
                ),
            }));
            setFolded((prev) => {
                const next = { ...prev };
                ids.forEach((id) => delete next[id]);
                delete next[group.id];
                return next;
            });
            showToast(t("thread.deleted"));
        } catch (error) {
            showToast(t("thread.deleteFailed"));
        }
    };

    /** 渲染一轮里的一条问答：主问题，或它下面的某条追问 */
    const renderTurn = (
        round: Round,
        gid: string,
        kind: "main" | "follow",
        followNo?: number
    ) => {
        const header = responseHeader(round.entry);

        return (
            <div
                className={
                    "round-turn" + (kind === "follow" ? " is-follow" : "")
                }
                key={round.id}
                id={`round-${round.id}`}
            >
                {kind === "follow" && (
                    <div className="follow-tag">
                        {t("round.followTag", { n: followNo || 0 })}
                    </div>
                )}

                <div className="user-bubble">
                    <p
                        dangerouslySetInnerHTML={{
                            __html: inlineHtml(questionText(round)),
                        }}
                    />
                </div>

                {kind === "main" &&
                    (round.entry === "read" || round.entry === "diag") &&
                    round.code &&
                    round.code.trim() && (
                        <RoundCode
                            code={round.code}
                            hits={
                                round.entry === "diag"
                                    ? new Set(
                                          (round.lines || [])
                                              .map((line) =>
                                                  (line.code || "").trim()
                                              )
                                              .filter(Boolean)
                                      )
                                    : undefined
                            }
                        />
                    )}

                <div
                    className="response-message surface-card animate-fade-in"
                    style={{ borderLeftColor: header.borderColor }}
                >
                    <div
                        className="response-header"
                        style={{ color: header.color }}
                    >
                        <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            {header.icon}
                        </svg>
                        {header.label}
                    </div>

                    {renderAnswer(round)}

                    {round.suggestions && round.suggestions.length > 0 && (
                        <div className="follow-questions">
                            <div className="follow-questions-header">
                                {t("head.suggestions")}
                            </div>
                            {round.suggestions.map((s, i) => (
                                <div
                                    className="follow-question-item"
                                    key={i}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => {
                                        setDrafts((prev) => ({
                                            ...prev,
                                            [gid]: s.replace(/`/g, ""),
                                        }));
                                        const box = document.getElementById(
                                            `inline-${gid}`
                                        ) as HTMLTextAreaElement | null;
                                        if (box) box.focus();
                                    }}
                                    onKeyDown={(event) => {
                                        if (
                                            event.key === "Enter" ||
                                            event.key === " "
                                        ) {
                                            event.preventDefault();
                                            setDrafts((prev) => ({
                                                ...prev,
                                                [gid]: s.replace(/`/g, ""),
                                            }));
                                            const box = document.getElementById(
                                                `inline-${gid}`
                                            ) as HTMLTextAreaElement | null;
                                            if (box) box.focus();
                                        }
                                    }}
                                    dangerouslySetInnerHTML={{
                                        __html: inlineHtml(s),
                                    }}
                                />
                            ))}
                        </div>
                    )}

                    {round.finished && (
                        <>
                            {!round.reply && (
                                <div className="round-bookmark-row">
                                    <button
                                        type="button"
                                        className={
                                            "btn-chip round-bookmark-btn" +
                                            (bookmarks[round.id] ? " is-active" : "")
                                        }
                                        aria-pressed={!!bookmarks[round.id]}
                                        disabled={bookmarkBusy === round.id}
                                        onClick={() => toggleBookmark(round)}
                                    >
                                        {bookmarks[round.id]
                                            ? t("thread.bookmarkedBtn")
                                            : t("thread.bookmarkBtn")}
                                    </button>
                                </div>
                            )}
                            <StarRating
                                label={
                                    round.entry === "diag"
                                        ? t("rating.diag")
                                        : round.entry === "read"
                                        ? t("rating.read")
                                        : t("rating.ask")
                                }
                                value={ratings[round.id] || 0}
                                onRate={(value) => rate(round, value)}
                            />
                            <CommentBox
                                value={comments[round.id] || ""}
                                done={!!commentDone[round.id]}
                                onChange={(value) =>
                                    setComments((prev) => ({
                                        ...prev,
                                        [round.id]: value,
                                    }))
                                }
                                onSubmit={() => sendComment(round)}
                            />
                        </>
                    )}
                </div>
            </div>
        );
    };

    return (
        <>
            {/* 首次进入先看使用须知，点过就不再出现 */}
            <DisclaimerComponent />

            <nav className="navbar glass-panel animate-fade-in">
                <div className="nav-brand">
                    <div className="nav-brand-icon">
                        <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <polyline points="16 18 22 12 16 6"></polyline>
                            <polyline points="8 6 2 12 8 18"></polyline>
                        </svg>
                    </div>
                    <span>CodePilot</span>
                </div>
                <div className="nav-user">
                    {(context?.user?.role === "admin" ||
                        context?.user?.role === "teacher") && (
                        <Link to="/dashboard" className="nav-admin-link">
                            {t("nav.dashboard")}
                        </Link>
                    )}
                    <LangSwitch />
                    <span
                        style={{
                            fontWeight: 500,
                            color: "var(--text-secondary)",
                        }}
                    >
                        {t("nav.welcome", { name: displayName })}
                    </span>
                    <div className="user-avatar">
                        <img
                            src={`https://ui-avatars.com/api/?name=${(
                                context?.user?.firstName || "S"
                            ).charAt(0)}&background=FF8C42&color=fff`}
                            alt={t("nav.avatarAlt")}
                            style={{ width: "100%", height: "100%" }}
                        />
                    </div>
                    <button
                        type="button"
                        className="nav-logout"
                        onClick={logoutHandler}
                    >
                        {t("nav.logout")}
                    </button>
                </div>
            </nav>

            <div className="dashboard-container">
                {/* 左栏：入口约束 */}
                <div
                    className="left-panel animate-fade-in"
                    style={{ animationDelay: "0.15s" }}
                >
                    <div className="surface-card" style={{ padding: 20 }}>
                        <h4
                            style={{
                                fontSize: 14,
                                marginBottom: 16,
                                color: "var(--text-secondary)",
                            }}
                        >
                            {t("panel.entriesTitle")}
                        </h4>
                        {ENTRIES.map((entry) => (
                            <div
                                key={entry}
                                className={
                                    "tool-option" +
                                    (active === entry ? " active" : "")
                                }
                                id={`tool-${entry}`}
                                role="button"
                                tabIndex={0}
                                aria-current={
                                    active === entry ? "true" : undefined
                                }
                                onClick={() => setActive(entry)}
                                onKeyDown={(event) => {
                                    if (
                                        event.key === "Enter" ||
                                        event.key === " "
                                    ) {
                                        event.preventDefault();
                                        setActive(entry);
                                    }
                                }}
                            >
                                <svg
                                    className="icon"
                                    fill="none"
                                    stroke="currentColor"
                                    viewBox="0 0 24 24"
                                    style={{ color: ENTRY_META[entry].iconColor }}
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2"
                                        d={ENTRY_META[entry].iconPath}
                                    />
                                </svg>
                                <div style={{ marginLeft: 12 }}>
                                    <div style={{ fontWeight: 500 }}>
                                        {ENTRY_META[entry].label}
                                    </div>
                                    <div
                                        style={{
                                            fontSize: 12,
                                            color: "var(--text-secondary)",
                                        }}
                                    >
                                        {ENTRY_META[entry].hint}
                                    </div>
                                </div>
                            </div>
                        ))}

                        <div className="entry-note">
                            {t("panel.entryNote")}
                        </div>
                    </div>

                    <LearningPanel
                        token={context?.token}
                        lang={lang}
                        refreshKey={bookmarkVersion}
                    />

                    <div
                        className="surface-card"
                        style={{
                            padding: 20,
                            background:
                                "linear-gradient(135deg, #FFFDF5, #fff)",
                        }}
                    >
                        <h4
                            style={{
                                fontSize: 14,
                                marginBottom: 12,
                                color: "var(--accent-primary)",
                            }}
                        >
                            {t("panel.recentTitle")}
                        </h4>
                        {recentList.length === 0 ? (
                            <div
                                className="history-item"
                                style={{
                                    fontSize: 13,
                                    color: "var(--text-secondary)",
                                }}
                            >
                                {t("panel.recentEmpty")}
                            </div>
                        ) : (
                            recentList.map((item) => (
                                <div
                                    className="history-item"
                                    key={item.entry + ":" + item.id}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => openFromHistory(item)}
                                    onKeyDown={(event) => {
                                        if (
                                            event.key === "Enter" ||
                                            event.key === " "
                                        ) {
                                            event.preventDefault();
                                            openFromHistory(item);
                                        }
                                    }}
                                    title={item.question}
                                    style={{
                                        fontSize: 13,
                                        color: "var(--text-secondary)",
                                        marginBottom: 8,
                                        cursor: "pointer",
                                    }}
                                >
                                    <span
                                        style={{
                                            color: ENTRY_META[item.entry]
                                                .iconColor,
                                            marginRight: 6,
                                        }}
                                    >
                                        · {ENTRY_META[item.entry].label}
                                    </span>
                                    {item.question ||
                                        t("thread.codeOnly", {
                                            label: ENTRY_META[item.entry].label,
                                        })}
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* 主面板：三个入口 */}
                <div
                    className="main-panel animate-fade-in"
                    style={{ animationDelay: "0.3s" }}
                >
                    {ENTRIES.map((entry) => (
                        <div
                            id={`view-${entry}`}
                            key={entry}
                            className={active === entry ? "" : "hidden"}
                        >
                            <div className="editor-card">
                                <div className="card-header">
                                    <div
                                        style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 12,
                                        }}
                                    >
                                        <div className="window-dots">
                                            <div className="dot dot-red"></div>
                                            <div className="dot dot-yellow"></div>
                                            <div className="dot dot-green"></div>
                                        </div>
                                        <span
                                            style={{
                                                fontSize: 13,
                                                fontWeight: 500,
                                                color: "var(--text-secondary)",
                                            }}
                                        >
                                            {ENTRY_META[entry].title}
                                        </span>
                                    </div>
                                    <div
                                        style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 10,
                                        }}
                                    >
                                        {entry !== "ask" && (
                                            <button
                                                type="button"
                                                className="btn-chip code-edit-chip"
                                                onClick={() =>
                                                    setEditing((prev) => ({
                                                        ...prev,
                                                        [entry]: !prev[entry],
                                                    }))
                                                }
                                            >
                                                {editing[entry]
                                                    ? t("top.doneEdit")
                                                    : t("top.editCode")}
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {entry !== "ask" && (
                                    <div className="code-area">
                                        {editing[entry] ? (
                                            <div className="code-editor code-editor-wrap">
                                                <React.Suspense
                                                    fallback={
                                                        <div className="code-editor-loading" />
                                                    }
                                                >
                                                    <CodeEditor
                                                        value={codes[entry] || ""}
                                                        ariaLabel={t("top.editCode")}
                                                        onChange={(value) =>
                                                            setCodes((prev) => ({
                                                                ...prev,
                                                                [entry]: value,
                                                            }))
                                                        }
                                                    />
                                                </React.Suspense>
                                            </div>
                                        ) : (
                                            <div
                                                className="code-block code-view"
                                                dangerouslySetInnerHTML={{
                                                    __html: highlightCode(
                                                        codes[entry] || "",
                                                        entry === "diag"
                                                            ? hitLines
                                                            : undefined
                                                    ),
                                                }}
                                            />
                                        )}
                                    </div>
                                )}

                                <div className="chat-input-area">
                                    {entry === "ask" && (
                                        <div className="example-row">
                                            <div
                                                className="example-chip"
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => {
                                                    setActive("ask");
                                                    setInputs((prev) => ({
                                                        ...prev,
                                                        ask: t("top.chipReturnAsk"),
                                                    }));
                                                }}
                                                onKeyDown={(event) => {
                                                    if (
                                                        event.key === "Enter" ||
                                                        event.key === " "
                                                    ) {
                                                        event.preventDefault();
                                                        setActive("ask");
                                                        setInputs((prev) => ({
                                                            ...prev,
                                                            ask: t(
                                                                "top.chipReturnAsk"
                                                            ),
                                                        }));
                                                    }
                                                }}
                                                dangerouslySetInnerHTML={{
                                                    __html: inlineHtml(
                                                        t("top.chipReturn")
                                                    ),
                                                }}
                                            />
                                            <div
                                                className="example-chip"
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => {
                                                    setActive("ask");
                                                    setInputs((prev) => ({
                                                        ...prev,
                                                        ask: t("top.chipSystemAsk"),
                                                    }));
                                                }}
                                                onKeyDown={(event) => {
                                                    if (
                                                        event.key === "Enter" ||
                                                        event.key === " "
                                                    ) {
                                                        event.preventDefault();
                                                        setActive("ask");
                                                        setInputs((prev) => ({
                                                            ...prev,
                                                            ask: t(
                                                                "top.chipSystemAsk"
                                                            ),
                                                        }));
                                                    }
                                                }}
                                            >
                                                {t("top.chipSystem")}
                                            </div>
                                        </div>
                                    )}

                                    {ENTRY_META[entry].prompt && (
                                        <p
                                            style={{
                                                marginBottom: 8,
                                                fontWeight: 600,
                                                color: "var(--text-primary)",
                                            }}
                                        >
                                            {ENTRY_META[entry].prompt}
                                        </p>
                                    )}

                                    <textarea
                                        className="chat-textarea"
                                        aria-label={ENTRY_META[entry].placeholder}
                                        id={`${entry}-input`}
                                        placeholder={ENTRY_META[entry].placeholder}
                                        value={inputs[entry]}
                                        onChange={(e) =>
                                            setInputs((prev) => ({
                                                ...prev,
                                                [entry]: e.target.value,
                                            }))
                                        }
                                        onKeyDown={(e) => {
                                            if (
                                                e.key === "Enter" &&
                                                (e.ctrlKey || e.metaKey)
                                            ) {
                                                e.preventDefault();
                                                submitTop(entry);
                                            }
                                        }}
                                    />
                                    <QuestionHint
                                        value={inputs[entry]}
                                        lang={lang}
                                    />

                                    <div
                                        style={{
                                            display: "flex",
                                            justifyContent: "space-between",
                                            alignItems: "center",
                                        }}
                                    >
                                        <span
                                            style={{
                                                fontSize: 12,
                                                color: "var(--text-secondary)",
                                            }}
                                        >
                                            {ENTRY_META[entry].submitHint}
                                        </span>
                                        <button
                                            className="btn btn-primary"
                                            style={
                                                rounds[entry].some(
                                                    (r) => r.stream
                                                )
                                                    ? {
                                                          padding: "10px 28px",
                                                          background:
                                                              "linear-gradient(135deg, #8E8E93, #B8B8BD)",
                                                          boxShadow: "none",
                                                      }
                                                    : entry === "diag"
                                                    ? {
                                                          padding: "10px 28px",
                                                          background:
                                                              "linear-gradient(135deg, #FF7675, #FAB1A0)",
                                                          boxShadow: "none",
                                                      }
                                                    : { padding: "10px 30px" }
                                            }
                                            onClick={() =>
                                                rounds[entry].some(
                                                    (r) => r.stream
                                                )
                                                    ? stopRounds(entry)
                                                    : submitTop(entry)
                                            }
                                        >
                                            {rounds[entry].some((r) => r.stream)
                                                ? t("round.stop")
                                                : ENTRY_META[entry].button}
                                            {entry === "ask" &&
                                                !rounds[entry].some(
                                                    (r) => r.stream
                                                ) && (
                                                <svg
                                                    className="icon"
                                                    style={{
                                                        width: 16,
                                                        height: 16,
                                                    }}
                                                    fill="none"
                                                    stroke="currentColor"
                                                    viewBox="0 0 24 24"
                                                >
                                                    <path
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        strokeWidth="2"
                                                        d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                                                    ></path>
                                                </svg>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div
                                className={
                                    "thread" +
                                    (rounds[entry].length === 0
                                        ? " is-empty"
                                        : "")
                                }
                                id={`thread-${entry}`}
                            >
                                <div className="thread-bar">
                                    <div className="thread-meta">
                                        {t("thread.meta", {
                                            n: groupsOf(entry).length,
                                            s:
                                                groupsOf(entry).length === 1
                                                    ? ""
                                                    : "s",
                                        })}
                                    </div>
                                    <div className="thread-search">
                                        <input
                                            className="thread-search-input"
                                            type="search"
                                            value={search}
                                            placeholder={t("thread.searchPlaceholder")}
                                            aria-label={t("thread.searchPlaceholder")}
                                            onChange={(event) =>
                                                setSearch(event.target.value)
                                            }
                                        />
                                        {search && (
                                            <button
                                                type="button"
                                                className="btn-chip"
                                                onClick={() => setSearch("")}
                                            >
                                                {t("thread.searchClear")}
                                            </button>
                                        )}
                                    </div>
                                    <div className="thread-actions">
                                        <button
                                            className="btn-chip"
                                            type="button"
                                            data-act="fold"
                                            onClick={() => collapseAll(entry)}
                                        >
                                            {allFolded(entry)
                                                ? t("thread.expandAll")
                                                : t("thread.collapseAll")}
                                        </button>
                                        <button
                                            className="btn-chip"
                                            type="button"
                                            onClick={() => newTopic(entry)}
                                        >
                                            {t("thread.newTopic")}
                                        </button>                                    </div>
                                </div>

                                {search.trim() &&
                                    !groupsOf(entry).some((group) =>
                                        matchesQuery(
                                            [group.main, ...group.replies],
                                            search
                                        )
                                    ) && (
                                        <div className="thread-search-empty">
                                            {t("thread.searchEmpty")}
                                        </div>
                                    )}
                                {groupsOf(entry)
                                    .map((group, gIndex) => ({ group, gIndex }))
                                    .filter(({ group }) =>
                                        matchesQuery(
                                            [group.main, ...group.replies],
                                            search
                                        )
                                    )
                                    .map(({ group, gIndex }) => {
                                    const foldedNow = isFolded(group.id);
                                    const lastTurn =
                                        group.replies.length > 0
                                            ? group.replies[
                                                  group.replies.length - 1
                                              ]
                                            : group.main;

                                    return (
                                        <div
                                            className={
                                                "round" +
                                                (foldedNow ? " collapsed" : "")
                                            }
                                            key={group.id}
                                            id={`group-${group.id}`}
                                            data-entry={entry}
                                        >
                                            <div
                                                className="round-head"
                                                role="button"
                                                tabIndex={0}
                                                aria-expanded={!foldedNow}
                                                onClick={() =>
                                                    toggleRound(group.id)
                                                }
                                                onKeyDown={(event) => {
                                                    if (
                                                        event.key === "Enter" ||
                                                        event.key === " "
                                                    ) {
                                                        event.preventDefault();
                                                        toggleRound(group.id);
                                                    }
                                                }}
                                            >
                                                <span className="round-no">
                                                    {t("thread.groupNo", {
                                                        n: gIndex + 1,
                                                    })}
                                                </span>
                                                <span
                                                    className="round-q"
                                                    dangerouslySetInnerHTML={{
                                                        __html: inlineHtml(
                                                            questionText(
                                                                group.main
                                                            )
                                                        ),
                                                    }}
                                                />
                                                {group.replies.length > 0 && (
                                                    <span className="round-count">
                                                        {t(
                                                            "thread.groupCount",
                                                            {
                                                                n: group.replies
                                                                    .length,
                                                                s:
                                                                    group.replies
                                                                        .length ===
                                                                    1
                                                                        ? ""
                                                                        : "s",
                                                            }
                                                        )}
                                                    </span>
                                                )}
                                                <span className="round-tools">
                                                    <button
                                                        type="button"
                                                        className="round-tool"
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            exportGroup(group);
                                                        }}
                                                    >
                                                        {t("thread.exportBtn")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="round-tool is-danger"
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            deleteGroup(entry, group);
                                                        }}
                                                    >
                                                        {t("thread.deleteBtn")}
                                                    </button>
                                                </span>
                                                <span className="round-toggle">
                                                    {foldedNow
                                                        ? t("thread.expand")
                                                        : t("thread.fold")}
                                                </span>
                                            </div>

                                            <div className="round-body">
                                                {renderTurn(
                                                    group.main,
                                                    group.id,
                                                    "main"
                                                )}

                                                {group.replies.map(
                                                    (reply, rIndex) =>
                                                        renderTurn(
                                                            reply,
                                                            group.id,
                                                            "follow",
                                                            rIndex + 1
                                                        )
                                                )}

                                                <InlineComposer
                                                    id={`inline-${group.id}`}
                                                    nextFollow={
                                                        group.replies.length + 1
                                                    }
                                                    value={
                                                        drafts[group.id] || ""
                                                    }
                                                    onChange={(value) =>
                                                        setDrafts((prev) => ({
                                                            ...prev,
                                                            [group.id]: value,
                                                        }))
                                                    }
                                                    placeholder={placeholderFor(
                                                        lastTurn
                                                    )}
                                                    onEmpty={() =>
                                                        showToast(
                                                            t("toast.followEmpty")
                                                        )
                                                    }
                                                    onFollow={(question) => {
                                                        setDrafts((prev) => ({
                                                            ...prev,
                                                            [group.id]: "",
                                                        }));
                                                        follow(
                                                            entry,
                                                            lastTurn,
                                                            question
                                                        );
                                                    }}
                                                    onNewTopic={() =>
                                                        newTopic(entry)
                                                    }
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                                {historyHasMore && (
                                    <div className="thread-more">
                                        <button
                                            type="button"
                                            className="btn-chip"
                                            disabled={loadingMore}
                                            onClick={loadMoreHistory}
                                        >
                                            {loadingMore
                                                ? t("thread.loadingMore")
                                                : t("thread.loadMore")}
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div
                className={"cp-toast" + (toast ? " show" : "")}
                role="status"
                aria-live="polite"
            >
                {toast}
            </div>
        </>
    );
};

