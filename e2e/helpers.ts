import { Page, expect } from "@playwright/test";

export const uniqueName = (prefix: string) =>
    `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;

/** 切到注册模式并保持指定角色（0 = 学生，1 = 教师） */
export const openRegister = async (page: Page, roleIndex: 0 | 1) => {
    await page.goto("/login");
    await expect(page.locator(".login-container")).toBeVisible();
    await page.locator(".login-left button.btn-text").last().click();
    if (roleIndex === 1) {
        await page.locator(".login-role-option").nth(1).click();
    }
};

export const fillClass = async (page: Page, className: string) => {
    const select = page.locator("select[name='className']");
    if ((await select.count()) > 0) {
        await select.selectOption("__other__");
    }
    await page.locator("input[name='className']").fill(className);
};

export const registerStudent = async (page: Page) => {
    await openRegister(page, 0);
    await page.locator("input[name='firstName']").fill("E2E 同学");
    await fillClass(page, `E2E 班 ${Date.now()}`);
    await page.locator("input[name='username']").fill(uniqueName("e2e_stu"));
    await page.locator("input[name='password']").fill("Passw0rd!e2e");
    await page.locator("button[type='submit']").click();
    await expect(page).toHaveURL(/\/$/);
    await dismissDisclaimer(page);
    await expect(page.locator(".editor-card").first()).toBeVisible();
};

/** 首次进入工作区会弹出使用须知，先点「我已知晓」再继续操作 */
export const dismissDisclaimer = async (page: Page) => {
    const button = page.locator(".disclaimer-button");
    if ((await button.count()) > 0) {
        await button.click();
    }
};
