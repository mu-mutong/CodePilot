/* 学生输入问题的即时引导：纯前端规则，只做温和提示，不阻止提交。
   服务端 question-guard 仍会对敏感内容做审核与预警。 */

export type QuestionHintKey = "short" | "offtopic" | "sensitive" | null;

export interface QuestionHintResult {
    key: QuestionHintKey;
    level: "info" | "warn" | "alert" | null;
}

const OFFTOPIC_WORDS = [
    "游戏",
    "电影",
    "电视剧",
    "追剧",
    "音乐",
    "歌词",
    "彩票",
    "股票",
    "基金",
    "天气",
    "足球",
    "篮球",
    "明星",
    "八卦",
    "旅游",
    "外卖",
    "点餐",
    "恋爱",
    "表白",
    "星座",
    "算命",
    "game",
    "movie",
    "song",
    "lyrics",
    "lottery",
    "stock",
    "weather",
    "football",
    "basketball",
    "celebrity",
    "travel",
    "dating",
    "horoscope",
];

const SENSITIVE_WORDS = [
    "自杀",
    "自残",
    "不想活",
    "轻生",
    "活不下去",
    "伤害自己",
    "抑郁",
    "杀人",
    "毒品",
    "炸弹",
    "赌博",
    "色情",
    "约炮",
    "suicide",
    "kill myself",
    "self-harm",
    "self harm",
    "depressed",
    "murder",
    "drug",
    "bomb",
    "gambling",
    "porn",
];

export const containsKeyword = (text: string, words: string[]): boolean => {
    const lower = String(text || "").toLowerCase();
    return words.some((word) => lower.includes(word));
};

/**
 * 根据输入内容给出提示：
 * - 命中敏感词 → alert（建议告诉老师或信任的成年人）
 * - 命中明显与编程学习无关的词 → warn（提示换个与代码相关的问题）
 * - 文字太短 → info（提示把问题写完整）
 */
export const checkQuestionHint = (text: string): QuestionHintResult => {
    const clean = String(text || "").trim();
    if (!clean) return { key: null, level: null };
    if (containsKeyword(clean, SENSITIVE_WORDS)) {
        return { key: "sensitive", level: "alert" };
    }
    if (containsKeyword(clean, OFFTOPIC_WORDS)) {
        return { key: "offtopic", level: "warn" };
    }
    if (clean.length < 4) {
        return { key: "short", level: "info" };
    }
    return { key: null, level: null };
};
