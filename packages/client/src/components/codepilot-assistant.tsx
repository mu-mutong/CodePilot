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
import { Dictionary, Lang, useLang } from "../i18n";
import { LangSwitch } from "./lang-switch";
import { DisclaimerComponent } from "./utils/disclaimer";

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
    /** 这一轮的时间戳，用来给「最近对话」排序（历史轮次从后端带回来） */
    time?: number;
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
    time: number;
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

/* ------------------------------ 文本渲染 ------------------------------ */

const normalizeSuggestions = (raw?: string[]): string[] => {
    if (!raw || raw.length === 0) return [];
    const flat: string[] = [];
    raw.forEach((item) => {
        const text = String(item || "").trim();
        if (!text) return;
        // 模型有时会把三个问题写进同一个字符串，这里按问号拆开（中英文都拆）
        const parts = text
            .split(/(?<=[？?])/)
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

/* 「第 1–4 行：」「第 7 行」这类行号开头在原型里是加粗的，
   分段正文和「修正方向」的条目都靠它做视觉锚点 */
const leadBoldHtml = (text: string) => {
    const match = /^(第[^：:，。；;]{1,12}行)([：:]\s*)?/.exec(text || "");

    if (!match) return inlineHtml(text);

    const head = escapeHtml(match[1]);
    const rest = (text || "").slice(match[0].length);

    return `<strong class="lead">${head}${match[2] ? "：" : ""}</strong>${inlineHtml(
        rest
    )}`;
};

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

/* ---------------------------- 历史记录还原 ----------------------------
 * 登录后把数据库里的记录还原成对话流：主问题一轮 + 它下面的追问。
 * 历史轮次默认全部折叠（只露出问题），展开后内容与当次生成完全一致。
 */

/** 数据库里的 type 对应界面的哪个入口 */
const entryOfType = (type: string): Entry | null => {
    const base = String(type || "").replace(/-v\d+$/, "");
    if (base === "ask-question") return "ask";
    if (base === "explain-code") return "read";
    if (base === "help-fix-code") return "diag";
    return null;
};

/** 「要改的位置」只留真正有代码的行：历史数据里也有结构行噪声 */
const cleanLines = (lines: any): LineNote[] | undefined => {
    if (!Array.isArray(lines)) return undefined;
    const kept = lines.filter(
        (line: any) =>
            String(line?.code || "").trim().length > 0 &&
            String(line?.explanation || "").trim().length > 0
    );
    return kept.length > 0 ? kept : undefined;
};

/** 一条记录里的 response（已由后端裁剪过）→ Round 的内容字段 */
const contentOfResponse = (resp: any): Partial<Round> => {
    const str = (value: any) =>
        typeof value === "string" && value.trim() ? value : undefined;

    const suggestions = normalizeSuggestions(
        Array.isArray(resp?.suggestions) ? resp.suggestions : undefined
    );

    return {
        answer: str(resp?.answer),
        example: str(resp?.example),
        aside: str(resp?.aside),
        explanation: str(resp?.explanation),
        sections: Array.isArray(resp?.sections) ? resp.sections : undefined,
        lines: cleanLines(resp?.lines),
        sampleCode: str(resp?.rawCode),
        codeTitle: str(resp?.codeTitle),
        pseudo: str(resp?.pseudo),
        pseudoTitle: str(resp?.pseudoTitle),
        codeParts: Array.isArray(resp?.codeParts) ? resp.codeParts : undefined,
        suggestions: suggestions.length > 0 ? suggestions : undefined,
    };
};

/** 这条记录到底有没有可显示的内容（空壳记录直接丢掉） */
const hasRestorableContent = (resp: any) => {
    const content = contentOfResponse(resp);
    return Boolean(
        content.answer ||
            content.explanation ||
            content.example ||
            content.aside ||
            content.sampleCode ||
            content.pseudo ||
            (content.sections && content.sections.length > 0) ||
            (content.lines && content.lines.length > 0)
    );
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
}) => {
    const { t } = useLang();

    return (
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
                    {t("rating.rated", { n: value })}
                </span>
            ) : (
                <span className="rating-label" style={{ fontSize: 12 }}>
                    {t("rating.notRated")}
                </span>
            )}
        </div>
    );
};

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

