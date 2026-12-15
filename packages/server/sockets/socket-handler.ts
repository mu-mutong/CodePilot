import { AsyncLocalStorage } from "async_hooks";
import * as http from "http";
import jwt from "jsonwebtoken";
// import { ChatCompletionRequestMessage } from "openai";
export type ChatCompletionRequestMessage = {
    role: "system" | "user" | "assistant";
    content: string;
};
import { Server, Socket } from "socket.io";

import {
    mainAskFromCode,
    replyAskFromCode,
    suggestAskFromCode,
} from "../codex-prompts/ask-from-code-prompt";
import {
    mainAskQuestion,
    replyAskQuestion,
    suggestAskQuestion,
} from "../codex-prompts/ask-question-prompt";
import { codeToPseudocode } from "../codex-prompts/code-to-pseudocode";
import {
    mainExplainCode,
    replyExplainCode,
    suggestExplainCode,
} from "../codex-prompts/explain-code-prompt";
import {
    mainDiffFixedCode,
    mainFixCode,
} from "../codex-prompts/fix-code-prompt";
import {
    formatCCode,
    labelFixedCode,
    labelOriginalCode,
    removeComments,
} from "../codex-prompts/shared/agents";
import type { ParsedSection } from "../codex-prompts/shared/parsers";
import { Lang, normalizeLang } from "../codex-prompts/shared/language";
import {
    mainWriteCode,
    replyWriteCode,
    suggestWriteCode,
} from "../codex-prompts/write-code-prompt";
import { ResponseModel } from "../models/response";
import { anchorSuggestions, guardQuestion } from "./question-guard";
import { IUser, UserModel } from "../models/user";
import { streamCompletion } from "../utils/codex-stream";
import env from "../utils/env";
import { CODEX_TYPES, ownsResponse } from "../utils/ownership";
import { consume } from "../utils/rate-limit";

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

interface GenerationContext {
    userId: string;
    componentId: string;
    controller: AbortController;
    calls: number;
    promptTokens: number;
    completionTokens: number;
    truncated: number;
}

/* 通过 AsyncLocalStorage 把取消信号与用量统计传给底层流式调用，
   不用给每个业务处理函数都加参数 */
const generationContext = new AsyncLocalStorage<GenerationContext>();

export let io: Server;

export const initializeSocket = (server: http.Server) => {
    io = new Server(server, {
        cors: {
            origin: env.WHITELISTED_DOMAINS.split(",").map((d) => d.trim()),
            credentials: true,
        },
        maxHttpBufferSize: 256 * 1024,
    });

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

// the same interface should be used on the client side
// TODO: add a shared package to lerna to share interfaces between client and server

interface IParsedResponse { }

export interface IParsedFixedCodeResponse {
    rawFixedCode?: string;
}

export interface IParsedExplainedDiffCodeResponse {
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    explanation?: string;
    aside?: string;
    example?: string;
    codeTitle?: string;
    rawCode?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];
}

export interface IParsedAskQuestionResponse {
    answer?: string;
    example?: string;
    aside?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
    rawCode?: string;
}

export interface IParsedExplainCodeResponse {
    explanation?: string;
    aside?: string;
    example?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    rawCode?: string;
    sections?: ParsedSection[];
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
}

export interface IParsedPseudoCodeResponse {
    pseudoCode?: Array<{
        title: string;
        lines: Array<{
            code: string;
            explanation: string;
        }>;
    }>;
}

interface IParsedSuggestedQuestionsResponse {
    suggestions?: Array<string>;
}

interface IResponse {
    mask: () => IResponse;
}

class IAskQuestionResponse implements IResponse {
    raw?: string;
    answer?: string;
    example?: string;
    aside?: string;
    sections?: ParsedSection[];
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
    rawCode?: string;
    codeTitle?: string;
    /* 伪代码：学生直接要代码时，降级成「思路 + 伪代码」 */
    pseudo?: string;
    pseudoTitle?: string;
    codeLinesCount?: number;
    codeParts?: Array<{
        title: string;
        lines: Array<{
            code: string;
            explanation: string;
        }>;
    }>;
    suggestions?: Array<string>;

