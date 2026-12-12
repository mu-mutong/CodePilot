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
        app.use(
            bodyParser.json({
                limit: "50mb",
            })
        );
        app.use(
            bodyParser.urlencoded({
                limit: "10mb",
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
