import mongoose from "mongoose";
import passportLocalMongoose from "passport-local-mongoose";

const Schema = mongoose.Schema;

const Session = new Schema({
    refreshToken: {
        type: String,
        default: "",
    },
});

export interface IUser extends mongoose.Document {
    username: string;
    firstName: string;
    lastName: string;
    role: string;
    /* 学生所属班级；教师不填写，由管理员分配任课班级 */
    className: string;
    /* 教师被管理员分配的班级列表 */
    classes: string[];
    canUseToolbox: boolean;
    refreshToken: Array<{ refreshToken: string }>;
    generating: boolean;
    participateInResearch: boolean;
}

export const getUserData = (user: IUser) => {
    return {
        id: user.id,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        className: user.className || "",
        classes: Array.isArray(user.classes) ? user.classes : [],
        canUseToolbox: user.canUseToolbox,
    };
};

const UserSchema = new Schema({
    username: {
        type: String,
        required: true,
        unique: true,
        index: true,
    },
    firstName: {
        type: String,
        default: "",
    },
    lastName: {
        type: String,
        default: "",
    },
    role: {
        type: String,
        enum: ["admin", "user", "student", "teacher"],
        default: "student",
    },
    className: {
        type: String,
        default: "",
    },
    classes: {
        type: [String],
        default: [],
    },
    canUseToolbox: {
        type: Boolean,
        default: true,
    },
    refreshToken: {
        type: [Session],
    },
    generating: {
        type: Boolean,
        default: false,
    },
    participateInResearch: {
        type: Boolean,
        default: false,
    },
});

UserSchema.set("toJSON", {
    transform: (doc, ret, options) => {
        // remove refreshToken from the response
        delete ret.refreshToken;

        return ret;
    },
});

UserSchema.plugin(passportLocalMongoose);

export const UserModel = mongoose.model<IUser>("User", UserSchema);
