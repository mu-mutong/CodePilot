import crypto from "crypto";

import { CookieOptions } from "express";
import jwt from "jsonwebtoken";
import passport from "passport";
import { ExtractJwt, Strategy as JwtStrategy } from "passport-jwt";
import { Strategy as LocalStrategy } from "passport-local";

import { UserModel } from "../models/user";
import env from "./env";

// Local strategy with passport mongoose plugin User.authenticate() function
passport.use(new LocalStrategy(UserModel.authenticate()));

// Required for our support for sessions in passport.
passport.serializeUser((user: any, done: any) => {
    done(null, user._id);
});

passport.deserializeUser((id, done) => {
    UserModel.findById(id, (err: any, user: any) => {
        done(err, user);
    });
});

export const getToken = (user: any) => {
    return jwt.sign(user, env.JWT_SECRET, {
        expiresIn: parseInt(env.SESSION_EXPIRY),
    });
};

export const jwtPassport = passport.use(
    new JwtStrategy(
        {
            secretOrKey: env.JWT_SECRET,
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
        },
        (jwtPayload, done) => {
            // Search the user with jwt.payload ID field
            UserModel.findById(jwtPayload._id, (err: any, user: any) => {
                if (err) {
                    return done(err, false);
                } else if (user) {
                    // User exist
                    return done(null, user);
                } else {
                    // User doesn't exist
                    return done(null, false);
                }
            });
        }
    )
);

// Verify an incoming user with jwt strategy we just configured above
export const verifyUser = passport.authenticate("jwt", { session: false });

/** 管理端接口统一闸门：必须已登录且角色为 admin */
export const requireAdmin = (req: any, res: any, next: any) => {
    const user = req.user as { role?: string } | undefined;
    if (!user || user.role !== "admin") {
        res.status(403).json({
            success: false,
            name: "Forbidden",
            message: "Admin access required",
        });
        return;
    }
    next();
};

/** 教学端接口闸门：必须已登录且角色为 admin 或 teacher（具体数据范围在路由内再按班级收窄） */
export const requireStaff = (req: any, res: any, next: any) => {
    const user = req.user as { role?: string } | undefined;
    if (!user || (user.role !== "admin" && user.role !== "teacher")) {
        res.status(403).json({
            success: false,
            name: "Forbidden",
            message: "Teacher or admin access required",
        });
        return;
    }
    next();
};

export const getRefreshToken = (user: any) => {
    /* 加 jti：同一秒内多次登录/注册也能拿到互不相同的刷新令牌，
       否则轮换时会把"另一个相同的令牌"留在数组里，旧令牌还能继续用 */
    return jwt.sign({ ...user, jti: crypto.randomUUID() }, env.REFRESH_TOKEN_SECRET, {
        expiresIn: parseInt(env.REFRESH_TOKEN_EXPIRY),
    });
};

export const COOKIE_OPTIONS: CookieOptions = {
    httpOnly: true,
    // Since localhost is not having https protocol,
    // secure cookies do not work correctly (in postman)
    secure: !env.dev,
    signed: true,
    maxAge: parseInt(env.REFRESH_TOKEN_EXPIRY),
};
