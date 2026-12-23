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
        const key = `${options.keyPrefix}:${ip}`;
        const reject = (result: LimitResult) => {
            res.setHeader("Retry-After", String(result.retryAfter));
            res.status(429).json({
                success: false,
                message: options.message || "请求过于频繁，请稍后再试",
                retryAfter: result.retryAfter,
            });
        };
        if (sharedEnabled()) {
            consumeShared(key, options.windowMs, options.max)
                .then((result) => {
                    if (!result.allowed) {
                        reject(result);
                        return;
                    }
                    next();
                })
                .catch(() => next());
            return;
        }
        const result = consume(key, options.windowMs, options.max);
        if (!result.allowed) {
            reject(result);
            return;
        }
        next();
    };
};

export const __clearAllForTest = () => buckets.clear();

/* ==========================================================================
 *  多实例共享限流（RATE_LIMIT_SHARED=1 时启用，计数存 MongoDB）
 *  未启用或数据库未连接时自动回退到上面的进程内限流。
 * ========================================================================== */

const sharedEnabled = () =>
    process.env.RATE_LIMIT_SHARED === "1" ||
    process.env.RATE_LIMIT_SHARED === "true";

let ttlEnsured = false;
const collection = () => {
    try {
        const mongoose = require("mongoose");
        if (mongoose.connection?.readyState !== 1) return null;
        const coll = mongoose.connection.db.collection("rate_limits");
        if (!ttlEnsured) {
            ttlEnsured = true;
            coll
                .createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 })
                .catch(() => {});
        }
        return coll;
    } catch (err) {
        return null;
    }
};

const consumeShared = async (
    key: string,
    windowMs: number,
    max: number
): Promise<LimitResult> => {
    const coll = collection();
    if (!coll) return consume(key, windowMs, max);
    const now = Date.now();
    try {
        const existing = await coll.findOne({ _id: key as any });
        if (!existing || new Date(existing.resetAt).getTime() <= now) {
            await coll.updateOne(
                { _id: key as any },
                { $set: { count: 1, resetAt: new Date(now + windowMs) } },
                { upsert: true }
            );
            return { allowed: true, remaining: Math.max(0, max - 1), retryAfter: 0 };
        }
        if (Number(existing.count) >= max) {
            return {
                allowed: false,
                remaining: 0,
                retryAfter: Math.ceil(
                    (new Date(existing.resetAt).getTime() - now) / 1000
                ),
            };
        }
        const updated = await coll.findOneAndUpdate(
            {
                _id: key as any,
                count: { $lt: max },
                resetAt: { $gt: new Date(now) },
            },
            { $inc: { count: 1 } },
            { returnDocument: "after" }
        );
        if (!updated.value) {
            const current = await coll.findOne({ _id: key as any });
            const resetAt = current
                ? new Date(current.resetAt).getTime()
                : now + windowMs;
            return {
                allowed: false,
                remaining: 0,
                retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)),
            };
        }
        const count = Number(updated.value.count) || 1;
        return { allowed: true, remaining: Math.max(0, max - count), retryAfter: 0 };
    } catch (err) {
        return consume(key, windowMs, max);
    }
};

const peekShared = async (key: string, max: number): Promise<LimitResult> => {
    const coll = collection();
    if (!coll) return peek(key, max);
    const now = Date.now();
    try {
        const existing = await coll.findOne({ _id: key as any });
        if (!existing || new Date(existing.resetAt).getTime() <= now) {
            return { allowed: true, remaining: max, retryAfter: 0 };
        }
        const count = Number(existing.count) || 0;
        if (count >= max) {
            return {
                allowed: false,
                remaining: 0,
                retryAfter: Math.ceil(
                    (new Date(existing.resetAt).getTime() - now) / 1000
                ),
            };
        }
        return { allowed: true, remaining: max - count, retryAfter: 0 };
    } catch (err) {
        return peek(key, max);
    }
};

const bumpShared = async (key: string, windowMs: number) => {
    const coll = collection();
    if (!coll) return bump(key, windowMs);
    const now = Date.now();
    try {
        const existing = await coll.findOne({ _id: key as any });
        if (!existing || new Date(existing.resetAt).getTime() <= now) {
            await coll.updateOne(
                { _id: key as any },
                { $set: { count: 1, resetAt: new Date(now + windowMs) } },
                { upsert: true }
            );
        } else {
            await coll.updateOne({ _id: key as any }, { $inc: { count: 1 } });
        }
    } catch (err) {
        bump(key, windowMs);
    }
};

const resetKeyShared = async (key: string) => {
    const coll = collection();
    if (!coll) return resetKey(key);
    try {
        await coll.deleteOne({ _id: key as any });
    } catch (err) {
        resetKey(key);
    }
};

/** 提交前先看共享开关：开则走 MongoDB，否则走内存（同步语义不变） */
export const consumeAny = async (
    key: string,
    windowMs: number,
    max: number
): Promise<LimitResult> =>
    sharedEnabled() ? consumeShared(key, windowMs, max) : consume(key, windowMs, max);

export const peekAny = async (key: string, max: number): Promise<LimitResult> =>
    sharedEnabled() ? peekShared(key, max) : peek(key, max);

export const bumpAny = async (key: string, windowMs: number): Promise<void> => {
    if (sharedEnabled()) return bumpShared(key, windowMs);
    bump(key, windowMs);
};

export const resetKeyAny = async (key: string): Promise<void> => {
    if (sharedEnabled()) return resetKeyShared(key);
    resetKey(key);
};
