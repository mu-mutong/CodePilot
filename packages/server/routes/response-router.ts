import express from "express";
import mongoose from "mongoose";
import { v4 as uuid } from "uuid";

import { ResponseModel } from "../models/response";
import { IUser, UserModel } from "../models/user";
import { buildTrendSeries, dateKey, shiftDateKey } from "../utils/analytics";
import { verifyUser } from "../utils/strategy";
import { isValidBaseResponseType, ownsResponse } from "../utils/ownership";

export const responseRouter = express.Router();

responseRouter.post("/init-response", verifyUser, async (req, res, next) => {
    const userId = (req.user as IUser)._id;

    const { type } = req.body || {};

    if (!isValidBaseResponseType(type)) {
        res.status(400).json({
            success: false,
            type: "init-response",
            message: "invalid response type",
        });
        return;
    }

    const response = new ResponseModel({
        type,
        userId: String(userId),
    });

    const savedResponse = await response.save();

    if (savedResponse) {
        res.json({
            id: savedResponse._id,
            success: true,
        });
    } else {
        res.json({
            success: false,
            type: "init-response",
        });
    }
});

responseRouter.post("/init-follow-up", verifyUser, async (req, res, next) => {
    const userId = (req.user as IUser)._id;

    const { id, len } = req.body || {};

    if (
        typeof id !== "string" ||
        typeof len !== "number" ||
        !(await ownsResponse(userId, id))
    ) {
        res.status(403).json({
            success: false,
            type: "init-follow-up",
        });
        return;
    }

    const response = await ResponseModel.findById(id);

    if (response && response.followUps.length === len) {
        {
            const followUp = {
                id: uuid(),
                time: new Date(),
                data: {},
                question: "",
                finished: false,
            };

            response.followUps.push(followUp);
            await response.save();

            if (response) {
                res.json({
                    id: followUp.id,
                    success: true,
                });
            } else {
                res.json({
                    success: false,
                    type:"init-follow-up",
                });
            }
        }
    } else {
        res.json({
            success: false,
            type:"init-follow-up",
        });
    }
});

/** 只保留前端渲染得出来的字段：raw（整段提示词 + 原始回复）体积太大，不往前端送 */
const SLIM_KEYS = [
    "answer",
    "explanation",
    "example",
    "aside",
    "sections",
    "lines",
    "rawCode",
    "codeTitle",
    "pseudo",
    "pseudoTitle",
    "codeParts",
    "suggestions",
];

const slimResponse = (resp: any) => {
    const out: any = {};
    if (!resp || typeof resp !== "object") return out;

    SLIM_KEYS.forEach((key) => {
        const value = resp[key];
        if (value === undefined || value === null || value === "") return;
        if (Array.isArray(value) && value.length === 0) return;
        out[key] = value;
    });

    return out;
};

/** 有内容的记录才当成历史：init-response 建的空壳（生成失败/中途放弃）要过滤掉 */
const hasContent = (resp: any) => {
    const slim = slimResponse(resp);
    return (
        typeof slim.answer === "string" ||
        typeof slim.explanation === "string" ||
        typeof slim.example === "string" ||
        typeof slim.aside === "string" ||
        typeof slim.rawCode === "string" ||
        typeof slim.pseudo === "string" ||
        (Array.isArray(slim.sections) && slim.sections.length > 0) ||
        (Array.isArray(slim.lines) && slim.lines.length > 0)
    );
};

/** 历史记录单条格式：只保留前端渲染得出来的字段 */
const formatRecord = (r: any) => {
    const followUps = (r.followUps || [])
        .filter(
            (f: any) =>
                typeof f?.question === "string" &&
                f.question.trim() &&
                hasContent(f?.response || f?.data?.response)
        )
        .map((f: any) => ({
            id: f.id,
            time: f.time,
            question: f.question,
            response: slimResponse(f.response || f.data?.response),
            feedback: f.feedback || {},
        }));

    return {
        id: String(r._id),
        time: r.time,
        type: r.type,
        question: typeof r?.data?.question === "string" ? r.data.question : "",
        code: typeof r?.data?.code === "string" ? r.data.code : "",
        /* 学生提交时的原始代码（老记录没有就退回格式化后的 code） */
        originalCode:
            typeof r?.data?.originalCode === "string"
                ? r.data.originalCode
                : "",
        parentId: r?.data?.parentId || null,
        lang: r?.data?.lang || null,
        response: slimResponse(r?.data?.response),
        followUps,
        feedback: r?.feedback || {},
        finished: !!r.finished,
        bookmarked: !!r.bookmarked,
    };
};

interface Cursor {
    time: Date;
    id: any;
}

