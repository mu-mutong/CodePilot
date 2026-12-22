import express from "express";
import mongoose from "mongoose";

import { AlertModel } from "../models/alert";
import { ResponseModel } from "../models/response";
import { IUser, UserModel } from "../models/user";
import { getFrequentTopics } from "../services/frequent-topics";
import {
    isStaffRole,
    normalizeClassList,
    normalizeClassName,
} from "../utils/accounts";
import { resolveScopeClasses, scopeCacheKey } from "../utils/class-scope";
import { normalizeDateRange } from "../utils/frequent-topics";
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
        const limit = Math.min(
            parseInt(String(req.query.limit || "50"), 10) || 50,
            200
        );

        const scopeFilter = scopeUserFilter(resolved.scope);
        const filter: any = { ...scopeFilter };
        if (handled !== undefined) filter.handled = handled;

        const [alerts, pending, high] = await Promise.all([
            AlertModel.find(filter).sort({ time: -1 }).limit(limit).lean(),
            AlertModel.countDocuments({ ...scopeFilter, handled: false }),
            AlertModel.countDocuments({
                ...scopeFilter,
                handled: false,
                level: "high",
            }),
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
            counts: { pending, high },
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
        const classes = normalizeClassList(rows).sort((a, b) =>
            a.localeCompare(b)
        );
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
            UserModel.distinct("className", { className: { $ne: "" } }),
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
            classes: normalizeClassList(classRows).sort((a, b) =>
                a.localeCompare(b)
            ),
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

        const shape = (doc: any) => {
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
