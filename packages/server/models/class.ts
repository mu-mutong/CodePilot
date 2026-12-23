import mongoose from "mongoose";

const Schema = mongoose.Schema;

/* 班级实体：学生所属班级与教师任课班级都以这里的记录为准；
   历史数据通过迁移脚本从 users.className / users.classes 回填 */
export interface IClass extends mongoose.Document {
    name: string;
    createdBy: string;
    createdAt: Date;
    updatedAt: Date;
}

const ClassSchema = new Schema(
    {
        name: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },
        createdBy: {
            type: String,
            default: "",
        },
    },
    { timestamps: true }
);

export const ClassModel = mongoose.model<IClass>("Class", ClassSchema);
