import React, {
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import {
    apiInitFollowUp,
    apiInitResponse,
    apiRecentResponses,
    apiSetFeedback,
} from "../api/api";
import { AuthContext, SocketContext } from "../context";

/* =========================================================================
 * CodePilot 主界面
 * 结构与视觉严格对齐论文原型 demo/dashboard.html：
 *   navbar / dashboard-container / left-panel / main-panel
 *   view-ask | view-read | view-diag + thread + round 卡片
 * 区别只有一点：回答内容来自真实后端（Socket.IO codex 事件 + DeepSeek），
 * 不再使用原型里的静态回答池。
 * ========================================================================= */

type Entry = "ask" | "read" | "diag";

interface LineNote {
    code: string;
    explanation: string;
}

interface Section {
    label: string;
    badge?: string;
    paragraphs: string[];
}

interface Round {
    id: string;
    mainId?: string;
    reply?: boolean;
    /* 诊断追问在后端是独立一条主记录（没有 fix-code-reply），
       分组时仍归到同一窗口，但评分要写自己的 id */
    standalone?: boolean;
    entry: Entry;
    question: string;
    code?: string;
    stream: boolean;
    finished: boolean;
    answer?: string;
    example?: string;
    aside?: string;
    sections?: Section[];
    explanation?: string;
    lines?: LineNote[];
    sampleCode?: string;
    codeTitle?: string;
    /* 伪代码：学生直接要代码时，后端降级成「思路 + 伪代码」 */
    pseudo?: string;
    pseudoTitle?: string;
    codeParts?: Array<{
        title: string;
        lines: Array<{ code: string; explanation?: string }>;
    }>;
    suggestions?: string[];
    error?: string;
}

interface RecentItem {
    id: string;
    entry: Entry;
    question: string;
}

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

const ENTRY_META: Record<
    Entry,
    {
        label: string;
        hint: string;
        badge: string;
        title: string;
        submitHint: string;
        button: string;
        prompt?: string;
        placeholder: string;
        iconColor: string;
        iconPath: string;
    }
> = {
    ask: {
        label: "概念问答",
        hint: "一个知识点没弄懂",
        badge: "入口一",
        title: "概念问答 · 提一个问题",
        submitHint: "回答以自然语言为主，不提供多行可执行代码",
        button: "提问",
        placeholder: "return 0 到底有什么用？不写会怎样？",
        iconColor: "var(--accent-primary)",
        iconPath:
            "M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z",
    },
    read: {
        label: "代码理解",
        hint: "这段代码在做什么",
        badge: "入口二",
        title: "代码理解 · sort.c",
        submitHint: "只解释这段代码在做什么，不给出改写后的代码",
        button: "解释这段代码",
        prompt: "你想弄懂哪一部分？",
        placeholder: "例：swap(&arr[j], &arr[j + 1]) 这里为什么一定要取地址？",
        iconColor: "#2F5597",
        iconPath: "M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4",
    },
    diag: {
        label: "错误诊断",
        hint: "报错在哪、为什么",
        badge: "入口三",
        title: "错误诊断 · input.c",
        submitHint: "只给位置、类型和修正方向，不生成改好的代码",
        button: "诊断这段代码",
        prompt: "出错的现象是什么？",
        placeholder: "例：输入 3 之后程序直接崩了，什么都没打印出来。",
        iconColor: "var(--error)",
        iconPath:
            "M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z",
    },
};

const DEFAULT_CODE: Record<"read" | "diag", string> = {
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
    printf("请输入数字个数：");
    scanf("%d", n);
    for (int i = 0; i <= n; i++) {
        scanf("%d", &arr[i]);
    }
    return 0;
}`,
};

/* ------------------------------ 文本渲染 ------------------------------ */

const normalizeSuggestions = (raw?: string[]): string[] => {
    if (!raw || raw.length === 0) return [];
    const flat: string[] = [];
    raw.forEach((item) => {
        const text = String(item || "").trim();
        if (!text) return;
        // 模型有时会把三个问题写进同一个字符串，这里按问号拆开
        const parts = text
            .split(/(?<=？)/)
            .map((s) => s.trim())
            .filter(Boolean);
        if (parts.length > 1) flat.push(...parts);
        else flat.push(text);
    });
    return flat
        .map((s) =>
            s
                // 去掉「1.」「2、」「(3)」这类序号和包裹的引号
                .replace(/^\s*[(（]?\d+[)）.、,]\s*/, "")
                .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
                .trim()
        )
        .filter((s) => s.length > 2)
        .slice(0, 3);
};

const escapeHtml = (text: string) =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

const inlineHtml = (text: string) =>
    escapeHtml(text)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

/** 把回答文本转成与原型一致的段落 / 列表 / 代码块 */
const answerToHtml = (text: string) => {
    if (!text) return "";

    const lines = text.split(/\r?\n/);
    const out: string[] = [];
    let i = 0;

    while (i < lines.length) {
        const raw = lines[i];
        const line = raw.trim();

        if (!line) {
            i++;
            continue;
        }

        if (/^```/.test(line)) {
            const buf: string[] = [];
            i++;
            while (i < lines.length && !/^```/.test(lines[i].trim())) {
                buf.push(lines[i]);
                i++;
            }
            i++;
            out.push(
                `<div class="code-block">${escapeHtml(buf.join("\n"))}</div>`
            );
            continue;
        }

        if (/^#{1,4}\s+/.test(line)) {
            out.push(
                `<div class="section-label">${inlineHtml(
                    line.replace(/^#{1,4}\s+/, "")
                )}</div>`
            );
            i++;
            continue;
        }

        if (/^\d+[.、)]\s+/.test(line)) {
            const items: string[] = [];
            while (i < lines.length && /^\s*\d+[.、)]\s+/.test(lines[i])) {
                items.push(
                    inlineHtml(lines[i].replace(/^\s*\d+[.、)]\s+/, ""))
                );
                i++;
            }
            out.push(
                `<ol style="margin-left:20px;line-height:1.9;font-size:14.5px;">${items
                    .map((x) => `<li>${x}</li>`)
                    .join("")}</ol>`
            );
            continue;
        }

        if (/^[-*·•]\s+/.test(line)) {
            const items: string[] = [];
            while (i < lines.length && /^\s*[-*·•]\s+/.test(lines[i])) {
                items.push(
                    inlineHtml(lines[i].replace(/^\s*[-*·•]\s+/, ""))
                );
                i++;
            }
            out.push(
                `<ul style="margin-left:20px;line-height:1.9;font-size:14.5px;">${items
                    .map((x) => `<li>${x}</li>`)
                    .join("")}</ul>`
            );
            continue;
        }

        out.push(
            `<p style="margin-bottom:12px;line-height:1.85;font-size:14.5px;">${inlineHtml(
                line
            )}</p>`
        );
        i++;
    }

    return out.join("");
};

/* --------------------------- C 代码语法着色 ---------------------------
 * 与论文原型一致：关键字 / 字符串 / 数字 / 函数名 / 预处理指令各自一种颜色，
 * 行号用 .ln，出错或待改的行加 .hit 底纹。
 */

const C_KEYWORDS = new Set([
    "auto", "break", "case", "char", "const", "continue", "default", "do",
    "double", "else", "enum", "extern", "float", "for", "goto", "if",
    "inline", "int", "long", "register", "restrict", "return", "short",
    "signed", "sizeof", "static", "struct", "switch", "typedef", "union",
    "unsigned", "void", "volatile", "while", "NULL", "true", "false", "bool",
]);

const cssEscape = (text: string) =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

const highlightLine = (line: string): string => {
    const out: string[] = [];
    let buffer = "";
    let i = 0;

    const flush = () => {
        if (buffer) {
            out.push(cssEscape(buffer));
            buffer = "";
        }
    };

    while (i < line.length) {
        const ch = line[i];

        // 行注释
        if (ch === "/" && line[i + 1] === "/") {
            flush();
            out.push(`<span class="comment">${cssEscape(line.slice(i))}</span>`);
            return out.join("");
        }

        // 字符串 / 字符
        if (ch === '"' || ch === "'") {
            let j = i + 1;
            while (j < line.length && line[j] !== ch) {
                if (line[j] === "\\") j++;
                j++;
            }
            j = Math.min(j + 1, line.length);
            flush();
            out.push(`<span class="string">${cssEscape(line.slice(i, j))}</span>`);
            i = j;
            continue;
        }

        // 头文件：<stdio.h>
        if (ch === "<" && /^<[A-Za-z0-9_./]+>/.test(line.slice(i))) {
            const matched = line.slice(i).match(/^<[A-Za-z0-9_./]+>/)![0];
            flush();
            out.push(`<span class="string">${cssEscape(matched)}</span>`);
            i += matched.length;
            continue;
        }

        // 预处理指令
        if (ch === "#") {
            let j = i + 1;
            while (j < line.length && /\s/.test(line[j])) j++;
            const start = j;
            while (j < line.length && /[A-Za-z]/.test(line[j])) j++;
            flush();
            out.push(`<span class="preprocessor">#</span>`);
            out.push(
                `<span class="preprocessor">${cssEscape(
                    line.slice(start, j)
                )}</span>`
            );
            i = j;
            continue;
        }

        // 数字
        if (/[0-9]/.test(ch) && !/[A-Za-z_]/.test(line[i - 1] || "")) {
            let j = i;
            while (j < line.length && /[0-9a-fA-FxX.]/.test(line[j])) j++;
            flush();
            out.push(`<span class="number">${cssEscape(line.slice(i, j))}</span>`);
            i = j;
            continue;
        }

        // 标识符：关键字 / 函数名 / 普通
        if (/[A-Za-z_]/.test(ch)) {
            let j = i;
            while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) j++;
            const word = line.slice(i, j);
            const isCall = /^\s*\(/.test(line.slice(j));

            if (C_KEYWORDS.has(word)) {
                flush();
                out.push(`<span class="keyword">${word}</span>`);
            } else if (isCall) {
                flush();
                out.push(`<span class="function">${word}</span>`);
            } else {
                buffer += word;
            }
            i = j;
            continue;
        }

        buffer += ch;
        i++;
    }

    flush();
    return out.join("");
};

