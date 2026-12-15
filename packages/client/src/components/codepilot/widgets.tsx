import { useState } from "react";

import { useLang } from "../../i18n";
import { copyText } from "./clipboard";
import { highlightCode } from "./code";
import { inlineHtml } from "./text";

/* 代码卡片通用小按钮：复制代码；点击不触发外层折叠等行为 */
export const CopyButton = ({ text }: { text: string }) => {
    const { t } = useLang();
    const [copied, setCopied] = useState(false);

    return (
        <button
            type="button"
            className="code-action-btn"
            title={t("sample.copyHint")}
            onClick={async (event) => {
                event.stopPropagation();
                const ok = await copyText(text);
                if (!ok) return;
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
            }}
        >
            {copied ? t("sample.copied") : t("sample.copy")}
        </button>
    );
};

/* ------------------------------ 评分组件 ------------------------------ */

export const StarRating = ({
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
                    <button
                        type="button"
                        key={star}
                        className={
                            "star star-btn" + (star <= value ? " on" : "")
                        }
                        aria-label={t("rating.starLabel", { n: star })}
                        aria-pressed={star <= value}
                        onClick={() => onRate(star)}
                    >
                        ★
                    </button>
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

export const BulbIcon = () => (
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
export const TIP_PREFIX =
    /^\s*(再深一层|顺带一提|举个例子|补充一句|by the way|one more thing|one level deeper|going deeper|digging deeper|a quick example|for example)\s*[，,：:、.\-]?\s*/i;

export const Tips = ({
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
export const SampleShowcase = ({
    title,
    note,
    code,
    onUse,
}: {
    title?: string;
    note?: string;
    code: string;
    onUse?: () => void;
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
                <span className="code-actions">
                    {onUse && (
                        <button
                            type="button"
                            className="code-action-btn"
                            onClick={(event) => {
                                event.stopPropagation();
                                onUse();
                            }}
                        >
                            {t("sample.use")}
                        </button>
                    )}
                    <CopyButton text={code} />
                </span>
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
export const PseudoCard = ({ title, code }: { title?: string; code: string }) => {
    const name = (title || "").replace(/`/g, "").trim();
    const lines = (code || "").split("\n");
    const { t } = useLang();

    return (
        <div className="pseudo-card">
            <div className="pseudo-head">
                <span className="pseudo-tag">{t("pseudo.tag")}</span>
                {name && <span className="pseudo-name">{name}</span>}
                <span className="pseudo-hint">{t("pseudo.hint")}</span>
                <span className="code-actions">
                    <CopyButton text={code} />
                </span>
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
export const RoundCode = ({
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
                <CopyButton text={text} />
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
export const CommentBox = ({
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
                aria-label={t("comment.placeholder")}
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

export const InlineComposer = ({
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
                aria-label={t("inline.label")}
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