    mask() {
        return {
            answer: this.answer,
            example: this.example,
            aside: this.aside,
            sections: this.sections,
            cLibraryFunctions: this.cLibraryFunctions,
            rawCode: this.rawCode,
            codeTitle: this.codeTitle,
            pseudo: this.pseudo,
            pseudoTitle: this.pseudoTitle,
            codeLinesCount: this.codeLinesCount,
            codeParts: this.codeParts,
            suggestions: this.suggestions,
        } as IAskQuestionResponse;
    }
}

class IExplainCodeResponse implements IResponse {
    raw?: string;
    explanation?: string;
    aside?: string;
    /* 用法小样例：只有回答涉及具体语言要素时才会有值 */
    example?: string;
    rawCode?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];
    cLibraryFunctions?: Array<{
        name: string;
        data: any;
    }>;
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    suggestions?: Array<string>;

    mask() {
        return {
            explanation: this.explanation,
            aside: this.aside,
            example: this.example,
            rawCode: this.rawCode,
            codeTitle: this.codeTitle,
            pseudo: this.pseudo,
            pseudoTitle: this.pseudoTitle,
            sections: this.sections,
            cLibraryFunctions: this.cLibraryFunctions,
            lines: this.lines,
            suggestions: this.suggestions,
        } as IExplainCodeResponse;
    }
}

class IFixedCodeResponse implements IResponse {
    raw?: string;

    rawFixedCode?: string;
    rawExplainedLines?: string;

    fixedCodeLinesCount?: number;

    // line-by-line pseudocode + changes
    lines?: Array<{
        code: string;
        explanation: string;
    }>;
    explanation?: string;
    aside?: string;
    /* 用法小样例：只有诊断牵涉到具体函数/关键字时才出现 */
    example?: string;
    rawCode?: string;
    codeTitle?: string;
    pseudo?: string;
    pseudoTitle?: string;
    sections?: ParsedSection[];

    mask() {
        return {
            fixedCodeLinesCount: this.fixedCodeLinesCount,
            explanation: this.explanation,
            aside: this.aside,
            example: this.example,
            rawCode: this.rawCode,
            codeTitle: this.codeTitle,
            pseudo: this.pseudo,
            pseudoTitle: this.pseudoTitle,
            sections: this.sections,
            lines: this.lines,
        } as IFixedCodeResponse;
    }
}

async function explainCode(
    from: string,
    responseId: string,
    code: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const formattedCode = await formatCCode(removeComments((code || "").trim()));
    const askedQuestion =
        typeof question === "string" ? question.trim().substring(0, 500) : "";
    /* 学生问的那句话必须进提示词：否则「你问的这一行」只能猜，
       答案和提问对不上，历史里也说不清当初问的是哪一处 */
    const mainPrompt = mainExplainCode(
        formattedCode.substring(0, 2500),
        askedQuestion,
        lang
    );

    let res = new IExplainCodeResponse();

    await codexStreamReader(
        from,
        responseId,
        mainPrompt,
        (text: string, parsed: IParsedExplainCodeResponse) => {
            res.raw = text;
            res.explanation = parsed.explanation;
            res.aside = parsed.aside;
            res.example = parsed.example;
            res.rawCode = parsed.rawCode;
            res.codeTitle = parsed.codeTitle;
            res.pseudo = parsed.pseudo;
            res.pseudoTitle = parsed.pseudoTitle;
            res.sections = parsed.sections;
            res.cLibraryFunctions = parsed.cLibraryFunctions;
            res.lines = parsed.lines;

            return res;
        }
    );

    /* 推荐追问挂在「分块看 / 你问的这一行」这种分段式回答下面。
       分段式回答不一定有 [annotated-code]（新格式已经不再输出逐行注释），
       所以不能拿 lines 当判断条件，否则推荐追问永远不出现。 */
    const hasAnswerBody =
        !!res.explanation ||
        !!res.example ||
        (res.sections && res.sections.length > 0) ||
        (res.lines && res.lines.length > 0);

    if (hasAnswerBody) {
        const suggestPrompt = suggestExplainCode(
            formattedCode.substring(0, 2500),
            askedQuestion,
            lang
        );

        res = await codexStreamReader(
            from,
            responseId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                    parsed.suggestions,
                    "read",
                    lang
                );

                return res;
            }
        );
    }

    // update db: store response for user
    if (response) {
        response.data = {
            ...response.data,
            /* 问的那句话要一起存：历史还原时卡头显示的是「你问的这行/问的是什么」 */
            ...(typeof question === "string" && question.trim()
                ? { question: question.trim() }
                : {}),
            code: formattedCode,
            /* 学生提交的原始代码（含注释、原缩进）：历史里要看到当初问的是哪段代码 */
            ...((code || "").trim() ? { originalCode: (code || "").trim() } : {}),
            lang,
            response: res.mask(),
            raw: mainPrompt.raw(res.raw || ""),
        };

        response.finished = true;

        await response.save();
    }
    user.generating = false;
    user.canUseToolbox = false;
    await user.save();

    // notify client: finished
    io.to(from).emit("codex", {
        type: "done",
        componentId: responseId,
    });
}

