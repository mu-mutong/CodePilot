import express from "express";
import mongoose from "mongoose";

import { AlertModel } from "../models/alert";
import { ClassModel } from "../models/class";
import { ResponseModel } from "../models/response";
import { TopicDigestModel } from "../models/topic-digest";
import { IUser, UserModel } from "../models/user";
import {
    getFrequentTopics,
    updateFrequentTopics,
    type TopicAction,
} from "../services/frequent-topics";
import {
    isStaffRole,
    normalizeClassList,
    normalizeClassName,
} from "../utils/accounts";
import { buildTrendSeries, bucketOfType, extractReplyText, shiftDateKey } from "../utils/analytics";
import { resolveScopeClasses, scopeCacheKey } from "../utils/class-scope";
import { createModelClient, MODEL_NAME } from "../utils/codex";
import {
    decryptSecret,
    encryptSecret,
    maskApiKey,
    normalizeModelApiKey,
} from "../utils/crypto";
import { normalizeDateRange } from "../utils/frequent-topics";
import { resolveUserModelKey } from "../utils/model-key";
import { requireStaff, verifyUser } from "../utils/strategy";

export const adminRouter = express.Router();

// 教学端接口统一要求登录且为管理员或教师；教师的数据范围在具体接口里按班级收窄
adminRouter.use(verifyUser, requireStaff);

interface ClassScope {
    /** null = 全校（仅管理员且未指定班级） */
    classes: string[] | null;
    /** null = 不按学生过滤；数组 = 只统计这些学生 */
    userIds: string[] | null;
}

const resolveScope = async (
    user: IUser,
    requestedClass: unknown
): Promise<{ ok: true; scope: ClassScope } | { ok: false }> => {
    const decision = resolveScopeClasses(
        user.role,
        (user as any).classes,
        requestedClass
    );
    if (!decision.ok) return { ok: false };

    if (decision.classes === null) {
        return { ok: true, scope: { classes: null, userIds: null } };
    }
    if (decision.classes.length === 0) {
        return { ok: true, scope: { classes: [], userIds: [] } };
    }

    const users = await UserModel.find({
        className: { $in: decision.classes },
    })
        .select("_id")
        .lean()
        .exec();
    return {
        ok: true,
        scope: {
            classes: decision.classes,
            userIds: users.map((u: any) => String(u._id)),
        },
    };
};

const scopeUserFilter = (scope: ClassScope): any =>
    scope.userIds === null ? {} : { userId: { $in: scope.userIds } };

const classForbidden = (res: any) =>
    res.status(403).json({
        success: false,
        name: "Forbidden",
        message: "Class access required",
    });

const cleanQuestion = (value: unknown, maxLength: number = 240): string => {
    if (typeof value !== "string") return "";
    return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
};

/** 管理员/教师个人 API Key：解密失败返回 undefined，自动回退平台 Key */
const staffApiKey = (user: IUser): string | undefined => {
    const encrypted = (user as any)?.modelApiKey;
    if (!encrypted) return undefined;
    return decryptSecret(String(encrypted)) || undefined;
};

/** 班级目录：Class 集合 + 历史数据里学生填过的班级，去重排序 */
const listAllClassNames = async (): Promise<string[]> => {
    const [docs, legacy] = await Promise.all([
        ClassModel.find({}).select("name").lean().exec(),
        UserModel.distinct("className", { className: { $ne: "" } }),
    ]);
    return Array.from(
        new Set([
            ...docs.map((d: any) => String(d.name || "")),
            ...legacy.map((n: any) => String(n || "")),
        ])
    )
        .map((n) => n.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
};

/** 教师可操作的班级范围：管理员未指定班级时可操作全部；教师仅自己班级 */
const canManageClass = (
    user: IUser,
    className: string
): boolean => {
    if (user.role === "admin") return true;
    if (user.role === "teacher") {
        return normalizeClassList((user as any).classes).includes(className);
    }
    return false;
};

adminRouter.post("/update-user-role", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        const { userId, role } = req.body || {};

        if (
            typeof userId !== "string" ||
            !["admin", "user", "student", "teacher"].includes(role)
        ) {
            res.status(400).json({
                success: false,
                message: "invalid userId or role",
            });
            return;
        }

        const updatedUser = await UserModel.findByIdAndUpdate(userId, {
            role,
        }).exec();

        if (updatedUser) {
            res.json({
                user: {
                    id: updatedUser._id,
                    username: updatedUser.username,
                    firstName: updatedUser.firstName,
                    lastName: updatedUser.lastName,
                    role: updatedUser.role,
                },
            });
        } else {
            res.statusCode = 404;
            res.send({
                name: "UserNotFoundError",
                message: "User not found",
            });
        }
    } else {
        res.statusCode = 403;
        res.send({
            name: "Forbidden",
            message: "You are not authorized to perform this action",
        });
    }
});

adminRouter.get("/active-users", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        /* 响应已从用户文档拆到 responses 集合，按 userId 聚合统计 */
        const counts = await ResponseModel.aggregate([
            { $group: { _id: "$userId", count: { $sum: 1 } } },
            { $match: { count: { $gte: 20 }, _id: { $ne: null } } },
            { $sort: { count: -1 } },
        ]);

        const userIds = counts
            .map((c: any) => String(c._id))
            .filter((id: string) => mongoose.Types.ObjectId.isValid(id));

        const users = await UserModel.find({ _id: { $in: userIds } })
            .select("username firstName lastName")
            .lean()
            .exec();

        const byId = new Map<string, any>(
            users.map((u: any) => [String(u._id), u])
        );

        res.json({
            users: counts
                .map((c: any) => {
                    const u = byId.get(String(c._id));
                    if (!u) return null;
                    return {
                        id: u._id,
                        username: u.username,
                        firstName: u.firstName,
                        lastName: u.lastName,
                        responses: c.count,
                    };
                })
                .filter(Boolean),
        });
    } else {
        res.status(403).json({
            message: "unauthorized access to /admin/active-users",
            success: false,
        });
    }
});

adminRouter.get(
    "/recent-responses/:limit",
    async (req, res, next) => {
        const user = req.user as IUser;
        /* 限制在 1-200，避免一次拉全库或 NaN 导致查询异常 */
        const limit = Math.min(
            200,
            Math.max(1, parseInt(req.params.limit, 10) || 20)
        );

        if (user.role === "admin") {
            const responses = await ResponseModel.find({})
                .sort({ time: -1 })
                .limit(limit)
                .exec();

            res.json({
                responses: responses.map((r) => {
                    return {
                        id: r._id,
                        time: r.time,
                        type: r.type,
                        data: r.data,
                        followUps: r.followUps,
                        feedback: r.feedback,
                    };
                }),
                success: true,
            });
        } else {
            res.status(401).json({
                message: "unauthorized access to /admin/recent-responses",
                success: false,
            });
        }
    }
);

adminRouter.get("/response-count", async (req, res, next) => {
    const user = req.user as IUser;

    if (!isStaffRole(user.role)) {
        res.status(401).json({
            message: "unauthorized access to /admin/response-count",
            success: false,
        });
        return;
    }

    try {
        const resolved = await resolveScope(user, req.query.class);
        if (!resolved.ok) return classForbidden(res);

        const base = scopeUserFilter(resolved.scope);
        const [countJustRating, countWithReason, totalCount] =
            await Promise.all([
                ResponseModel.countDocuments({
                    ...base,
                    feedback: { $ne: {} },
                    "feedback.rating": { $ne: null },
                }),
                ResponseModel.countDocuments({
                    ...base,
                    feedback: { $ne: {} },
                    "feedback.rating": { $ne: null },
                    "feedback.reason": { $ne: "" },
                }),
                ResponseModel.countDocuments(base),
            ]);

        res.json({
            countJustRating,
            countWithReason,
            totalCount,
            success: true,
        });
    } catch (error: any) {
        console.error("response count failed:", error?.message || error);
        res.status(500).json({
            message: "response count failed",
            success: false,
        });
    }
});

adminRouter.get("/response-average", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        /* 响应已拆到 responses 集合，按 userId 统计人均回答数 */
        const perUser = await ResponseModel.aggregate([
            { $group: { _id: "$userId", count: { $sum: 1 } } },
        ]);

        const average =
            perUser.length > 0
                ? perUser.reduce((sum: number, row: any) => sum + row.count, 0) /
                  perUser.length
                : 0;

        res.json({
            average,
            success: true,
        });
    } else {
        res.status(401).json({
            message: "unauthorized access to /admin/response-average",
            success: false,
        });
    }
});

