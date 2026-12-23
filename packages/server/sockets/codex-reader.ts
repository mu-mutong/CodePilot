import { AsyncLocalStorage } from "async_hooks";

import { streamCompletion } from "../utils/codex-stream";
import { resolveUserModelKey } from "../utils/model-key";
import type {
    ChatCompletionRequestMessage,
    IParsedResponse,
    IResponse,
} from "./codex-types";

export interface GenerationContext {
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
export const generationContext = new AsyncLocalStorage<GenerationContext>();

type CodexEmitter = (from: string, message: any) => void;
let codexEmitter: CodexEmitter = () => {};

/* socket 层初始化时注入真正的 emit；处理器和 reader 只调用 emitCodex */
export const setCodexEmitter = (fn: CodexEmitter) => {
    codexEmitter = fn;
};

export const emitCodex = (from: string, message: any) => {
    codexEmitter(from, message);
};

// 只有真正多行的代码才值得再花一次模型调用去做伪代码；
// 「用法小样例」那种几行片段直接跳过，省一次往返，推荐追问也能更快出来。
export const needsPseudoCode = (code?: string) =>
    (code || "").split("\n").filter((line) => line.trim()).length > 8;

export const codexStreamReader = async (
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
    /* 管理员 / 教师若在设置里保存了个人 API Key，本次生成走自己的 Key */
    const apiKey = ctx?.userId
        ? await resolveUserModelKey(ctx.userId)
        : undefined;

    const result = await streamCompletion(
        prompt,
        (text) => {
            resTxt = text;
            emitCodex(from, {
                type: "response",
                componentId,
                data: filler(text, prompt.parser(text)).mask(),
                from,
            });
        },
        { signal: ctx?.controller.signal, apiKey }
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