async function writeCode(
    from: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const mainPrompt = mainWriteCode(question.substring(0, 500));

    let res = new IAskQuestionResponse();

    await codexStreamReader(
        from,
        responseId,
        mainPrompt,
        (text: string, parsed: IParsedAskQuestionResponse) => {
            res.raw = text;
            res.answer = parsed.answer;
            res.example = parsed.example;
            res.cLibraryFunctions = parsed.cLibraryFunctions;
            res.rawCode = parsed.rawCode;
            res.codeTitle = parsed.codeTitle;
            res.pseudo = parsed.pseudo;
            res.pseudoTitle = parsed.pseudoTitle;

            if (parsed.rawCode) {
                res.codeLinesCount = parsed.rawCode.split("\n").length - 1 || 0;
            }

            return res;
        }
    );

    if (res.rawCode && needsPseudoCode(res.rawCode)) {
        const pseudoPrompt = codeToPseudocode(res.rawCode);

        res = await codexStreamReader(
            from,
            responseId,
            pseudoPrompt,
            (text: string, parsed: IParsedPseudoCodeResponse) => {
                res.codeParts = parsed.pseudoCode;

                return res;
            }
        );
    }

    const suggestPrompt = suggestAskQuestion(
        question.substring(0, 500),
        res.answer || "",
        lang
    );

    res = await codexStreamReader(
        from,
        responseId,
        suggestPrompt,
        (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
            res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "write",
                lang
            );

            return res;
        }
    );

    // update db: store response for user
    if (response) {
        response.data = {
            ...response.data,
            question,
            response: res.mask(),
            raw: mainPrompt.raw(res.raw || ""),
        };

        response.finished = true;

        await response.save();
    }
    user.generating = false;
    user.canUseToolbox = false;
    await user.save();

    // notify client: finished
    io.to(from).emit("codex", {
        type: "done",
        componentId: responseId,
    });
}

async function askQuestion(
    from: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const mainPrompt = mainAskQuestion(
        (question || "").substring(0, 500),
        lang
    );

    let res = new IAskQuestionResponse();

    await codexStreamReader(
        from,
        responseId,
        mainPrompt,
        (text: string, parsed: IParsedAskQuestionResponse) => {
            res.raw = text;
            res.answer = parsed.answer;
            res.example = parsed.example;
            res.cLibraryFunctions = parsed.cLibraryFunctions;
            res.rawCode = parsed.rawCode;
            res.codeTitle = parsed.codeTitle;
            res.pseudo = parsed.pseudo;
            res.pseudoTitle = parsed.pseudoTitle;

            if (parsed.rawCode) {
                res.codeLinesCount = parsed.rawCode.split("\n").length - 1 || 0;
            }

            return res;
        }
    );

    if (res.rawCode && needsPseudoCode(res.rawCode)) {
        const pseudoPrompt = codeToPseudocode(res.rawCode);

        res = await codexStreamReader(
            from,
            responseId,
            pseudoPrompt,
            (text: string, parsed: IParsedPseudoCodeResponse) => {
                res.codeParts = parsed.pseudoCode;

                return res;
            }
        );
    }

    const suggestPrompt = suggestAskQuestion(
        question.substring(0, 500),
        res.answer || "",
        lang
    );

    res = await codexStreamReader(
        from,
        responseId,
        suggestPrompt,
        (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
            res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "ask",
                lang
            );

            return res;
        }
    );

    // update db: store response for user

    if (response) {
        response.data = {
            ...response.data,
            question,
            response: res.mask(),
            raw: mainPrompt.raw(res.raw || ""),
        };

        response.finished = true;

        await response.save();
    }
    user.generating = false;
    user.canUseToolbox = false;
    await user.save();

    // notify client: finished
    io.to(from).emit("codex", {
        type: "done",
        componentId: responseId,
    });
}

