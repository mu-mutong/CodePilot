import { test, expect } from "@playwright/test";

import { dismissDisclaimer, openRegister, registerStudent, uniqueName } from "./helpers";

test.describe("login and sign-up", () => {
    test("login page renders portal switch, class-independent form and language switch", async ({
        page,
    }) => {
        await page.goto("/login");
        await expect(page.locator(".login-container")).toBeVisible();
        await expect(page.locator(".login-role-option")).toHaveCount(2);
        await expect(page.locator(".login-role-option").first()).toHaveAttribute(
            "aria-pressed",
            "true"
        );
        await expect(page.locator("input[name='username']")).toBeVisible();
        await expect(page.locator("input[name='password']")).toBeVisible();
        await expect(page.locator(".login-lang")).toBeVisible();
    });

    test("student registers with a new class and lands in the workspace", async ({
        page,
    }) => {
        await registerStudent(page);
        await expect(
            page
                .locator("text=我的学习档案")
                .or(page.locator("text=My learning profile"))
                .first()
        ).toBeVisible();
        await expect(
            page
                .locator("text=我的收藏")
                .or(page.locator("text=My bookmarks"))
                .first()
        ).toBeVisible();
    });

    test("teacher registration reaches the dashboard with a personal key card", async ({
        page,
    }) => {
        await openRegister(page, 1);
        await page.locator("input[name='firstName']").fill("E2E 老师");
        await page.locator("input[name='username']").fill(uniqueName("e2e_tch"));
        await page.locator("input[name='password']").fill("Passw0rd!e2e");
        await page.locator("button[type='submit']").click();
        await expect(page).toHaveURL(/\/$/);
        await dismissDisclaimer(page);

        await page.locator("a.nav-admin-link").first().click();
        await expect(page).toHaveURL(/\/dashboard$/);
        await expect(
            page
                .locator("text=使用趋势")
                .or(page.locator("text=Usage trend"))
                .first()
        ).toBeVisible();
        await page.locator('.dash-nav-item[data-view="modelkey"]').click();
        await expect(
            page
                .locator("text=个人大模型 API Key")
                .or(page.locator("text=Personal model API key"))
                .first()
        ).toBeVisible();
    });
});

test.describe("workspace hints and bookmarks", () => {
    test("student sees a sensitive-word hint while typing", async ({ page }) => {
        await registerStudent(page);
        const textarea = page.locator("textarea.chat-textarea").first();
        await textarea.fill("不想活了怎么办");
        await expect(page.locator(".question-hint.is-alert")).toBeVisible();
        await textarea.fill("为什么这段代码数组会越界？");
        await expect(page.locator(".question-hint.is-alert")).toHaveCount(0);
    });
});