adminRouter.get(
    "/response-count-histogram",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            /* 每个用户一条：按 responses 集合里的 userId 统计回答数 */
            const histogram = await ResponseModel.aggregate([
                { $group: { _id: "$userId", count: { $sum: 1 } } },
                {
                    $group: {
                        _id: "$count",
                        count: { $sum: 1 },
                    },
                },
                { $sort: { _id: 1 } },
            ]);

            // hist2 to be bracketed by 0-9, 10-19, 20-29, 30-39, 40-49, 50-59, 60-69, 70-79, 80-89, 90-99, 100+
            const brackets2 = [
                { min: 0, max: 0, label: "Not Used" },
                { min: 1, max: 9, label: "1-9" },
                { min: 10, max: 19, label: "10-19" },
                { min: 20, max: 29, label: "20-29" },
                { min: 30, max: 39, label: "30-39" },
                { min: 40, max: 49, label: "40-49" },
                { min: 50, max: 59, label: "50-59" },
                { min: 60, max: 69, label: "60-69" },
                { min: 70, max: 79, label: "70-79" },
                { min: 80, max: 89, label: "80-89" },
                { min: 90, max: 99, label: "90-99" },
                { min: 100, max: 100000, label: "100+" },
            ];

            const hist2 = brackets2.map((b) => {
                const count = histogram
                    .filter((h) => {
                        return h._id >= b.min && h._id <= b.max;
                    })
                    .reduce((acc, curr) => {
                        return acc + curr.count;
                    }, 0);

                return {
                    label: b.label,
                    count,
                };
            });

            if (histogram) {
                res.json({
                    hist2,
                    histogram,
                    success: true,
                });
            }
        } else {
            res.status(401).json({
                message:
                    "unauthorized access to /admin/response-count-histogram",
                success: false,
            });
        }
    }
);

adminRouter.get(
    "/recent-positive-feedback",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            // recent responses with non-empty (not empty JSON) feedback that have a rating of 4 or 5 and reason is not empty
            const responses = await ResponseModel.find({
                feedback: { $ne: {} },
                "feedback.rating": { $gte: 4 },
                "feedback.reason": { $ne: "" },
            })
                .sort({ "feedback.time": -1 })
                .limit(10)
                .exec();

            res.json({
                responses: responses.map((r) => {
                    return {
                        id: r._id,
                        time: r.time,
                        type: r.type,
                        data: r.data,
                        followUps: r.followUps,
                        feedback: r.feedback,
                    };
                }),
            });
        } else {
            res.status(401).json({
                message:
                    "unauthorized access to /admin/recent-positive-feedback",
                success: false,
            });
        }
    }
);

adminRouter.get(
    "/recent-negative-feedback",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            // recent responses with non-empty (not empty JSON) feedback that have a rating of 4 or 5 and reason is not empty
            const responses = await ResponseModel.find({
                feedback: { $ne: {} },
                "feedback.rating": { $lte: 2 },
                "feedback.reason": { $ne: "" },
            })
                .sort({ "feedback.time": -1 })
                .limit(10)
                .exec();

            res.json({
                responses: responses.map((r) => {
                    return {
                        id: r._id,
                        time: r.time,
                        type: r.type,
                        data: r.data,
                        followUps: r.followUps,
                        feedback: r.feedback,
                    };
                }),
            });
        } else {
            res.status(401).json({
                message:
                    "unauthorized access to /admin/recent-negative-feedback",
                success: false,
            });
        }
    }
);

adminRouter.get("/type-count-histogram", async (req, res, next) => {
    const user = req.user as IUser;

    if (!isStaffRole(user.role)) {
        res.status(401).json({
            message: "unauthorized access to /admin/type-count-histogram",
            success: false,
        });
        return;
    }

    try {
        const resolved = await resolveScope(user, req.query.class);
        if (!resolved.ok) return classForbidden(res);

        const pipeline: any[] = [];
        if (resolved.scope.userIds !== null) {
            pipeline.push({ $match: { userId: { $in: resolved.scope.userIds } } });
        }
        pipeline.push(
            {
                $group: {
                    _id: "$type",
                    count: { $sum: 1 },
                },
            },
            {
                $sort: {
                    _id: 1,
                },
            }
        );

        const histogram = await ResponseModel.aggregate(pipeline);
        res.json({
            histogram,
            success: true,
        });
    } catch (error: any) {
        console.error("type histogram failed:", error?.message || error);
        res.status(500).json({
            message: "type histogram failed",
            success: false,
        });
    }
});

adminRouter.get("/last-week-histogram", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        const histogram = await ResponseModel.aggregate([
            {
                $match: {
                    time: {
                        $gte: new Date(
                            new Date().getTime() - 10 * 24 * 60 * 60 * 1000
                        ),
                    },
                },
            },
            {
                $group: {
                    _id: {
                        $dateToString: {
                            format: "%Y-%m-%d",
                            date: "$time",
                        },
                    },
                    count: { $sum: 1 },
                },
            },
            {
                $sort: {
                    _id: 1,
                },
            },
        ]);

        if (histogram) {
            res.json({
                histogram,
                success: true,
            });
        } else {
            res.status(500).json({
                message: "error getting histogram",
                success: false,
            });
        }
    } else {
        res.status(401).json({
            message: "unauthorized access to /admin/last-week-histogram",
            success: false,
        });
    }
});

adminRouter.get("/average-rating-type", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        // for each type, get the average rating in the last seven days
        const average = await ResponseModel.aggregate([
            {
                $match: {
                    time: {
                        $gte: new Date(
                            new Date().getTime() - 10 * 24 * 60 * 60 * 1000
                        ),
                    },
                },
            },
            {
                $group: {
                    _id: "$type",
                    average: { $avg: "$feedback.rating" },
                },
            },
            {
                $sort: {
                    _id: 1,
                },
            },
        ]);

        if (average) {
            res.json({
                average,
                success: true,
            });
        } else {
            res.status(500).json({
                message: "error getting average",
                success: false,
            });
        }
    } else {
        res.status(401).json({
            message: "unauthorized access to /admin/average-rating-type",
            success: false,
        });
    }
});

const responseIdsCache1 = {
    responses: new Array(),
    lastUpdated: new Date(0),
};

const responseIdsCache2 = {
    responses: new Array(),
    lastUpdated: new Date(0),
};

