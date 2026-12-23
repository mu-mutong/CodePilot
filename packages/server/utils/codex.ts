import OpenAI from "openai";
import env from "./env";

/* 全项目统一从这里取模型名与客户端：型号来自 DEEPSEEK_MODEL 环境变量 */
export const MODEL_NAME = env.DEEPSEEK_MODEL;

const baseURL = env.BASE_URL || "https://api.deepseek.com";

export const openai = new OpenAI({
    baseURL,
    apiKey: env.OPENAI_API_KEY, // 平台级 DeepSeek API Key
});

/** 用指定 API Key 创建临时客户端（管理员/教师个人 Key 或连通性测试） */
export const createModelClient = (apiKey: string, timeoutMs: number = 30000) =>
    new OpenAI({
        baseURL,
        apiKey,
        timeout: timeoutMs,
    });
