import * as http from "http";
import jwt from "jsonwebtoken";
import { Server, Socket } from "socket.io";

import type { Lang } from "../codex-prompts/shared/language";
import { normalizeLang } from "../codex-prompts/shared/language";
import { UserModel, type IUser } from "../models/user";
import env from "../utils/env";
import { CODEX_TYPES, ownsResponse } from "../utils/ownership";
import { observeGeneration } from "../utils/metrics";
import { consume } from "../utils/rate-limit";
import { guardQuestion } from "./question-guard";
import {
    generationContext,
    setCodexEmitter,
    type GenerationContext,
} from "./codex-reader";
import { askQuestion, askQuestionFromCode, askQuestionFromCodeReply, askQuestionReply } from "./handlers/ask";
import { explainCode, explainCodeReply } from "./handlers/explain";
import { fixCode } from "./handlers/fix";
import { writeCode, writeCodeReply } from "./handlers/write";

const ALLOWED_CODEX_TYPES = new Set<string>(CODEX_TYPES);

/* 并发与频率配额：单用户最多同时 2 轮生成，全站最多 25 轮同时生成；
   单用户 5 分钟内最多发起 30 轮，防止误触发或刷接口烧额度 */
const MAX_ACTIVE_PER_USER = 2;
const MAX_ACTIVE_TOTAL = 25;
const MAX_GENERATIONS_PER_WINDOW = 30;
const GENERATION_WINDOW_MS = 5 * 60 * 1000;
const MAX_QUESTION_LENGTH = 2000;
const MAX_CODE_LENGTH = 20000;
const MAX_PAYLOAD_LENGTH = 200 * 1024;
const activeByUser = new Map<string, number>();
let activeTotal = 0;

/* 正在进行的生成：按「用户:组件」登记 AbortController，用于取消/清理 */
const activeControllers = new Map<string, AbortController>();
const genKey = (userId: string, componentId: string) =>
    `${userId}:${componentId}`;

export let io: Server;