adminRouter.post(
    "/get-random-response-to-analyze",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            const { type, tag, timePeriod } = req.body;

            if (
                responseIdsCache1.lastUpdated.getTime() <
                new Date().getTime() - 1000 * 60 * 60 * 24
            ) {
                // should update cache
                responseIdsCache1.lastUpdated = new Date();

                ResponseModel.find({
                    canUseInResearch: true,
                })
                    .exec()
                    .then((responses) => {
                        for (const response of responses) {
                            responseIdsCache1.responses.push({
                                tags: response.tags,
                                id: response._id,
                                type: response.type,
                                time: response.time,
                                feedback: response.feedback,
                                followUpCount: response.followUps.length,
                                analyzed: response.analysis.analyzed,
                            });
                        }
                    });
            }

            if (
                responseIdsCache2.lastUpdated.getTime() <
                new Date().getTime() - 1000 * 60 * 60 * 24
            ) {
                // should update cache
                responseIdsCache2.lastUpdated = new Date();

                ResponseModel.find({
                    canUseInResearch: true,
                    "analysis.analyzed": true,
                })
                    .exec()
                    .then((responses) => {
                        for (const response of responses) {
                            responseIdsCache2.responses.push({
                                tags: response.tags,
                                id: response._id,
                                type: response.type,
                                time: response.time,
                                feedback: response.feedback,
                                followUpCount: response.followUps.length,
                                analyzed: response.analysis2.analyzed,
                            });
                        }
                    });
            }

            let cache = responseIdsCache1;

            if (user.username === "harryye") {
                // use analysis (1)
                cache = responseIdsCache1;
            } else if (user.username === "mcraig") {
                // use analysis2
                cache = responseIdsCache2;
            }

            let analyzedCount = cache.responses.filter(
                (r) => r.analyzed
            ).length;
            let totalCount = cache.responses.length;

            // can randomly select from cache
            const filteredResponses = cache.responses.filter((r) => {
                let shouldInclude = !r.analyzed;

                if (type && type !== "any") {
                    shouldInclude = shouldInclude && r.type === type;
                }

                if (tag && tag !== "any") {
                    shouldInclude = shouldInclude && r.tags.includes(tag);
                }

                if (timePeriod && timePeriod !== "any") {
                    // week1-lab1 -> start: Jan 6 2023 -> end: Jan 13 2023
                    // week2-lab2 -> start: Jan 13 2023 -> end: Jan 20 2023
                    // week3-lab3 -> start: Jan 20 2023 -> end: Jan 27 2023
                    // week4-lab4-a1 -> start: Jan 27 2023 -> end: Feb 3 2023
                    // week5-lab5 -> start: Feb 3 2023 -> end: Feb 10 2023
                    // week6-lab6-a2 -> start: Feb 10 2023 -> end: Feb 17 2023
                    // week7-lab7 -> start: Feb 17 2023 -> end: Mar 3 2023
                    // week8-lab8 -> start: Mar 3 2023 -> end: Mar 10 2023
                    // week9-lab9-a3 -> start: Mar 10 2023 -> end: Mar 17 2023
                    // week10-lab10 -> start: Mar 17 2023 -> end: Mar 24 2023
                    // week11-lab11 -> start: Mar 24 2023 -> end: Mar 31 2023
                    // week12-lab12-a4 -> start: Mar 31 2023 -> end: Apr 7 2023
                    // final -> start: Apr 7 2023 -> end: Apr 25 2023

                    const now = new Date();

                    const week1Lab1Start = new Date("Jan 6 2023");
                    const week1Lab1End = new Date("Jan 13 2023");

                    const week2Lab2Start = new Date("Jan 13 2023");
                    const week2Lab2End = new Date("Jan 20 2023");

                    const week3Lab3Start = new Date("Jan 20 2023");
                    const week3Lab3End = new Date("Jan 27 2023");

                    const week4Lab4A1Start = new Date("Jan 27 2023");
                    const week4Lab4A1End = new Date("Feb 3 2023");

                    const week5Lab5Start = new Date("Feb 3 2023");
                    const week5Lab5End = new Date("Feb 10 2023");

                    const week6Lab6A2Start = new Date("Feb 10 2023");
                    const week6Lab6A2End = new Date("Feb 17 2023");

                    const week7Lab7Start = new Date("Feb 17 2023");
                    const week7Lab7End = new Date("Mar 3 2023");

                    const week8Lab8Start = new Date("Mar 3 2023");
                    const week8Lab8End = new Date("Mar 10 2023");

                    const week9Lab9A3Start = new Date("Mar 10 2023");
                    const week9Lab9A3End = new Date("Mar 17 2023");

                    const week10Lab10Start = new Date("Mar 17 2023");
                    const week10Lab10End = new Date("Mar 24 2023");

                    const week11Lab11Start = new Date("Mar 24 2023");
                    const week11Lab11End = new Date("Mar 31 2023");

                    const week12Lab12A4Start = new Date("Mar 31 2023");
                    const week12Lab12A4End = new Date("Apr 7 2023");

                    const finalStart = new Date("Apr 7 2023");
                    const finalEnd = new Date("Apr 25 2023");

                    let start: Date;
                    let end: Date;

                    switch (timePeriod) {
                        case "week1-lab1":
                            start = week1Lab1Start;
                            end = week1Lab1End;
                            break;

                        case "week2-lab2":
                            start = week2Lab2Start;
                            end = week2Lab2End;
                            break;

                        case "week3-lab3":
                            start = week3Lab3Start;
                            end = week3Lab3End;
                            break;

                        case "week4-lab4-a1":
                            start = week4Lab4A1Start;
                            end = week4Lab4A1End;
                            break;

                        case "week5-lab5":
                            start = week5Lab5Start;
                            end = week5Lab5End;
                            break;

                        case "week6-lab6-a2":
                            start = week6Lab6A2Start;
                            end = week6Lab6A2End;
                            break;

                        case "week7-lab7":
                            start = week7Lab7Start;
                            end = week7Lab7End;
                            break;

                        case "week8-lab8":
                            start = week8Lab8Start;
                            end = week8Lab8End;
                            break;

                        case "week9-lab9-a3":
                            start = week9Lab9A3Start;
                            end = week9Lab9A3End;
                            break;

                        case "week10-lab10":
                            start = week10Lab10Start;
                            end = week10Lab10End;
                            break;

                        case "week11-lab11":
                            start = week11Lab11Start;
                            end = week11Lab11End;
                            break;

                        case "week12-lab12-a4":
                            start = week12Lab12A4Start;
                            end = week12Lab12A4End;
                            break;

                        case "final":
                            start = finalStart;
                            end = finalEnd;
                            break;

                        default:
                            start = week1Lab1Start;
                            end = finalEnd;
                            break;
                    }

                    shouldInclude =
                        shouldInclude && r.time >= start && r.time <= end;
                }

                return shouldInclude;
            });

            let success = false;

            if (filteredResponses.length > 0) {
                const randomResponse =
                    filteredResponses[
                        Math.floor(Math.random() * filteredResponses.length)
                    ];

                if (randomResponse) {
                    const response = await ResponseModel.findById(
                        randomResponse.id
                    ).exec();

                    success = true;

                    res.json({
                        analyzedCount,
                        totalCount,
                        response,
                        success,
                    });
                }
            }

            if (!success) {
                res.json({
                    success: false,
                });
            }
        } else {
            res.status(401).json({
                message:
                    "unauthorized access to /admin/get-random-response-to-analyze",
                success: false,
            });
        }
    }
);

adminRouter.post(
    "/set-response-analysis",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            const { responseId, likertScales, notes } = req.body;

            let cache = responseIdsCache1;
            let response;

            if (user.username === "harryye") {
                // use analysis (1)
                cache = responseIdsCache1;

                response = await ResponseModel.findByIdAndUpdate(responseId, {
                    analysis: {
                        likertScales,
                        time: new Date(),
                        notes,
                        admin: user.username,
                        analyzed: true,
                    },
                }).exec();
            } else if (user.username === "mcraig") {
                // use analysis2
                cache = responseIdsCache2;

                response = await ResponseModel.findByIdAndUpdate(responseId, {
                    analysis2: {
                        likertScales,
                        time: new Date(),
                        notes,
                        admin: user.username,
                        analyzed: true,
                    },
                }).exec();
            }

            // update response in cache as well:
            const responseInCache = cache.responses.find(
                (r) => r.id === responseId
            );

            if (responseInCache) {
                responseInCache.analyzed = true;
            }

            if (response) {
                res.json({
                    success: true,
                });
            } else {
                res.status(500).json({
                    message: "error updating response",
                    success: false,
                });
            }
        } else {
            res.status(401).json({
                message: "unauthorized access to /admin/set-response-analysis",
                success: false,
            });
        }
    }
);

adminRouter.get(
    "/get-latest-analyzed-responses/:skip",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            const { skip } = req.params;

            const countAnalyzed = await ResponseModel.countDocuments({
                "analysis.analyzed": true,
            });

            const responses = await ResponseModel.find({
                "analysis.analyzed": true,
                canUseInResearch: true,
            })
                .sort({ "analysis.time": -1 })
                .skip(parseInt(skip))
                .limit(10)
                .exec();

            if (responses) {
                res.json({
                    countAnalyzed,
                    responses: responses.map((r) => {
                        return {
                            id: r._id,
                            time: r.time,
                            type: r.type,
                            data: r.data,
                            followUps: r.followUps,
                            feedback: r.feedback,
                            analysis: r.analysis,
                        };
                    }),
                    success: true,
                });
            } else {
                res.status(500).json({
                    message: "error getting responses",
                    success: false,
                });
            }
        } else {
            res.status(401).json({
                message:
                    "unauthorized access to /admin/get-latest-analyzed-responses",
                success: false,
            });
        }
    }
);

adminRouter.get("/get-response/:id", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        const { id } = req.params;

        const response = await ResponseModel.findById(id).exec();

        if (response) {
            res.json({
                response,
                success: true,
            });
        } else {
            res.status(404).json({
                message: "response not found",
                success: false,
            });
        }
    } else {
        res.status(401).json({
            message: "unauthorized access to /admin/get-response",
            success: false,
        });
    }
});

adminRouter.get("/get-analyzed-count", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        const analyzed1 = await ResponseModel.countDocuments({
            "analysis.analyzed": true,
            canUseInResearch: true,
        }).exec();

        const analyzed2 = await ResponseModel.countDocuments({
            "analysis2.analyzed": true,
            canUseInResearch: true,
        }).exec();

        if (analyzed1 && analyzed2) {
            res.json({
                analyzed1,
                analyzed2,
                success: true,
            });
        }
    } else {
        res.status(401).json({
            message: "unauthorized access to /admin/get-analyzed-count",
            success: false,
        });
    }
});

adminRouter.get(
    "/get-analyzed-responses-raw-data",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            const responses = await ResponseModel.find({
                "analysis.analyzed": true,
                canUseInResearch: true,
            }).exec();

            if (responses) {
                res.json({
                    responses,
                    success: true,
                });
            }
        } else {
            res.status(401).json({
                message:
                    "unauthorized access to /admin/get-analyzed-responses-raw-data",
                success: false,
            });
        }
    }
);

adminRouter.get(
    "/get-all-responses-raw-data",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (user.role === "admin") {
            // get all responses
            const responses = await ResponseModel.find({}).exec();

            if (responses) {
                res.json({
                    responses,
                    success: true,
                });
            }
        } else {
            res.status(401).json({
                message:
                    "unauthorized access to /admin/get-all-responses-raw-data",
                success: false,
            });
        }
    }
);

