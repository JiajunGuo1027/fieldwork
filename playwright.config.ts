import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3137",
    channel: "chrome",
    viewport: { width: 1440, height: 1040 },
    timezoneId: "Asia/Hong_Kong",
  },
  webServer: {
    command: "pnpm start -p 3137",
    url: "http://127.0.0.1:3137",
    reuseExistingServer: false,
  },
});
