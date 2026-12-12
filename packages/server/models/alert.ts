import mongoose from "mongoose";

const Schema = mongoose.Schema;

/* 学生提问里涉及心理困扰、校园关系、社会伦理等需要老师关注的内容时，
   除了照常安抚式回答，还会在这里留一条记录，供教师端查看处理。
   普通的「与课堂无关」问题不会写入这里。 */
export interface IAlert extends mongoose.Document {
    time: Date;
    userId: string;
    userName: string;
    username: string;
    type: string;
    entry: string;
    question: string;
    category: string;
    level: string;
    reason?: string;
    responseId?: string;
    followUpId?: string;
    mainId?: string;
    handled: boolean;
    handledBy?: string;
    handledAt?: Date;
    note?: string;
}

export const AlertSchema = new Schema({
    time: {
        type: Date,
        default: Date.now,
    },
    userId: {
        type: String,
        default: "",
    },
    userName: {
        type: String,
        default: "",
    },
    username: {
        type: String,
        default: "",
    },
    type: {
        type: String,
        default: "",
    },
    entry: {
        type: String,
        default: "ask",
    },
    question: {
        type: String,
        default: "",
    },
    category: {
        type: String,
        default: "待归类",
    },
    level: {
        type: String,
        default: "medium",
    },
    reason: {
        type: String,
        default: "",
    },
    responseId: {
        type: String,
        default: "",
    },
    followUpId: {
        type: String,
        default: "",
    },
    mainId: {
        type: String,
        default: "",
    },
    handled: {
        type: Boolean,
        default: false,
    },
    handledBy: {
        type: String,
        default: "",
    },
    handledAt: {
        type: Date,
    },
    note: {
        type: String,
        default: "",
    },
});

export const AlertModel = mongoose.model<IAlert>("Alert", AlertSchema);
