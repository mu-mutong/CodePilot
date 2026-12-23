import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { authLogin, authSignup } from "../api/api";
import { connectSocket } from "../api/socket";
import { LangSwitch } from "../components/lang-switch";
import { AuthContext, SocketContext } from "../context";
import { useLang } from "../i18n";
import env from "../utils/env";

/* 登录页：结构与视觉对齐论文原型 demo/index.html，逻辑接真实后端 */
export const LoginPage = () => {
    const { setContext } = useContext(AuthContext);
    const { setSocket } = useContext(SocketContext);
    const { t } = useLang();
    const navigate = useNavigate();

    const [mode, setMode] = useState<"login" | "register">("login");
    const [role, setRole] = useState<"student" | "teacher">("student");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [firstName, setFirstName] = useState("");
    const [className, setClassName] = useState("");
    const [classOptions, setClassOptions] = useState<string[]>([]);
    const [customClass, setCustomClass] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    /* 注册时拉取已有班级，学生从下拉里选班；没有合适选项时可切到手动填写 */
    useEffect(() => {
        if (mode !== "register" || role !== "student") return;
        let active = true;
        fetch(env.API_URL + "/api/auth/classes", { credentials: "include" })
            .then((res) => res.json())
            .then((data) => {
                if (!active) return;
                if (data?.success && Array.isArray(data.classes)) {
                    setClassOptions(
                        data.classes.filter(
                            (name: unknown): name is string =>
                                typeof name === "string" && !!name.trim()
                        )
                    );
                }
            })
            .catch(() => {
                /* 拉取失败时保留手动输入 */
            });
        return () => {
            active = false;
        };
    }, [mode, role]);

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;

        if (!username.trim() || !password) {
            setError(t("login.errEmpty"));
            return;
        }
        if (mode === "register" && !firstName.trim()) {
            setError(t("login.errName"));
            return;
        }
        if (mode === "register" && role === "student" && !className.trim()) {
            setError(t("login.errClass"));
            return;
        }

        setSubmitting(true);
        setError("");

        const request =
            mode === "login"
                ? authLogin(username.trim(), password, role)
                : authSignup(username.trim(), password, firstName.trim(), "", {
                      role,
                      className: role === "student" ? className.trim() : "",
                  });

        request
            .then(async (response) => {
                if (!response.ok) {
                    const data = await response.json().catch(() => ({}));
                    const name = data?.name;
                    if (mode === "login") {
                        setError(
                            name === "RoleMismatch"
                                ? t("login.errRole")
                                : t("login.errBad")
                        );
                    } else if (name === "ClassError") {
                        setError(t("login.errClass"));
                    } else if (name === "RoleError") {
                        setError(t("login.errRole"));
                    } else {
                        setError(t("login.errSignup"));
                    }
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
                setError(t("login.errNet"));
                setSubmitting(false);
            });
    };

    return (
        <div className="login-page">
            <div className="login-container glass-panel animate-fade-in">
                <div className="login-lang">
                    <LangSwitch />
                </div>
                <div className="login-left">
                    <div style={{ marginBottom: 36 }}>
                        <h2 style={{ fontSize: 28, marginBottom: 8 }}>
                            {mode === "login"
                                ? t("login.welcomeBack")
                                : t("login.createAccount")}
                        </h2>
                        <p style={{ color: "var(--text-secondary)" }}>
                            {mode === "login"
                                ? t("login.subLogin")
                                : t("login.subRegister")}
                        </p>
                    </div>

                    <form onSubmit={submit}>
                        <div className="input-group">
                            <label className="input-label">
                                {t("login.roleLabel")}
                            </label>
                            <div
                                className="login-role-switch"
                                role="group"
                                aria-label={t("login.roleLabel")}
                            >
                                {(["student", "teacher"] as const).map((r) => (
                                    <button
                                        key={r}
                                        type="button"
                                        className={
                                            "login-role-option" +
                                            (role === r ? " is-active" : "")
                                        }
                                        aria-pressed={role === r}
                                        onClick={() => {
                                            setRole(r);
                                            setError("");
                                        }}
                                    >
                                        {r === "student"
                                            ? t("login.roleStudent")
                                            : t("login.roleTeacher")}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {mode === "register" && (
                            <div className="input-group">
                                <label className="input-label">
                                    {t("login.name")}
                                </label>
                                <input
                                    type="text"
                                    name="firstName"
                                    className="input-field"
                                    aria-label={t("login.name")}
                                    placeholder={t("login.namePh")}
                                    value={firstName}
                                    onChange={(e) => setFirstName(e.target.value)}
                                />
                            </div>
                        )}

                        {mode === "register" && role === "student" && (
                            <div className="input-group">
                                <label className="input-label">
                                    {t("login.classLabel")}
                                </label>
                                {classOptions.length > 0 && !customClass ? (
                                    <select
                                        className="input-field"
                                        name="className"
                                        aria-label={t("login.classLabel")}
                                        value={className}
                                        onChange={(e) => {
                                            const value = e.target.value;
                                            if (value === "__other__") {
                                                setCustomClass(true);
                                                setClassName("");
                                                return;
                                            }
                                            setClassName(value);
                                        }}
                                    >
                                        <option value="">
                                            {t("login.classSelectPh")}
                                        </option>
                                        {classOptions.map((name) => (
                                            <option value={name} key={name}>
                                                {name}
                                            </option>
                                        ))}
                                        <option value="__other__">
                                            {t("login.classOther")}
                                        </option>
                                    </select>
                                ) : (
                                    <>
                                        <input
                                            type="text"
                                            className="input-field"
                                            name="className"
                                            aria-label={t("login.classLabel")}
                                            placeholder={t("login.classPh")}
                                            value={className}
                                            onChange={(e) =>
                                                setClassName(e.target.value)
                                            }
                                        />
                                        {classOptions.length > 0 && (
                                            <button
                                                type="button"
                                                className="btn btn-text"
                                                onClick={() => {
                                                    setCustomClass(false);
                                                    setClassName("");
                                                }}
                                            >
                                                {t("login.classSelectPh")}
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        )}

                        {mode === "register" && role === "teacher" && (
                            <p className="login-role-hint">
                                {t("login.teacherHint")}
                            </p>
                        )}

                        <div className="input-group">
                            <label className="input-label">
                                {role === "teacher"
                                    ? t("login.usernameTeacher")
                                    : t("login.username")}
                            </label>
                            <input
                                type="text"
                                className="input-field"
                                name="username"
                                aria-label={
                                    role === "teacher"
                                        ? t("login.usernameTeacher")
                                        : t("login.username")
                                }
                                placeholder={
                                    role === "teacher"
                                        ? t("login.usernameTeacherPh")
                                        : t("login.usernamePh")
                                }
                                value={username}
                                autoComplete="username"
                                onChange={(e) => setUsername(e.target.value)}
                            />
                        </div>

                        <div className="input-group">
                            <label className="input-label">
                                {t("login.password")}
                            </label>
                            <input
                                type="password"
                                className="input-field"
                                name="password"
                                aria-label={t("login.password")}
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
                                ? t("login.wait")
                                : mode === "login"
                                ? t("login.login")
                                : t("login.register")}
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
                            {mode === "login"
                                ? t("login.noAccount")
                                : t("login.hasAccount")}
                        </span>
                        <button
                            type="button"
                            className="btn btn-text"
                            onClick={() => {
                                setMode(mode === "login" ? "register" : "login");
                                setError("");
                            }}
                        >
                            {mode === "login"
                                ? t("login.toRegister")
                                : t("login.toLogin")}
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
                            {t("login.notice")}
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
                            {t("login.tagline")}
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
                                    {t("login.bullet1")}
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
                                    {t("login.bullet2")}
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
                                    {t("login.bullet3")}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
