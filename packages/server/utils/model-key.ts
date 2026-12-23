/* 按用户解析大模型 API Key：管理员/教师可在前端保存自己的 Key，否则回退平台 Key */
import { decryptSecret } from "./crypto";

export const resolveUserModelKey = async (
    userId: string | undefined | null
): Promise<string | undefined> => {
    if (!userId) return undefined;
    try {
        /* 延迟 require，避免与 user 模型 / env 的循环依赖 */
        const { UserModel } = require("../models/user");
        const user = await UserModel.findById(userId)
            .select("modelApiKey")
            .lean()
            .exec();
        const encrypted = (user as any)?.modelApiKey;
        if (!encrypted) return undefined;
        const plain = decryptSecret(String(encrypted));
        return plain || undefined;
    } catch (err) {
        return undefined;
    }
};
