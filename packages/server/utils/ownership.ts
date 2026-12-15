import mongoose from "mongoose";

import { ResponseModel } from "../models/response";
import { UserModel } from "../models/user";

/**
 * 判断某条回答是否属于当前用户。
 * 新记录看 Response.userId；老记录没有这个字段，回退到 user.responses 里的 _id 列表。
 */
export const ownsResponse = async (
    userId: any,
    responseId: any
): Promise<boolean> => {
    if (!responseId || !userId) return false;
    const id = String(responseId);
    if (!mongoose.Types.ObjectId.isValid(id)) return false;

    const response = await ResponseModel.findById(id)
        .select("userId")
        .lean()
        .exec();

    if (!response) return false;

    if ((response as any).userId) {
        return String((response as any).userId) === String(userId);
    }

    const user = await UserModel.findById(userId)
        .select("responses._id")
        .lean()
        .exec();

    return ((user as any)?.responses || []).some(
        (r: any) => String(r?._id) === id
    );
};

/**
 * 响应类型白名单：init-response / 追问都只能建这些类型，
 * socket 事件也只接受这些类型及其 -reply 变体。
 */
export const CODEX_TYPES = [
    "ask-question",
    "ask-question-reply",
    "ask-question-from-code",
    "ask-question-from-code-reply",
    "explain-code",
    "explain-code-reply",
    "write-code",
    "write-code-reply",
    "fix-code",
] as const;

export const BASE_RESPONSE_TYPES = [
    "ask-question",
    "ask-question-from-code",
    "explain-code",
    "write-code",
    "fix-code",
] as const;

export const isValidBaseResponseType = (type: any) =>
    typeof type === "string" &&
    (BASE_RESPONSE_TYPES as readonly string[]).includes(type);
