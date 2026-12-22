/* 看板数据范围：管理员可看全校或指定班级；教师只能看被分配到的班级 */

import { normalizeClassList } from "./accounts";

export type ScopeDecision =
    | { ok: true; classes: string[] | null }
    | { ok: false };

/**
 * 把「角色 + 已分配班级 + 请求的班级」归一成生效的班级范围：
 * - 管理员：未指定班级 → null（全校）；指定 → 仅该班级
 * - 教师：未指定 → 自己全部班级（空数组表示没有班级，也就没有数据）；
 *         指定了自己班级以外的班级 → 拒绝
 * - 其他角色：拒绝
 */
export const resolveScopeClasses = (
    role: string | undefined,
    userClasses: unknown,
    requestedClass: unknown
): ScopeDecision => {
    const requested =
        typeof requestedClass === "string"
            ? requestedClass.trim().slice(0, 50)
            : "";

    if (role === "admin") {
        return { ok: true, classes: requested ? [requested] : null };
    }

    if (role === "teacher") {
        const allowed = normalizeClassList(userClasses);
        if (!requested) return { ok: true, classes: allowed };
        if (!allowed.includes(requested)) return { ok: false };
        return { ok: true, classes: [requested] };
    }

    return { ok: false };
};

/** 用于缓存键：null 表示全校，空数组表示无班级，其余按班级名排序拼接 */
export const scopeCacheKey = (classes: string[] | null): string => {
    if (classes === null) return "all";
    if (classes.length === 0) return "none";
    return classes.slice().sort().join("\u001f");
};
