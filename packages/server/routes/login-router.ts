import express from "express";
import jwt from "jsonwebtoken";
import passport from "passport";

import { ClassModel } from "../models/class";
import { getUserData, UserModel } from "../models/user";
import {
    canUsePortal,
    normalizeClassName,
    normalizeSignupRole,
} from "../utils/accounts";
import env from "../utils/env";
import {
    bumpAny,
    limitByIp,
    peekAny,
    resetKeyAny,
} from "../utils/rate-limit";
import {
    COOKIE_OPTIONS,
    getRefreshToken,
    getToken,
    verifyUser,
} from "../utils/strategy";

export const loginRouter = express.Router();

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;
const MAX_REFRESH_TOKENS_PER_USER = 5;

/* 登录失败限制：同一用户名 15 分钟内最多 8 次失败；
   同一 IP 15 分钟内最多 200 次登录请求（课堂同一出口 NAT 也够用） */
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAIL_MAX = 8;
const loginIpLimiter = limitByIp({
    keyPrefix: "login-ip",
    windowMs: 15 * 60 * 1000,
    max: 200,
});
const signupIpLimiter = limitByIp({
    keyPrefix: "signup-ip",
    windowMs: 60 * 60 * 1000,
    max: 30,
    message: "注册过于频繁，请稍后再试",
});
const refreshIpLimiter = limitByIp({
    keyPrefix: "refresh-ip",
    windowMs: 15 * 60 * 1000,
    max: 300,
});

const failKey = (ip: string, username: string) =>
    `login-fail:${ip}:${username.toLowerCase()}`;

const trimRefreshTokens = (user: any) => {
    if (
        Array.isArray(user.refreshToken) &&
        user.refreshToken.length > MAX_REFRESH_TOKENS_PER_USER
    ) {
        user.refreshToken = user.refreshToken.slice(-MAX_REFRESH_TOKENS_PER_USER);
    }
};

/* 注册页班级下拉：公开只返回班级名称（不含学生信息），供学生选班注册 */
loginRouter.get("/classes", async (req, res) => {
    try {
        const [docs, legacy] = await Promise.all([
            ClassModel.find({}).select("name").lean().exec(),
            UserModel.distinct("className", { className: { $ne: "" } }),
        ]);
        const names = Array.from(
            new Set([
                ...docs.map((d: any) => String(d.name || "")),
                ...legacy.map((n: any) => String(n || "")),
            ])
        )
            .map((n) => n.replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b))
            .slice(0, 200);
        res.json({ success: true, classes: names });
    } catch (error: any) {
        console.error("load public classes failed:", error?.message || error);
        res.status(500).json({ success: false, classes: [] });
    }
});

loginRouter.post("/signup", signupIpLimiter, async (req, res) => {
    const { username, password, firstName, lastName } = req.body || {};

    const cleanUsername =
        typeof username === "string" ? username.trim() : "";
    const cleanFirst =
        typeof firstName === "string" ? firstName.trim().slice(0, 50) : "";
    const cleanLast =
        typeof lastName === "string" ? lastName.trim().slice(0, 50) : "";

    /* 注册时区分学生 / 教师；管理员账号不开放注册，只能由既有管理员调整角色 */
    const role = normalizeSignupRole(req.body?.role);
    if (!role) {
        res.status(400).json({
            success: false,
            name: "RoleError",
            message: "不支持的角色",
        });
        return;
    }
    const className = role === "student"
        ? normalizeClassName(req.body?.className)
        : "";
    if (role === "student" && !className) {
        res.status(400).json({
            success: false,
            name: "ClassError",
            message: "请填写班级",
        });
        return;
    }
    /* 学生选了一个尚未入库的班级（例如新开课首次注册）时自动建档，保证班级实体存在 */
    if (role === "student" && className) {
        try {
            await ClassModel.updateOne(
                { name: className },
                { $setOnInsert: { name: className, createdBy: "signup" } },
                { upsert: true }
            ).exec();
        } catch (err) {
            /* 并发注册同名班级时的唯一键冲突忽略即可 */
        }
    }

    if (!USERNAME_RE.test(cleanUsername)) {
        res.status(400).json({
            success: false,
            name: "UsernameError",
            message: "用户名需为 3-32 位字母、数字、下划线、点或短横线",
        });
        return;
    }
    if (
        typeof password !== "string" ||
        password.length < 8 ||
        password.length > 128
    ) {
        res.status(400).json({
            success: false,
            name: "PasswordError",
            message: "密码长度需在 8-128 位之间",
        });
        return;
    }
    if (!cleanFirst) {
        res.status(400).json({
            success: false,
            name: "FirstNameError",
            message: "The first name is required",
        });
        return;
    }

    UserModel.register(
        new UserModel({
            username: cleanUsername,
            role,
            className,
            classes: [],
        }),
        password,
        (err: any, user: any) => {
            if (err || !user) {
                /* 用户名重复或注册失败：不区分具体原因，避免枚举账号 */
                res.status(409).json({
                    success: false,
                    name: "SignupError",
                    message: "该用户名不可用，请更换后重试",
                });
                return;
            }

            user.firstName = cleanFirst;
            user.lastName = cleanLast;

            const token = getToken({ _id: user._id });
            const refreshToken = getRefreshToken({ _id: user._id });
            user.refreshToken.push({ refreshToken });
            trimRefreshTokens(user);

            user.save((err: any) => {
                if (err) {
                    res.status(500).json({
                        success: false,
                        message: "注册失败，请稍后再试",
                    });
                    return;
                }
                res.cookie("refreshToken", refreshToken, COOKIE_OPTIONS);
                res.send({
                    success: true,
                    token,
                    user: getUserData(user),
                });
            });
        }
    );
});

