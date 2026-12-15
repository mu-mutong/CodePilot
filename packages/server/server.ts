import "./utils/strategy";

import bodyParser from "body-parser";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import Session from "express-session";
import mongoose from "mongoose";
import passport from "passport";

import { adminRouter } from "./routes/admin-router";
import { codexRouter } from "./routes/codex-router";
import { loginRouter } from "./routes/login-router";
import { responseRouter } from "./routes/response-router";
import { initializeSocket } from "./sockets/socket-handler";
import env from "./utils/env";
import { limitByIp } from "./utils/rate-limit";

/* 单次大模型请求失败不应该拖垮整个服务（课堂上多人同时用，
   一个异常就把进程带走会让所有人都用不了） */
process.on("unhandledRejection", (reason: any) => {
    console.error(
        "[unhandledRejection]",
        reason?.message || reason
    );
});

const corsOptions = {
    origin: (origin: any, callback: any) => {
        const whitelist = env.WHITELISTED_DOMAINS.split(",").map((d) =>
            d.trim()
        );

        if (!origin || whitelist.indexOf(origin) !== -1) {
            callback(null, true);
        } else {
            callback(new Error("Not allowed by CORS"));
        }
    },
    credentials: true,
};

mongoose
    .connect(env.MONGODB_URI)
    .then((db) => {
        const app = express();

        app.use(cors(corsOptions));
        app.use(
            Session({
                secret: env.COOKIE_SECRET,
                resave: false,
                saveUninitialized: false,
            })
        );

        app.use(compression());
        app.use(cookieParser(env.COOKIE_SECRET));
        app.use(passport.initialize());
        app.use(passport.session());
        /* 代码/提问远小于这个体积，收紧上限降低被大包打垮的风险 */
        app.use(
            bodyParser.json({
                limit: "512kb",
            })
        );
        app.use(
            bodyParser.urlencoded({
                extended: false,
                limit: "64kb",
            })
        );

        /* 请求体过大或 JSON 损坏时返回明确状态码，而不是让默认错误页炸掉 */
        app.use((err: any, req: any, res: any, next: any) => {
            if (err?.type === "entity.too.large") {
                res.status(413).json({
                    success: false,
                    message: "请求内容过大",
                });
                return;
            }
            if (err instanceof SyntaxError && "body" in err) {
                res.status(400).json({
                    success: false,
                    message: "请求格式错误",
                });
                return;
            }
            next(err);
        });

        /* 接口级兜底限流：单 IP 每分钟 600 次，正常使用远达不到 */
        app.use(
            "/api/",
            limitByIp({
                keyPrefix: "api-ip",
                windowMs: 60 * 1000,
                max: 600,
            })
        );

        app.use("/api/auth/", loginRouter);
        app.use("/api/codex/", codexRouter);
        app.use("/api/responses/", responseRouter);
        app.use("/api/admin/", adminRouter);

        const server = app.listen(
            env.PORT_PREFIX + env.NODE_APP_INSTANCE,
            () => {
                console.log(
                    `Express server listening at http://localhost:${
                        env.PORT_PREFIX + env.NODE_APP_INSTANCE
                    }`
                );
            }
        );

        initializeSocket(server);
    })
    .catch((err) => {
        console.error("[Terminating] Error connecting to MongoDB: ", err);
    });
