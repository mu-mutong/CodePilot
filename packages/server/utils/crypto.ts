/* 大模型接口与密钥相关的小工具（不依赖数据库，便于单元测试） */

import crypto from "crypto";

/* 延迟加载 env：测试只导入纯校验函数时不会触发环境变量检查 */
const modelKeySecret = (): string => {
    if (process.env.MODEL_KEY_SECRET && process.env.MODEL_KEY_SECRET.trim()) {
        return process.env.MODEL_KEY_SECRET.trim();
    }
    return process.env.JWT_SECRET || "codepilot-dev-fallback-secret";
};

const deriveKey = (): Buffer =>
    crypto.scryptSync(modelKeySecret(), "codepilot-model-key-v1", 32);

/** AES-256-GCM 加密：存库的密文格式 v1:iv:tag:cipher（均为 base64） */
export const encryptSecret = (plain: string): string => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(), iv);
    const encrypted = Buffer.concat([
        cipher.update(plain, "utf8"),
        cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [
        "v1",
        iv.toString("base64"),
        tag.toString("base64"),
        encrypted.toString("base64"),
    ].join(":");
};

/** 解密失败（密文损坏或密钥被换过）返回 null，调用方可回退平台 Key */
export const decryptSecret = (payload: string): string | null => {
    try {
        const parts = String(payload || "").split(":");
        if (parts.length !== 4 || parts[0] !== "v1") return null;
        const iv = Buffer.from(parts[1], "base64");
        const tag = Buffer.from(parts[2], "base64");
        const data = Buffer.from(parts[3], "base64");
        const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(), iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(data), decipher.final()]).toString(
            "utf8"
        );
    } catch (err) {
        return null;
    }
};

/** 只展示首尾几位，避免接口把完整 Key 回传给前端 */
export const maskApiKey = (key: string): string => {
    const clean = String(key || "").trim();
    if (!clean) return "";
    if (clean.length <= 8) return "••••••";
    return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
};

/** 校验管理员/教师填写的 API Key：去首尾空白，限制长度并拒绝空白/控制字符 */
export const normalizeModelApiKey = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const clean = value.trim();
    if (clean.length < 8 || clean.length > 200) return null;
    if (/[\s\u0000-\u001f\u007f]/.test(clean)) return null;
    return clean;
};
