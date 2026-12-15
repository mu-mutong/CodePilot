/* 轻量内存限流：单进程部署（ts-node）足够用，不引入额外依赖。
   key 区分维度（IP、用户名、用户 id 等），到时间窗自动重置。 */

interface Bucket {
    count: number;
    resetAt: number;
}

const buckets = new Map<string, Bucket>();

/* 定期清扫过期桶，避免长期运行内存增长（unref 不影响进程退出） */
const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
    }
}, 60 * 1000);
if (typeof sweeper.unref === "function") sweeper.unref();

export interface LimitResult {
    allowed: boolean;
    remaining: number;
    retryAfter: number;
}

/** 计数一次（到达上限后不再增加），用于滑动计数限流 */
export const consume = (
    key: string,
    windowMs: number,
    max: number
): LimitResult => {
    const now = Date.now();
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
    }

    if (bucket.count >= max) {
        return {
            allowed: false,
            remaining: 0,
            retryAfter: Math.ceil((bucket.resetAt - now) / 1000),
        };
    }

    bucket.count += 1;
    return {
        allowed: true,
        remaining: max - bucket.count,
        retryAfter: 0,
    };
};

/** 只读检查，不计数（用于登录失败次数：成功登录不该消耗失败额度） */
export const peek = (key: string, max: number): LimitResult => {
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
        return { allowed: true, remaining: max, retryAfter: 0 };
    }
    if (bucket.count >= max) {
        return {
            allowed: false,
            remaining: 0,
            retryAfter: Math.ceil((bucket.resetAt - now) / 1000),
        };
    }
    return { allowed: true, remaining: max - bucket.count, retryAfter: 0 };
};

export const bump = (key: string, windowMs: number) => {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
    }
    bucket.count += 1;
};

export const resetKey = (key: string) => {
    buckets.delete(key);
};

/** 通用 HTTP 限流中间件工厂 */
export const limitByIp = (options: {
    keyPrefix: string;
    windowMs: number;
    max: number;
    message?: string;
}) => {
    return (req: any, res: any, next: any) => {
        const ip = req.ip || req.socket?.remoteAddress || "unknown";
        const result = consume(
            `${options.keyPrefix}:${ip}`,
            options.windowMs,
            options.max
        );
        if (!result.allowed) {
            res.setHeader("Retry-After", String(result.retryAfter));
            res.status(429).json({
                success: false,
                message:
                    options.message || "请求过于频繁，请稍后再试",
                retryAfter: result.retryAfter,
            });
            return;
        }
        next();
    };
};

export const __clearAllForTest = () => buckets.clear();
