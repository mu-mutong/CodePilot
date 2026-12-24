import { expect, test, type Page } from "@playwright/test";

import { dismissDisclaimer } from "./helpers";

/** 使用演示种子账号登录（npm run seed:demo --workspace server） */
const ensureZh = async (page: Page) => {
    const zh = page.getByRole("button", { name: "中文" });
    if ((await zh.count()) > 0) await zh.first().click();
};

const loginAs = async (page: Page, username: string, portal: "student" | "teacher") => {
    await page.goto("/login");
    await expect(page.locator(".login-container")).toBeVisible();
    await ensureZh(page);
    if (portal === "teacher") {
        await page.locator(".login-role-option").nth(1).click();
    }
    await page.locator("input[name='username']").fill(username);
    await page.locator("input[name='password']").fill("Demo@12345");
    await page.locator("button[type='submit']").click();
    await expect(page).toHaveURL(/\/$/);
    await dismissDisclaimer(page);
};

test.describe("dashboard navigation and weekly report", () => {
    test("teacher switches panels from the left nav and admin-only views fall back", async ({
        page,
    }) => {
        await loginAs(page, "demo_teacher", "teacher");
        await page.locator("a.nav-admin-link").first().click();
        await expect(page).toHaveURL(/\/dashboard$/);

        /* 左侧功能列分组可见 */
        await expect(page.locator(".dash-nav")).toBeVisible();
        await expect(page.locator(".dash-nav-item[data-view='overview']")).toBeVisible();
        await expect(page.locator(".dash-nav-item[data-view='students']")).toBeVisible();
        await expect(page.locator(".dash-nav-item[data-view='alerts']")).toBeVisible();
        await expect(page.locator(".dash-nav-item[data-view='report']")).toBeVisible();
        await expect(page.locator(".dash-nav-item[data-view='modelkey']")).toBeVisible();
        /* 仅管理员的面板不出现 */
        await expect(page.locator(".dash-nav-item[data-view='classes']")).toHaveCount(0);
        await expect(page.locator(".dash-nav-item[data-view='teachers']")).toHaveCount(0);

        /* 切到学生分析：右侧只渲染当前面板 */
        await page.locator(".dash-nav-item[data-view='students']").click();
        await expect(page).toHaveURL(/view=students/);
        await expect(page.locator(".dash-nav-item.is-active")).toHaveAttribute(
            "data-view",
            "students"
        );
        await expect(
            page.locator("text=学生明细").or(page.locator("text=Student detail")).first()
        ).toBeVisible();
        await expect(page.locator(".dash-trends")).toHaveCount(0);

        /* 切到教学周报并生成可视化预览 */
        await page.locator(".dash-nav-item[data-view='report']").click();
        await expect(page.locator(".dash-report")).toBeVisible();
        await page
            .locator(".dash-report button")
            .filter({ hasText: /生成周报|Generate report/ })
            .first()
            .click();
        await expect(page.locator(".rp-hero")).toBeVisible();
        await expect(page.locator(".rp-kpis")).toBeVisible();
        await expect(page.locator(".rp-hero")).toContainText(/教学周报|Weekly Teaching Report/);
        /* 不再直接把 Markdown 原文塞进预览 */
        await expect(page.locator(".dash-report-preview pre")).toHaveCount(0);
        await expect(page.locator(".rp-foot")).toContainText(/Markdown/);

        /* 导出完整 Markdown 仍可用 */
        const [download] = await Promise.all([
            page.waitForEvent("download"),
            page
                .locator(".rp-foot button")
                .filter({ hasText: /Markdown/ })
                .first()
                .click(),
        ]);
        expect(download.suggestedFilename()).toMatch(/codepilot-report-.*\.md$/);

        /* 教师访问管理员视图参数时回退到总览 */
        await page.goto("/dashboard?view=classes");
        await expect(page.locator(".dash-nav-item.is-active")).toHaveAttribute(
            "data-view",
            "overview"
        );
        await expect(page.locator(".dash-nav-item[data-view='classes']")).toHaveCount(0);
        await expect(page.locator(".dash-trends")).toBeVisible();

        /* 总览聚合完整概览卡片；教师看不到教师与班级 */
        await expect(page.locator(".dash-view .dash-highlights")).toBeVisible();
        await expect(page.locator(".dash-view .dash-topics")).toBeVisible();
        await expect(page.locator(".dash-view .dash-alerts")).toBeVisible();
        await expect(
            page.locator(".dash-view h2").filter({ hasText: /活跃用户|Active users/ }).first()
        ).toBeVisible();
        await expect(
            page.locator(".dash-view h2").filter({ hasText: /回答类型分布|Answer types/ }).first()
        ).toBeVisible();
        await expect(page.locator(".dash-view .dash-teachers")).toHaveCount(0);
        /* 总览保持旧版紧凑卡片：不显示逐条批注、回复展开与预警筛选 */
        await expect(page.locator(".dash-view .dash-hl-answer")).toHaveCount(0);
        await expect(page.locator(".dash-view .dash-hl-item .dash-model-key-row")).toHaveCount(0);
        await expect(page.locator(".dash-view .dash-alerts .dash-topics-controls")).toHaveCount(0);
    });

    test("admin sees admin-only panels in the left nav", async ({ page }) => {
        await loginAs(page, "demo_admin", "teacher");
        await page.locator("a.nav-admin-link").first().click();
        await expect(page).toHaveURL(/\/dashboard$/);

        await expect(page.locator(".dash-nav-item[data-view='classes']")).toBeVisible();
        await expect(page.locator(".dash-nav-item[data-view='teachers']")).toBeVisible();
        /* 管理员总览末尾额外展示教师与班级卡片 */
        await expect(page.locator(".dash-view .dash-teachers")).toBeVisible();

        await page.locator(".dash-nav-item[data-view='classes']").click();
        await expect(page).toHaveURL(/view=classes/);
        await expect(
            page.locator(".dash-view h2").filter({ hasText: /班级管理|Class management/ }).first()
        ).toBeVisible();

        await page.locator(".dash-nav-item[data-view='teachers']").click();
        await expect(page).toHaveURL(/view=teachers/);
        await expect(
            page.locator(".dash-view h2").filter({ hasText: /教师与班级|Teachers/ }).first()
        ).toBeVisible();
    });
});
