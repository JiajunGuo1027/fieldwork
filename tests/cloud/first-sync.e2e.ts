import { test, expect } from "@playwright/test";
import { loadQA } from "./profile";
import { appCreatedScope, type GoogleStatus } from "../../lib/google-calendar";
import { mkdir } from "node:fs/promises";

for (const width of [1280, 390])
  test(
    "first calendar sync is opt-in and fails closed at " + width,
    async ({ page }) => {
      const qa = loadQA();
      const digest = "4".repeat(64);
      const items = ["Archive · 旧日程", "Pilot · 首次核对"].map(
        (title, n) => ({
          id: crypto.randomUUID(),
          title,
          start: "2026-11-26T01:00:00Z",
          end: "2026-11-26T02:00:00Z",
          zone: "Asia/Hong_Kong",
          allDay: false,
          task: n === 1,
          series: n === 0,
        }),
      );
      const state: GoogleStatus & { configured: true } = {
        connected: true,
        configured: true,
        account: "calendar-qa@example.test",
        scopes: [
          "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
          "https://www.googleapis.com/auth/calendar.events.readonly",
          appCreatedScope,
        ],
        dedicated: {
          calendarId: "synthetic@group.calendar.google.com",
          name: "Fieldwork QA 4B",
          enabled: false,
          mappings: [],
          initialReview: { total: 3, items, digest },
        },
        job: {
          enabled: false,
          intervalMinutes: 15,
          state: "off",
          pending: false,
          lastRun: null,
          lastSuccess: null,
          lastBackground: null,
          lastBackgroundSuccess: null,
          retryAt: null,
          error: null,
          trigger: null,
        },
        calendars: [],
        events: [],
        lastSync: null,
        windowStart: null,
        windowEnd: null,
        error: null,
      };
      const submissions: unknown[] = [];
      await page.setViewportSize({ width, height: 980 });
      await page.route("**/*", async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        if (url.origin !== "http://127.0.0.1:3141")
          return url.origin === qa.url ? route.continue() : route.abort();
        if (!url.pathname.startsWith("/api/google/")) return route.continue();
        if (url.pathname === "/api/google/status")
          return route.fulfill({ json: state });
        expect(url.pathname).toBe("/api/google/bidirectional");
        submissions.push(request.postDataJSON());
        if (width === 390)
          return route.fulfill({
            status: 409,
            json: { error: "review_changed" },
          });
        delete state.dedicated!.initialReview;
        state.dedicated!.enabled = true;
        return route.fulfill({ json: { ok: true } });
      });
      await page.goto("/");
      await page.getByLabel("邮箱").fill(qa.credentials("A").email);
      await page.getByLabel("密码").fill(qa.credentials("A").password);
      await page.getByRole("button", { name: "登录", exact: true }).click();
      await expect(page.locator("mark")).toHaveText("Private workspace");
      const menu = page.getByLabel("Open navigation");
      if (await menu.isVisible()) await menu.click();
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      const section = page.getByRole("region", { name: "Dedicated calendar" });
      await expect(section.getByText("Review first sync")).toBeVisible();
      await expect(section.getByRole("checkbox")).toHaveCount(2);
      await expect(section.locator("input:checked")).toHaveCount(0);
      const syncNow = section.getByRole("button", {
        name: "Sync now",
        exact: true,
      });
      await expect(syncNow).toHaveCount(0);
      await expect(
        page
          .getByRole("region", { name: "Automatic calendar sync" })
          .getByRole("checkbox"),
      ).toBeDisabled();
      expect(submissions).toHaveLength(0);
      if (width === 1280) await section.getByRole("checkbox").nth(1).check();
      expect(
        await section.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      if (process.env.FIELDWORK_4D_SCREENSHOTS === "1") {
        const dir = "docs/screenshots/phase-4d";
        await mkdir(dir, { recursive: true });
        await section.screenshot({
          path: dir + "/first-sync-" + width + ".png",
        });
      }
      await section.getByRole("button").click();
      if (width === 1280) await expect(syncNow).toBeEnabled();
      else {
        await expect(
          page.getByText(/calendar or connection changed/),
        ).toBeVisible();
        await expect(syncNow).toHaveCount(0);
      }
      expect(submissions).toEqual([
        {
          operation: "approve",
          confirmed: true,
          digest,
          ids: width === 1280 ? [items[1].id] : [],
        },
      ]);
    },
  );