async function askQuestionFromCode(
    from: string,
    responseId: string,
    question: string,
    code: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const formattedCode = await formatCCode(removeComments(code));
    const mainPrompt = mainAskFromCode(
        question.substring(0, 500),
        formattedCode.substring(0, 2500)
    );

    let res = new IAskQuestionResponse();

    await codexStreamReader(
        from,
        responseId,
        mainPrompt,
        (text: string, parsed: IParsedAskQuestionResponse) => {
            res.raw = text;
            res.answer = parsed.answer;
            res.example = parsed.example;
            res.cLibraryFunctions = parsed.cLibraryFunctions;
            res.rawCode = parsed.rawCode;
            res.codeTitle = parsed.codeTitle;
            res.pseudo = parsed.pseudo;
            res.pseudoTitle = parsed.pseudoTitle;

            if (parsed.rawCode) {
                res.codeLinesCount = parsed.rawCode.split("\n").length - 1 || 0;
            }

            return res;
        }
    );

    if (res.rawCode && needsPseudoCode(res.rawCode)) {
        const pseudoPrompt = codeToPseudocode(res.rawCode);

        res = await codexStreamReader(
            from,
            responseId,
            pseudoPrompt,
            (text: string, parsed: IParsedPseudoCodeResponse) => {
                res.codeParts = parsed.pseudoCode;

                return res;
            }
        );
    }

    const suggestPrompt = suggestAskFromCode(
        formattedCode.substring(0, 2500),
        question.substring(0, 500),
        res.answer || ""
    );

    res = await codexStreamReader(
        from,
        responseId,
        suggestPrompt,
        (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
            res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "ask",
                lang
            );

            return res;
        }
    );

    if (response) {
        response.data = {
            ...response.data,
            question,
            code: formattedCode,
            response: res.mask(),
            raw: mainPrompt.raw(res.raw || ""),
        };

        response.finished = true;

        await response.save();
    }
    user.canUseToolbox = false;
    user.generating = false;
    await user.save();

    // notify client: finished
    io.to(from).emit("codex", {
        type: "done",
        componentId: responseId,
    });
}

