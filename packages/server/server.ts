import "./utils/strategy";

import bodyParser from "body-parser";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import crypto from "crypto";
import express from "express";
import Session from "express-session";
import mongoose from "mongoose";
import passport from "passport";

import { adminRouter } from "./routes/admin-router";
import { codexRouter } from "./routes/codex-router";
import { loginRouter } from "./routes/login-router";
import { responseRouter } from "./routes/response-router";
import { initializeSocket, io } from "./sockets/socket-handler";
import env from "./utils/env";
import { observeHttp, renderMetrics } from "./utils/metrics";
import { limitByIp } from "./utils/rate-limit";

/* 单次大模型请求失败不应该拖垮整个服务（课堂上多人同时用，
   一个异常就把进程带走会让所有人都用不了） */
process.on("unhandledRejection", (reason: any) => {
    console.error(
        JSON.stringify({
            evt: "unhandledRejection",
            message: reason?.message || String(reason),
        })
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
    .then(() => {
        const app = express();

        app.use(cors(corsOptions));

        /* 请求 ID + 结构化访问日志：出错时方便按 id 串起来查 */
        app.use((req: any, res: any, next: any) => {
            const incoming = req.headers["x-request-id"];
            const id =
                typeof incoming === "string" &&
                incoming.trim() &&
                incoming.length <= 100
                    ? incoming.trim()
                    : crypto.randomUUID();
            req.requestId = id;
            res.setHeader("x-request-id", id);

            /* 在进入路由前记下路径：res finish 时 req.url 可能已被子路由改写 */
            const logPath = req.path;
            const startedAt = process.hrtime.bigint();
            res.on("finish", () => {
                if (!logPath.startsWith("/api/") && logPath !== "/healthz") {
                    return;
                }
                const ms =
                    Number(process.hrtime.bigint() - startedAt) / 1_000_000;
                observeHttp(req.method, res.statusCode, ms);
                console.log(
                    JSON.stringify({
                        evt: "http",
                        id,
                        method: req.method,
                        path: logPath,
                        status: res.statusCode,
                        ms: Math.round(ms * 10) / 10,
                        userId: req.user?._id ? String(req.user._id) : undefined,
                    })
                );
            });
            next();
        });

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

        /* 健康检查：服务与数据库都正常才返回 200，供部署脚本/监控探活 */
        app.get("/healthz", async (req: any, res: any) => {
            try {
                if (mongoose.connection.readyState !== 1) {
                    throw new Error("database not connected");
                }

                let timer: NodeJS.Timeout | null = null;
                await Promise.race([
                    mongoose.connection.db.admin().ping(),
                    new Promise((_, reject) => {
                        timer = setTimeout(
                            () => reject(new Error("database ping timeout")),
                            1500
                        );
                        if (typeof timer.unref === "function") timer.unref();
                    }),
                ]);
                if (timer) clearTimeout(timer);

                res.json({
                    status: "ok",
                    uptime: Math.round(process.uptime()),
                    db: "up",
                    requestId: req.requestId,
                });
            } catch (err: any) {
                res.status(503).json({
                    status: "unavailable",
                    db: "down",
                    message: err?.message || "health check failed",
                    requestId: req.requestId,
                });
            }
        });

        /* Prometheus 指标：配置 METRICS_TOKEN 后需带 Bearer 令牌访问 */
        app.get("/metrics", (req: any, res: any) => {
            if (env.METRICS_TOKEN) {
                const header = String(req.headers.authorization || "");
                if (header !== `Bearer ${env.METRICS_TOKEN}`) {
                    res.status(401).json({ success: false, message: "unauthorized" });
                    return;
                }
            }
            res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
            res.send(renderMetrics());
        });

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
                    requestId: req.requestId,
                });
                return;
            }
            if (err instanceof SyntaxError && "body" in err) {
                res.status(400).json({
                    success: false,
                    message: "请求格式错误",
                    requestId: req.requestId,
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

        /* 未匹配的 /api 路径返回 JSON 404 */
        app.use("/api", (req: any, res: any) => {
            res.status(404).json({
                success: false,
                message: "Not Found",
                requestId: req.requestId,
            });
        });

        /* 兜底错误处理：记录日志，不把堆栈返回给客户端 */
        app.use((err: any, req: any, res: any, next: any) => {
            if (res.headersSent) return next(err);
            console.error(
                JSON.stringify({
                    evt: "http_error",
                    id: req.requestId,
                    method: req.method,
                    path: req.originalUrl?.split("?")[0] || req.path,
                    message: err?.message || String(err),
                })
            );
            res.status(500).json({
                success: false,
                message: "服务器内部错误",
                requestId: req.requestId,
            });
        });

        const port = env.PORT_PREFIX + env.NODE_APP_INSTANCE;
        const server = app.listen(port, () => {
            console.log(
                JSON.stringify({
                    evt: "startup",
                    port,
                    node: process.version,
                })
            );
            console.log(`Express server listening at http://localhost:${port}`);
        });

        initializeSocket(server);

        /* 优雅停机：不再接新连接，关闭 socket.io 与数据库后再退出 */
        let shuttingDown = false;
        const shutdown = async (signal: string) => {
            if (shuttingDown) return;
            shuttingDown = true;
            console.log(JSON.stringify({ evt: "shutdown", signal }));

            const forceTimer = setTimeout(() => {
                console.error(JSON.stringify({ evt: "shutdown_forced" }));
                process.exit(1);
            }, 10_000);
            if (typeof forceTimer.unref === "function") forceTimer.unref();

            try {
                await new Promise<void>((resolve) => {
                    server.close(() => resolve());
                    try {
                        io?.close();
                    } catch (err) {
                        /* ignore */
                    }
                    /* 关闭空闲 keep-alive 连接，避免等满 10 秒 */
                    const closeTimer = setTimeout(() => {
                        const s: any = server as any;
                        if (typeof s.closeAllConnections === "function") {
                            s.closeAllConnections();
                        }
                    }, 500);
                    if (typeof closeTimer.unref === "function") {
                        closeTimer.unref();
                    }
                });
                await mongoose.disconnect();
            } catch (err: any) {
                console.error(
                    JSON.stringify({
                        evt: "shutdown_error",
                        message: err?.message || String(err),
                    })
                );
            } finally {
                clearTimeout(forceTimer);
                process.exit(0);
            }
        };

        process.on("SIGINT", () => void shutdown("SIGINT"));
        process.on("SIGTERM", () => void shutdown("SIGTERM"));
        process.on("uncaughtException", (err: any) => {
            console.error(
                JSON.stringify({
                    evt: "uncaughtException",
                    message: err?.message || String(err),
                })
            );
            void shutdown("uncaughtException");
        });
    })
    .catch((err) => {
        console.error("[Terminating] Error connecting to MongoDB: ", err);
        process.exit(1);
    });
