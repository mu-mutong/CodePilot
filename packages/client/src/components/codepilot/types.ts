export type Entry = "ask" | "read" | "diag";

export interface LineNote {
    code: string;
    explanation: string;
}

export interface Section {
    label: string;
    badge?: string;
    paragraphs: string[];
}

export interface Round {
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

export interface RecentItem {
    id: string;
    entry: Entry;
    question: string;
    time: number;
}
