import mongoose from "mongoose";

import { ResponseModel } from "../models/response";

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

    /* 兼容迁移前还没回填 userId 的老记录：直接读原始集合里的 responses 列表。
       执行一次 scripts/migrate-user-responses.ts 之后就不会走到这里 */
    if (!mongoose.Types.ObjectId.isValid(String(userId))) return false;
    const legacy = await mongoose.connection
        .collection("users")
        .findOne(
            { _id: new mongoose.Types.ObjectId(String(userId)) },
            { projection: { responses: 1 } }
        );

    return (legacy?.responses || []).some(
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
    "help-fix-code",
    "write-code",
    "fix-code",
] as const;

/* 历史记录的类型带版本后缀（如 ask-question-v2），白名单按去掉后缀后的基础类型判断 */
export const stripTypeVersion = (type: string) => type.replace(/-v\d+$/, "");

export const isValidBaseResponseType = (type: any) =>
    typeof type === "string" &&
    (BASE_RESPONSE_TYPES as readonly string[]).includes(stripTypeVersion(type));
