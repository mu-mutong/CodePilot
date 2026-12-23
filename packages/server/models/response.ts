import mongoose from "mongoose";

const Schema = mongoose.Schema;

export interface IResponse extends mongoose.Document {
    time: Date;
    type: string;
    userId?: string;
    raw?: string;
    data: any;
    feedback: {};
    followUps: Array<{
        time: Date;
        query?: string;

        id: string;
        question: string;
        answer?: string;
        response?: any;
        raw?: string;

        feedback?: {
            rating: number;
            reason: string;
            time: Date;
        };

        finished: boolean;
    }>;
    analysis: {
        time: Date;
        admin: string;
        likertScales: {
            relevance: number;
            correctness: number;
            helpfulness: number;
            directness: number;
        };
        notes: string;
        analyzed: boolean;
    };
    analysis2: {
        time: Date;
        admin: string;
        likertScales: {
            relevance: number;
            correctness: number;
            helpfulness: number;
            directness: number;
        };
        notes: string;
        analyzed: boolean;
    };
    analysis3: {
        time: Date;
        admin: string;
        likertScales: {
            relevance: number;
            correctness: number;
            helpfulness: number;
            directness: number;
        };
        notes: string;
        analyzed: boolean;
    };
    finished: boolean;
    tags: Array<string>;
    canUseInResearch: boolean;
    /* 学生收藏（错题本/收藏夹）：收藏后在工作区的学习档案里能看到 */
    bookmarked?: boolean;
    bookmarkedAt?: Date | null;
}

export const ResponseSchema = new Schema({
    type: {
        type: String,
        required: true,
    },
    /* 记录归属：越权校验与历史分页都靠它 */
    userId: {
        type: String,
    },
    time: {
        type: Date,
        default: Date.now,
    },
    data: {
        type: JSON,
        default: {},
    },
    feedback: {
        type: JSON,
        default: {},
    },
    followUps: {
        type: Array,
        default: [],
    },
    analysis: {
        type: JSON,
        default: {},
    },
    analysis2: {
        type: JSON,
        default: {},
    },
    analysis3: {
        type: JSON,
        default: {},
    },
    finished: {
        type: Boolean,
        default: false,
    },
    tags: {
        type: Array,
        default: [],
    },
    canUseInResearch: {
        type: Boolean,
        default: false,
    },
    bookmarked: {
        type: Boolean,
        default: false,
    },
    bookmarkedAt: {
        type: Date,
        default: null,
    },
});

/* 历史列表查询：按用户取、按时间倒序翻页 */
ResponseSchema.index({ userId: 1, time: -1 });

export const ResponseModel = mongoose.model<IResponse>(
    "Response",
    ResponseSchema
);
