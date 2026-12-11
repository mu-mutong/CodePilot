import React, { useContext, useState } from "react";

import { authSignup } from "../api/api";
import { AuthContext } from "../context";
import { Button } from "./button";
import { Input } from "./input";

export const Register = () => {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [firstName, setFirstName] = useState("");
    const [lastName, setLastName] = useState("");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const { setContext } = useContext(AuthContext);

    const formSubmitHandler = (e: any) => {
        e.preventDefault();
        setIsSubmitting(true);

        authSignup(username, password, firstName, lastName)
            .then(async (response) => {
                setIsSubmitting(false);
                if (!response.ok) {
                    console.error("Sign up failed.");
                } else {
                    const data = await response.json();

                    setContext({ token: data.token, user: data.user });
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
                type="username"
                placeholder="设置用户名"
                onChange={(e) => setUsername(e.target.value)}
                value={username}
                fullWidth
            />
            <Input
                label="密码"
                placeholder="设置密码"
                type="password"
                onChange={(e) => setPassword(e.target.value)}
                value={password}
                fullWidth
            />
            <div style={{ display: 'flex', gap: '16px' }}>
                <Input
                    label="名"
                    type="text"
                    placeholder="First Name"
                    onChange={(e) => setFirstName(e.target.value)}
                    value={firstName}
                    fullWidth
                    class="flex-1"
                />
                <Input
                    label="姓"
                    placeholder="Last Name"
                    onChange={(e) => setLastName(e.target.value)}
                    value={lastName}
                    fullWidth
                    class="flex-1"
                />
            </div>

            <Button type="block" disabled={isSubmitting}>{`${isSubmitting ? "注册中..." : "立即注册"}`}</Button>
        </form>
    );
};