/** 整段代码渲染成原型里的 .code-line 行结构；hit 里的行加高亮底色 */
const highlightCode = (
    code: string,
    hits?: Set<string>,
    withLn = true
): string =>
    code
        .split("\n")
        .map((line, index) => {
            const hit =
                !!hits &&
                hits.size > 0 &&
                line.trim().length > 0 &&
                hits.has(line.trim());
            const ln = withLn ? `<span class="ln">${index + 1}</span>` : "";
            return (
                `<span class="code-line${hit ? " hit" : ""}">` +
                ln +
                `${highlightLine(line)}</span>`
            );
        })
        .join("");

/* ------------------------------ 评分组件 ------------------------------ */

const StarRating = ({
    label,
    value,
    onRate,
}: {
    label: string;
    value: number;
    onRate: (rating: number) => void;
}) => (
    <div className="rating-row">
        <span className="rating-label">{label}</span>
        <div className="rating-stars">
            {[1, 2, 3, 4, 5].map((star) => (
                <span
                    key={star}
                    className={"star" + (star <= value ? " on" : "")}
                    onClick={() => onRate(star)}
                >
                    ★
                </span>
            ))}
        </div>
        {value > 0 ? (
            <span className="rating-label" style={{ fontSize: 12 }}>
                已评分 {value} 分 · 已写入本次交互记录
            </span>
        ) : (
            <span className="rating-label" style={{ fontSize: 12 }}>
                评分会写入本次交互记录
            </span>
        )}
    </div>
);