async function fixCode(
    from: string,
    responseId: string,
    question: string,
    code: string,
    user: IUser,
    lang: Lang = "zh",
    /* 诊断的卡内追问在前端是新开一条记录，用 parentId 记住它属于哪一轮，
       刷新后历史才归得到同一个窗口里 */
    parentId?: string
) {
    const response = await ResponseModel.findById(responseId);

    if (response?.finished) return;

    const formattedCode = await formatCCode(removeComments((code || "").trim()));
    const fixCodePrompt = mainFixCode(
        (question || "").substring(0, 500),
        formattedCode.substring(0, 2500)
    );

    let res = new IFixedCodeResponse();

    // tries to generate a fixed version of the code
    await codexStreamReader(
        from,
        responseId,
        fixCodePrompt,
        (text: string, parsed: IParsedFixedCodeResponse) => {
            res.rawFixedCode = parsed.rawFixedCode;

            if (parsed.rawFixedCode) {
                res.fixedCodeLinesCount =
                    parsed.rawFixedCode.split("\n").length - 1 || 0;
            }

            return res;
        }
    );

    if (res.rawFixedCode) {
        const fixedCode = res.rawFixedCode.replace("[fixed-code]:", "").trim();
        // create two labeled versions of the code: labeledOriginalCode (with all modified lines labeled) and labeledFixedCode (with all fixed lines labeled)
        // this LLM prompt will be used to annotate the original code with some explanation of the changes + provide an overview of all changes made
        const explainDiffPrompt = mainDiffFixedCode(
            labelOriginalCode(formattedCode, fixedCode),
            labelFixedCode(formattedCode, fixedCode),
            question.substring(0, 500),
            lang
        );

        res = await codexStreamReader(
            from,
            responseId,
            explainDiffPrompt,
            (text: string, parsed: IParsedExplainedDiffCodeResponse) => {
                res.raw = text; // this is the real raw response (not from the previous fixed-code)
                res.explanation = parsed.explanation;
                res.aside = parsed.aside;
                res.example = parsed.example;
                res.rawCode = parsed.rawCode;
                res.codeTitle = parsed.codeTitle;
                res.pseudo = parsed.pseudo;
                res.pseudoTitle = parsed.pseudoTitle;
                res.sections = parsed.sections;
                res.lines = parsed.lines;

                return res;
            }
        );
    }

    if (response) {
        response.data = {
            ...response.data,
            question,
            code,
            ...((code || "").trim() ? { originalCode: (code || "").trim() } : {}),
            ...(parentId ? { parentId } : {}),
            lang,
            response: res.mask(),
            raw: fixCodePrompt.raw(res.raw || ""),
        };

        response.finished = true;

        await response.save();
    }
    user.canUseToolbox = false;
    user.generating = false;
    await user.save();

    // notify client: finished
    io.to(from).emit("codex", {
        type: "done",
        componentId: responseId,
    });
}

async function askQuestionReply(
    from: string,
    replyId: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const r = await ResponseModel.findById(responseId);

    if (r) {
        const followUps = r.followUps;
        const followUpIndex = followUps.findIndex((f) => f.id === replyId);

        if (followUpIndex === -1) return;
        if (followUps[followUpIndex].finished) return;

        const replyPrompt = replyAskQuestion(
            [
                r.data.raw,
                ...r.followUps
                    .filter((fu) => fu.raw && fu.raw.length > 0)
                    .map((fu) => fu.raw),
            ],
            (question || "").substring(0, 500),
            lang
        );

        let res = new IAskQuestionResponse();

        await codexStreamReader(
            from,
            replyId,
            replyPrompt,
            (text: string, parsed: IParsedAskQuestionResponse) => {
                res.raw = text;
                res.answer = parsed.answer;
                res.example = parsed.example;
                res.cLibraryFunctions = parsed.cLibraryFunctions;
                res.rawCode = parsed.rawCode;
                res.codeTitle = parsed.codeTitle;
                res.pseudo = parsed.pseudo;
                res.pseudoTitle = parsed.pseudoTitle;

                if (parsed.rawCode) {
                    res.codeLinesCount =
                        parsed.rawCode.split("\n").length - 1 || 0;
                }

                return res;
            }
        );

        if (res.rawCode && needsPseudoCode(res.rawCode)) {
            const pseudoPrompt = codeToPseudocode(res.rawCode);

            res = await codexStreamReader(
                from,
                replyId,
                pseudoPrompt,
                (text: string, parsed: IParsedPseudoCodeResponse) => {
                    res.codeParts = parsed.pseudoCode;

                    return res;
                }
            );
        }

        const suggestPrompt = suggestAskQuestion(
            (question || "").substring(0, 500),
            res.answer || "",
            lang
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "ask",
                lang
            );

                return res;
            }
        );

        if (followUpIndex !== -1) {
            followUps[followUpIndex] = {
                ...followUps[followUpIndex],
                time: new Date(),
                raw: replyPrompt.raw(res.raw || ""),
                question,
                response: res.mask(),
                finished: true,
            };
        }

        r.followUps = followUps;
        r.save();

        user.canUseToolbox = false;
        user.generating = false;
        await user.save();

        // notify client: finished
        io.to(from).emit("codex", {
            type: "done",
            componentId: replyId,
        });
    }
}

