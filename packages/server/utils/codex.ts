import OpenAI from 'openai';
import env from "./env";

// const configuration = new Configuration({
//     apiKey: env.OPENAI_API_KEY,
//     organization: env.OPENAI_ORG_ID,

// });

// export const openai = new OpenAIApi(configuration);
export const openai = new OpenAI({
    baseURL: "https://api.deepseek.com",
    apiKey: env.OPENAI_API_KEY, // 用你的 DeepSeek API Key
});