/* --------------------------- 补充说明小卡片 ---------------------------
 * 与原型 .tips-container 完全一致：概念问答用「举个例子」，
 * 代码理解用「顺带一提」，错误诊断用「再深一层」+ 边界提示。
 */

const BulbIcon = () => (
    <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        <path d="M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z"></path>
    </svg>
);

const TIP_PREFIX = /^\s*(再深一层|顺带一提|举个例子|补充一句)\s*[，,：:、]?\s*/;

const Tips = ({
    title,
    content,
    warn,
    bulb,
}: {
    title: string;
    content: string;
    warn?: boolean;
    bulb?: boolean;
}) => {
    // 模型常在正文里又写一遍「顺带一提，」，标题已经写了，这里去掉重复
    const text = (content || "").replace(TIP_PREFIX, "");

    return (
        <div className={"tips-container" + (warn ? " is-warn" : "")}>
            <div className="tips-header">
                {bulb && <BulbIcon />}
                {title}
            </div>
            <div
                className="tips-content"
                dangerouslySetInnerHTML={{ __html: inlineHtml(text) }}
            />
        </div>
    );
};

/* ---------------------------- 用法小样例（插件） ----------------------------
 * 回答里出现具体语言要素（`return 0`、`break`、`scanf` 这类库函数……）时才渲染：
 * 先用一句生活化的类比说清用法，再给 2–5 行伪代码。内容不相关时后端不会给数据，
 * 这里自然什么都不出现。
 */