adminRouter.get("/get-all-student-data", async (req, res, next) => {
    const user = req.user as IUser;

    if (user.role === "admin") {
        /* 只返回管理端需要的字段，避免把密码哈希、盐、刷新令牌带出去 */
        const users = await UserModel.find({})
            .select(
                "username firstName lastName role canUseToolbox participateInResearch createdAt"
            )
            .lean()
            .exec();

        res.json({
            users,
            success: true,
        });
    } else {
        res.status(401).json({
            message: "unauthorized access to /admin/get-all-student-data",
            success: false,
        });
    }
});

adminRouter.get(
    "/get-student-usage-data",
    async (req, res, next) => {
        const user = req.user as IUser;

        if (!isStaffRole(user.role)) {
            res.status(401).json({
                message: "unauthorized access to /admin/get-student-usage-data",
                success: false,
            });
            return;
        }

        try {
            const resolved = await resolveScope(user, req.query.class);
            if (!resolved.ok) return classForbidden(res);

            /* 管理员看全校（可选指定班级）；教师只看自己班级的学生 */
            const userQuery: any =
                resolved.scope.classes === null
                    ? {}
                    : { className: { $in: resolved.scope.classes } };

            const pipeline: any[] = [];
            if (resolved.scope.userIds !== null) {
                pipeline.push({
                    $match: { userId: { $in: resolved.scope.userIds } },
                });
            }
            pipeline.push({
                $group: {
                    _id: "$userId",
                    types: { $push: "$type" },
                    count: { $sum: 1 },
                },
            });

            const [users, grouped] = await Promise.all([
                UserModel.find(userQuery)
                    .select("username firstName lastName className")
                    .lean()
                    .exec(),
                ResponseModel.aggregate(pipeline),
            ]);

            const byUser = new Map<string, any>(
                grouped.map((g: any) => [String(g._id), g])
            );

            const responses = users.map((u: any) => {
                const g = byUser.get(String(u._id));
                const r: any = {};
                (g?.types || []).forEach((type: string) => {
                    r[type] = (r[type] || 0) + 1;
                });
                return {
                    firstName: u.firstName,
                    lastName: u.lastName,
                    username: u.username,
                    className: u.className || "",
                    responses: r,
                    count: g?.count || 0,
                };
            });

            // sort by number of responses
            responses.sort((a, b) => b.count - a.count);

            res.json({
                responses,
                success: true,
            });
        } catch (error: any) {
            console.error("student usage failed:", error?.message || error);
            res.status(500).json({
                message: "student usage failed",
                success: false,
            });
        }
    }
);

/* 看板「高频提问知识点」：按起止日期取区间内的学生提问，清洗去重后交给 DeepSeek 提炼知识点，
   不返回学生原提问。默认最近 7 天；结果按 区间+语言 缓存 10 分钟，refresh=1 强制重算。 */
adminRouter.get("/frequent-topics", async (req, res, next) => {
    const user = req.user as IUser;

    if (!isStaffRole(user.role)) {
        res.status(403).json({
            message: "unauthorized access to /admin/frequent-topics",
            success: false,
        });
        return;
    }

    const rangeResult = normalizeDateRange({
        from: req.query.from,
        to: req.query.to,
    });

    if (!rangeResult.ok) {
        res.status(400).json({
            success: false,
            message: rangeResult.error,
        });
        return;
    }

    const resolved = await resolveScope(user, req.query.class);
    if (!resolved.ok) return classForbidden(res);

    const lang = req.query.lang === "en" ? "en" : "zh";
    const refresh =
        req.query.refresh === "1" || req.query.refresh === "true";

    try {
        const payload = await getFrequentTopics({
            range: rangeResult.range,
            lang,
            refresh,
            userIds: resolved.scope.userIds,
            scopeKey: scopeCacheKey(resolved.scope.classes),
            classTag: resolved.scope.classes
                ? resolved.scope.classes[0] || ""
                : "",
            apiKey: staffApiKey(user),
        });
        res.json({
            success: true,
            class: resolved.scope.classes ? resolved.scope.classes[0] || "" : "",
            ...payload,
        });
    } catch (error: any) {
        console.error("frequent topics failed:", error?.message || error);
        res.status(502).json({
            success: false,
            message: "frequent topics generation failed",
        });
    }
});

/* 敏感提问提醒：学生提到心理困扰、校园关系、伦理等话题时，
   教师端在这里按时间倒序看到记录，并可以标记为已处理。 */
adminRouter.get("/alerts", async (req, res) => {
    const user = req.user as IUser;

    if (!isStaffRole(user.role)) {
        res.status(403).json({
            message: "unauthorized access to /admin/alerts",
            success: false,
        });
        return;
    }

    try {
        const resolved = await resolveScope(user, req.query.class);
        if (!resolved.ok) return classForbidden(res);

        const handled =
            req.query.handled === undefined
                ? undefined
                : req.query.handled === "true";
        const level =
            req.query.level === "high" || req.query.level === "medium"
                ? req.query.level
                : "";
        const limit = Math.min(
            parseInt(String(req.query.limit || "50"), 10) || 50,
            200
        );

        const scopeFilter = scopeUserFilter(resolved.scope);
        const filter: any = { ...scopeFilter };
        if (handled !== undefined) filter.handled = handled;
        if (level) filter.level = level;

        const [alerts, pending, high, medium, byCategoryRows] = await Promise.all([
            AlertModel.find(filter).sort({ time: -1 }).limit(limit).lean(),
            AlertModel.countDocuments({ ...scopeFilter, handled: false }),
            AlertModel.countDocuments({
                ...scopeFilter,
                handled: false,
                level: "high",
            }),
            AlertModel.countDocuments({
                ...scopeFilter,
                handled: false,
                level: "medium",
            }),
            AlertModel.aggregate([
                { $match: { ...scopeFilter, handled: false } },
                { $group: { _id: "$category", count: { $sum: 1 } } },
                { $sort: { count: -1 } },
                { $limit: 20 },
            ]),
        ]);

        res.json({
            success: true,
            alerts: alerts.map((a: any) => ({
                id: String(a._id),
                time: a.time,
                userId: a.userId,
                userName: a.userName,
                username: a.username,
                entry: a.entry,
                type: a.type,
                question: a.question,
                category: a.category,
                level: a.level,
                reason: a.reason,
                responseId: a.responseId,
                followUpId: a.followUpId,
                mainId: a.mainId,
                handled: a.handled,
                handledAt: a.handledAt,
                note: a.note,
            })),
            counts: {
                pending,
                high,
                medium,
                byCategory: (byCategoryRows || []).map((row: any) => ({
                    category: row._id || "待归类",
                    count: Number(row.count) || 0,
                })),
            },
        });
    } catch (error: any) {
        console.error("load alerts failed:", error?.message || error);
        res.status(500).json({ success: false, message: "load alerts failed" });
    }
});

adminRouter.post("/alerts/:id/handle", async (req, res) => {
    const user = req.user as IUser;

    if (!isStaffRole(user.role)) {
        res.status(403).json({
            message: "unauthorized access to /admin/alerts/:id/handle",
            success: false,
        });
        return;
    }

    try {
        const resolved = await resolveScope(user, undefined);
        if (!resolved.ok) return classForbidden(res);

        if (resolved.scope.userIds !== null) {
            const existing = await AlertModel.findById(req.params.id)
                .select("userId")
                .lean();
            if (!existing) {
                res.status(404).json({
                    success: false,
                    message: "alert not found",
                });
                return;
            }
            if (
                !resolved.scope.userIds.includes(String((existing as any).userId))
            ) {
                return classForbidden(res);
            }
        }

        const alert = await AlertModel.findByIdAndUpdate(
            req.params.id,
            {
                handled: req.body?.handled === false ? false : true,
                note:
                    typeof req.body?.note === "string"
                        ? req.body.note.slice(0, 500)
                        : "",
                handledBy: user.username,
                handledAt: new Date(),
            },
            { new: true }
        );

        if (!alert) {
            res.status(404).json({ success: false, message: "alert not found" });
            return;
        }

        res.json({
            success: true,
            alert: {
                id: String(alert._id),
                handled: alert.handled,
                handledAt: alert.handledAt,
                note: alert.note,
            },
        });
    } catch (error: any) {
        console.error("handle alert failed:", error?.message || error);
        res.status(500).json({ success: false, message: "handle alert failed" });
    }
});

