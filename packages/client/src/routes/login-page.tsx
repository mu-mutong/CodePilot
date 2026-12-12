import React, { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";

import { authLogin, authSignup } from "../api/api";
import { connectSocket } from "../api/socket";
import { AuthContext, SocketContext } from "../context";

/* 登录页：结构与视觉对齐论文原型 demo/index.html，逻辑接真实后端 */
export const LoginPage = () => {
    const { setContext } = useContext(AuthContext);
    const { setSocket } = useContext(SocketContext);
    const navigate = useNavigate();

    const [mode, setMode] = useState<"login" | "register">("login");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [firstName, setFirstName] = useState("");
    const [lastName, setLastName] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;

        if (!username.trim() || !password) {
            setError("请填写用户名和密码");
            return;
        }
        if (mode === "register" && !firstName.trim()) {
            setError("请填写姓名");
            return;
        }

        setSubmitting(true);
        setError("");

        const request =
            mode === "login"
                ? authLogin(username.trim(), password)
                : authSignup(username.trim(), password, firstName.trim(), lastName.trim());

        request
            .then(async (response) => {
                if (!response.ok) {
                    setError(
                        mode === "login"
                            ? "用户名或密码不正确"
                            : "注册失败，用户名可能已被占用"
                    );
                    setSubmitting(false);
                    return;
                }

                const data = await response.json();
                setContext({ token: data.token, user: data.user });
                // 登录后立刻建连，避免进入首页的头几秒提问发不出去
                setSocket(connectSocket(data.token));
                navigate("/");
            })
            .catch(() => {
                setError("网络异常，请稍后重试");
                setSubmitting(false);
            });
    };

    return (
        <div className="login-page">
            <div className="login-container glass-panel animate-fade-in">
                <div className="login-left">
                    <div style={{ marginBottom: 36 }}>
                        <h2 style={{ fontSize: 28, marginBottom: 8 }}>
                            {mode === "login" ? "欢迎回来 👋" : "创建账户"}
                        </h2>
                        <p style={{ color: "var(--text-secondary)" }}>
                            {mode === "login"
                                ? "用课程账号登录，开始本周的编程练习"
                                : "填写下面的信息，完成课程账号注册"}
                        </p>
                    </div>

                    <form onSubmit={submit}>
                        {mode === "register" && (
                            <div className="input-group">
                                <label className="input-label">姓名</label>
                                <input
                                    type="text"
                                    className="input-field"
                                    placeholder="请输入姓名"
                                    value={firstName}
                                    onChange={(e) => setFirstName(e.target.value)}
                                />
                            </div>
                        )}

                        {mode === "register" && (
                            <div className="input-group">
                                <label className="input-label">班级 / 备注（可选）</label>
                                <input
                                    type="text"
                                    className="input-field"
                                    placeholder="例如：2023 级 1 班"
                                    value={lastName}
                                    onChange={(e) => setLastName(e.target.value)}
                                />
                            </div>
                        )}

                        <div className="input-group">
                            <label className="input-label">
                                {mode === "login" ? "学号 / 用户名" : "学号 / 用户名"}
                            </label>
                            <input
                                type="text"
                                className="input-field"
                                placeholder="请输入学号"
                                value={username}
                                autoComplete="username"
                                onChange={(e) => setUsername(e.target.value)}
                            />
                        </div>

                        <div className="input-group">
                            <label className="input-label">密码</label>
                            <input
                                type="password"
                                className="input-field"
                                placeholder="••••••••"
                                value={password}
                                autoComplete={
                                    mode === "login"
                                        ? "current-password"
                                        : "new-password"
                                }
                                onChange={(e) => setPassword(e.target.value)}
                            />
                        </div>

                        {error && (
                            <p
                                style={{
                                    color: "var(--error)",
                                    fontSize: 13,
                                    marginBottom: 10,
                                }}
                            >
                                {error}
                            </p>
                        )}

                        <button
                            type="submit"
                            className="btn btn-primary"
                            style={{ width: "100%", marginTop: 10 }}
                            disabled={submitting}
                        >
                            {submitting
                                ? "请稍候…"
                                : mode === "login"
                                ? "登录"
                                : "注册并登录"}
                            <svg
                                className="icon"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M14 5l7 7m0 0l-7 7m7-7H3"
                                ></path>
                            </svg>
                        </button>
                    </form>

                    <div style={{ marginTop: 26, textAlign: "center" }}>
                        <span
                            style={{
                                color: "var(--text-secondary)",
                                fontSize: 14,
                            }}
                        >
                            {mode === "login" ? "还没有账号？" : "已经有账号？"}
                        </span>
                        <button
                            type="button"
                            className="btn btn-text"
                            onClick={() => {
                                setMode(mode === "login" ? "register" : "login");
                                setError("");
                            }}
                        >
                            {mode === "login" ? "用课程邀请码注册" : "返回登录"}
                        </button>
                    </div>

                    <div
                        style={{
                            marginTop: "auto",
                            paddingTop: 36,
                            borderTop: "1px solid var(--bg-tertiary)",
                        }}
                    >
                        <p
                            style={{
                                fontSize: 12,
                                color: "var(--text-secondary)",
                                textAlign: "center",
                                lineHeight: 1.8,
                            }}
                        >
                            仅供课程教学使用 · 交互记录用于教学研究
                            <br />
                            &copy; 2026 CodePilot
                        </p>
                    </div>
                </div>

                <div className="login-right">
                    <div
                        className="deco-circle animate-float"
                        style={{
                            width: 200,
                            height: 200,
                            top: -50,
                            right: -50,
                        }}
                    ></div>
                    <div
                        className="deco-circle animate-float"
                        style={{
                            width: 100,
                            height: 100,
                            bottom: 50,
                            left: 50,
                            animationDelay: "1s",
                        }}
                    ></div>

                    <div style={{ zIndex: 10, width: "100%" }}>
                        <div
                            style={{
                                width: 80,
                                height: 80,
                                background: "rgba(255,255,255,0.2)",
                                borderRadius: 20,
                                margin: "0 auto 26px",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                backdropFilter: "blur(10px)",
                            }}
                        >
                            <svg
                                width="40"
                                height="40"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="white"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <polyline points="16 18 22 12 16 6"></polyline>
                                <polyline points="8 6 2 12 8 18"></polyline>
                            </svg>
                        </div>

                        <h1
                            style={{
                                fontSize: 36,
                                marginBottom: 18,
                                textShadow: "0 2px 4px rgba(0,0,0,0.1)",
                            }}
                        >
                            CodePilot
                        </h1>
                        <p
                            style={{
                                fontSize: 16,
                                opacity: 0.92,
                                maxWidth: 320,
                                margin: "0 auto 34px",
                                lineHeight: 1.8,
                            }}
                        >
                            为 C 语言课堂设计的受限型 GenAI 助手
                        </p>

                        <div
                            style={{
                                textAlign: "left",
                                maxWidth: 340,
                                margin: "0 auto",
                                background: "rgba(0,0,0,0.1)",
                                padding: 24,
                                borderRadius: 16,
                                backdropFilter: "blur(5px)",
                            }}
                        >
                            <div
                                style={{
                                    display: "flex",
                                    alignItems: "flex-start",
                                    marginBottom: 16,
                                }}
                            >
                                <svg
                                    className="icon"
                                    style={{
                                        marginRight: 12,
                                        flexShrink: 0,
                                        marginTop: 2,
                                    }}
                                    fill="none"
                                    stroke="white"
                                    viewBox="0 0 24 24"
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2"
                                        d="M4 6h16M4 12h10M4 18h7"
                                    ></path>
                                </svg>
                                <span>
                                    只有三个固定入口：概念问答、代码理解、错误诊断
                                </span>
                            </div>
                            <div
                                style={{
                                    display: "flex",
                                    alignItems: "flex-start",
                                    marginBottom: 16,
                                }}
                            >
                                <svg
                                    className="icon"
                                    style={{
                                        marginRight: 12,
                                        flexShrink: 0,
                                        marginTop: 2,
                                    }}
                                    fill="none"
                                    stroke="white"
                                    viewBox="0 0 24 24"
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2"
                                        d="M12 3v18M5 8l7-5 7 5M5 16l7 5 7-5"
                                    ></path>
                                </svg>
                                <span>
                                    要完整代码的请求会被降级为步骤与伪代码
                                </span>
                            </div>
                            <div
                                style={{ display: "flex", alignItems: "flex-start" }}
                            >
                                <svg
                                    className="icon"
                                    style={{
                                        marginRight: 12,
                                        flexShrink: 0,
                                        marginTop: 2,
                                    }}
                                    fill="none"
                                    stroke="white"
                                    viewBox="0 0 24 24"
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2"
                                        d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                                    ></path>
                                </svg>
                                <span>
                                    每次回答附举例、三个追问与 1–5 分评分
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
