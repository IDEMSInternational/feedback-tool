// Browser tests: npm test. They need Chromium (npx playwright install chromium), or set BROWSER_CHANNEL=chrome to use
// an installed Chrome.
const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests",
  testMatch: "*.spec.js",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:8123/tests/demo/",
    viewport: { width: 1280, height: 900 },
    channel: process.env.BROWSER_CHANNEL || undefined,
    trace: "retain-on-failure",
    actionTimeout: 10000,
  },
  webServer: { command: "node tests/serve.js 8123", url: "http://127.0.0.1:8123/README.md", reuseExistingServer: !process.env.CI },
});
