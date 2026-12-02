import { defineConfig } from "@playwright/test";
import { loadQA } from "./cloud/profile";
const profile = loadQA();
export default defineConfig({
  testDir: "./cloud",
  testMatch: "*.e2e.ts",
  workers: 1,
  retries: 0,
  timeout: 120000,
  use: {
    baseURL: "http://127.0.0.1:3141",
    channel: "chrome",
    timezoneId: "Asia/Hong_Kong",
    trace: "off",
    screenshot: "off",
    video: "off",
    serviceWorkers: "block",
  },
  webServer: {
    command:
      process.env.FIELDWORK_QA_STATIC === "1"
        ? "python -m http.server 3141 --bind 127.0.0.1 --directory out"
        : process.env.FIELDWORK_QA_NEXT_START === "1"
          ? "pnpm start -p 3141"
          : "pnpm dev -p 3141",
    cwd: process.cwd(),
    url: "http://127.0.0.1:3141",
    reuseExistingServer: false,
    timeout: 90000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: profile.url,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: profile.key,
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