/* 看板班级下拉：管理员拿到全部学生班级；教师只拿到自己被分配的班级 */
adminRouter.get("/classes", async (req, res) => {
    const user = req.user as IUser;

    if (!isStaffRole(user.role)) {
        res.status(403).json({
            success: false,
            message: "unauthorized access to /admin/classes",
        });
        return;
    }

    try {
        if (user.role === "teacher") {
            res.json({
                success: true,
                classes: normalizeClassList((user as any).classes),
                scope: "assigned",
            });
            return;
        }

        const rows = await UserModel.distinct("className", {
            className: { $ne: "" },
        });
        const classes = Array.from(
            new Set([...(await listAllClassNames()), ...normalizeClassList(rows)])
        ).sort((a, b) => a.localeCompare(b));
        res.json({ success: true, classes, scope: "all" });
    } catch (error: any) {
        console.error("load classes failed:", error?.message || error);
        res.status(500).json({ success: false, message: "load classes failed" });
    }
});

/* 管理员：教师账号列表（含已分配班级）与可选班级 */
adminRouter.get("/teachers", async (req, res) => {
    const user = req.user as IUser;

    if (user.role !== "admin") {
        res.status(403).json({
            success: false,
            message: "unauthorized access to /admin/teachers",
        });
        return;
    }

    try {
        const [teachers, classRows] = await Promise.all([
            UserModel.find({ role: "teacher" })
                .select("username firstName lastName classes")
                .sort({ username: 1 })
                .lean()
                .exec(),
            listAllClassNames(),
        ]);

        res.json({
            success: true,
            teachers: teachers.map((t: any) => ({
                id: String(t._id),
                username: t.username,
                firstName: t.firstName || "",
                lastName: t.lastName || "",
                classes: normalizeClassList(t.classes),
            })),
            classes: classRows,
        });
    } catch (error: any) {
        console.error("load teachers failed:", error?.message || error);
        res.status(500).json({ success: false, message: "load teachers failed" });
    }
});

/* 管理员给教师账号分配班级（整表覆盖，去重、限量） */
adminRouter.post("/update-user-classes", async (req, res) => {
    const user = req.user as IUser;

    if (user.role !== "admin") {
        res.status(403).json({
            success: false,
            message: "unauthorized access to /admin/update-user-classes",
        });
        return;
    }

    const { userId, classes } = req.body || {};
    if (typeof userId !== "string" || !Array.isArray(classes)) {
        res.status(400).json({
            success: false,
            message: "invalid userId or classes",
        });
        return;
    }

    try {
        const target = await UserModel.findById(userId).exec();
        if (!target) {
            res.status(404).json({
                success: false,
                name: "UserNotFoundError",
                message: "User not found",
            });
            return;
        }
        if (target.role !== "teacher") {
            res.status(400).json({
                success: false,
                message: "only teacher accounts can be assigned classes",
            });
            return;
        }

        const clean = normalizeClassList(classes);
        target.classes = clean;
        await target.save();

        /* 分配班级时同步补建班级实体，保证班级目录完整 */
        await Promise.all(
            clean.map((name) =>
                ClassModel.updateOne(
                    { name },
                    {
                        $setOnInsert: {
                            name,
                            createdBy: user.username || "admin",
                        },
                    },
                    { upsert: true }
                ).exec()
            )
        );

        res.json({
            success: true,
            user: {
                id: String(target._id),
                username: target.username,
                firstName: target.firstName,
                lastName: target.lastName,
                role: target.role,
                classes: clean,
            },
        });
    } catch (error: any) {
        console.error("update classes failed:", error?.message || error);
        res.status(500).json({ success: false, message: "update classes failed" });
    }
});

/* 看板「高分 / 低分回答」：区间 + 班级范围内按学生评分挑出高分（4–5 星）与低分（1–2 星）
   回答；卡片只取前 3 条，full=1 返回全部（最多各 300 条）用于导出。 */
adminRouter.get("/feedback-highlights", async (req, res) => {
    const user = req.user as IUser;

    if (!isStaffRole(user.role)) {
        res.status(403).json({
            success: false,
            message: "unauthorized access to /admin/feedback-highlights",
        });
        return;
    }

    const rangeResult = normalizeDateRange({
        from: req.query.from,
        to: req.query.to,
    });
    if (!rangeResult.ok) {
        res.status(400).json({ success: false, message: rangeResult.error });
        return;
    }

    const resolved = await resolveScope(user, req.query.class);
    if (!resolved.ok) return classForbidden(res);

    const full = req.query.full === "1" || req.query.full === "true";
    const limit = full ? 300 : 3;

    try {
        const baseFilter: any = {
            time: {
                $gte: rangeResult.range.fromDate,
                $lte: rangeResult.range.toDate,
            },
            ...scopeUserFilter(resolved.scope),
        };

        const [highDocs, lowDocs, highTotal, lowTotal, ratedTotal] =
            await Promise.all([
                ResponseModel.find({
                    ...baseFilter,
                    "feedback.rating": { $gte: 4 },
                })
                    .sort({ "feedback.rating": -1, "feedback.time": -1 })
                    .limit(limit)
                    .lean()
                    .exec(),
                ResponseModel.find({
                    ...baseFilter,
                    "feedback.rating": { $gte: 1, $lte: 2 },
                })
                    .sort({ "feedback.rating": 1, "feedback.time": -1 })
                    .limit(limit)
                    .lean()
                    .exec(),
                ResponseModel.countDocuments({
                    ...baseFilter,
                    "feedback.rating": { $gte: 4 },
                }),
                ResponseModel.countDocuments({
                    ...baseFilter,
                    "feedback.rating": { $gte: 1, $lte: 2 },
                }),
                ResponseModel.countDocuments({
                    ...baseFilter,
                    "feedback.rating": { $gte: 1 },
                }),
            ]);

        const docs = [...highDocs, ...lowDocs];
        const ids = Array.from(
            new Set(
                docs
                    .map((d: any) => String(d.userId || ""))
                    .filter((id) => mongoose.Types.ObjectId.isValid(id))
            )
        );
        const users = await UserModel.find({ _id: { $in: ids } })
            .select("username firstName lastName className")
            .lean()
            .exec();
        const byId = new Map<string, any>(
            users.map((u: any) => [String(u._id), u])
        );

        const shape = (doc: any, replyLimit: number = 8000) => {
            const u = byId.get(String(doc.userId || ""));
            return {
                id: String(doc._id),
                time: doc.time,
                type: doc.type,
                rating: Number(doc.feedback?.rating) || 0,
                reason:
                    typeof doc.feedback?.reason === "string"
                        ? doc.feedback.reason.slice(0, 300)
                        : "",
                question: cleanQuestion(doc.data?.question),
                /* 学生评价的是回复，不是问题：导出时把回复正文一起带上 */
                answer: extractReplyText(doc.data, replyLimit),
                note:
                    typeof doc.feedback?.note === "string"
                        ? doc.feedback.note.slice(0, 500)
                        : "",
                username: u?.username || "",
                firstName: u?.firstName || "",
                lastName: u?.lastName || "",
                className: u?.className || "",
            };
        };

        res.json({
            success: true,
            range: { from: rangeResult.range.from, to: rangeResult.range.to },
            class: resolved.scope.classes ? resolved.scope.classes[0] || "" : "",
            high: highDocs.map(shape),
            low: lowDocs.map(shape),
            counts: {
                high: highTotal,
                low: lowTotal,
                rated: ratedTotal,
            },
        });
    } catch (error: any) {
        console.error("feedback highlights failed:", error?.message || error);
        res.status(500).json({
            success: false,
            message: "feedback highlights failed",
        });
    }
});

/* 教师 / 管理员对高分、低分回答的批注（存放在 feedback.note，导出与周报一起带出） */
adminRouter.post("/feedback-note", async (req, res) => {
    const user = req.user as IUser;
    if (!isStaffRole(user.role)) {
        res.status(403).json({ success: false, message: "unauthorized" });
        return;
    }
    const id = String(req.body?.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
        res.status(400).json({ success: false, message: "invalid response id" });
        return;
    }
    const note =
        typeof req.body?.note === "string"
            ? req.body.note.replace(/\s+/g, " ").trim().slice(0, 500)
            : "";
    try {
        const doc = await ResponseModel.findById(id)
            .select("userId feedback")
            .lean()
            .exec();
        if (!doc) {
            res.status(404).json({ success: false, message: "response not found" });
            return;
        }
        const resolved = await resolveScope(user, req.body?.class);
        if (!resolved.ok) return classForbidden(res);
        if (resolved.scope.classes !== null) {
            const owner = await UserModel.findById((doc as any).userId)
                .select("className")
                .lean()
                .exec();
            const className = String((owner as any)?.className || "");
            if (!resolved.scope.classes.includes(className)) {
                return classForbidden(res);
            }
        }
        const feedback = { ...(((doc as any).feedback || {}) as any), note };
        await ResponseModel.updateOne(
            { _id: id },
            { $set: { feedback } }
        ).exec();
        res.json({ success: true, id, note });
    } catch (error: any) {
        console.error("save feedback note failed:", error?.message || error);
        res.status(500).json({ success: false, message: "save note failed" });
    }
});