const encodeCursor = (r: any) =>
    `${new Date(r.time).toISOString()}|${String(r._id)}`;

const parseCursor = (raw: any): Cursor | null => {
    if (typeof raw !== "string" || !raw) return null;
    const [timePart, idPart] = raw.split("|");
    const time = new Date(timePart);
    if (isNaN(time.getTime())) return null;
    if (idPart && mongoose.Types.ObjectId.isValid(idPart)) {
        return { time, id: new mongoose.Types.ObjectId(idPart) };
    }
    return { time, id: null };
};

/** 时间倒序 + _id 倒序的游标条件，同一毫秒的记录也不会漏/重 */
const cursorQuery = (cursor: Cursor | null) => {
    if (!cursor) return {};
    if (!cursor.id) return { time: { $lt: cursor.time } };
    return {
        $or: [
            { time: { $lt: cursor.time } },
            { time: cursor.time, _id: { $lt: cursor.id } },
        ],
    };
};

responseRouter.get("/latest", verifyUser, async (req, res, next) => {
    const userId = String((req.user as IUser)._id);

    const parsedLimit = parseInt(String(req.query.limit || ""), 10);
    const limit = Math.min(
        100,
        Math.max(1, Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 50)
    );

    let cursor = parseCursor(req.query.before);
    const collected: any[] = [];
    let nextCursor: string | null = null;
    let hasMore = false;

    /* 过滤掉空壳记录后可能凑不满一页，所以按批次继续往后扫 */
    const BATCH = Math.min(200, Math.max(limit * 2, 40));

    while (collected.length < limit) {
        const records = await ResponseModel.find({
            userId,
            ...cursorQuery(cursor),
        })
            .sort({ time: -1, _id: -1 })
            .limit(BATCH)
            .lean()
            .exec();

        if (!records.length) break;

        let pageFull = false;
        for (const r of records) {
            if (!hasContent((r as any)?.data?.response)) continue;
            collected.push(formatRecord(r));
            if (collected.length >= limit) {
                nextCursor = encodeCursor(r);
                pageFull = true;
                break;
            }
        }

        if (pageFull) break;
        if (records.length < BATCH) break;

        const last: any = records[records.length - 1];
        cursor = { time: last.time, id: last._id };
    }

    if (nextCursor) {
        hasMore = !!(await ResponseModel.exists({
            userId,
            ...cursorQuery(parseCursor(nextCursor)),
        }));
    }

    res.json({
        responses: collected,
        nextCursor: hasMore ? nextCursor : null,
        hasMore,
        success: true,
    });
});

/* 学生个人学习档案：自己的回答统计（类型分布、评分、活跃天数、最近 7 天趋势） */
responseRouter.get("/stats", verifyUser, async (req, res, next) => {
    const userId = String((req.user as IUser)._id);
    try {
        const docs = await ResponseModel.find({ userId, finished: true })
            .select("type time feedback.rating")
            .lean()
            .exec();

        const byType: Record<string, number> = {};
        const days = new Set<string>();
        let ratedCount = 0;
        let ratingSum = 0;
        let lowCount = 0;
        (docs as any[]).forEach((d) => {
            byType[d.type] = (byType[d.type] || 0) + 1;
            const rating = Number(d.feedback?.rating);
            if (rating >= 1) {
                ratedCount += 1;
                ratingSum += rating;
                if (rating <= 2) lowCount += 1;
            }
            const key = dateKey(d.time);
            if (key) days.add(key);
        });

        const today = dateKey(new Date());
        const weekFrom = shiftDateKey(today, -6);
        const recent = buildTrendSeries(
            (docs as any[]).map((d) => ({ time: d.time, userId })),
            weekFrom,
            today
        );

        res.json({
            success: true,
            stats: {
                total: docs.length,
                byType,
                ratedCount,
                avgRating: ratedCount
                    ? Math.round((ratingSum / ratedCount) * 100) / 100
                    : 0,
                lowCount,
                activeDays: days.size,
                recent,
            },
        });
    } catch (error: any) {
        console.error("student stats failed:", error?.message || error);
        res.status(500).json({ success: false, message: "student stats failed" });
    }
});

/* 学生的收藏列表（按时间倒序，最多 50 条） */
responseRouter.get("/bookmarks", verifyUser, async (req, res, next) => {
    const userId = String((req.user as IUser)._id);
    try {
        const docs = await ResponseModel.find({ userId, bookmarked: true })
            .sort({ time: -1 })
            .limit(50)
            .lean()
            .exec();
        res.json({
            success: true,
            bookmarks: (docs as any[])
                .filter((r) => hasContent(r?.data?.response))
                .map((r) => ({
                    id: String(r._id),
                    time: r.time,
                    type: r.type,
                    question:
                        typeof r?.data?.question === "string"
                            ? r.data.question
                            : "",
                    response: slimResponse(r?.data?.response),
                    feedback: r?.feedback || {},
                    bookmarked: true,
                })),
        });
    } catch (error: any) {
        console.error("load bookmarks failed:", error?.message || error);
        res.status(500).json({ success: false, message: "load bookmarks failed" });
    }
});

