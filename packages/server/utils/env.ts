import path from "path";

import { config } from "dotenv";

/* 先读当前工作目录的 .env（npm run dev / cd packages/server 启动），
   再兜底读 packages/server/.env（从仓库根目录直接跑 ts-node 时也能找到） */
config();
config({ path: path.resolve(__dirname, "../.env") });

const dev = process.env.NODE_ENV !== "production";

const MONGODB_URI = process.env.MONGODB_URI;
const SESSION_EXPIRY = process.env.SESSION_EXPIRY;
const REFRESH_TOKEN_EXPIRY = process.env.REFRESH_TOKEN_EXPIRY;
const PORT_PREFIX = process.env.PORT_PREFIX;
const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET;
/* 之前这里误写成 process.env.SESSION_EXPIRY，等于拿过期秒数当签名密钥 */
const JWT_SECRET = process.env.JWT_SECRET;
const WHITELISTED_DOMAINS = process.env.WHITELISTED_DOMAINS;
const COOKIE_SECRET = process.env.COOKIE_SECRET;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_ORG_ID = process.env.OPENAI_ORG_ID;
const NODE_APP_INSTANCE = process.env.NODE_APP_INSTANCE;
const BASE_URL = process.env.BASE_URL;
/* 大模型型号统一从环境变量读取，换型号只改 .env，不再改代码 */
const DEEPSEEK_MODEL =
    (process.env.DEEPSEEK_MODEL || "").trim() || "deepseek-flash";
/* 个人 API Key 加密主密钥：未单独配置时回退到 JWT_SECRET */
const MODEL_KEY_SECRET =
    (process.env.MODEL_KEY_SECRET || "").trim() || String(JWT_SECRET || "");
/* /metrics 访问令牌：配置后需带 Authorization: Bearer <token> */
const METRICS_TOKEN = (process.env.METRICS_TOKEN || "").trim();
/* 多实例共享限流（存 MongoDB）；默认关闭沿用内存限流 */
const RATE_LIMIT_SHARED =
    process.env.RATE_LIMIT_SHARED === "1" ||
    process.env.RATE_LIMIT_SHARED === "true";

// # ====================== 基础配置 ======================
// // # MongoDB 连接地址（本地默认，格式：mongodb://[用户名:密码@]主机:端口/数据库名）
// const MONGODB_URI=  "mongodb://localhost:27017/CodePilot"

// // 服务端口前缀（最终端口 = PORT_PREFIX + NODE_APP_INSTANCE）
// const PORT_PREFIX=3000

// //  实例编号（开发环境通常为 1，多实例部署时调整）
// const NODE_APP_INSTANCE=1

// // //  跨域白名单（开发环境允许本地前端地址，生产环境按需调整）
// const WHITELISTED_DOMAINS = "http://localhost:5173";


// //  ====================== 会话与令牌 ======================
// //  会话过期时间（秒，示例：1天 = 86400）
// const SESSION_EXPIRY=86400

// //  刷新令牌过期时间（秒，示例：7天 = 7*24*3600 = 604800）
// const REFRESH_TOKEN_EXPIRY=604800

// //  刷新令牌密钥（自定义复杂字符串，至少 16 位）
// const REFRESH_TOKEN_SECRET="your_refresh_token_secret_123abc!@#"

// //  JWT 密钥（自定义复杂字符串，至少 16 位）
// const JWT_SECRET="your_jwt_secret_456def$%^"

// //  Cookie 密钥（自定义复杂字符串，至少 16 位）
// const COOKIE_SECRET="your_cookie_secret_789ghi"


// //  ====================== OpenAI 配置 ======================
// //  OpenAI API Key（需从 https://platform.openai.com/account/api-keys 获取）
// const OPENAI_API_KEY="sk-<your-key>"

// // OpenAI 组织 ID（需从 https://platform.openai.com/account/org-settings 获取）
// const OPENAI_ORG_ID="org-<your-org-id>"

if (REFRESH_TOKEN_EXPIRY === undefined) {
    throw Error("REFRESH_TOKEN_EXPIRY not set in .env");
}

if (REFRESH_TOKEN_SECRET === undefined) {
    throw Error("REFRESH_TOKEN_SECRET not set in .env");
}

if (JWT_SECRET === undefined) {
    throw Error("JWT_SECRET not set in .env");
}

if (JWT_SECRET === SESSION_EXPIRY) {
    throw Error("JWT_SECRET must be an independent secret, not SESSION_EXPIRY");
}

if (JWT_SECRET.length < 16) {
    throw Error("JWT_SECRET is too short (at least 16 characters)");
}

if (SESSION_EXPIRY === undefined) {
    throw Error("SESSION_EXPIRY not set in .env");
}

if (MONGODB_URI === undefined) {
    throw Error("MONGODB_URI not set in .env");
}

if (PORT_PREFIX === undefined) {
    throw Error("PORT_PREFIX not set in .env");
}

if (WHITELISTED_DOMAINS === undefined) {
    throw Error("WHITELISTED_DOMAINS not set in .env");
}

if (COOKIE_SECRET === undefined) {
    throw Error("COOKIE_SECRET not set in .env");
}

if (OPENAI_API_KEY === undefined) {
    throw Error("OPENAI_API_KEY not set in .env");
}
if (OPENAI_ORG_ID === undefined) {
    throw Error("OPENAI_ORG_ID not set in .env");
}

if (NODE_APP_INSTANCE === undefined) {
    throw Error("NODE_APP_INSTANCE not set in .env");
}
if (BASE_URL === undefined) {
    throw Error("BASE_URL not set in .env");
}
export default {
    REFRESH_TOKEN_EXPIRY,
    REFRESH_TOKEN_SECRET,
    JWT_SECRET,
    SESSION_EXPIRY,
    MONGODB_URI,
    WHITELISTED_DOMAINS,
    PORT_PREFIX,
    COOKIE_SECRET,
    OPENAI_API_KEY,
    dev,
    NODE_APP_INSTANCE,
    OPENAI_ORG_ID,
    BASE_URL,
    DEEPSEEK_MODEL,
    MODEL_KEY_SECRET,
    METRICS_TOKEN,
    RATE_LIMIT_SHARED,
};
