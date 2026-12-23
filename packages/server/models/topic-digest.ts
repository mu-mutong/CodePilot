import mongoose from "mongoose";

const Schema = mongoose.Schema;

/* 高频提问知识点的持久化结果：按「区间 + 语言 + 班级范围」存一份，
   替代原来的进程内缓存；教师对知识点的编辑、合并、置顶、删除也落在这里 */
export interface ITopicItem {
    id: string;
    name: string;
    summary: string;
    count: number;
    pinned: boolean;
}

export interface ITopicDigest extends mongoose.Document {
    key: string;
    scopeKey: string;
    classTag: string;
    from: string;
    to: string;
    lang: string;
    topics: ITopicItem[];
    totalQuestions: number;
    uniqueQuestions: number;
    generatedAt: Date;
    editedAt?: Date | null;
    editedBy?: string;
}

const TopicItemSchema = new Schema(
    {
        id: { type: String, required: true },
        name: { type: String, default: "" },
        summary: { type: String, default: "" },
        count: { type: Number, default: 0 },
        pinned: { type: Boolean, default: false },
    },
    { _id: false }
);

const TopicDigestSchema = new Schema({
    key: { type: String, required: true, unique: true, index: true },
    scopeKey: { type: String, default: "all" },
    classTag: { type: String, default: "" },
    from: { type: String, default: "" },
    to: { type: String, default: "" },
    lang: { type: String, default: "zh" },
    topics: { type: [TopicItemSchema], default: [] },
    totalQuestions: { type: Number, default: 0 },
    uniqueQuestions: { type: Number, default: 0 },
    generatedAt: { type: Date, default: Date.now },
    editedAt: { type: Date, default: null },
    editedBy: { type: String, default: "" },
});

export const TopicDigestModel = mongoose.model<ITopicDigest>(
    "TopicDigest",
    TopicDigestSchema
);
