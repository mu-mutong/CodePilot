import type { Round } from "./types";

/* 一轮问答（主问题 + 追问）导出成 Markdown */
type Copy = {
    entries: Record<string, string>;
    question: string;
    code: string;
    answer: string;
    lineNotes: string;
    sample: string;
    pseudo: string;
    suggestions: string;
    followUp: string;
    generatedAt: string;
};

const STRINGS: Record<"zh" | "en", Copy> = {
    zh: {
        entries: { ask: "概念问答", read: "代码理解", diag: "错误诊断" },
        question: "问题",
        code: "提问时的代码",
        answer: "回答",
        lineNotes: "要改的位置",
        sample: "用法小样例",
        pseudo: "思路 · 伪代码",
        suggestions: "推荐追问",
        followUp: "追问",
        generatedAt: "导出时间",
    },
    en: {
        entries: { ask: "Concept Q&A", read: "Code Reading", diag: "Error Diagnosis" },
        question: "Question",
        code: "Code asked about",
        answer: "Answer",
        lineNotes: "Lines to change",
        sample: "Quick sample",
        pseudo: "Plan · pseudocode",
        suggestions: "Suggested follow-ups",
        followUp: "Follow-up",
        generatedAt: "Exported at",
    },
};

const codeFence = (code: string, lang = "") => {
    const safe = (code || "").replace(/```/g, "``\u200b`");
    return ["```" + lang, safe.trimEnd(), "```"].join("\n");
};

const bodyOf = (round: Round, c: Copy): string[] => {
    const out: string[] = [];

    const lead = round.explanation || round.answer;
    if (lead && lead.trim()) {
        out.push(lead.trim(), "");
    }

    (round.sections || []).forEach((section) => {
        if (section.label) out.push(`### ${section.label}`, "");
        (section.paragraphs || []).forEach((p) => out.push(p, ""));
    });

    const lines = (round.lines || []).filter(
        (line) => (line.code || "").trim() && (line.explanation || "").trim()
    );
    if (lines.length > 0) {
        out.push(`### ${c.lineNotes}`, "");
        lines.forEach((line) => {
            out.push(`- \`${line.code.trim()}\`：${line.explanation.trim()}`);
        });
        out.push("");
    }

    const pseudo = (round.pseudo || "").trim();
    if (pseudo) {
        out.push(`### ${round.pseudoTitle || c.pseudo}`, "");
        out.push(codeFence(pseudo, ""), "");
    }

    const sample = (round.sampleCode || "").trim();
    if (sample) {
        out.push(`### ${round.codeTitle || c.sample}`, "");
        out.push(codeFence(sample, "c"), "");
    }

    const example = (round.example || "").trim();
    if (example) {
        out.push(`> ${example.replace(/\n/g, "\n> ")}`, "");
    }

    const aside = (round.aside || "").trim();
    if (aside) {
        out.push(`> ${aside.replace(/\n/g, "\n> ")}`, "");
    }

    (round.codeParts || []).forEach((part) => {
        if (part.title) out.push(`### ${part.title}`, "");
        (part.lines || []).forEach((line) => out.push(`- \`${line.code}\``));
        out.push("");
    });

    if (round.suggestions && round.suggestions.length > 0) {
        out.push(`### ${c.suggestions}`, "");
        round.suggestions.forEach((s) => out.push(`- ${s}`));
        out.push("");
    }

    return out;
};

export const groupToMarkdown = (
    main: Round,
    replies: Round[],
    lang: "zh" | "en" = "zh"
): string => {
    const c = STRINGS[lang] || STRINGS.zh;
    const title = main.question || c.entries[main.entry] || main.entry;
    const out: string[] = [`# ${title}`, ""];

    out.push(`- ${c.entries[main.entry] || main.entry}`);
    if (main.time) {
        out.push(`- ${c.generatedAt}: ${new Date(main.time).toISOString()}`);
    }
    out.push("");

    if ((main.code || "").trim()) {
        out.push(`## ${c.code}`, "", codeFence(main.code || "", "c"), "");
    }

    out.push(`## ${c.answer}`, "");
    out.push(...bodyOf(main, c));

    replies.forEach((reply, index) => {
        out.push(
            `## ${c.followUp} ${index + 1}：${reply.question || ""}`,
            ""
        );
        out.push(...bodyOf(reply, c));
    });

    return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
};

/** 触发浏览器下载文本文件 */
export const downloadText = (
    filename: string,
    content: string,
    mime = "text/markdown;charset=utf-8"
) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