/* ==========================================================================
 *  管理员 / 教师个人大模型 API Key 设置
 * ========================================================================== */

const modelKeyPayload = (user: IUser) => {
    const encrypted = (user as any).modelApiKey;
    const plain = encrypted ? decryptSecret(String(encrypted)) : null;
    return {
        success: true,
        hasKey: !!encrypted,
        preview: plain ? maskApiKey(plain) : "",
        updatedAt: (user as any).modelApiKeyUpdatedAt || null,
        model: MODEL_NAME,
    };
};

adminRouter.get("/model-key", async (req, res) => {
    const user = req.user as IUser;
    const fresh = await UserModel.findById(user._id).exec();
    if (!fresh) {
        res.status(404).json({ success: false, message: "user not found" });
        return;
    }
    res.json(modelKeyPayload(fresh));
});

adminRouter.post("/model-key", async (req, res) => {
    const user = req.user as IUser;
    const apiKey = normalizeModelApiKey(req.body?.apiKey);
    if (!apiKey) {
        res.status(400).json({
            success: false,
            name: "KeyError",
            message: "请输入有效的 API Key（8-200 位且不含空白字符）",
        });
        return;
    }
    try {
        const updated = await UserModel.findByIdAndUpdate(
            user._id,
            {
                $set: {
                    modelApiKey: encryptSecret(apiKey),
                    modelApiKeyUpdatedAt: new Date(),
                },
            },
            { new: true }
        ).exec();
        if (!updated) {
            res.status(404).json({ success: false, message: "user not found" });
            return;
        }
        res.json(modelKeyPayload(updated));
    } catch (error: any) {
        console.error("save model key failed:", error?.message || error);
        res.status(500).json({ success: false, message: "save model key failed" });
    }
});

adminRouter.delete("/model-key", async (req, res) => {
    const user = req.user as IUser;
    const updated = await UserModel.findByIdAndUpdate(
        user._id,
        { $set: { modelApiKey: "", modelApiKeyUpdatedAt: null } },
        { new: true }
    ).exec();
    if (!updated) {
        res.status(404).json({ success: false, message: "user not found" });
        return;
    }
    res.json(modelKeyPayload(updated));
});

/* 校验 Key 是否可用：优先用请求里刚填的 Key，其次用已保存的个人 Key */
adminRouter.post("/model-key/test", async (req, res) => {
    const user = req.user as IUser;
    const provided = normalizeModelApiKey(req.body?.apiKey);
    const apiKey = provided || staffApiKey(user);
    if (!apiKey) {
        res.status(400).json({
            success: false,
            message: "请先填写或保存 API Key",
        });
        return;
    }
    const startedAt = Date.now();
    try {
        const client = createModelClient(apiKey, 15000);
        const completion = await client.chat.completions.create({
            model: MODEL_NAME,
            messages: [{ role: "user", content: "ping" }],
            max_tokens: 8,
            temperature: 0,
        });
        res.json({
            success: true,
            model: (completion as any)?.model || MODEL_NAME,
            latencyMs: Date.now() - startedAt,
        });
    } catch (error: any) {
        console.error(
            "model key test failed:",
            error?.status || "",
            error?.code || "",
            error?.message || error
        );
        res.status(502).json({
            success: false,
            message: "模型连接失败，请检查 API Key 是否有效或网络是否可达",
        });
    }
});

/* ==========================================================================
 *  班级实体管理（管理员）：新建 / 改名（级联学生与教师）/ 删除（有引用时拒绝）
 * ========================================================================== */

adminRouter.post("/classes", async (req, res) => {
    const user = req.user as IUser;
    if (user.role !== "admin") {
        res.status(403).json({ success: false, message: "admin access required" });
        return;
    }
    const name = normalizeClassName(req.body?.name);
    if (!name) {
        res.status(400).json({
            success: false,
            name: "InvalidClassName",
            message: "请填写有效的班级名称",
        });
        return;
    }
    try {
        const [doc, usedByStudent] = await Promise.all([
            ClassModel.findOne({ name }).lean().exec(),
            UserModel.exists({ className: name }),
        ]);
        if (doc || usedByStudent) {
            res.status(409).json({
                success: false,
                name: "ClassExists",
                message: "该班级已存在",
            });
            return;
        }
        await ClassModel.create({ name, createdBy: user.username || "admin" });
        res.json({ success: true, class: { name }, classes: await listAllClassNames() });
    } catch (error: any) {
        console.error("create class failed:", error?.message || error);
        res.status(500).json({ success: false, message: "create class failed" });
    }
});

adminRouter.post("/classes/rename", async (req, res) => {
    const user = req.user as IUser;
    if (user.role !== "admin") {
        res.status(403).json({ success: false, message: "admin access required" });
        return;
    }
    const from = normalizeClassName(req.body?.from);
    const to = normalizeClassName(req.body?.to);
    if (!from || !to) {
        res.status(400).json({
            success: false,
            name: "InvalidClassName",
            message: "请填写有效的班级名称",
        });
        return;
    }
    if (from === to) {
        res.json({ success: true, classes: await listAllClassNames() });
        return;
    }
    try {
        const exists =
            (await ClassModel.exists({ name: from })) ||
            (await UserModel.exists({ className: from })) ||
            (await UserModel.exists({ classes: from }));
        if (!exists) {
            res.status(404).json({
                success: false,
                name: "ClassNotFound",
                message: "班级不存在",
            });
            return;
        }
        const targetExists =
            (await ClassModel.exists({ name: to })) ||
            (await UserModel.exists({ className: to }));
        if (targetExists) {
            res.status(409).json({
                success: false,
                name: "ClassExists",
                message: "目标班级名称已存在",
            });
            return;
        }

        const updatedDoc = await ClassModel.updateOne(
            { name: from },
            { $set: { name: to } }
        ).exec();
        if (!updatedDoc.matchedCount) {
            await ClassModel.create({ name: to, createdBy: user.username || "admin" });
        }
        await UserModel.updateMany(
            { className: from },
            { $set: { className: to } }
        ).exec();

        const teachers = await UserModel.find({ role: "teacher", classes: from })
            .select("classes")
            .exec();
        for (const t of teachers) {
            const next = normalizeClassList(
                ((t as any).classes || []).map((c: string) => (c === from ? to : c))
            );
            (t as any).classes = next;
            await t.save();
        }

        res.json({ success: true, classes: await listAllClassNames() });
    } catch (error: any) {
        console.error("rename class failed:", error?.message || error);
        res.status(500).json({ success: false, message: "rename class failed" });
    }
});

adminRouter.post("/classes/delete", async (req, res) => {
    const user = req.user as IUser;
    if (user.role !== "admin") {
        res.status(403).json({ success: false, message: "admin access required" });
        return;
    }
    const name = normalizeClassName(req.body?.name);
    if (!name) {
        res.status(400).json({ success: false, message: "invalid class name" });
        return;
    }
    try {
        const [students, teachers] = await Promise.all([
            UserModel.countDocuments({ className: name }),
            UserModel.countDocuments({ classes: name }),
        ]);
        if (students > 0 || teachers > 0) {
            res.status(400).json({
                success: false,
                name: "ClassInUse",
                message: "该班级仍有学生或教师，无法删除",
            });
            return;
        }
        await ClassModel.deleteOne({ name }).exec();
        res.json({ success: true, classes: await listAllClassNames() });
    } catch (error: any) {
        console.error("delete class failed:", error?.message || error);
        res.status(500).json({ success: false, message: "delete class failed" });
    }
});

/* ==========================================================================
 *  高频提问知识点编辑（编辑 / 置顶 / 删除 / 合并 / 手动添加）
 * ========================================================================== */

