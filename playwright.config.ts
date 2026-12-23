import { defineConfig, devices } from "@playwright/test";

/* 端到端冒烟：默认连本地已启动的前后端；CI 中通过 webServer 或前置步骤启动。
   baseURL 可用 E2E_BASE_URL 覆盖。 */
const baseURL = process.env.E2E_BASE_URL || "http://localhost:3001";

export default defineConfig({
    testDir: "./e2e",
    timeout: 60_000,
    expect: { timeout: 10_000 },
    retries: process.env.CI ? 1 : 0,
    workers: 1,
    reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
    use: {
        baseURL,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    },
    projects: [
        {
            name: "chromium",
            use: { ...devices["Desktop Chrome"] },
        },
    ],
});
