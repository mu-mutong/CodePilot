import { createModelClient, openai } from "./codex";

/** 与 codex-prompts 里各 prompt 构造出的结构兼容 */
export interface StreamPrompt {
    stop: string[];
    model: string;
    messages: Array<{
        role: "system" | "user" | "assistant";
        content: string;
    }>;
    max_tokens: number;
    temperature: number;
}

export interface StreamOptions {
    signal?: AbortSignal;
    firstTokenTimeoutMs?: number;
    totalTimeoutMs?: number;
    /* 管理员 / 教师的个人 API Key；不传则用平台 Key */
    apiKey?: string;
}

export interface StreamResult {
    text: string;
    finishReason: string | null;
    promptTokens: number;
    completionTokens: number;
}

export const DEFAULT_FIRST_TOKEN_TIMEOUT_MS = 20 * 1000;
export const DEFAULT_TOTAL_TIMEOUT_MS = 45 * 1000;

const readMs = (value: string | undefined, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const abortError = (code: "TIMEOUT" | "CANCELLED", message: string) => {
    const err: any = new Error(message);
    err.code = code;
    return err;
};

/**
 * 流式调用模型：首字超时 + 总超时 + 外部取消（AbortSignal）。
 * 返回完整文本、结束原因与 token 用量（接口支持时）。
 */
export const streamCompletion = async (
    prompt: StreamPrompt,
    onDelta: (text: string) => void,
    options: StreamOptions = {}
): Promise<StreamResult> => {
    const firstMs =
        options.firstTokenTimeoutMs ??
        readMs(process.env.CODEX_FIRST_TOKEN_TIMEOUT_MS, DEFAULT_FIRST_TOKEN_TIMEOUT_MS);
    const totalMs =
        options.totalTimeoutMs ??
        readMs(process.env.CODEX_TOTAL_TIMEOUT_MS, DEFAULT_TOTAL_TIMEOUT_MS);

    const controller = new AbortController();
    let timedOut: string | null = null;

    const onExternalAbort = () => {
        controller.abort(abortError("CANCELLED", "generation cancelled"));
    };

    if (options.signal) {
        if (options.signal.aborted) {
            onExternalAbort();
        } else {
            options.signal.addEventListener("abort", onExternalAbort, {
                once: true,
            });
        }
    }

    let firstTimer: NodeJS.Timeout | null = setTimeout(() => {
        timedOut = "first token timeout";
        controller.abort(abortError("TIMEOUT", "first token timeout"));
    }, firstMs);

    const totalTimer = setTimeout(() => {
        timedOut = "generation timeout";
        controller.abort(abortError("TIMEOUT", "generation timeout"));
    }, totalMs);

    let resTxt = "";
    let finishReason: string | null = null;
    let promptTokens = 0;
    let completionTokens = 0;

    try {
        const client = options.apiKey ? createModelClient(options.apiKey) : openai;
        const stream = await client.chat.completions.create(
            {
                model: prompt.model,
                messages: prompt.messages,
                temperature: prompt.temperature,
                stream: true,
                stop: prompt.stop,
                max_tokens: prompt.max_tokens,
                stream_options: { include_usage: true },
            } as any,
            { signal: controller.signal }
        );

        for await (const chunk of stream as any) {
            const content = chunk?.choices?.[0]?.delta?.content || "";
            const reason = chunk?.choices?.[0]?.finish_reason;
            if (reason) finishReason = reason;

            if (chunk?.usage) {
                promptTokens = chunk.usage.prompt_tokens || promptTokens;
                completionTokens =
                    chunk.usage.completion_tokens || completionTokens;
            }

            if (content) {
                if (firstTimer) {
                    clearTimeout(firstTimer);
                    firstTimer = null;
                }
                resTxt += content;
                onDelta(resTxt);

                if (prompt.stop?.some((stop) => resTxt.includes(stop))) {
                    finishReason = finishReason || "stop";
                    break;
                }
            }
        }

        return { text: resTxt, finishReason, promptTokens, completionTokens };
    } catch (error: any) {
        /* 被超时/取消打断时，OpenAI SDK 抛的错误类型不固定，统一按我们记录的原因抛 */
        if (controller.signal.aborted) {
            const reason: any = controller.signal.reason;
            if (reason?.code === "CANCELLED") {
                throw abortError("CANCELLED", "generation cancelled");
            }
            throw abortError(
                "TIMEOUT",
                timedOut || reason?.message || "generation timeout"
            );
        }
        throw error;
    } finally {
        if (firstTimer) clearTimeout(firstTimer);
        clearTimeout(totalTimer);
        options.signal?.removeEventListener("abort", onExternalAbort);
    }
};