adminRouter.post("/frequent-topics/edit", async (req, res) => {
    const user = req.user as IUser;
    if (!isStaffRole(user.role)) {
        res.status(403).json({ success: false, message: "unauthorized" });
        return;
    }
    const rangeResult = normalizeDateRange({
        from: req.body?.from,
        to: req.body?.to,
    });
    if (!rangeResult.ok) {
        res.status(400).json({ success: false, message: rangeResult.error });
        return;
    }
    const resolved = await resolveScope(user, req.body?.class);
    if (!resolved.ok) return classForbidden(res);

    const lang = req.body?.lang === "en" ? "en" : "zh";
    const rawAction = req.body?.action;
    if (!rawAction || typeof rawAction !== "object") {
        res.status(400).json({ success: false, message: "invalid action" });
        return;
    }
    let action: TopicAction;
    switch (rawAction.action) {
        case "update":
            if (typeof rawAction.id !== "string") {
                res.status(400).json({ success: false, message: "invalid action" });
                return;
            }
            action = {
                action: "update",
                id: rawAction.id,
                name: rawAction.name,
                summary: rawAction.summary,
                count: rawAction.count,
            };
            break;
        case "pin":
            if (typeof rawAction.id !== "string") {
                res.status(400).json({ success: false, message: "invalid action" });
                return;
            }
            action = { action: "pin", id: rawAction.id, pinned: !!rawAction.pinned };
            break;
        case "delete":
            if (typeof rawAction.id !== "string") {
                res.status(400).json({ success: false, message: "invalid action" });
                return;
            }
            action = { action: "delete", id: rawAction.id };
            break;
        case "merge":
            if (!Array.isArray(rawAction.ids)) {
                res.status(400).json({ success: false, message: "invalid action" });
                return;
            }
            action = {
                action: "merge",
                ids: rawAction.ids,
                name: rawAction.name,
                summary: rawAction.summary,
            };
            break;
        case "add":
            if (typeof rawAction.name !== "string") {
                res.status(400).json({ success: false, message: "invalid action" });
                return;
            }
            action = {
                action: "add",
                name: rawAction.name,
                summary: rawAction.summary,
                count: rawAction.count,
                pinned: rawAction.pinned,
            };
            break;
        default:
            res.status(400).json({ success: false, message: "invalid action" });
            return;
    }

    try {
        const payload = await updateFrequentTopics({
            range: rangeResult.range,
            lang,
            scopeKey: scopeCacheKey(resolved.scope.classes),
            classTag: resolved.scope.classes ? resolved.scope.classes[0] || "" : "",
            editedBy: user.username || "",
            action,
        });
        if (!payload) {
            res.status(409).json({
                success: false,
                name: "NoDigest",
                message: "请先加载该时间段的知识点再编辑",
            });
            return;
        }
        res.json({
            success: true,
            class: resolved.scope.classes ? resolved.scope.classes[0] || "" : "",
            ...payload,
        });
    } catch (error: any) {
        console.error("edit frequent topics failed:", error?.message || error);
        res.status(500).json({ success: false, message: "edit topics failed" });
    }
});

/* ==========================================================================
 *  看板趋势、学生明细、周报
 * ========================================================================== */

adminRouter.get("/trends", async (req, res) => {
    const user = req.user as IUser;
    if (!isStaffRole(user.role)) {
        res.status(403).json({ success: false, message: "unauthorized" });
        return;
    }
    const rangeResult = normalizeDateRange({
        from: req.query.from,
        to: req.query.to,
    });
    if (!rangeResult.ok) {
        res.status(400).json({ success: false, message: rangeResult.error });
        return;
    }
    const resolved = await resolveScope(user, req.query.class);
    if (!resolved.ok) return classForbidden(res);

    try {
        const docs = await ResponseModel.find({
            time: {
                $gte: rangeResult.range.fromDate,
                $lte: rangeResult.range.toDate,
            },
            ...scopeUserFilter(resolved.scope),
        })
            .select("time userId")
            .lean()
            .exec();

        const days = buildTrendSeries(docs as any[], rangeResult.range.from, rangeResult.range.to);
        const activeStudents = new Set(
            (docs as any[]).map((d) => d.userId).filter(Boolean)
        ).size;

        /* 上一等长周期，用于看板显示「较上期」变化 */
        const prevTo = shiftDateKey(rangeResult.range.from, -1);
        const prevFrom = shiftDateKey(prevTo, -(days.length - 1));
        const prevRange = normalizeDateRange({ from: prevFrom, to: prevTo });
        let previous = { responses: 0, students: 0 };
        if (prevRange.ok) {
            const prevFilter = {
                time: {
                    $gte: prevRange.range.fromDate,
                    $lte: prevRange.range.toDate,
                },
                ...scopeUserFilter(resolved.scope),
            };
            const [prevCount, prevUsers] = await Promise.all([
                ResponseModel.countDocuments(prevFilter),
                ResponseModel.distinct("userId", prevFilter),
            ]);
            previous = {
                responses: prevCount,
                students: prevUsers.filter(Boolean).length,
            };
        }

        res.json({
            success: true,
            range: { from: rangeResult.range.from, to: rangeResult.range.to },
            class: resolved.scope.classes ? resolved.scope.classes[0] || "" : "",
            days,
            totals: { responses: docs.length, students: activeStudents },
            previous,
        });
    } catch (error: any) {
        console.error("trends failed:", error?.message || error);
        res.status(500).json({ success: false, message: "trends failed" });
    }
});

adminRouter.get("/students", async (req, res) => {
    const user = req.user as IUser;
    if (!isStaffRole(user.role)) {
        res.status(403).json({ success: false, message: "unauthorized" });
        return;
    }
    const rangeResult = normalizeDateRange({
        from: req.query.from,
        to: req.query.to,
    });
    if (!rangeResult.ok) {
        res.status(400).json({ success: false, message: rangeResult.error });
        return;
    }
    const resolved = await resolveScope(user, req.query.class);
    if (!resolved.ok) return classForbidden(res);

    try {
        const userQuery: any = { role: { $in: ["student", "user"] } };
        if (resolved.scope.classes !== null) {
            userQuery.className = { $in: resolved.scope.classes };
        }
        const users = await UserModel.find(userQuery)
            .select("username firstName lastName className")
            .lean()
            .exec();
        const ids = users.map((u: any) => String(u._id));

        const [docs, alertRows] = await Promise.all([
            ids.length
                ? ResponseModel.find({
                      userId: { $in: ids },
                      time: {
                          $gte: rangeResult.range.fromDate,
                          $lte: rangeResult.range.toDate,
                      },
                  })
                      .select("userId time feedback.rating")
                      .lean()
                      .exec()
                : Promise.resolve([]),
            ids.length
                ? AlertModel.aggregate([
                      { $match: { userId: { $in: ids }, handled: false } },
                      { $group: { _id: "$userId", count: { $sum: 1 } } },
                  ])
                : Promise.resolve([]),
        ]);

        const alertByUser = new Map<string, number>(
            (alertRows as any[]).map((r) => [String(r._id), Number(r.count) || 0])
        );
        const stats = new Map<
            string,
            { total: number; last?: Date; rated: number; low: number }
        >();
        (docs as any[]).forEach((d) => {
            const key = String(d.userId || "");
            const cur = stats.get(key) || { total: 0, rated: 0, low: 0 };
            cur.total += 1;
            const t = new Date(d.time);
            if (!cur.last || t > cur.last) cur.last = t;
            const rating = Number(d.feedback?.rating);
            if (rating >= 1) cur.rated += 1;
            if (rating >= 1 && rating <= 2) cur.low += 1;
            stats.set(key, cur);
        });

        const students = users
            .map((u: any) => {
                const st = stats.get(String(u._id));
                return {
                    id: String(u._id),
                    username: u.username || "",
                    firstName: u.firstName || "",
                    lastName: u.lastName || "",
                    className: u.className || "",
                    total: st?.total || 0,
                    lastActiveAt: st?.last || null,
                    ratedCount: st?.rated || 0,
                    lowCount: st?.low || 0,
                    alertsPending: alertByUser.get(String(u._id)) || 0,
                };
            })
            .sort(
                (a, b) =>
                    b.total - a.total || a.username.localeCompare(b.username)
            );

        res.json({
            success: true,
            range: { from: rangeResult.range.from, to: rangeResult.range.to },
            class: resolved.scope.classes ? resolved.scope.classes[0] || "" : "",
            students,
        });
    } catch (error: any) {
        console.error("students list failed:", error?.message || error);
        res.status(500).json({ success: false, message: "students list failed" });
    }
});

