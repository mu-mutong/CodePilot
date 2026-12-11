import React, { useContext, useState } from "react";

import { Button } from "../components/button";
import { Layout } from "../components/layout";
import { Login } from "../components/login";
import { Register } from "../components/register";
import { AuthContext } from "../context";
import { getIconSVG } from "../utils/icons";

export const LoginPage = () => {
    const { context } = useContext(AuthContext);
    const [showRegister, setShowRegister] = useState(false);

    return (
        <div className="login-page">
            <div className="login-container glass-panel animate-fade-in">
                <div className="login-left">
                    <div style={{ marginBottom: '40px' }}>
                        <h2 style={{ fontSize: '28px', marginBottom: '8px' }}>
                            {showRegister ? "创建账户" : "欢迎回来 👋"}
                        </h2>
                        <p style={{ color: 'var(--text-secondary)' }}>
                            {showRegister ? "填写以下信息完成注册" : "请输入您的账号信息开始学习"}
                        </p>
                    </div>

                    {showRegister ? (
                        <>
                            <Register />
                            <div className="login-switch-container">
                                <span className="text-secondary">已有账号？</span>
                                <Button
                                    type="text"
                                    onClick={() => setShowRegister(false)}
                                >
                                    立即登录
                                </Button>
                            </div>
                        </>
                    ) : (
                        <>
                            <Login />
                            <div className="login-switch-container">
                                <span className="text-secondary">还没有账号？</span>
                                <Button
                                    type="text"
                                    onClick={() => setShowRegister(true)}
                                >
                                    立即注册
                                </Button>
                            </div>
                        </>
                    )}

                    <div className="login-footer">
                        <p>
                            &copy; 2026 Code Inquiry Assistant. All rights reserved.
                        </p>
                    </div>
                </div>

                <div className="login-right">
                    <div className="deco-circle animate-float" style={{ width: '200px', height: '200px', top: '-50px', right: '-50px' }}></div>
                    <div className="deco-circle animate-float" style={{ width: '100px', height: '100px', bottom: '50px', left: '50px', animationDelay: '1s' }}></div>

                    <div style={{ zIndex: 10, width: '100%' }}>
                        <div className="brand-icon-large">
                            {getIconSVG("code", "icon-large")}
                        </div>

                        <h1 className="brand-title-large">代码问答助手</h1>
                        <p className="brand-subtitle">
                            专为编程课堂设计的智能交互系统
                        </p>

                        <div className="feature-list">
                            <div className="feature-item">
                                {getIconSVG("bug", "feature-icon")}
                                <span>智能代码纠错与解释</span>
                            </div>
                            <div className="feature-item">
                                {getIconSVG("steps", "feature-icon")}
                                <span>任务拆解与引导</span>
                            </div>
                            <div className="feature-item">
                                {getIconSVG("chat", "feature-icon")}
                                <span>实时互动问答</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