const SampleShowcase = ({
    title,
    note,
    code,
}: {
    title?: string;
    note?: string;
    code: string;
}) => {
    const name = (title || "").replace(/`/g, "").trim();

    return (
        <div className="sample-card">
            <div className="sample-head">
                <span className="sample-tag">用法小样例</span>
                {name && <span className="sample-name">{name}</span>}
            </div>
            {note && (
                <div
                    className="sample-note"
                    dangerouslySetInnerHTML={{
                        __html: inlineHtml(note.replace(TIP_PREFIX, "")),
                    }}
                />
            )}
            <div
                className="sample-code"
                dangerouslySetInnerHTML={{
                    __html: highlightCode(code, undefined, false),
                }}
            />
        </div>
    );
};

/* ---------------------------- 伪代码（降级产物） ----------------------------
 * 学生直接要「完整代码」时，后端按课程约定降级成「思路 + 伪代码」。
 * 这一块和「用法小样例」是两件事：小样例是带注释的短代码，这里是步骤式的方案。
 */
const PseudoCard = ({ title, code }: { title?: string; code: string }) => {
    const name = (title || "").replace(/`/g, "").trim();
    const lines = (code || "").split("\n");

    return (
        <div className="pseudo-card">
            <div className="pseudo-head">
                <span className="pseudo-tag">思路 · 伪代码</span>
                {name && <span className="pseudo-name">{name}</span>}
                <span className="pseudo-hint">按课程约定，不给完整代码</span>
            </div>
            <div className="pseudo-code">
                {lines.map((line, index) => (
                    <div className="pseudo-line" key={index}>
                        {line.trim() ? line : "\u00A0"}
                    </div>
                ))}
            </div>
        </div>
    );
};

/* ---------------------------- 评分下的文字评价 ----------------------------
 * 给一次留下自己那句话的机会：不计星、不必长，提交后不再改。
 */
const CommentBox = ({
    value,
    done,
    onChange,
    onSubmit,
}: {
    value: string;
    done: boolean;
    onChange: (value: string) => void;
    onSubmit: () => void;
}) => (
    <div className="comment-row">
        <input
            className="comment-input"
            value={value}
            maxLength={200}
            placeholder={
                done
                    ? "评价已记录，谢谢你的这句话"
                    : "想补充一句？比如哪里还没讲清楚（可选）"
            }
            disabled={done}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    onSubmit();
                }
            }}
        />
        <button
            type="button"
            className="comment-submit"
            disabled={done || !value.trim()}
            onClick={onSubmit}
        >
            {done ? "已提交" : "提交"}
        </button>
    </div>
);

/* ---------------------------- 卡内追问输入框 ---------------------------- */

const InlineComposer = ({
    id,
    nextFollow,
    value,
    placeholder,
    onChange,
    onFollow,
    onNewTopic,
    onEmpty,
}: {
    id: string;
    nextFollow: number;
    value: string;
    placeholder: string;
    onChange: (value: string) => void;
    onFollow: (question: string) => void;
    onNewTopic: () => void;
    onEmpty: () => void;
}) => {
    const submit = () => {
        const q = value.replace(/\s+/g, " ").trim();
        if (!q) {
            onEmpty();
            return;
        }
        onFollow(q);
    };

    return (
        <div className="inline-composer">
            <div className="inline-label">
                <span>在这一轮继续追问</span>
                <span className="inline-count">
                    追加为本轮第 {nextFollow} 条追问
                </span>
            </div>
            <textarea
                className="inline-textarea"
                id={id}
                rows={2}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        submit();
                    }
                }}
            />
            <div className="inline-actions">
                <span className="inline-hint">
                    追问接在本轮里，不会再开一个窗口；要开新一轮请用顶部提问
                </span>
                <button
                    className="btn-text inline-new"
                    type="button"
                    onClick={onNewTopic}
                >
                    改问新内容
                </button>
                <button
                    className="btn btn-primary btn-inline"
                    type="button"
                    onClick={submit}
                >
                    追问
                </button>
            </div>
        </div>
    );
};