adminRouter.get("/students/:id/summary", async (req, res) => {
    const user = req.user as IUser;
    if (!isStaffRole(user.role)) {
        res.status(403).json({ success: false, message: "unauthorized" });
        return;
    }
    const targetId = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(targetId)) {
        res.status(400).json({ success: false, message: "invalid student id" });
        return;
    }
    const rangeResult = normalizeDateRange({
        from: req.query.from,
        to: req.query.to,
    });
    if (!rangeResult.ok) {
        res.status(400).json({ success: false, message: rangeResult.error });
        return;
    }
    const resolved = await resolveScope(user, req.query.class);
    if (!resolved.ok) return classForbidden(res);

    try {
        const target = await UserModel.findById(targetId)
            .select("username firstName lastName className role")
            .lean()
            .exec();
        if (!target || !["student", "user"].includes(String((target as any).role))) {
            res.status(404).json({ success: false, message: "student not found" });
            return;
        }
        if (
            resolved.scope.classes !== null &&
            !resolved.scope.classes.includes(String((target as any).className || ""))
        ) {
            return classForbidden(res);
        }

        const match: any = {
            userId: targetId,
            time: {
                $gte: rangeResult.range.fromDate,
                $lte: rangeResult.range.toDate,
            },
        };

        const [recent, facet, pendingAlerts] = await Promise.all([
            ResponseModel.find(match)
                .sort({ time: -1 })
                .limit(20)
                .select("time type data.question data.response feedback.rating")
                .lean()
                .exec(),
            ResponseModel.aggregate([
                { $match: match },
                {
                    $facet: {
                        totals: [
                            {
                                $group: {
                                    _id: null,
                                    total: { $sum: 1 },
                                    rated: {
                                        $sum: {
                                            $cond: [{ $gte: ["$feedback.rating", 1] }, 1, 0],
                                        },
                                    },
                                    low: {
                                        $sum: {
                                            $cond: [
                                                {
                                                    $and: [
                                                        { $gte: ["$feedback.rating", 1] },
                                                        { $lte: ["$feedback.rating", 2] },
                                                    ],
                                                },
                                                1,
                                                0,
                                            ],
                                        },
                                    },
                                    avgRating: { $avg: "$feedback.rating" },
                                },
                            },
                        ],
                        byType: [
                            { $group: { _id: "$type", count: { $sum: 1 } } },
                            { $sort: { count: -1 } },
                        ],
                    },
                },
            ]),
            AlertModel.countDocuments({ userId: targetId, handled: false }),
        ]);

        const f: any = (facet as any[])[0] || {};
        const t: any = (f.totals || [])[0] || {};
        res.json({
            success: true,
            range: { from: rangeResult.range.from, to: rangeResult.range.to },
            student: {
                id: targetId,
                username: (target as any).username || "",
                firstName: (target as any).firstName || "",
                lastName: (target as any).lastName || "",
                className: (target as any).className || "",
            },
            stats: {
                total: Number(t.total) || 0,
                ratedCount: Number(t.rated) || 0,
                lowCount: Number(t.low) || 0,
                avgRating: t.avgRating
                    ? Math.round(Number(t.avgRating) * 100) / 100
                    : 0,
                pendingAlerts: pendingAlerts || 0,
                byType: ((f.byType || []) as any[]).map((row) => ({
                    type: row._id,
                    count: Number(row.count) || 0,
                })),
            },
            recent: (recent as any[]).map((d) => ({
                id: String(d._id),
                time: d.time,
                type: d.type,
                question: cleanQuestion(d.data?.question),
                rating: Number(d.feedback?.rating) || 0,
                answered: !!(
                    d.data?.response && Object.keys(d.data.response).length > 0
                ),
            })),
        });
    } catch (error: any) {
        console.error("student summary failed:", error?.message || error);
        res.status(500).json({ success: false, message: "student summary failed" });
    }
});

adminRouter.get("/report", async (req, res) => {
    const user = req.user as IUser;
    if (!isStaffRole(user.role)) {
        res.status(403).json({ success: false, message: "unauthorized" });
        return;
    }
    const rangeResult = normalizeDateRange({
        from: req.query.from,
        to: req.query.to,
    });
    if (!rangeResult.ok) {
        res.status(400).json({ success: false, message: rangeResult.error });
        return;
    }
    const resolved = await resolveScope(user, req.query.class);
    if (!resolved.ok) return classForbidden(res);
    const lang = req.query.lang === "en" ? "en" : "zh";
    const classTag = resolved.scope.classes ? resolved.scope.classes[0] || "" : "";

    try {
        const [docs, alerts, digest] = await Promise.all([
            ResponseModel.find({
                time: {
                    $gte: rangeResult.range.fromDate,
                    $lte: rangeResult.range.toDate,
                },
                ...scopeUserFilter(resolved.scope),
            })
                .select("time userId type data.question data.response feedback.rating feedback.reason")
                .lean()
                .exec(),
            AlertModel.find({
                ...scopeUserFilter(resolved.scope),
                handled: false,
            })
                .sort({ time: -1 })
                .select("time userId username userName category level question reason")
                .limit(20)
                .lean()
                .exec(),
            TopicDigestModel.findOne({
                key: `${rangeResult.range.from}|${rangeResult.range.to}|${lang}|${scopeCacheKey(
                    resolved.scope.classes
                )}`,
            })
                .lean()
                .exec(),
        ]);

        const records: any[] = docs as any[];
        const rated = records.filter(
            (r) => Number(r.feedback?.rating) >= 1
        );
        const lowDocs = records
            .filter((r) => {
                const v = Number(r.feedback?.rating);
                return v >= 1 && v <= 2;
            })
            .sort(
                (a, b) => Number(a.feedback?.rating) - Number(b.feedback?.rating)
            );
        const highDocs = records
            .filter((r) => Number(r.feedback?.rating) >= 4)
            .sort(
                (a, b) =>
                    Number(b.feedback?.rating) - Number(a.feedback?.rating) ||
                    new Date(b.time).getTime() - new Date(a.time).getTime()
            );
        const avgRating = rated.length
            ? rated.reduce((s, r) => s + Number(r.feedback.rating), 0) /
              rated.length
            : 0;

        const buckets = { ask: 0, read: 0, diag: 0, other: 0 };
        const countsByUser = new Map<string, number>();
        records.forEach((r) => {
            buckets[bucketOfType(r.type)] += 1;
            const key = String(r.userId || "");
            if (key) countsByUser.set(key, (countsByUser.get(key) || 0) + 1);
        });

        const topIds = Array.from(countsByUser.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([id]) => id)
            .filter((id) => mongoose.Types.ObjectId.isValid(id));
        const topUsers = await UserModel.find({ _id: { $in: topIds } })
            .select("username firstName lastName className")
            .lean()
            .exec();
        const userById = new Map<string, any>(
            (topUsers as any[]).map((u) => [String(u._id), u])
        );
        const highlightUserIds = Array.from(
            new Set([...lowDocs, ...highDocs].slice(0, 10).map((d) => String(d.userId || "")))
        ).filter((id) => mongoose.Types.ObjectId.isValid(id));
        const highlightUsers = await UserModel.find({ _id: { $in: highlightUserIds } })
            .select("username firstName lastName className")
            .lean()
            .exec();
        const hlById = new Map<string, any>(
            (highlightUsers as any[]).map((u) => [String(u._id), u])
        );

        const shapeHighlight = (d: any) => {
            const u = hlById.get(String(d.userId || ""));
            return {
                rating: Number(d.feedback?.rating) || 0,
                type: d.type,
                question: cleanQuestion(d.data?.question),
                reason:
                    typeof d.feedback?.reason === "string"
                        ? d.feedback.reason.slice(0, 300)
                        : "",
                note:
                    typeof d.feedback?.note === "string"
                        ? d.feedback.note.slice(0, 500)
                        : "",
                username: u?.username || "",
                className: u?.className || "",
                time: d.time,
            };
        };

        res.json({
            success: true,
            report: {
                range: { from: rangeResult.range.from, to: rangeResult.range.to },
                class: classTag,
                lang,
                generatedAt: new Date().toISOString(),
                summary: {
                    total: records.length,
                    activeStudents: new Set(
                        records.map((r) => r.userId).filter(Boolean)
                    ).size,
                    rated: rated.length,
                    avgRating: Math.round(avgRating * 100) / 100,
                    low: lowDocs.length,
                    high: highDocs.length,
                    pendingAlerts: alerts.length,
                    highAlerts: (alerts as any[]).filter((a) => a.level === "high")
                        .length,
                },
                buckets,
                days: buildTrendSeries(
                    records,
                    rangeResult.range.from,
                    rangeResult.range.to
                ),
                topStudents: Array.from(countsByUser.entries())
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5)
                    .map(([id, count]) => {
                        const u = userById.get(id);
                        return {
                            username: u?.username || "",
                            name: `${u?.firstName || ""} ${u?.lastName || ""}`.trim(),
                            className: u?.className || "",
                            count,
                        };
                    }),
                highlights: {
                    high: highDocs.slice(0, 3).map(shapeHighlight),
                    low: lowDocs.slice(0, 3).map(shapeHighlight),
                },
                alerts: (alerts as any[]).slice(0, 10).map((a) => ({
                    time: a.time,
                    username: a.username || a.userName || "",
                    category: a.category || "",
                    level: a.level || "",
                    question: a.question || "",
                    reason: a.reason || "",
                })),
                topics: digest
                    ? {
                          generatedAt: digest.generatedAt,
                          totalQuestions: digest.totalQuestions,
                          uniqueQuestions: digest.uniqueQuestions,
                          topics: (digest.topics || []).map((t: any) => ({
                              name: t.name,
                              summary: t.summary || "",
                              count: Number(t.count) || 0,
                              pinned: !!t.pinned,
                          })),
                      }
                    : null,
            },
        });
    } catch (error: any) {
        console.error("report failed:", error?.message || error);
        res.status(500).json({ success: false, message: "report failed" });
    }
});
