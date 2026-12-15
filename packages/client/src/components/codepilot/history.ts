import { normalizeSuggestions } from "./text";
import type { Entry, LineNote, Round } from "./types";

/* 后端历史记录 → 前端 Round 的还原辅助 */
/* ---------------------------- 历史记录还原 ----------------------------
 * 登录后把数据库里的记录还原成对话流：主问题一轮 + 它下面的追问。
 * 历史轮次默认全部折叠（只露出问题），展开后内容与当次生成完全一致。
 */

/** 数据库里的 type 对应界面的哪个入口 */
export const entryOfType = (type: string): Entry | null => {
    const base = String(type || "").replace(/-v\d+$/, "");
    if (base === "ask-question") return "ask";
    if (base === "explain-code") return "read";
    if (base === "help-fix-code") return "diag";
    return null;
};

/** 「要改的位置」只留真正有代码的行：历史数据里也有结构行噪声 */
export const cleanLines = (lines: any): LineNote[] | undefined => {
    if (!Array.isArray(lines)) return undefined;
    const kept = lines.filter(
        (line: any) =>
            String(line?.code || "").trim().length > 0 &&
            String(line?.explanation || "").trim().length > 0
    );
    return kept.length > 0 ? kept : undefined;
};

/** 一条记录里的 response（已由后端裁剪过）→ Round 的内容字段 */
export const contentOfResponse = (resp: any): Partial<Round> => {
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
export const hasRestorableContent = (resp: any) => {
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
