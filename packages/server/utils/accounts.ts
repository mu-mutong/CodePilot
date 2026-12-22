/* 账号角色、班级字段与登录入口的纯校验工具（不依赖数据库，便于单元测试） */

export const SIGNUP_ROLES = ["student", "teacher"] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];

export const MAX_CLASS_NAME_LENGTH = 50;
export const MAX_CLASSES_PER_TEACHER = 20;

/** 注册角色：只允许 student / teacher，缺省按学生处理；其余值一律拒绝 */
export const normalizeSignupRole = (value: unknown): SignupRole | null => {
    if (value === undefined || value === null || value === "") return "student";
    if (value === "student" || value === "teacher") return value;
    return null;
};

/** 学生班级：压缩空白、去首尾空格并限制长度 */
export const normalizeClassName = (value: unknown): string => {
    if (typeof value !== "string") return "";
    return value
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_CLASS_NAME_LENGTH);
};

/** 教师任课班级列表：接受数组或逗号/分号分隔的字符串，去空、去重、限量 */
export const normalizeClassList = (
    value: unknown,
    maxItems: number = MAX_CLASSES_PER_TEACHER
): string[] => {
    const rawList = Array.isArray(value)
        ? value
        : typeof value === "string"
        ? value.split(/[,，;；\n]/)
        : [];

    const out: string[] = [];
    for (const raw of rawList) {
        const clean = normalizeClassName(raw);
        if (!clean) continue;
        if (!out.includes(clean)) out.push(clean);
        if (out.length >= maxItems) break;
    }
    return out;
};

export type LoginPortal = "student" | "teacher";

/**
 * 登录入口与账号角色是否匹配：
 * 教师入口允许 teacher / admin，学生入口允许 student / legacy user；
 * 未指定入口（老客户端或脚本）时不限制。
 */
export const canUsePortal = (
    role: string | undefined,
    portal: unknown
): boolean => {
    if (portal !== "student" && portal !== "teacher") return true;
    if (portal === "teacher") return role === "teacher" || role === "admin";
    return role === "student" || role === "user";
};

/** 看板等教学端接口允许的角色 */
export const isStaffRole = (role: string | undefined): boolean =>
    role === "admin" || role === "teacher";
