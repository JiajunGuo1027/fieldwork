import { test, expect } from "@playwright/test";
import path from "node:path";
test("entry, explicit demo, responsive navigation and session-only edits", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "个人研究工作区" }),
  ).toBeVisible();
  if (process.env.FIELDWORK_SCREENSHOTS)
    await page.screenshot({
      path: path.join(process.env.FIELDWORK_SCREENSHOTS, "01-entry.png"),
    });
  await page.getByRole("button", { name: "体验 Demo" }).click();
  await expect(page.getByText("Demo data", { exact: true })).toBeVisible();
  if (process.env.FIELDWORK_SCREENSHOTS)
    await page.screenshot({
      path: path.join(process.env.FIELDWORK_SCREENSHOTS, "02-demo.png"),
      fullPage: true,
    });
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await page.getByLabel("Task title").fill("Phase 2A review");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(page.getByText("Phase 2A review")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Open navigation").click();
  await page.locator("nav").getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Interface language").selectOption("zh");
  await expect(
    page.getByRole("heading", { name: "设置", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.getByRole("button", { name: "退出演示" }).click();
  await expect(
    page.getByRole("heading", { name: "个人研究工作区" }),
  ).toBeVisible();
});

test("demo supports inline hierarchy editing without a cloud session", async ({
  page,
}) => {
  page.setDefaultTimeout(6000);
  await page.goto("/");
  await page.getByRole("button", { name: "体验 Demo" }).click();
  await page.locator("nav").getByRole("button", { name: "Research" }).click();
  const card = page.locator(".researchProject").first();
  await card.getByRole("button", { name: "+ Milestone", exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Title", { exact: true }).fill("Repeatability pilot");
  await form.getByRole("button", { name: "Save changes" }).click();
  const milestone = card.locator(".milestoneBranch").first();
  await milestone.getByRole("button", { name: "+ Task", exact: true }).click();
  await form.getByLabel("Title", { exact: true }).fill("Collect samples");
  await form.getByLabel("Priority", { exact: true }).selectOption("P1");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(milestone.locator(".managerRow")).toContainText(
    "Collect samples",
  );
  const nav = (name: string) =>
    page.locator("nav").getByRole("button", { name, exact: true }).click();
  const row = (title: string) =>
    page.locator(".managerRow").filter({
      has: page.getByRole("button", { name: title, exact: true }),
    });
  await row("Collect samples")
    .getByRole("button", { name: "+ Subtask" })
    .click();
  await form.getByLabel("Title", { exact: true }).fill("Check labels");
  await form.getByRole("button", { name: "Save changes" }).click();
  await nav("Tasks");
  await expect(row("Collect samples")).toHaveCount(0);
  await expect(row("Check labels")).toHaveCount(0);
  await page.getByLabel("Quick task title").fill("Book train tickets");
  await page.getByRole("button", { name: "Quick add", exact: true }).click();
  await row("Book train tickets")
    .getByRole("button", { name: "+ Subtask" })
    .click();
  await form.getByLabel("Title", { exact: true }).fill("Check ticket price");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(row("Check ticket price")).toBeVisible();
  await page.getByLabel("Search tasks").fill("Check");
  await expect(row("Check ticket price")).toBeVisible();
  await expect(row("Book train tickets")).toHaveCount(0);
  await expect(row("Check labels")).toHaveCount(0);
  await nav("Research");
  await expect(row("Check labels")).toBeVisible();
  await expect(row("Book train tickets")).toHaveCount(0);
  await expect(row("Check ticket price")).toHaveCount(0);
  await nav("Tasks");
  await page.keyboard.press("Control+k");
  await form.getByLabel("Search workspace").fill("Check labels");
  await form.getByText("Check labels", { exact: true }).click();
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue(
    "Check labels",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("h1")).toHaveText("Research");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await form.getByLabel("Task title").fill("Check project assignment");
  await form.getByLabel("Project", { exact: true }).selectOption({ index: 1 });
  await form.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Research");
  await expect(row("Check project assignment")).toBeVisible();
});

test("calendar demo saves weekend preferences, supports Chinese dark mode and form-based planning", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "体验 Demo" }).click();
  const nav = (s: string) =>
    page.locator("nav").getByRole("button", { name: s, exact: true }).click();
  await nav("Settings");
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await page.getByLabel("Interface language").selectOption("zh");
  await nav("日历");
  const grid = page.locator(".calendarGrid");
  await expect(grid.locator(".fc-timeGridWeek-view")).toBeVisible();
  await page.getByRole("button", { name: "日历设置", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("显示周末").uncheck();
  await dialog.getByRole("button", { name: "保存设置" }).click();
  await expect(grid.locator(".fc-col-header-cell")).toHaveCount(5);
  await page.getByRole("button", { name: "新建日程", exact: true }).click();
  await dialog.getByLabel("标题", { exact: true }).fill("合成排程");
  page.on("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: "保存日程" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "月", exact: true }).click();
  await expect(grid.locator(".fc-dayGridMonth-view")).toBeVisible();
  await nav("设置");
  await expect(
    page.getByRole("button", { name: "深色", exact: true }),
  ).toBeVisible();
});

test("narrow demo persists focus between views and switches the weekly planning context", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "体验 Demo" }).click();
  const region = page.getByRole("region", {
    name: "Today’s focus",
    exact: true,
  });
  await region.getByLabel("Focus task").selectOption({ index: 1 });
  await region.getByRole("button", { name: "Pin task" }).click();
  await expect(region).toContainText("1 pinned");
  await page.getByLabel("Next day", { exact: true }).click();
  await expect(region).toContainText("0 pinned");
  await expect(region).toContainText("Continue from yesterday");
  await page.getByLabel("Previous day", { exact: true }).click();
  await expect(region).toContainText("1 pinned");
  const weekly = page.getByRole("region", { name: "This week" });
  await weekly
    .getByLabel("Weekly goal", { exact: true })
    .fill("Compare results");
  await weekly.getByRole("button", { name: "Add goal" }).click();
  await expect(weekly.locator(".goalRow")).toHaveText(/Compare results/);
  await weekly.getByLabel("Next week").click();
  await expect(weekly.locator(".goalRow")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