/* 模型常在正文里又写一遍标题，这里去掉重复（中英文都要能去掉） */
const TIP_PREFIX =
    /^\s*(再深一层|顺带一提|举个例子|补充一句|by the way|one more thing|one level deeper|going deeper|digging deeper|a quick example|for example)\s*[，,：:、.\-]?\s*/i;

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
    /* 标题可能被模型写成 "===" 这种符号，不是函数名就别显示，免得像乱码 */
    const raw = (title || "").replace(/`/g, "").trim();
    const name = /[A-Za-z_]/.test(raw) ? raw : "";
    const { t } = useLang();

    return (
        <div className="sample-card">
            <div className="sample-head">
                <span className="sample-tag">{t("sample.tag")}</span>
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
    const { t } = useLang();

    return (
        <div className="pseudo-card">
            <div className="pseudo-head">
                <span className="pseudo-tag">{t("pseudo.tag")}</span>
                {name && <span className="pseudo-name">{name}</span>}
                <span className="pseudo-hint">{t("pseudo.hint")}</span>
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

/* ---------------------------- 提问时的代码 ----------------------------
 * 这一轮问的是哪段代码：历史还原和实时对话都挂在卡片上方，默认展开，
 * 长代码在框内滚动，也可以收起。行号与诊断命中的行高亮沿用代码区样式。
 */
const RoundCode = ({
    code,
    hits,
}: {
    code: string;
    hits?: Set<string>;
}) => {
    const { t } = useLang();
    const [open, setOpen] = useState(true);
    const text = (code || "").replace(/\s+$/, "");
    if (!text.trim()) return null;
    const lineCount = text.split("\n").length;

    const toggle = () => setOpen((value) => !value);

    return (
        <div className={"round-code" + (open ? " is-open" : "")}>
            <div
                className="round-code-head"
                role="button"
                tabIndex={0}
                onClick={toggle}
                onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggle();
                    }
                }}
            >
                <span className="round-code-tag">{t("round.codeTag")}</span>
                <span className="round-code-lines">
                    {t("round.codeLines", {
                        n: lineCount,
                        s: lineCount === 1 ? "" : "s",
                    })}
                </span>
                <span className="round-code-toggle">
                    {open ? t("round.codeFold") : t("round.codeExpand")}
                </span>
            </div>
            {open && (
                <div
                    className="round-code-body"
                    dangerouslySetInnerHTML={{
                        __html: highlightCode(text, hits),
                    }}
                />
            )}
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
}) => {
    const { t } = useLang();

    return (
        <div className="comment-row">
            <input
                className="comment-input"
                value={value}
                maxLength={200}
                placeholder={done ? t("comment.donePlaceholder") : t("comment.placeholder")}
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
                {done ? t("comment.done") : t("comment.submit")}
            </button>
        </div>
    );
};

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
    const { t } = useLang();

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
                <span>{t("inline.label")}</span>
                <span className="inline-count">
                    {t("inline.count", { n: nextFollow })}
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
                <span className="inline-hint">{t("inline.hint")}</span>
                <button
                    className="btn-text inline-new"
                    type="button"
                    onClick={onNewTopic}
                >
                    {t("inline.newTopic")}
                </button>
                <button
                    className="btn btn-primary btn-inline"
                    type="button"
                    onClick={submit}
                >
                    {t("inline.submit")}
                </button>
            </div>
        </div>
    );
};

/* ------------------------------ 主体组件 ------------------------------ */

export const CodePilotAssistant = () => {
    const { context } = useContext(AuthContext);
    const { socket } = useContext(SocketContext);
    const { t, copy, lang } = useLang();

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

                const records = data.responses.filter(
                    (it: any) =>
                        entryOfType(it?.type) &&
                        hasRestorableContent(it?.response)
                );

                /* 诊断的卡内追问是独立记录，只有 parentId 还指着一个能显示的
                   主记录时才归到那个窗口里，否则自己占一个窗口 */
                const usable = new Set(
                    records.map((it: any) => String(it.id))
                );

                const next: Record<Entry, Round[]> = {
                    ask: [],
                    read: [],
                    diag: [],
                };
                const nextFolded: Record<string, boolean> = {};
                const nextRatings: Record<string, number> = {};

                records
                    .slice()
                    /* 服务端按时间倒序给的，翻过来才是「上旧下新」 */
                    .reverse()
                    .forEach((it: any) => {
                        const entry = entryOfType(it.type) as Entry;
                        const question =
                            typeof it.question === "string"
                                ? it.question.trim()
                                : "";
                        const parentId =
                            typeof it.parentId === "string" &&
                            usable.has(it.parentId)
                                ? it.parentId
                                : undefined;

                        const round: Round = {
                            id: String(it.id),
                            mainId: parentId,
                            reply: !!parentId,
                            standalone: entry === "diag" && !!parentId,
                            entry,
                            question,
                            /* 优先用学生当时提交的原始代码，老记录退回格式化后的 code */
                            code:
                                (typeof it.originalCode === "string" &&
                                    it.originalCode.trim()) ||
                                (typeof it.code === "string" && it.code.trim()) ||
                                undefined,
                            time: it.time ? new Date(it.time).getTime() : 0,
                            stream: false,
                            finished: true,
                            ...contentOfResponse(it.response),
                        };

                        next[entry].push(round);

                        const rating = Number(it?.feedback?.rating) || 0;
                        if (rating > 0) nextRatings[round.id] = rating;

                        (it.followUps || []).forEach((fu: any) => {
                            const fuId = String(fu?.id || "");
                            const fuQuestion =
                                typeof fu?.question === "string"
                                    ? fu.question.trim()
                                    : "";
                            if (!fuId || !fuQuestion) return;
                            if (!hasRestorableContent(fu?.response)) return;

                            const replyRound: Round = {
                                id: fuId,
                                mainId: round.id,
                                reply: true,
                                entry,
                                question: fuQuestion,
                                code: round.code,
                                time: fu.time
                                    ? new Date(fu.time).getTime()
                                    : round.time,
                                stream: false,
                                finished: true,
                                ...contentOfResponse(fu.response),
                            };

                            next[entry].push(replyRound);

                            const fuRating = Number(fu?.feedback?.rating) || 0;
                            if (fuRating > 0) {
                                nextRatings[replyRound.id] = fuRating;
                            }
                        });
                    });

                /* 历史轮次一律折叠，只留问题那一行 */
                ENTRIES.forEach((entry) => {
                    next[entry].forEach((round) => {
                        nextFolded[round.mainId || round.id] = true;
                    });
                });

                restoredFor.current = token;

                setRounds(next);
                setFolded(nextFolded);
                setRatings((prev) => ({ ...nextRatings, ...prev }));
            })
            .catch(() => {});

        return () => {
            alive = false;
        };
        // 只在拿到 token（登录状态确定）时还原一次，切语言不重新拉
        // eslint-disable-next-line react-hooks/exhaustive-deps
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
                code: entry === "ask" ? undefined : codes[entry],
                time: Date.now(),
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
            showToast(t("toast.submitted"));
        } catch (error) {
            showToast(t("toast.submitFailed"));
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
                            {t("panel.entryNote")}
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
                                    onClick={() => openFromHistory(item)}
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
                                                        ask: t("top.chipReturnAsk"),
                                                    }));
                                                }}
                                                dangerouslySetInnerHTML={{
                                                    __html: inlineHtml(
                                                        t("top.chipReturn")
                                                    ),
                                                }}
                                            />
                                            <div
                                                className="example-chip"
                                                onClick={() => {
                                                    setActive("ask");
                                                    setInputs((prev) => ({
                                                        ...prev,
                                                        ask: t("top.chipSystemAsk"),
                                                    }));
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
                                        {t("thread.meta", {
                                            n: groupsOf(entry).length,
                                            s:
                                                groupsOf(entry).length === 1
                                                    ? ""
                                                    : "s",
                                        })}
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
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className={"cp-toast" + (toast ? " show" : "")}>{toast}</div>
        </>
    );
};