async function writeCodeReply(
    from: string,
    replyId: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const r = await ResponseModel.findById(responseId);

    if (r) {
        const followUps = r.followUps;
        const followUpIndex = followUps.findIndex((f) => f.id === replyId);

        if (followUpIndex === -1) return;
        if (followUps[followUpIndex].finished) return;

        const replyPrompt = replyWriteCode(
            [
                r.data.raw,
                ...r.followUps
                    .filter((fu) => fu.raw && fu.raw.length > 0)
                    .map((fu) => fu.raw),
            ],
            (question || "").substring(0, 500)
        );

        let res = new IAskQuestionResponse();

        await codexStreamReader(
            from,
            replyId,
            replyPrompt,
            (text: string, parsed: IParsedAskQuestionResponse) => {
                res.raw = text;
                res.answer = parsed.answer;
                res.example = parsed.example;
                res.cLibraryFunctions = parsed.cLibraryFunctions;
                res.rawCode = parsed.rawCode;
                res.codeTitle = parsed.codeTitle;
                res.pseudo = parsed.pseudo;
                res.pseudoTitle = parsed.pseudoTitle;

                if (parsed.rawCode) {
                    res.codeLinesCount =
                        parsed.rawCode.split("\n").length - 1 || 0;
                }

                return res;
            }
        );

        if (res.rawCode && needsPseudoCode(res.rawCode)) {
            const pseudoPrompt = codeToPseudocode(res.rawCode);

            res = await codexStreamReader(
                from,
                replyId,
                pseudoPrompt,
                (text: string, parsed: IParsedPseudoCodeResponse) => {
                    res.codeParts = parsed.pseudoCode;

                    return res;
                }
            );
        }

        const suggestPrompt = suggestWriteCode(
            question.substring(0, 500),
            res.rawCode?.substring(0, 2500) || ""
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "write",
                lang
            );

                return res;
            }
        );

        if (followUpIndex !== -1) {
            followUps[followUpIndex] = {
                ...followUps[followUpIndex],
                time: new Date(),
                raw: replyPrompt.raw(res.raw || ""),
                question,
                response: res.mask(),
                finished: true,
            };
        }

        r.followUps = followUps;
        r.save();

        user.canUseToolbox = false;
        user.generating = false;
        await user.save();

        // notify client: finished
        io.to(from).emit("codex", {
            type: "done",
            componentId: replyId,
        });
    }
}

async function askQuestionFromCodeReply(
    from: string,
    replyId: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const r = await ResponseModel.findById(responseId);

    if (r) {
        const followUps = r.followUps;
        const followUpIndex = followUps.findIndex((f) => f.id === replyId);

        if (followUpIndex === -1) return;
        if (followUps[followUpIndex].finished) return;

        const replyPrompt = replyAskFromCode(
            (r?.data?.code || "").substring(0, 2500),
            [
                r.data.raw,
                ...r.followUps
                    .filter((fu) => fu.raw && fu.raw.length > 0)
                    .map((fu) => fu.raw),
            ],
            (question || "").substring(0, 500)
        );

        let res = new IAskQuestionResponse();

        await codexStreamReader(
            from,
            replyId,
            replyPrompt,
            (text: string, parsed: IParsedAskQuestionResponse) => {
                res.raw = text;
                res.answer = parsed.answer;
                res.example = parsed.example;
                res.cLibraryFunctions = parsed.cLibraryFunctions;
                res.rawCode = parsed.rawCode;
                res.codeTitle = parsed.codeTitle;
                res.pseudo = parsed.pseudo;
                res.pseudoTitle = parsed.pseudoTitle;

                if (parsed.rawCode) {
                    res.codeLinesCount =
                        parsed.rawCode.split("\n").length - 1 || 0;
                }

                return res;
            }
        );

        if (res.rawCode && needsPseudoCode(res.rawCode)) {
            const pseudoPrompt = codeToPseudocode(res.rawCode);

            res = await codexStreamReader(
                from,
                replyId,
                pseudoPrompt,
                (text: string, parsed: IParsedPseudoCodeResponse) => {
                    res.codeParts = parsed.pseudoCode;

                    return res;
                }
            );
        }

        const suggestPrompt = suggestAskFromCode(
            (r?.data?.code || "").substring(0, 2500),
            (question || "").substring(0, 500),
            res.answer || ""
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                parsed.suggestions,
                "ask",
                lang
            );

                return res;
            }
        );

        if (followUpIndex !== -1) {
            followUps[followUpIndex] = {
                ...followUps[followUpIndex],
                time: new Date(),
                raw: replyPrompt.raw(res.raw || ""),
                question,
                response: res.mask(),
                finished: true,
            };
        }

        r.followUps = followUps;
        r.save();

        user.canUseToolbox = false;
        user.generating = false;
        await user.save();

        // notify client: finished
        io.to(from).emit("codex", {
            type: "done",
            componentId: replyId,
        });
    }
}

