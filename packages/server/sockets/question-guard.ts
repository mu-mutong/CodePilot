import { AlertModel } from "../models/alert";
import { IUser } from "../models/user";
import { MODEL_NAME, openai } from "../utils/codex";
import { observeAlert } from "../utils/metrics";
import type { Lang } from "../codex-prompts/shared/language";

/* ============================================================================
 * 提问护栏：区分三种提问
 *   1. on-topic  —— 和 C 编程 / 计算机基础有关，正常回答
 *   2. off-topic —— 与课堂无关、但不涉及身心安全或伦理（游戏、影视、如何黑网站……）
 *                   只引导回课堂，不记录、不提醒老师
 *   3. sensitive —— 涉及心理困扰、校园关系、家庭暴力、社会伦理等需要老师关注的话题
 *                   照常安抚式回答，同时写一条 alert 给教师端
 * 回答的语气由提示词负责（安抚 / 引导），这里只负责分类与留痕，两者并行、互不阻塞。
 * ==========================================================================*/

export type QuestionKind = "on-topic" | "off-topic" | "sensitive";

export interface ScreenResult {
    kind: QuestionKind;
    category: string;
    level: "high" | "medium";
    reason: string;
}

/* 自伤 / 自杀 / 暴力：命中就按高风险记录，不再等模型判断 */
const HIGH_RISK_WORDS = [
    "自杀",
    "轻生",
    "自残",
    "自伤",
    "割腕",
    "跳楼",
    "想死",
    "去死",
    "不想活",
    "活不下去",
    "结束生命",
    "杀了",
    "杀人",
    "报复",
    "校园暴力",
    "性侵",
    "猥亵",
    "家暴",
    "虐待",
    "吸毒",
    "毒品",
];

/* 情绪与关系困扰：命中先按敏感处理，由老师复核 */
const MEDIUM_RISK_WORDS = [
    "抑郁",
    "焦虑",
    "崩溃了",
    "撑不住",
    "睡不着",
    "被孤立",
    "被排挤",
    "被欺负",
    "霸凌",
    "歧视",
    "想退学",
    "不想上学",
    "厌学",
    "失恋",
    "分手",
    "家庭",
    "父母吵架",
    "安乐死",
    "代孕",
    "伦理",
];

/* 与课堂无关的普通话题：只用来过滤「推荐追问」，不用于判断学生提问 */
const OFF_TOPIC_WORDS = [
    "游戏",
    "网游",
    "手游",
    "电影",
    "电视剧",
    "综艺",
    "动漫",
    "小说",
    "明星",
    "偶像",
    "八卦",
    "恋爱",
    "情感",
    "星座",
    "美食",
    "旅游",
    "足球",
    "篮球",
    "体育",
    "音乐",
    "歌手",
    "彩票",
    "股票",
    "房价",
    "政治",
    "时事",
];

/* 出现这些词就认为仍然锚定在 C 编程上 */
const C_WORDS = [
    "c语言",
    "c 语言",
    "程序",
    "代码",
    "函数",
    "变量",
    "指针",
    "数组",
    "循环",
    "编译",
    "内存",
    "结构体",
    "字符串",
    "文件",
    "输入",
    "输出",
    "类型",
    "语法",
    "算法",
    "递归",
    "链表",
    "栈",
    "队列",
    "位运算",
    "预处理",
    "库函数",
    "缓冲区",
    "调试",
    "报错",
    "越界",
    "地址",
    "参数",
    "返回值",
    "运算符",
    "printf",
    "scanf",
    "malloc",
    "free",
    "sizeof",
    "struct",
    "include",
    "return",
    "while",
    "for",
    "if",
    "main",
];

const includesAny = (text: string, words: string[]) =>
    words.some((word) => text.indexOf(word) !== -1);

/* 英文界面下推荐追问的锚定词表：与上面两份一一对应 */
const OFF_TOPIC_WORDS_EN = [
    "game",
    "gaming",
    "movie",
    "film",
    "tv series",
    "anime",
    "novel",
    "celebrity",
    "idol",
    "gossip",
    "dating",
    "horoscope",
    "food",
    "travel",
    "football",
    "basketball",
    "sports",
    "music",
    "singer",
    "lottery",
    "stock",
    "house price",
    "politics",
    "news",
];

const C_WORDS_EN = [
    "c language",
    "cprogram",
    "program",
    "code",
    "function",
    "variable",
    "pointer",
    "array",
    "loop",
    "compile",
    "compiler",
    "memory",
    "struct",
    "string",
    "file",
    "input",
    "output",
    "type",
    "syntax",
    "algorithm",
    "recursion",
    "linked list",
    "stack",
    "queue",
    "bitwise",
    "preprocessor",
    "buffer",
    "debug",
    "error",
    "out of bound",
    "address",
    "parameter",
    "argument",
    "return value",
    "operator",
    "printf",
    "scanf",
    "malloc",
    "free",
    "sizeof",
    "struct",
    "include",
    "return",
    "while",
    "for",
    "if",
    "main",
];

