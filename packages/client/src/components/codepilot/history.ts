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

/** 搜索：一轮（主问题 + 追问）里任意文字命中关键词就算匹配 */
export const matchesQuery = (rounds: Round[], query: string): boolean => {
    const q = (query || "").trim().toLowerCase();
    if (!q) return true;

    return rounds.some((r) => {
        const parts: Array<string | undefined> = [
            r.question,
            r.answer,
            r.explanation,
            r.example,
            r.aside,
            r.sampleCode,
            r.pseudo,
            r.codeTitle,
            r.pseudoTitle,
        ];
        (r.sections || []).forEach((s) => {
            parts.push(s.label);
            (s.paragraphs || []).forEach((p) => parts.push(p));
        });
        (r.lines || []).forEach((l) => {
            parts.push(l.code, l.explanation);
        });
        (r.codeParts || []).forEach((cp) => {
            parts.push(cp.title);
            (cp.lines || []).forEach((l) => parts.push(l.code, l.explanation));
        });
        (r.suggestions || []).forEach((s) => parts.push(s));

        return parts
            .filter((p): p is string => typeof p === "string" && p.length > 0)
            .join("\n")
            .toLowerCase()
            .includes(q);
    });
};

const ENTRIES: Entry[] = ["ask", "read", "diag"];

/**
 * 后端历史记录（按时间倒序）→ 前端各入口的 Round 列表与评分。
 * 同时用于首次加载与「加载更早的记录」的分页合并。
 */
export const recordsToRounds = (
    rawRecords: any[],
    extraUsableIds?: Set<string>
): {
    rounds: Record<Entry, Round[]>;
    ratings: Record<string, number>;
} => {
    const records = (rawRecords || []).filter(
        (it: any) => entryOfType(it?.type) && hasRestorableContent(it?.response)
    );

    /* 诊断的卡内追问是独立记录，只有 parentId 还指着一个能显示的主记录时
       才归到那个窗口里，否则自己占一个窗口 */
    const usable = new Set<string>(extraUsableIds || []);
    records.forEach((it: any) => usable.add(String(it.id)));

    const next: Record<Entry, Round[]> = { ask: [], read: [], diag: [] };
    const nextRatings: Record<string, number> = {};

    records
        .slice()
        .reverse()
        .forEach((it: any) => {
            const entry = entryOfType(it.type) as Entry;
            const question =
                typeof it.question === "string" ? it.question.trim() : "";
            const parentId =
                typeof it.parentId === "string" && usable.has(it.parentId)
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
                    time: fu.time ? new Date(fu.time).getTime() : round.time,
                    stream: false,
                    finished: true,
                    ...contentOfResponse(fu.response),
                };

                next[entry].push(replyRound);

                const fuRating = Number(fu?.feedback?.rating) || 0;
                if (fuRating > 0) nextRatings[replyRound.id] = fuRating;
            });
        });

    return { rounds: next, ratings: nextRatings };
};

export { ENTRIES as HISTORY_ENTRIES };