async function explainCodeReply(
    from: string,
    replyId: string,
    responseId: string,
    question: string,
    user: IUser,
    lang: Lang = "zh"
) {
    const r = await ResponseModel.findById(responseId);

    if (r) {
        const followUps = r.followUps;
        const followUpIndex = followUps.findIndex((f) => f.id === replyId);

        if (followUpIndex === -1) return;
        if (followUps[followUpIndex].finished) return;

        const replyPrompt = replyExplainCode(
            (r?.data?.code || "").substring(0, 2500),
            r.followUps
                .filter((fu) => fu.raw && fu.raw.length > 0)
                .map((fu) => fu.raw || ""),
            (question || "").substring(0, 500),
            lang
        );

        let res = new IAskQuestionResponse();

        await codexStreamReader(
            from,
            replyId,
            replyPrompt,
            (text: string, parsed: IParsedAskQuestionResponse) => {
                res.raw = text;
                res.answer = parsed.answer;
                res.example = parsed.example;
                res.cLibraryFunctions = parsed.cLibraryFunctions;
                res.rawCode = parsed.rawCode;
                res.codeTitle = parsed.codeTitle;
                res.pseudo = parsed.pseudo;
                res.pseudoTitle = parsed.pseudoTitle;

                if (parsed.rawCode) {
                    res.codeLinesCount =
                        parsed.rawCode.split("\n").length - 1 || 0;
                }

                return res;
            }
        );

        if (res.rawCode && needsPseudoCode(res.rawCode)) {
            const pseudoPrompt = codeToPseudocode(res.rawCode);

            res = await codexStreamReader(
                from,
                replyId,
                pseudoPrompt,
                (text: string, parsed: IParsedPseudoCodeResponse) => {
                    res.codeParts = parsed.pseudoCode;

                    return res;
                }
            );
        }

        const suggestPrompt = suggestExplainCode(
            (r?.data?.code || "").substring(0, 2500),
            typeof question === "string" ? question.trim().substring(0, 300) : "",
            lang
        );

        res = await codexStreamReader(
            from,
            replyId,
            suggestPrompt,
            (text: string, parsed: IParsedSuggestedQuestionsResponse) => {
                res.suggestions = anchorSuggestions(
                    parsed.suggestions,
                    "read",
                    lang
                );

                return res;
            }
        );

        if (followUpIndex !== -1) {
            followUps[followUpIndex] = {
                ...followUps[followUpIndex],
                time: new Date(),
                raw: replyPrompt.raw(res.raw || ""),
                question,
                response: res.mask(),
                finished: true,
            };
        }

        r.followUps = followUps;
        r.save();

        user.canUseToolbox = false;
        user.generating = false;
        await user.save();

        // notify client: finished
        io.to(from).emit("codex", {
            type: "done",
            componentId: replyId,
        });
    }
}

