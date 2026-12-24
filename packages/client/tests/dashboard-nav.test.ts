import test from "node:test";
import assert from "node:assert/strict";

import {
    DASHBOARD_NAV,
    DEFAULT_DASHBOARD_VIEW,
    effectiveDashboardView,
    findDashboardItem,
    resolveDashboardView,
    visibleDashboardGroups,
} from "../src/components/dashboard-nav";

test("resolveDashboardView 非法或空值回退到总览", () => {
    assert.equal(resolveDashboardView(null), DEFAULT_DASHBOARD_VIEW);
    assert.equal(resolveDashboardView(""), DEFAULT_DASHBOARD_VIEW);
    assert.equal(resolveDashboardView("not-a-view"), DEFAULT_DASHBOARD_VIEW);
    assert.equal(resolveDashboardView("students"), "students");
    assert.equal(resolveDashboardView("  report "), "report");
});

test("导航配置的视图 id 唯一且分组非空", () => {
    const ids: string[] = [];
    DASHBOARD_NAV.forEach((group) => {
        assert.ok(group.zh && group.en, "group labels are bilingual");
        assert.ok(group.items.length > 0, "group is not empty");
        group.items.forEach((item) => {
            assert.ok(item.zh && item.en, "item labels are bilingual");
            ids.push(item.id);
        });
    });
    assert.equal(new Set(ids).size, ids.length, "no duplicate view ids");
    assert.ok(ids.includes("overview"));
    assert.ok(ids.includes("report"));
    assert.ok(ids.includes("alerts"));
});

test("visibleDashboardGroups 按角色隐藏仅管理员面板", () => {
    const teacher = visibleDashboardGroups(false);
    const teacherIds = teacher.flatMap((g) => g.items.map((i) => i.id));
    assert.ok(teacherIds.includes("modelkey"));
    assert.ok(!teacherIds.includes("classes"));
    assert.ok(!teacherIds.includes("teachers"));
    assert.ok(teacher.every((g) => g.items.length > 0));

    const admin = visibleDashboardGroups(true);
    const adminIds = admin.flatMap((g) => g.items.map((i) => i.id));
    assert.ok(adminIds.includes("classes"));
    assert.ok(adminIds.includes("teachers"));
});

test("effectiveDashboardView 对教师屏蔽管理员视图并回退总览", () => {
    assert.equal(effectiveDashboardView("classes", false), "overview");
    assert.equal(effectiveDashboardView("teachers", false), "overview");
    assert.equal(effectiveDashboardView("classes", true), "classes");
    assert.equal(effectiveDashboardView("report", false), "report");
    assert.equal(effectiveDashboardView("bogus", true), "overview");
});

test("findDashboardItem 返回对应面板名称", () => {
    assert.equal(findDashboardItem("alerts")?.zh, "敏感提问预警");
    assert.equal(findDashboardItem("report")?.en, "Weekly report");
    assert.equal(findDashboardItem("overview")?.zh, "数据总览");
});