loginRouter.post("/login", loginIpLimiter, async (req: any, res: any, next) => {
    const { username, password } = req.body || {};
    /* 登录入口：student / teacher（未传时不限制，兼容旧客户端） */
    const portal = req.body?.role;

    if (
        typeof username !== "string" ||
        typeof password !== "string" ||
        !username.trim() ||
        !password
    ) {
        res.status(400).json({
            success: false,
            message: "请输入用户名和密码",
        });
        return;
    }

    const cleanUsername = username.trim().slice(0, 64);
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const key = failKey(ip, cleanUsername);

    const gate = await peekAny(key, LOGIN_FAIL_MAX);
    if (!gate.allowed) {
        res.setHeader("Retry-After", String(gate.retryAfter));
        res.status(429).json({
            success: false,
            message: "尝试次数过多，请稍后再试",
            retryAfter: gate.retryAfter,
        });
        return;
    }

    passport.authenticate("local", async (err: any, user: any) => {
        if (err) return next(err);

        if (!user) {
            await bumpAny(key, LOGIN_FAIL_WINDOW_MS);
            res.status(401).json({
                success: false,
                message: "用户名或密码错误",
            });
            return;
        }

        /* 密码正确后再检查入口与角色是否匹配，避免把角色信息暴露给猜密码的人 */
        if (!canUsePortal(user.role, portal)) {
            await resetKeyAny(key);
            res.status(403).json({
                success: false,
                name: "RoleMismatch",
                message:
                    portal === "teacher"
                        ? "该账号不是教师账号，请切换到学生登录"
                        : "该账号不是学生账号，请切换到教师登录",
            });
            return;
        }

        await resetKeyAny(key);

        const token = getToken({ _id: user._id });
        const refreshToken = getRefreshToken({ _id: user._id });

        user.refreshToken.push({ refreshToken });
        trimRefreshTokens(user);
        user.save((err: any) => {
            if (err) {
                res.status(500).json({
                    success: false,
                    message: "登录失败，请稍后再试",
                });
                return;
            }
            res.cookie("refreshToken", refreshToken, COOKIE_OPTIONS);
            res.send({
                success: true,
                token,
                user: getUserData(user),
            });
        });
    })(req, res, next);
});

loginRouter.post(
    "/refreshToken",
    refreshIpLimiter,
    (req: any, res: any, next) => {
        const { signedCookies = {} } = req;
        const { refreshToken } = signedCookies;

        if (!refreshToken) {
            res.status(401).json({
                success: false,
                message: "refreshToken not found",
            });
            return;
        }

        let payload: jwt.JwtPayload;
        try {
            payload = jwt.verify(
                refreshToken,
                env.REFRESH_TOKEN_SECRET
            ) as jwt.JwtPayload;
        } catch (err) {
            res.clearCookie("refreshToken", COOKIE_OPTIONS);
            res.status(401).json({
                success: false,
                message: "refreshToken invalid",
            });
            return;
        }

        const userId = payload?._id;
        if (!userId) {
            res.status(401).json({
                success: false,
                message: "refreshToken invalid",
            });
            return;
        }

        UserModel.findById(userId).then(
            (user: any) => {
                if (!user) {
                    res.status(401).json({
                        success: false,
                        message: "user not found",
                    });
                    return;
                }

                /* 刷新令牌轮换：用过的旧令牌立刻失效 */
                const tokenIndex = user.refreshToken.findIndex(
                    (item: any) => item.refreshToken === refreshToken
                );
                if (tokenIndex === -1) {
                    res.status(401).json({
                        success: false,
                        message: "tokenIndex === -1",
                    });
                    return;
                }

                const token = getToken({ _id: userId });
                const newRefreshToken = getRefreshToken({ _id: userId });
                user.refreshToken[tokenIndex] = {
                    refreshToken: newRefreshToken,
                };
                trimRefreshTokens(user);

                user.save((err: any) => {
                    if (err) {
                        res.status(500).json({
                            success: false,
                            message: "refresh failed",
                        });
                        return;
                    }
                    res.cookie("refreshToken", newRefreshToken, COOKIE_OPTIONS);
                    res.send({
                        success: true,
                        token,
                        user: getUserData(user),
                    });
                });
            },
            (err) => next(err)
        );
    }
);

loginRouter.get("/logout", verifyUser, (req: any, res: any, next) => {
    const { signedCookies = {} } = req;
    const { refreshToken } = signedCookies;
    const userId = req.user?._id;

    UserModel.findById(userId).then(
        (user: any) => {
            if (!user) {
                res.clearCookie("refreshToken", COOKIE_OPTIONS);
                res.json({ success: true });
                return;
            }
            const tokenIndex = user.refreshToken.findIndex(
                (item: any) => item.refreshToken === refreshToken
            );

            if (tokenIndex !== -1) {
                user.refreshToken.splice(tokenIndex, 1);
            }

            user.save((err: any) => {
                if (err) {
                    res.status(500).json({ success: false });
                    return;
                }
                res.clearCookie("refreshToken", COOKIE_OPTIONS);
                res.json({ success: true });
            });
        },
        (err) => next(err)
    );
});

loginRouter.get("/me", verifyUser, (req: any, res) => {
    res.send({ user: getUserData(req.user) });
});