// const codexStreamReader = async (
//     from: string,
//     componentId: string,
//     prompt: {
//         stop: string[];
//         model: string;
//         messages: Array<ChatCompletionRequestMessage>;
//         max_tokens: number;
//         temperature: number;
//         parser: (response: string) => any;
//     },
//     filler: (text: string, next: IParsedResponse) => IResponse
// ) =>
//     new Promise<IResponse>(async (resolve, reject) => {
//         let resTxt = "";
//         let res: any = null;

//         try {
//             // res = await openai.createChatCompletion(
//             //     {
//             //         model: prompt.model,
//             //         messages: prompt.messages,
//             //         temperature: prompt.temperature,
//             //         stream: true,
//             //         stop: prompt.stop,
//             //     },
//             //     { responseType: "stream" }
//             // );
//             res = await openai.chat.completions.create(
//                 {
//                     model: prompt.model,
//                     messages: prompt.messages,
//                     temperature: prompt.temperature,
//                     stream: true,
//                     stop: prompt.stop,
//                 }
//             );
//             let unParsed = "";

//             res.data.on("data", (data: any) => {
//                 const lines = data
//                     .toString()
//                     .split("\n")
//                     .filter((line: string) => line.trim() !== "");

//                 for (const line of lines) {
//                     const message = line.replace(/^data: /, "");

//                     if (
//                         message === "[DONE]" ||
//                         prompt.stop.some((stop) => resTxt.includes(stop))
//                     ) {
//                         resolve(filler(resTxt, prompt.parser(resTxt)));

//                         return;
//                     }

//                     try {
//                         if (unParsed !== "") {
//                             // check if the new message is also unparsable:
//                             try {
//                                 JSON.parse(message);

//                                 // if it is, then no need to keep the old message
//                                 unParsed = "";
//                             } catch (error) {
//                                 // if it is not, then append the new message to the old one to create a potentially parsable message
//                                 unParsed += message;
//                             }
//                         }

//                         let parsed = null;

//                         if (unParsed !== "") {
//                             parsed = JSON.parse(unParsed);
//                         } else {
//                             parsed = JSON.parse(message);
//                         }

//                         if (parsed.choices[0].delta.content) {
//                             resTxt += parsed.choices[0].delta.content;
//                         }

//                         io.to(from).emit("codex", {
//                             type: "response",
//                             componentId,
//                             data: filler(resTxt, prompt.parser(resTxt)).mask(),
//                             from,
//                         });
//                     } catch (error) {
//                         console.error(
//                             "Could not JSON parse stream message",
//                             message,
//                             error
//                         );

//                         if (unParsed === "") {
//                             unParsed = message;
//                         }
//                     }
//                 }
//             });
//         } catch (error: any) {
//             reject(error);
//         }
//     });
// 只有真正多行的代码才值得再花一次模型调用去做伪代码；
// 「用法小样例」那种几行片段直接跳过，省一次往返，推荐追问也能更快出来。
const needsPseudoCode = (code?: string) =>
    (code || "").split("\n").filter((line) => line.trim()).length > 8;

const codexStreamReader = async (
    from: string,
    componentId: string,
    prompt: {
        stop: string[];
        model: string;
        messages: Array<ChatCompletionRequestMessage>;
        max_tokens: number;
        temperature: number;
        parser: (response: string) => any;
    },
    filler: (text: string, next: IParsedResponse) => IResponse
): Promise<IResponse> => {
    let resTxt = "";
    const ctx = generationContext.getStore();

    const result = await streamCompletion(
        prompt,
        (text) => {
            resTxt = text;
            io.to(from).emit("codex", {
                type: "response",
                componentId,
                data: filler(text, prompt.parser(text)).mask(),
                from,
            });
        },
        { signal: ctx?.controller.signal }
    );

    if (ctx) {
        ctx.calls += 1;
        ctx.promptTokens += result.promptTokens;
        ctx.completionTokens += result.completionTokens;
        if (result.finishReason === "length") {
            ctx.truncated += 1;
            console.warn(
                JSON.stringify({
                    evt: "truncated",
                    userId: ctx.userId,
                    componentId,
                    chars: result.text.length,
                })
            );
        }
    }

    return filler(result.text || resTxt, prompt.parser(result.text || resTxt));
};
