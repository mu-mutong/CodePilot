/**
 * 教学看板左侧功能列配置。
 *
 * 看板按「功能分组 → 面板」两层组织：左侧导航选择面板，右侧只渲染对应面板。
 * 新增面板时只需在这里登记一项，并在 admin-dashboard.tsx 的视图中补一个分支，
 * 权限（adminOnly）与默认视图都会自动生效。
 */
export type DashboardViewId =
    | "overview"
    | "students"
    | "active"
    | "types"
    | "highlights"
    | "topics"
    | "alerts"
    | "report"
    | "modelkey"
    | "classes"
    | "teachers";

export interface DashboardNavItem {
    id: DashboardViewId;
    zh: string;
    en: string;
    /** 仅管理员可见（班级管理、教师与班级） */
    adminOnly?: boolean;
}

export interface DashboardNavGroup {
    id: string;
    zh: string;
    en: string;
    items: DashboardNavItem[];
}

export const DEFAULT_DASHBOARD_VIEW: DashboardViewId = "overview";

export const DASHBOARD_NAV: DashboardNavGroup[] = [
    {
        id: "overview",
        zh: "总览",
        en: "Overview",
        items: [{ id: "overview", zh: "数据总览", en: "Overview" }],
    },
    {
        id: "analysis",
        zh: "教学分析",
        en: "Teaching analytics",
        items: [
            { id: "students", zh: "学生分析", en: "Student analysis" },
            { id: "active", zh: "活跃用户", en: "Active users" },
            { id: "types", zh: "回答类型分布", en: "Answer types" },
            { id: "highlights", zh: "高分与低分回答", en: "High & low answers" },
            { id: "topics", zh: "高频提问知识点", en: "Frequent topics" },
        ],
    },
    {
        id: "alerts",
        zh: "预警",
        en: "Alerts",
        items: [{ id: "alerts", zh: "敏感提问预警", en: "Sensitive alerts" }],
    },
    {
        id: "report",
        zh: "教学报告",
        en: "Reports",
        items: [{ id: "report", zh: "教学周报", en: "Weekly report" }],
    },
    {
        id: "settings",
        zh: "系统设置",
        en: "Settings",
        items: [
            { id: "modelkey", zh: "个人大模型 API Key", en: "Personal model API key" },
            { id: "classes", zh: "班级管理", en: "Class management", adminOnly: true },
            { id: "teachers", zh: "教师与班级", en: "Teachers & classes", adminOnly: true },
        ],
    },
];

const ALL_VIEW_IDS = new Set<string>(
    DASHBOARD_NAV.flatMap((group) => group.items.map((item) => item.id))
);

/** 校验外部传入的视图参数（如 URL ?view=students），非法值回退到默认视图 */
export const resolveDashboardView = (
    value: string | null | undefined
): DashboardViewId => {
    const raw = String(value || "").trim();
    return ALL_VIEW_IDS.has(raw)
        ? (raw as DashboardViewId)
        : DEFAULT_DASHBOARD_VIEW;
};

/** 按角色过滤分组：空分组不返回；adminOnly 项仅管理员可见 */
export const visibleDashboardGroups = (
    isAdmin: boolean
): DashboardNavGroup[] =>
    DASHBOARD_NAV.map((group) => ({
        ...group,
        items: group.items.filter((item) => isAdmin || !item.adminOnly),
    })).filter((group) => group.items.length > 0);

/** 当前视图是否对该角色可见；不可见时回退到默认视图 */
export const effectiveDashboardView = (
    view: string | null | undefined,
    isAdmin: boolean
): DashboardViewId => {
    const resolved = resolveDashboardView(view);
    const groups = visibleDashboardGroups(isAdmin);
    const allowed = groups.some((group) =>
        group.items.some((item) => item.id === resolved)
    );
    return allowed ? resolved : DEFAULT_DASHBOARD_VIEW;
};

/** 根据视图 id 取导航项（用于面包屑/标题） */
export const findDashboardItem = (
    view: DashboardViewId
): DashboardNavItem | undefined => {
    for (const group of DASHBOARD_NAV) {
        const hit = group.items.find((item) => item.id === view);
        if (hit) return hit;
    }
    return undefined;
};
