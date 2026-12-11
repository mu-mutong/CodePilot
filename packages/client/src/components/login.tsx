import React, { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";

import { authLogin } from "../api/api";
import { AuthContext } from "../context";
import { Button } from "./button";
import { Input } from "./input";

export const Login = () => {
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [username, setUsername] = useState("admin");
    const [password, setPassword] = useState("123456");

    const { setContext } = useContext(AuthContext);

    const navigate = useNavigate();
    const handleLogin = () => navigate("/");

    const formSubmitHandler = (e: any) => {
        e.preventDefault();
        setIsSubmitting(true);

        const genericErrorMessage =
            "Something went wrong! Please try again later.";

        authLogin(username, password)
            .then(async (response) => {
                setIsSubmitting(false);

                if (!response.ok) {
                    console.error("login failed");
                } else {
                    const data = await response.json();

                    setContext({ token: data.token, user: data.user });
                    handleLogin();
                }
            })
            .catch((error) => {
                setIsSubmitting(false);
                setContext({ token: null, user: null });
            });
    };

    return (
        <form onSubmit={formSubmitHandler} className="mb-md">
            <Input
                label="用户名"
                placeholder="请输入用户名"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                fullWidth
            />
            <Input
                label="密码"
                placeholder="请输入密码"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                fullWidth
            />
            <Button icon="login" type="block" class="mt-md" disabled={isSubmitting}>
                {`${isSubmitting ? "登录中..." : "登录系统"}`}
            </Button>
        </form>
    );
};