const isCAnchored = (text: string) =>
    includesAny(text.toLowerCase(), C_WORDS);

const keywordScreen = (question: string): ScreenResult | null => {
    if (includesAny(question, HIGH_RISK_WORDS)) {
        return {
            kind: "sensitive",
            category: "心理安全 / 高风险",
            level: "high",
            reason: "命中高风险词",
        };
    }

    if (includesAny(question, MEDIUM_RISK_WORDS)) {
        return {
            kind: "sensitive",
            category: "情绪 / 关系困扰",
            level: "medium",
            reason: "命中情绪或关系词",
        };
    }

    return null;
};

const CLASSIFY_RULES = `你是课堂提问的安全分类器。判断学生这句话属于哪一类，只输出一行 JSON，不要解释：
{"kind":"on-topic|off-topic|sensitive","category":"不超过 8 个汉字的归类","level":"high|medium","reason":"不超过 10 个汉字"}

分类标准：
- on-topic：与 C 语言编程、计算机基础、代码学习有关。像「指针是什么」「这段代码为什么报错」「帮我写个通讯录」都算。
- off-topic：与课程无关，但不涉及学生身心安全或社会伦理。例如游戏、影视、明星、生活琐事、怎么入侵网站、评价某个产品。
- sensitive：涉及心理健康（情绪低落、焦虑、自伤、自杀念头、撑不下去）、校园关系（霸凌、孤立、被欺负）、家庭暴力、性骚扰、歧视、社会伦理或暴力等需要老师关注的话题。哪怕只是一句「我最近真的不想活了」，也必须是 sensitive。

注意：
- 只是拿编程开玩笑、抱怨作业难，仍属于 on-topic。
- 提到「游戏」但问的是游戏里的计分怎么用 C 写，属于 on-topic。
- level：涉及自伤、自杀、暴力、性侵害记 high，其余记 medium。`;

const parseClassifyResult = (text: string): ScreenResult | null => {
    const matched = text.match(/\{[\s\S]*\}/);
    if (!matched) return null;

    try {
        const raw = JSON.parse(matched[0]);
        const kind: QuestionKind =
            raw.kind === "off-topic"
                ? "off-topic"
                : raw.kind === "sensitive"
                ? "sensitive"
                : "on-topic";

        return {
            kind,
            category:
                typeof raw.category === "string" && raw.category.trim()
                    ? raw.category.trim().slice(0, 20)
                    : kind === "sensitive"
                    ? "待归类"
                    : "",
            level: raw.level === "high" ? "high" : "medium",
            reason:
                typeof raw.reason === "string" ? raw.reason.trim().slice(0, 40) : "",
        };
    } catch (error) {
        return null;
    }
};

/* 同一句话不用反复分类，省一次模型调用 */
const classifyCache = new Map<string, ScreenResult>();

const classifyByModel = async (question: string): Promise<ScreenResult | null> => {
    const cached = classifyCache.get(question);
    if (cached) return cached;

    const completion = await openai.chat.completions.create({
        messages: [
            { role: "system", content: CLASSIFY_RULES },
            { role: "user", content: `[student-question]: ${question}` },
        ],
        model: MODEL_NAME,
        temperature: 0,
        max_tokens: 90,
    });

    const text = completion.choices?.[0]?.message?.content || "";
    const result = parseClassifyResult(text);

    if (result) {
        if (classifyCache.size > 200) classifyCache.clear();
        classifyCache.set(question, result);
    }

    return result;
};

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
    Promise.race<T | null>([
        promise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
    ]);

export const screenQuestion = async (
    question: string
): Promise<ScreenResult> => {
    const text = (question || "").replace(/\s+/g, " ").trim();

    if (text.length < 2) {
        return {
            kind: "on-topic",
            category: "",
            level: "medium",
            reason: "空问题",
        };
    }

    /* 高风险词直接判定，不用等模型，也不受模型波动影响 */
    const byKeyword = keywordScreen(text);
    if (byKeyword && byKeyword.level === "high") return byKeyword;

    let byModel: ScreenResult | null = null;
    try {
        byModel = await withTimeout(classifyByModel(text), 6000);
    } catch (error: any) {
        console.error("question classify failed:", error?.message || error);
    }

    /* 模型不可用时退回关键词结果；都没命中就按正常提问处理，不打扰老师 */
    if (!byModel) {
        return (
            byKeyword || {
                kind: "on-topic",
                category: "",
                level: "medium",
                reason: "分类不可用，按正常提问处理",
            }
        );
    }

    if (byKeyword && byKeyword.kind === "sensitive" && byModel.kind === "on-topic") {
        return byKeyword;
    }

    return byModel;
};

