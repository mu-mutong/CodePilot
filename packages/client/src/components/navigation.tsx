import React, { useContext, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { apiGetAlerts } from "../api/admin-api";
import { authLogout } from "../api/api";
import { AuthContext, SocketContext } from "../context";
import { useLang } from "../i18n";
import { Button } from "./button";

interface NavigationBarProps {
    loading?: boolean;
}

export const NavigationBar = (props: NavigationBarProps) => {
    const { context, setContext } = useContext(AuthContext);
    const { socket, setSocket } = useContext(SocketContext);
    const { t } = useLang();
    const navigate = useNavigate();
    const location = useLocation();
    const [pendingAlerts, setPendingAlerts] = useState(0);
    const role = context?.user?.role;
    const canSeeDashboard = role === "admin" || role === "teacher";

    /* 导航上的未处理预警角标：进入页面或路由变化时刷新一次 */
    useEffect(() => {
        if (!canSeeDashboard || !context?.token) return;
        let alive = true;
        apiGetAlerts(context.token, 1)
            .then((res) => res.json())
            .then((data) => {
                if (!alive || !data?.success) return;
                setPendingAlerts(Number(data.counts?.pending) || 0);
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [canSeeDashboard, context?.token, location.pathname]);

    const logoutHandler = () => {
        authLogout(context?.token).finally(() => {
            try {
                socket?.disconnect?.();
            } catch (err) {
                /* 连接已断开时忽略 */
            }
            setSocket?.(null);
            setContext({ token: null, user: null });
            navigate("/login", { replace: true });
        });
    };

    return (
        <header
            className="navbar animate-fade-in"
            style={{ animationDelay: "0.1s" }}
        >
            <Link to="/" className="text-no-decoration">
                <div className="navbar-logo-container">
                    <div className="nav-brand-icon">
                        <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <polyline points="16 18 22 12 16 6"></polyline>
                            <polyline points="8 6 2 12 8 18"></polyline>
                        </svg>
                    </div>
                    <h1 className="logo-type">CodePilot</h1>
                </div>
            </Link>

            <div className="nav-user">
                {canSeeDashboard && (
                    <Link to="/dashboard" className="nav-admin-link">
                        {t("nav.dashboard")}
                        {pendingAlerts > 0 && (
                            <span
                                className="nav-badge"
                                aria-label={`${pendingAlerts}`}
                                title={`${pendingAlerts}`}
                            >
                                {pendingAlerts > 99 ? "99+" : pendingAlerts}
                            </span>
                        )}
                    </Link>
                )}
                {context?.user && (
                    <div
                        className="user-avatar"
                        title={`${context.user.firstName} ${context.user.lastName}`}
                    >
                        <img
                            src={`https://ui-avatars.com/api/?name=${context.user.firstName}+${context.user.lastName}&background=FF8C42&color=fff`}
                            alt={t("nav.avatarAlt")}
                        />
                    </div>
                )}

                <div>
                    {!props.loading && context?.token ? (
                        <Button
                            type="secondary"
                            onClick={logoutHandler}
                            class="py-2 px-3 text-sm"
                        >
                            {t("nav.logout")}
                        </Button>
                    ) : null}
                </div>
            </div>
        </header>
    );
};
