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
    /* 管理员 / 教师在前端保存的个人 DeepSeek API Key（AES-256-GCM 密文，接口只回传掩码） */
    modelApiKey?: string;
    modelApiKeyUpdatedAt?: Date | null;
}

export const getUserData = (user: IUser) => {
    const encrypted = (user as any).modelApiKey;
    let preview = "";
    if (encrypted) {
        try {
            const { decryptSecret, maskApiKey } = require("../utils/crypto");
            preview = maskApiKey(decryptSecret(String(encrypted)) || "");
        } catch (err) {
            preview = "";
        }
    }
    return {
        id: user.id,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        className: user.className || "",
        classes: Array.isArray(user.classes) ? user.classes : [],
        canUseToolbox: user.canUseToolbox,
        hasModelKey: !!encrypted,
        modelApiKeyPreview: preview,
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
    modelApiKey: {
        type: String,
        default: "",
    },
    modelApiKeyUpdatedAt: {
        type: Date,
        default: null,
    },
});

UserSchema.set("toJSON", {
    transform: (doc, ret, options) => {
        // remove refreshToken and the encrypted model key from responses
        delete ret.refreshToken;
        delete ret.modelApiKey;

        return ret;
    },
});

UserSchema.plugin(passportLocalMongoose);

export const UserModel = mongoose.model<IUser>("User", UserSchema);
