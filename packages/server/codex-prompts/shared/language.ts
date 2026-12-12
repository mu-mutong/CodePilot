/* ============================================================================
 * 输出语言
 *   界面切到英文时，客户端在 codex 事件里带 lang: "en"，提示词据此要求模型
 *   用英文输出正文、分段标题、徽章、代码注释和推荐追问。
 *   标记本身（[answer]: / [section]: / [STOP-…-STOP] ……）是前后端契约，
 *   任何语言下都保持原样，解析器才认得出来。
 * ==========================================================================*/

export type Lang = "zh" | "en";

export const normalizeLang = (raw: unknown): Lang =>
    raw === "en" ? "en" : "zh";

export const isEnglish = (lang: Lang) => lang === "en";

/** 挂在 system prompt 末尾：位置靠后，模型最不容易忽略 */
export const languageRule = (lang: Lang) =>
    lang === "en"
        ? `【OUTPUT LANGUAGE】Write every piece of prose in natural English: [answer], [example], [aside], section titles after [section]:, badges after [section-badge]:, titles after [code-title]: and [pseudo-title]:, inline comments inside [code] samples, and follow-up questions. Never answer in Chinese. The Chinese wording inside the examples above only demonstrates the required structure and marker order — copy the structure, not the language. All marker tags stay exactly as written (never translate, rename or drop a marker), and C identifiers, keywords and code stay untouched.`
        : `【输出语言】全部用简体中文书写，不要夹带英文句子（代码、函数名、关键字本身除外）。`;

/** 最后一条 user 消息里的语言要求 */
export const answerLanguageHint = (lang: Lang) =>
    lang === "en"
        ? `Answer in English, keep [answer] proportional to the question (roughly 100–210 words, never padded).`
        : `请用中文简洁回答，正文按问题难度浮动（约 150–280 字，别为凑字数注水）。`;

export const suggestionLanguageHint = (lang: Lang) =>
    lang === "en"
        ? `Generate 3 English follow-up questions, each under 15 words, one per line:`
        : `生成 3 个中文追问，每条不超过 30 字，单行，有启发性，且必须与 C 编程有关：`;
