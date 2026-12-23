import env from "../utils/env";

export const authRefresh = () =>
    fetch(env.API_URL + "/api/auth/refreshToken", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
    });

export const authLogin = (
    username: string,
    password: string,
    role?: "student" | "teacher"
) =>
    fetch(env.API_URL + "/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, role }),
    });

export const authLogout = (token: string | null | undefined) =>
    fetch(env.API_URL + "/api/auth/logout", {
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
    });

export const authSignup = (
    username: string,
    password: string,
    firstName: string,
    lastName: string,
    options?: {
        role?: "student" | "teacher";
        className?: string;
    }
) =>
    fetch(env.API_URL + "/api/auth/signup", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            firstName,
            lastName,
            username,
            password,
            role: options?.role,
            className: options?.className || "",
        }),
    });

export const apiAnswerQuestion = (
    token: string | null | undefined,
    question: string
) =>
    fetch(env.API_URL + "/api/codex/answer-question", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            question,
        }),
    });

export const apiReplyAnswerQuestion = (
    token: string | null | undefined,
    id: string,
    prevQuestions: string,
    question: string
) =>
    fetch(env.API_URL + "/api/codex/reply-answer-question", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            id,
            prevQuestions,
            question,
        }),
    });

export const apiBreakDownTask = (
    token: string | null | undefined,
    task: string
) =>
    fetch(env.API_URL + "/api/codex/break-down-task", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            task,
        }),
    });

export const apiHelpFixCode = (
    token: string | null | undefined,
    code: string,
    question: string
) =>
    fetch(env.API_URL + "/api/codex/help-fix-code", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            code,
            intention: question,
        }),
    });

export const apiExplainCode = (
    token: string | null | undefined,
    code: string
) =>
    fetch(env.API_URL + "/api/codex/explain-code", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            code,
        }),
    });

export const apiExplainCodeHover = (
    token: string | null | undefined,
    code: string
) =>
    fetch(env.API_URL + "/api/codex/explain-code-hover", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            code,
        }),
    });

export const apiQuestionFromCode = (
    token: string | null | undefined,
    code: string,
    question: string
) =>
    fetch(env.API_URL + "/api/codex/question-from-code", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            code,
            question,
        }),
    });

export const apiKeywordUsageExample = (
    token: string | null | undefined,
    keyword: string
) =>
    fetch(env.API_URL + "/api/codex/keyword-usage-example", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            keyword,
        }),
    });

export const apiRecentResponses = (
    token: string | null | undefined,
    options?: { limit?: number; before?: string }
) => {
    const params: string[] = [];
    if (options?.limit) params.push(`limit=${encodeURIComponent(String(options.limit))}`);
    if (options?.before) params.push(`before=${encodeURIComponent(options.before)}`);
    const query = params.length ? `?${params.join("&")}` : "";

    return fetch(env.API_URL + "/api/responses/latest" + query, {
        method: "GET",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
    });
};

export const apiSetFeedback = (
    token: string | null | undefined,
    responseId: string,
    followUpId: string | null,
    rating: number,
    reason: string
) =>
    fetch(env.API_URL + "/api/responses/set-feedback", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            followUpId,
            responseId,
            rating,
            reason,
        }),
    });

export const apiDeleteResponse = (
    token: string | null | undefined,
    responseId: string
) =>
    fetch(env.API_URL + "/api/responses/" + encodeURIComponent(responseId), {
        method: "DELETE",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
    });

export const apiCheckCanUseToolbox = (token: string | null | undefined) =>
    fetch(env.API_URL + "/api/responses/can-use-toolbox", {
        method: "GET",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
    });

export const apiInitResponse = (
    token: string | null | undefined,
    type: string
) =>
    fetch(env.API_URL + "/api/responses/init-response", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            type,
        }),
    });

export const apiInitFollowUp = (
    token: string | null | undefined,
    id: string,
    len: number
) =>
    fetch(env.API_URL + "/api/responses/init-follow-up", {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
            id,
            len,
        }),
    });

/* ===== 学生端：学习档案、收藏与错题本 ===== */

export const apiGetMyStats = (token: string | null | undefined) =>
    fetch(env.API_URL + "/api/responses/stats", {
        method: "GET",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
    });

export const apiGetBookmarks = (token: string | null | undefined) =>
    fetch(env.API_URL + "/api/responses/bookmarks", {
        method: "GET",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
    });

export const apiSetBookmark = (
    token: string | null | undefined,
    responseId: string,
    bookmarked: boolean
) =>
    fetch(
        env.API_URL + "/api/responses/" + encodeURIComponent(responseId) + "/bookmark",
        {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ bookmarked }),
        }
    );