/* 收藏 / 取消收藏自己的某一轮记录 */
responseRouter.post("/:id/bookmark", verifyUser, async (req, res, next) => {
    const userId = (req.user as IUser)._id;
    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, message: "invalid id" });
        return;
    }
    if (!(await ownsResponse(userId, id))) {
        res.status(403).json({ success: false, message: "forbidden" });
        return;
    }
    try {
        const bookmarked = req.body?.bookmarked !== false;
        const updated = await ResponseModel.findByIdAndUpdate(
            id,
            { $set: { bookmarked, bookmarkedAt: bookmarked ? new Date() : null } },
            { new: true }
        ).exec();
        if (!updated) {
            res.status(404).json({ success: false, message: "not found" });
            return;
        }
        res.json({ success: true, id, bookmarked: !!updated.bookmarked });
    } catch (error: any) {
        console.error("bookmark failed:", error?.message || error);
        res.status(500).json({ success: false, message: "bookmark failed" });
    }
});

/* 删除一轮记录（主记录及其独立子记录）；只能删自己的 */
responseRouter.delete("/:id", verifyUser, async (req, res, next) => {
    const userId = (req.user as IUser)._id;
    const id = String(req.params.id || "");

    if (!mongoose.Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, message: "invalid id" });
        return;
    }

    if (!(await ownsResponse(userId, id))) {
        res.status(403).json({ success: false, message: "forbidden" });
        return;
    }

    try {
        /* 错误诊断的追问是独立记录，parentId 指向这一轮 */
        const children = await ResponseModel.deleteMany({
            userId: String(userId),
            "data.parentId": id,
        });
        const deleted = await ResponseModel.findByIdAndDelete(id);

        if (!deleted) {
            res.status(404).json({ success: false, message: "not found" });
            return;
        }

        /* 老数据还挂在 users.responses 里的话一起摘掉 */
        await mongoose.connection
            .collection("users")
            .updateOne(
                { _id: new mongoose.Types.ObjectId(String(userId)) },
                { $pull: { responses: { _id: new mongoose.Types.ObjectId(id) } } }
            );

        res.json({
            success: true,
            id,
            deletedFollowUps: children.deletedCount || 0,
        });
    } catch (error) {
        next(error);
    }
});

responseRouter.post("/set-feedback", verifyUser, async (req, res, next) => {
    const { rating, reason, responseId, followUpId } = req.body || {};
    if (
        typeof responseId !== "string" ||
        typeof rating !== "number" ||
        rating < 1 ||
        rating > 5
    ) {
        res.status(400).json({ success: false, type: "set-feedback" });
        return;
    }

    const userId = (req.user as IUser)._id;

    try {
        if (!(await ownsResponse(userId, responseId))) {
            res.status(403).json({ success: false, type: "set-feedback" });
            return;
        }

        const response = await ResponseModel.findById(responseId);
        const user = await UserModel.findById(userId);

        if (response && user) {
            const safeReason =
                typeof reason === "string" ? reason.slice(0, 500) : "";

            if (followUpId) {
                const followUps = response.followUps;

                const followUpIndex = followUps.findIndex(
                    (f) => f.id === followUpId
                );

                if (followUpIndex === -1) {
                    res.status(404).json({
                        success: false,
                        type: "set-feedback",
                    });
                    return;
                }

                followUps[followUpIndex] = {
                    ...followUps[followUpIndex],
                    feedback: {
                        rating,
                        reason: safeReason,
                        time: new Date(),
                    },
                };

                response.followUps = followUps;
            } else {
                response.feedback = {
                    rating,
                    reason: safeReason,
                    time: new Date(),
                };
            }

            await response.save();

            user.canUseToolbox = true;
            await user.save();

            res.json({
                success: true,
            });
        } else {
            res.json({
                success: false,
                type:"set-feedback",
            });
        }
    } catch (err) {
        console.log(err);

        res.json({
            success: false,
            type:"set-feedback",
        });
    }
});

responseRouter.get("/can-use-toolbox", verifyUser, async (req, res, next) => {
    const userId = (req.user as IUser)._id;
    const user = await UserModel.findById(userId);

    if (user) {
        res.json({
            success: true,
            canUseToolbox: user.canUseToolbox,
        });
    } else {
        res.json({
            success: false,
            type:"can-use-toolbox",
        });
    }
});