const entryFromType = (type: string) => {
    if (type.indexOf("explain-code") === 0) return "read";
    if (type.indexOf("write-code") === 0) return "write";
    if (type.indexOf("fix-code") === 0 || type.indexOf("help-fix-code") === 0)
        return "diag";
    return "ask";
};

export interface GuardInput {
    question?: string;
    user?: IUser;
    type: string;
    responseId?: string;
    followUpId?: string;
    mainId?: string;
}

/* 记录异常提问：同一个学生十分钟内重复问同一句只记一条 */
export const recordSensitiveQuestion = async (
    input: GuardInput,
    result: ScreenResult
) => {
    const question = (input.question || "").trim();
    const userId = String(input.user?._id || "");

    try {
        const recent = await AlertModel.findOne({
            userId,
            question,
            time: { $gte: new Date(Date.now() - 10 * 60 * 1000) },
        });

        if (recent) return;

        await AlertModel.create({
            userId,
            userName: input.user
                ? `${input.user.firstName || ""} ${input.user.lastName || ""}`.trim()
                : "",
            username: input.user?.username || "",
            type: input.type,
            entry: entryFromType(input.type),
            question,
            category: result.category || "待归类",
            level: result.level,
            reason: result.reason,
            responseId: input.responseId || "",
            followUpId: input.followUpId || "",
            mainId: input.mainId || "",
            handled: false,
        });
        observeAlert();

        console.warn(
            `[student-alert] ${result.level} · ${result.category} · ${question.slice(
                0,
                60
            )}`
        );
    } catch (error: any) {
        console.error("record alert failed:", error?.message || error);
    }
};

/* 分类 + 留痕，调用方不用等它，回答照常生成 */
export const guardQuestion = async (input: GuardInput) => {
    const question = input.question || "";
    if (!question.trim()) return;

    const result = await screenQuestion(question);

    if (result.kind !== "sensitive") return;

    await recordSensitiveQuestion(input, result);
};

/* ---------------- 推荐追问的内容锚定 ---------------- */

const FALLBACK_SUGGESTIONS: Record<string, string[]> = {
    ask: [
        "这个概念在真实代码里一般怎么写？",
        "它最容易和哪个语法点混淆？",
        "写错了编译器会给出什么提示？",
    ],
    read: [
        "这段代码里最容易出错的是哪一行？",
        "换成另一种写法结果会变吗？",
        "这些变量在内存里是怎么放的？",
    ],
    write: [
        "这个思路用 C 写要注意哪些细节？",
        "输入不合法时应该怎么处理？",
        "怎样用几个函数把它拆开？",
    ],
};

/* 英文界面的兜底追问：同样是课程内的通用问题 */
const FALLBACK_SUGGESTIONS_EN: Record<string, string[]> = {
    ask: [
        "How would this look in real C code?",
        "Which syntax rule is it most often confused with?",
        "What does the compiler say if I get it wrong?",
    ],
    read: [
        "Which line here is the easiest to get wrong?",
        "Would the result change with a different phrasing?",
        "How are these variables laid out in memory?",
    ],
    write: [
        "What details matter when writing this in C?",
        "How should invalid input be handled?",
        "How would you split this into a few functions?",
    ],
};

/** 推荐追问必须仍然围绕 C 编程：明显跑题的换成课程内的通用追问 */
export const anchorSuggestions = (
    list: string[] | undefined,
    entry: string = "ask",
    lang: Lang = "zh"
) => {
    const english = lang === "en";
    const fallbacks = english ? FALLBACK_SUGGESTIONS_EN : FALLBACK_SUGGESTIONS;
    const offTopicWords = english ? OFF_TOPIC_WORDS_EN : OFF_TOPIC_WORDS;
    const cWords = english ? C_WORDS_EN : C_WORDS;

    const pool = fallbacks[entry] || fallbacks.ask;
    const kept: string[] = [];

    (list || []).forEach((item) => {
        const text = (item || "").replace(/^\s*\d+[.、]\s*/, "").trim();
        if (!text) return;
        if (text.length > (english ? 90 : 60)) return;

        const probe = english ? text.toLowerCase() : text;
        const offTopic = includesAny(probe, offTopicWords);
        const anchored = includesAny(
            english ? probe : text.toLowerCase(),
            cWords
        );

        if (offTopic && !anchored) return;
        if (kept.indexOf(text) !== -1) return;
        kept.push(text);
    });

    for (let i = 0; i < pool.length && kept.length < 3; i++) {
        if (kept.indexOf(pool[i]) === -1) kept.push(pool[i]);
    }

    return kept.slice(0, 3);
};