/* ------------------------------ 主体组件 ------------------------------ */

export const CodePilotAssistant = () => {
    const { context } = useContext(AuthContext);
    const { socket } = useContext(SocketContext);

    const [active, setActive] = useState<Entry>("ask");
    const [rounds, setRounds] = useState<Record<Entry, Round[]>>({
        ask: [],
        read: [],
        diag: [],
    });
    const [inputs, setInputs] = useState<Record<Entry, string>>({
        ask: "return 0 到底有什么用？不写会怎样？",
        read: "swap(&arr[j], &arr[j + 1]) 这里为什么一定要取地址？",
        diag: "输入 3 之后程序直接崩了，什么都没打印出来。",
    });
    const [codes, setCodes] = useState<Record<Entry, string>>({
        ask: "",
        read: DEFAULT_CODE.read,
        diag: DEFAULT_CODE.diag,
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
    const [toast, setToast] = useState("");
    const [recent, setRecent] = useState<RecentItem[]>([]);

    const toastTimer = useRef<number | null>(null);
    const handlers = useRef<Map<string, (payload: any) => void>>(new Map());
    const pendingTimers = useRef<number[]>([]);

    const showToast = useCallback((message: string) => {
        setToast(message);
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(""), 2200);
    }, []);

    /* 最近对话：真实读取自己的交互记录 */
    useEffect(() => {
        let alive = true;

        apiRecentResponses(context?.token)
            .then(async (res) => {
                const data = await res.json();
                if (!alive || !data.success || !Array.isArray(data.responses)) {
                    return;
                }
                const items: RecentItem[] = [];
                data.responses.forEach((it: any) => {
                    const type: string = it?.type || "";
                    let entry: Entry | null = null;
                    if (type.indexOf("ask-question") === 0) entry = "ask";
                    else if (type.indexOf("explain-code") === 0) entry = "read";
                    else if (type.indexOf("help-fix-code") === 0) entry = "diag";
                    if (!entry) return;

                    const q = it?.data?.question;
                    const question =
                        typeof q === "string" && q.trim()
                            ? q.trim()
                            : ENTRY_META[entry].label + "（一段代码）";

                    if (items.length < 3) {
                        items.push({ id: String(it.id), entry, question });
                    }
                });
                setRecent(items);
            })
            .catch(() => {});

        return () => {
            alive = false;
        };
    }, [context?.token]);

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
                } else if (msg.type === "error") {
                    handlers.current.delete(round.id);
                    patchRound(entry, round.id, {
                        stream: false,
                        finished: true,
                        error: msg.message || "这次没能生成回答，请再试一次",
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
                    error: "连接还没建立好，刷新页面后再试一次",
                });
                showToast("连接还没建立好，刷新页面后再试一次");
                return;
            }

            live.emit("codex", {
                data: payload,
                type: socketType,
                id: round.id,
                from: live.id,
                userId: context?.user?.id,
            });

            // 兜底：模型超时/出错时后端不发 done，这里收口，避免一直转圈
            const timer = window.setTimeout(() => {
                const still = handlers.current.get(round.id);
                if (!still) return;
                handlers.current.delete(round.id);
                patchRound(entry, round.id, {
                    stream: false,
                    finished: true,
                    error: "这次等太久没等到回答，请再试一次",
                });
            }, 180000);
            pendingTimers.current.push(timer);
        },
        [socket, context?.user?.id, patchRound, showToast, waitForSocket]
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

    /* ------------------------------ 顶部提问 ------------------------------ */

    const submitTop = async (entry: Entry) => {
        const question = (inputs[entry] || "").replace(/\s+/g, " ").trim();

        if (!question) {
            showToast("请先输入问题");
            return;
        }
        if (entry !== "ask" && !(codes[entry] || "").trim()) {
            showToast("请先粘贴或输入代码");
            return;
        }

        // 原型行为：同一入口里问过的同一个问题不重复生成，直接展开那一轮
        const norm = (t: string) => t.replace(/\s+/g, "").toLowerCase();
        const dupIndex = rounds[entry].findIndex(
            (r) => norm(r.question) === norm(question)
        );
        if (dupIndex > -1) {
            const target = rounds[entry][dupIndex];
            const gid = target.mainId || target.id;
            const groupNo = groupIdsOf(entry).indexOf(gid) + 1;
            setFolded((prev) => ({ ...prev, [gid]: false }));
            showToast(`这个问题已在第 ${groupNo} 轮回答过`);
            document
                .getElementById(`round-${target.id}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            return;
        }

        try {
            const res = await apiInitResponse(context?.token, INIT_TYPE[entry]);
            const data = await res.json();
            if (!data.success) {
                showToast("初始化失败，请重试");
                return;
            }

            const round: Round = {
                id: data.id,
                entry,
                question,
                code: entry === "ask" ? undefined : codes[entry],
                stream: true,
                finished: false,
            };

            addRound(entry, round);
            setInputs((prev) => ({ ...prev, [entry]: "" }));
            startRound(
                entry,
                round,
                SOCKET_TYPE[entry],
                entry === "ask"
                    ? { question }
                    : { question, code: codes[entry] }
            );
            showToast("已提交 · 顶部输入框已清空");
        } catch (error) {
            showToast("提交失败，请重试");
        }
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
                    showToast("追问失败，请重试");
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
                    stream: true,
                    finished: false,
                };
                addRound(entry, round);
                startRound(entry, round, "fix-code", {
                    question,
                    code: parent.code || "",
                });
                showToast("追问已提交，正在生成…");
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
                showToast("追问没能建立，刷新页面后再试一次");
                return;
            }

            const round: Round = {
                id: data.id,
                mainId,
                reply: true,
                entry,
                question,
                code: parent.code,
                stream: true,
                finished: false,
            };

            addRound(entry, round);
            startRound(entry, round, REPLY_TYPE[entry], {
                mainId,
                question,
            });
            showToast("追问已提交，正在生成…");
        } catch (error) {
            showToast("追问失败，请重试");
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
            showToast("评分已写入本次交互记录");
        } catch (error) {
            showToast("评分提交失败");
        }
    };

    /* 评分下面那句文字评价，走同一个接口的 reason 字段 */
    const sendComment = async (round: Round) => {
        const text = (comments[round.id] || "").trim();

        if (!text) {
            showToast("先写一句评价再提交");
            return;
        }

        if (!ratings[round.id]) {
            showToast("先点一下星星打分，再写评价");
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
            showToast("评价已提交，谢谢你的反馈");
        } catch (error) {
            showToast("评价提交失败，请稍后再试");
        }
    };

    /* ------------------------------ 渲染 ------------------------------ */

    const currentRounds = rounds[active];
    const meta = ENTRY_META[active];

    /* 演示账号的 firstName 是占位值，别直接显示在右上角 */
    const displayName = useMemo(() => {
        const name = (context?.user?.firstName || "").trim();
        if (!name || /yourfirst/i.test(name)) return "同学";
        return name;
    }, [context?.user?.firstName]);

    /* 诊断过的行在上方代码区加底纹（原型里的 .code-line.hit） */
    const hitLines = useMemo(() => {
        const set = new Set<string>();
        if (active !== "diag") return set;
        rounds.diag.forEach((round) => {
            (round.lines || []).forEach((line) => {
                const code = (line.code || "").trim();
                if (code && (line.explanation || "").trim()) set.add(code);
            });
        });
        return set;
    }, [active, rounds.diag]);

    const placeholderFor = (round: Round) => {
        const first = round.suggestions && round.suggestions[0];
        return first ? `例：${first.replace(/`/g, "")}` : "把你的追问写清楚…";
    };

    const renderAnswer = (round: Round) => {
        if (round.error) {
            return <div className="answer-loading">{round.error}</div>;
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
                    <div className="answer-loading">
                        这次没有拿到回答，请再试一次。
                    </div>
                );
            }
            return <div className="answer-loading">正在生成回答…</div>;
        }

        /* ---------------- 概念问答：正文 + 举个例子 ---------------- */
        if (round.entry === "ask") {
            return (
                <>
                    <div
                        style={{ lineHeight: 1.85, fontSize: 14.5 }}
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
                                title="举个例子"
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
                            style={{ lineHeight: 1.85, fontSize: 14.5 }}
                            dangerouslySetInnerHTML={{
                                __html: answerToHtml(
                                    round.explanation || round.answer || ""
                                ),
                            }}
                        />
                    )}

                    {sections.map((section, sIndex) => (
                        <div key={sIndex}>
                            {section.label && (
                                <div className="section-label">
                                    {section.label}
                                </div>
                            )}
                            {section.badge && (
                                <div style={{ marginBottom: 8 }}>
                                    <span className="badge badge-amber">
                                        {section.badge}
                                    </span>
                                </div>
                            )}
                            {section.paragraphs.map((text, pIndex) => (
                                <p
                                    key={pIndex}
                                    style={{
                                        marginBottom: 10,
                                        lineHeight: 1.85,
                                        fontSize: 14.5,
                                    }}
                                    dangerouslySetInnerHTML={{
                                        __html: inlineHtml(text),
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
                                round.entry === "diag" ? "再深一层" : "顺带一提"
                            }
                            content={round.aside}
                            bulb={round.entry !== "diag"}
                        />
                    )}

                    {round.entry === "diag" && round.finished && (
                        <Tips
                            warn
                            title="按错误诊断的边界"
                            content="这里只给位置、类型和方向，不生成改好的完整代码。把这几处改过来、再跑一次，是你自己的练习；如果改完还有问题，把新的现象再提交一次即可。"
                        />
                    )}
                </>
            );
        }

        const visibleLines =
            round.entry === "diag"
                ? (round.lines || []).filter(
                      (line) => (line.explanation || "").trim().length > 0
                  )
                : round.lines || [];

        return (
            <div>
                {(round.explanation || round.answer) && (
                    <div
                        style={{ lineHeight: 1.85, fontSize: 14.5 }}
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
                            {round.entry === "diag" ? "要改的位置" : "逐行看"}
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
                    />
                )}

                {round.aside && (
                    <Tips
                        title={round.entry === "diag" ? "再深一层" : "顺带一提"}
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
                label: "代码解释",
                icon: (
                    <path d="M4 19.5A2.5 2.5 0 016.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
                ),
            };
        }
        if (entry === "diag") {
            return {
                color: "var(--error)",
                borderColor: "var(--error)",
                label: "诊断结果",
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
            label: "回答 · 概念解释",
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
                    <div className="follow-tag">追问 {followNo}</div>
                )}

                <div className="user-bubble">
                    <p
                        dangerouslySetInnerHTML={{
                            __html: inlineHtml(round.question),
                        }}
                    />
                </div>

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
                                你可能接着想问：
                            </div>
                            {round.suggestions.map((s, i) => (
                                <div
                                    className="follow-question-item"
                                    key={i}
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
                                    dangerouslySetInnerHTML={{
                                        __html: inlineHtml(s),
                                    }}
                                />
                            ))}
                        </div>
                    )}

                    {round.finished && (
                        <>
                            <StarRating
                                label={
                                    round.entry === "diag"
                                        ? "这次诊断对你有帮助吗？"
                                        : round.entry === "read"
                                        ? "这个解释对你有帮助吗？"
                                        : "这个回答对你有帮助吗？"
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
                    <span
                        style={{
                            fontWeight: 500,
                            color: "var(--text-secondary)",
                        }}
                    >
                        欢迎，{displayName}
                    </span>
                    <div className="user-avatar">
                        <img
                            src={`https://ui-avatars.com/api/?name=${(
                                context?.user?.firstName || "S"
                            ).charAt(0)}&background=FF8C42&color=fff`}
                            alt="用户"
                            style={{ width: "100%", height: "100%" }}
                        />
                    </div>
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
                            三个入口
                        </h4>

                        {ENTRIES.map((entry) => (
                            <div
                                key={entry}
                                className={
                                    "tool-option" +
                                    (active === entry ? " active" : "")
                                }
                                id={`tool-${entry}`}
                                onClick={() => setActive(entry)}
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
                            界面只提供这三个入口，每个入口单独记录本次对话。先判断自己的问题是概念不懂、代码读不懂，还是代码有错，再选对应入口。
                        </div>
                    </div>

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
                            最近对话
                        </h4>
                        {recent.length === 0 ? (
                            <div
                                className="history-item"
                                style={{
                                    fontSize: 13,
                                    color: "var(--text-secondary)",
                                }}
                            >
                                暂无历史记录
                            </div>
                        ) : (
                            recent.map((item) => (
                                <div
                                    className="history-item"
                                    key={item.id}
                                    onClick={() => {
                                        setActive(item.entry);
                                        setInputs((prev) => ({
                                            ...prev,
                                            [item.entry]: item.question,
                                        }));
                                        window.scrollTo({
                                            top: 0,
                                            behavior: "smooth",
                                        });
                                    }}
                                    style={{
                                        fontSize: 13,
                                        color: "var(--text-secondary)",
                                        marginBottom: 8,
                                        cursor: "pointer",
                                    }}
                                >
                                    • {item.question}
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
                                                    ? "完成编辑"
                                                    : "编辑代码"}
                                            </button>
                                        )}
                                        <span className="badge badge-gray">
                                            {ENTRY_META[entry].badge}
                                        </span>
                                    </div>
                                </div>

                                {entry !== "ask" && (
                                    <div className="code-area">
                                        {editing[entry] ? (
                                            <div className="code-editor">
                                                <div
                                                    className="code-gutter"
                                                    aria-hidden="true"
                                                >
                                                    {(codes[entry] || "")
                                                        .split("\n")
                                                        .map((_, index) => (
                                                            <span key={index}>
                                                                {index + 1}
                                                            </span>
                                                        ))}
                                                </div>
                                                <textarea
                                                    className="code-textarea"
                                                    spellCheck={false}
                                                    value={codes[entry]}
                                                    onChange={(e) =>
                                                        setCodes((prev) => ({
                                                            ...prev,
                                                            [entry]:
                                                                e.target.value,
                                                        }))
                                                    }
                                                />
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
                                                onClick={() => {
                                                    setActive("ask");
                                                    setInputs((prev) => ({
                                                        ...prev,
                                                        ask: "return 0 到底有什么用？不写会怎样？",
                                                    }));
                                                }}
                                            >
                                                示例：
                                                <code>return 0</code>{" "}
                                                到底有什么用？
                                            </div>
                                            <div
                                                className="example-chip"
                                                onClick={() => {
                                                    setActive("ask");
                                                    setInputs((prev) => ({
                                                        ...prev,
                                                        ask: "帮我写一个完整的通讯录管理系统，要有增删改查。",
                                                    }));
                                                }}
                                            >
                                                示例：帮我写一个完整的通讯录管理系统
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
                                                entry === "diag"
                                                    ? {
                                                          padding: "10px 28px",
                                                          background:
                                                              "linear-gradient(135deg, #FF7675, #FAB1A0)",
                                                          boxShadow: "none",
                                                      }
                                                    : { padding: "10px 30px" }
                                            }
                                            onClick={() => submitTop(entry)}
                                        >
                                            {ENTRY_META[entry].button}
                                            {entry === "ask" && (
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
                                        本次对话 · {groupsOf(entry).length} 轮
                                    </div>
                                    <div className="thread-actions">
                                        <button
                                            className="btn-chip"
                                            type="button"
                                            data-act="fold"
                                            onClick={() => collapseAll(entry)}
                                        >
                                            {allFolded(entry)
                                                ? "全部展开"
                                                : "全部折叠"}
                                        </button>
                                        <button
                                            className="btn-chip"
                                            type="button"
                                            onClick={() => newTopic(entry)}
                                        >
                                            新提问
                                        </button>
                                    </div>
                                </div>

                                {groupsOf(entry).map((group, gIndex) => {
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
                                                onClick={() =>
                                                    toggleRound(group.id)
                                                }
                                            >
                                                <span className="round-no">
                                                    第 {gIndex + 1} 轮
                                                </span>
                                                <span
                                                    className="round-q"
                                                    dangerouslySetInnerHTML={{
                                                        __html: inlineHtml(
                                                            group.main.question
                                                        ),
                                                    }}
                                                />
                                                {group.replies.length > 0 && (
                                                    <span className="round-count">
                                                        含 {group.replies.length}{" "}
                                                        次追问
                                                    </span>
                                                )}
                                                <span className="round-toggle">
                                                    {foldedNow
                                                        ? "展开"
                                                        : "收起"}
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
                                                            "先写一句追问，或直接点上面的推荐问题"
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
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className={"cp-toast" + (toast ? " show" : "")}>{toast}</div>
        </>
    );
};