export const initializeSocket = (server: http.Server) => {
    io = new Server(server, {
        cors: {
            origin: env.WHITELISTED_DOMAINS.split(",").map((d) => d.trim()),
            credentials: true,
        },
        maxHttpBufferSize: 256 * 1024,
    });

    setCodexEmitter((room: string, message: any) =>
        io.to(room).emit("codex", message)
    );

    io.use((socket: Socket, next) => {
        // 握手时带上 token（socket.io 客户端通过 query 传入）
        const token = (socket.handshake.query as any)?.token;

        if (!token) {
            return next(new Error("Authorization header not found"));
        }

        jwt.verify(token, env.JWT_SECRET, (err: any, decoded: any) => {
            if (err) {
                return next(err);
            }

            UserModel.findById(decoded?._id, (err: any, user: any) => {
                if (err) {
                    return next(err);
                }
                if (!user) {
                    return next(new Error("User doesn't exist"));
                }
                /* 身份在握手时确定；后续事件一律使用它，
                   不再相信客户端 payload 里的 userId / from */
                socket.data.userId = String(user._id);
                return next();
            });
        });
    });

    io.on("connection", (socket: Socket) => {
        socket.on("disconnect", (reason: string) => {
            console.log(`Socket disconnected (${socket.id}): ${reason}`);
        });

        /* 客户端点「停止」：只允许取消自己名下的生成 */
        socket.on("codex-cancel", (payload: any) => {
            const componentId = payload?.componentId;
            const userId = socket.data.userId;
            if (typeof componentId !== "string" || !userId) return;

            const controller = activeControllers.get(
                genKey(String(userId), componentId)
            );
            if (controller) controller.abort();
        });

        socket.on("codex", async (payload: any) => {
            /* 只发给发起请求的这个连接，不让客户端指定广播目标 */
            const from = socket.id;
            const { type, id, data = {}, lang } = payload || {};

            /* 输出语言：跟随界面语言，缺省按中文 */
            const outputLang: Lang = normalizeLang(
                lang !== undefined ? lang : data?.lang
            );

            let uidKey = "";
            let counted = false;
            let controllerKey = "";
            let controller: AbortController | null = null;
            let ctxRef: GenerationContext | null = null;
            let failed = false;
            const metrics = {
                calls: 0,
                promptTokens: 0,
                completionTokens: 0,
                truncated: 0,
                startedAt: Date.now(),
            };

            try {
                if (!ALLOWED_CODEX_TYPES.has(type)) {
                    throw new Error("unsupported codex type");
                }
                if (typeof id !== "string" || !id.trim() || id.length > 64) {
                    throw new Error("missing component id");
                }
                if (!data || typeof data !== "object" || Array.isArray(data)) {
                    throw new Error("invalid payload data");
                }
                if (
                    typeof payload === "object" &&
                    JSON.stringify(payload).length > MAX_PAYLOAD_LENGTH
                ) {
                    throw new Error("payload too large");
                }
                if (
                    data.question !== undefined &&
                    (typeof data.question !== "string" ||
                        data.question.length > MAX_QUESTION_LENGTH)
                ) {
                    throw new Error("invalid question");
                }
                if (
                    data.code !== undefined &&
                    (typeof data.code !== "string" ||
                        data.code.length > MAX_CODE_LENGTH)
                ) {
                    throw new Error("invalid code");
                }
                for (const refKey of ["mainId", "parentId"]) {
                    if (
                        data[refKey] !== undefined &&
                        typeof data[refKey] !== "string"
                    ) {
                        throw new Error(`invalid ${refKey}`);
                    }
                }

                /* 每次事件重新取用户文档，避免把上一次 save 的旧状态写回去 */
                const user = (await UserModel.findById(
                    socket.data.userId
                )) as IUser;
                if (!user) {
                    throw new Error("user not found");
                }

                /* 越权校验：主回答看 id，卡内追问看它所属的主记录 mainId */
                const ownedId = String(type).endsWith("-reply")
                    ? data?.mainId
                    : id;
                if (!(await ownsResponse(user._id, ownedId))) {
                    throw new Error("response not owned by user");
                }

                uidKey = String(user._id);

                /* 同一条记录已在生成中，重复事件直接拒绝，避免同一轮跑两遍 */
                controllerKey = genKey(uidKey, id);
                if (activeControllers.has(controllerKey)) {
                    const running: any = new Error("generation already running");
                    running.code = "BUSY";
                    throw running;
                }

                if (
                    (activeByUser.get(uidKey) || 0) >= MAX_ACTIVE_PER_USER ||
                    activeTotal >= MAX_ACTIVE_TOTAL
                ) {
                    const busy: any = new Error("too many concurrent generations");
                    busy.code = "BUSY";
                    throw busy;
                }
                const quota = consume(
                    `gen:${uidKey}`,
                    GENERATION_WINDOW_MS,
                    MAX_GENERATIONS_PER_WINDOW
                );
                if (!quota.allowed) {
                    const limited: any = new Error("generation rate limited");
                    limited.code = "RATE_LIMIT";
                    throw limited;
                }

                activeByUser.set(uidKey, (activeByUser.get(uidKey) || 0) + 1);
                activeTotal += 1;
                counted = true;

                controller = new AbortController();
                activeControllers.set(controllerKey, controller);
                const ctx: GenerationContext = {
                    userId: uidKey,
                    componentId: id,
                    controller,
                    calls: 0,
                    promptTokens: 0,
                    completionTokens: 0,
                    truncated: 0,
                };
                ctxRef = ctx;

                        /* 提问护栏：判断这句话是「课程内 / 普通跑题 / 敏感话题」。
                           分类与留痕都放在后台跑，回答照常生成，不增加等待时间。
                           普通跑题不打扰老师，只有涉及身心安全、伦理的才写 alert。 */
                        if (
                            typeof data?.question === "string" &&
                            data.question.trim() &&
                            type !== "fix-code"
                        ) {
                            const isReply = type.endsWith("-reply");

                            void guardQuestion({
                                question: data.question,
                                user,
                                type,
                                responseId: isReply ? data?.mainId : id,
                                followUpId: isReply ? id : undefined,
                                mainId: data?.mainId,
                            });
                        }

                        await generationContext.run(ctx, async () => {
                        switch (type) {
                            case "ask-question":
                                await askQuestion(
                                    from,
                                    id,
                                    data.question,
                                    user,
                                    outputLang
                                );
                                break;

                            case "ask-question-reply":
                                await askQuestionReply(
                                    from,
                                    id,
                                    data.mainId,
                                    data.question,
                                    user,
                                    outputLang
                                );

                                break;

                            case "ask-question-from-code":
                                await askQuestionFromCode(
                                    from,
                                    id,
                                    data.question,
                                    data.code,
                                    user,
                                    outputLang
                                );

                                break;

                            case "ask-question-from-code-reply":
                                await askQuestionFromCodeReply(
                                    from,
                                    id,
                                    data.mainId,
                                    data.question,
                                    user,
                                    outputLang
                                );

                                break;

                            case "explain-code":
                                await explainCode(
                                    from,
                                    id,
                                    data.code,
                                    data.question,
                                    user,
                                    outputLang
                                );

                                break;

                            case "explain-code-reply":
                                await explainCodeReply(
                                    from,
                                    id,
                                    data.mainId,
                                    data.question,
                                    user,
                                    outputLang
                                );

                                break;

                            case "write-code":
                                await writeCode(
                                    from,
                                    id,
                                    data.question,
                                    user,
                                    outputLang
                                );

                                break;

                            case "write-code-reply":
                                await writeCodeReply(
                                    from,
                                    id,
                                    data.mainId,
                                    data.question,
                                    user,
                                    outputLang
                                );

                                break;

                            case "fix-code":
                                await fixCode(
                                    from,
                                    id,
                                    data.question,
                                    data.code,
                                    user,
                                    outputLang,
                                    data.parentId || data.mainId
                                );

                                break;
                        }
                        });

                metrics.calls = ctx.calls;
                metrics.promptTokens = ctx.promptTokens;
                metrics.completionTokens = ctx.completionTokens;
                metrics.truncated = ctx.truncated;
            } catch (error: any) {
                failed = true;
                // 任何一次生成出错都只影响这一轮，不能让进程挂掉
                console.error(
                    "codex request failed:",
                    socket.data.userId,
                    type,
                    id,
                    error?.message || error
                );

                let message =
                    outputLang === "en"
                        ? "This answer could not be generated, please try again."
                        : "这次没能生成回答，请再试一次";
                let cancelled = false;
                if (error?.code === "BUSY") {
                    message =
                        outputLang === "en"
                            ? "Another answer is still being generated, please wait a moment."
                            : "当前还有回答在生成，请稍后再试";
                } else if (error?.code === "RATE_LIMIT") {
                    message =
                        outputLang === "en"
                            ? "Too many requests, please try again later."
                            : "提问太频繁了，请稍后再试";
                } else if (error?.code === "TIMEOUT") {
                    message =
                        outputLang === "en"
                            ? "The model took too long to respond, please try again."
                            : "模型响应超时了，请稍后重试";
                } else if (error?.code === "CANCELLED") {
                    cancelled = true;
                    message =
                        outputLang === "en"
                            ? "Generation cancelled."
                            : "已停止生成";
                }

                const componentId = typeof id === "string" ? id : undefined;
                if (cancelled) {
                    io.to(from).emit("codex", {
                        type: "cancelled",
                        componentId,
                    });
                } else {
                    io.to(from).emit("codex", {
                        type: "error",
                        componentId,
                        message,
                    });
                }
                io.to(from).emit("codex", {
                    type: "done",
                    componentId,
                });
            } finally {
                if (controller && controllerKey) {
                    if (activeControllers.get(controllerKey) === controller) {
                        activeControllers.delete(controllerKey);
                    }
                }
                if (counted && uidKey) {
                    const left = (activeByUser.get(uidKey) || 1) - 1;
                    if (left <= 0) activeByUser.delete(uidKey);
                    else activeByUser.set(uidKey, left);
                    activeTotal = Math.max(0, activeTotal - 1);
                }

                /* 结构化用量日志：方便统计每轮耗时、调用次数与 token 消耗 */
                if (counted) {
                    observeGeneration(type, Date.now() - metrics.startedAt, !failed);
                    console.log(
                        JSON.stringify({
                            evt: "generation",
                            userId: socket.data.userId,
                            componentId: id,
                            type,
                            ms: Date.now() - metrics.startedAt,
                            calls: ctxRef ? ctxRef.calls : metrics.calls,
                            promptTokens: ctxRef
                                ? ctxRef.promptTokens
                                : metrics.promptTokens,
                            completionTokens: ctxRef
                                ? ctxRef.completionTokens
                                : metrics.completionTokens,
                            truncated: ctxRef
                                ? ctxRef.truncated
                                : metrics.truncated,
                        })
                    );
                }
            }
        });
    });

    io.on("error", (err: Error) => {
        console.error(`Socket.IO error: ${err.message}`);
    });
};
