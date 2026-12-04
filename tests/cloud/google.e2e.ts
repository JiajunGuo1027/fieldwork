import { expect, test, type Locator } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { loadQA } from "./profile";
import { hkInstant } from "../../lib/calendar";
import { hkDay, offsetDay } from "../../lib/planning";
import type { GoogleCalendar, GoogleStatus } from "../../lib/google-calendar";

test("real QA login with synthetic Google responses: read-only views, selection, refresh and disconnect", async ({
  page,
}) => {
  const qa = loadQA();
  const origin = "http://127.0.0.1:3141";
  await page.setViewportSize({ width: 1440, height: 1000 });
  const day = hkDay(),
    tomorrow = offsetDay(day, 1);
  const calendars: GoogleCalendar[] = [
    {
      id: "lab",
      name: "Lab calendar · QA",
      timeZone: "Asia/Hong_Kong",
      primary: true,
      visible: true,
      busy: true,
    },
    {
      id: "rooms",
      name: "Shared rooms · QA",
      timeZone: "Asia/Hong_Kong",
      primary: false,
      visible: true,
      busy: false,
    },
  ];
  const model: GoogleStatus & { configured: boolean } = {
    configured: true,
    connected: true,
    account: "calendar-qa@example.test",
    scopes: [
      "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
      "https://www.googleapis.com/auth/calendar.events.readonly",
    ],
    lastSync: new Date().toISOString(),
    windowStart: hkInstant(offsetDay(day, -30)),
    windowEnd: hkInstant(offsetDay(day, 90)),
    error: null,
    calendars,
    events: [
      {
        id: "seminar",
        calendarId: "lab",
        title: "Methods seminar",
        start: hkInstant(day + "T10:00"),
        end: hkInstant(day + "T11:00"),
        allDay: false,
        timeZone: "Asia/Hong_Kong",
        transparent: false,
        iCalUID: "seminar@qa",
      },
      {
        id: "week",
        calendarId: "lab",
        title: "Research exchange week",
        start: day,
        end: tomorrow,
        allDay: true,
        timeZone: "Asia/Hong_Kong",
        transparent: true,
      },
      {
        id: "room",
        calendarId: "rooms",
        title: "Equipment reservation",
        start: hkInstant(day + "T10:30"),
        end: hkInstant(day + "T11:30"),
        allDay: false,
        timeZone: "Asia/Hong_Kong",
        transparent: false,
      },
    ],
  };
  let refreshRequests = 0,
    disconnectRequests = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      return url.origin === qa.url ? route.continue() : route.abort();
    }
    if (!url.pathname.startsWith("/api/google/")) return route.continue();
    const action = url.pathname.slice("/api/google/".length);
    expect(route.request().method()).toBe(action === "status" ? "GET" : "POST");
    // Check only presence. Never log a session token on failure.
    expect(Boolean(route.request().headers().authorization)).toBe(true);
    if (action === "status") return route.fulfill({ json: model });
    if (action === "selection") {
      const payload = route.request().postDataJSON() as {
        calendars: Pick<GoogleCalendar, "id" | "visible" | "busy">[];
      };
      for (const updated of payload.calendars) {
        const previous = calendars.find((c) => c.id === updated.id);
        if (!previous) throw Error("Unknown synthetic calendar");
        previous.visible = updated.visible;
        previous.busy = updated.busy;
      }
    } else if (action === "refresh") {
      if (++refreshRequests === 1)
        return route.fulfill({
          status: 503,
          json: { error: "calendar_retry" },
        });
      model.lastSync = new Date().toISOString();
    } else if (action === "disconnect") {
      disconnectRequests++;
      Object.assign(model, {
        connected: false,
        account: null,
        calendars: [],
        events: [],
        scopes: [],
        lastSync: null,
        windowStart: null,
        windowEnd: null,
      });
      return route.fulfill({ json: { revoked: true } });
    } else throw Error("Unexpected Google integration request");
    return route.fulfill({ json: { ok: true } });
  });
  const nav = async (name: string) => {
    const menu = page.getByLabel("Open navigation");
    if (await menu.isVisible()) await menu.click();
    await page
      .getByRole("navigation")
      .getByRole("button", { name, exact: true })
      .click();
  };
  async function shot(name: string, section?: Locator) {
    if (process.env.FIELDWORK_4A_SCREENSHOTS !== "1") return;
    const dir = join(process.cwd(), "docs", "screenshots", "phase-4a");
    await mkdir(dir, { recursive: true });
    if (section) await section.screenshot({ path: join(dir, name + ".png") });
    else await page.screenshot({ path: join(dir, name + ".png") });
  }
  await page.goto("/");
  await page.getByLabel("邮箱").fill(qa.credentials("A").email);
  await page.getByLabel("密码").fill(qa.credentials("A").password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.locator("mark")).toHaveText("Private workspace");
  await nav("Settings");
  const integration = page.getByRole("region", { name: "Integrations" });
  await expect(integration.getByText("calendar-qa@example.test")).toBeVisible();
  await integration
    .getByLabel("Shared rooms · QA · Show", { exact: true })
    .uncheck();
  await integration
    .getByLabel("Shared rooms · QA · Use for planning", { exact: true })
    .check();
  const save = integration.getByRole("button", { name: "Save selection" });
  await save.click();
  await expect(save).toBeDisabled();
  const refresh = integration.getByRole("button", {
    name: "Refresh calendars",
  });
  await refresh.click();
  await expect(integration.getByRole("alert")).toBeVisible();
  await refresh.click();
  await expect(integration.getByRole("alert")).toHaveCount(0);
  await expect(refresh).toBeEnabled();
  expect(refreshRequests).toBe(2);
  await shot("integrations", integration);
  await nav("Calendar");
  const grid = page.getByRole("region", { name: "Calendar grid" });
  await page.getByRole("button", { name: "Day", exact: true }).click();
  const seminar = grid
    .locator(".fc-event")
    .filter({ hasText: "Google · Methods seminar" });
  await expect(seminar).toBeVisible();
  await expect(seminar).not.toHaveClass(
    /fc-event-draggable|fc-event-resizable/,
  );
  await expect(grid.getByText(/Equipment reservation/)).toHaveCount(0);
  await shot("calendar");
  await seminar.click();
  const detail = page.getByRole("dialog", { name: "Methods seminar" });
  await expect(detail.getByText("Google Calendar · Read only")).toBeVisible();
  await expect(detail.getByRole("button")).toHaveCount(1);
  await detail.getByRole("button", { name: "Close / 关闭" }).click();
  await nav("Today");
  const schedule = page.getByRole("region", { name: "Today’s schedule" });
  await expect(schedule.getByText("Methods seminar")).toBeVisible();
  await expect(schedule.getByText("Research exchange week")).toBeVisible();
  await expect(schedule.getByText("Equipment reservation")).toHaveCount(0);
  // 10:00–11:00 and a hidden busy room from 10:30–11:30 occupy only 90 minutes.
  await expect(schedule.getByText("Google busy time")).toContainText("90 min");
  await shot("today", schedule);
  await schedule.getByRole("button", { name: /Methods seminar/ }).click();
  await expect(detail).toBeVisible();
  await detail.getByRole("button").click();
  await nav("Settings");
  page.once("dialog", (dialog) => dialog.accept());
  await integration.getByRole("button", { name: "Disconnect account" }).click();
  await expect(
    integration.getByRole("button", { name: "Connect Google account" }),
  ).toBeEnabled();
  expect(disconnectRequests).toBe(1);
  await nav("Today");
  await expect(schedule.getByText("Methods seminar")).toHaveCount(0);
});
