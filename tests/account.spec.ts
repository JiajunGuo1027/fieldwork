import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import path from "node:path";

test("private workspace survives reload and a new login", async ({ page }) => {
  const key = process.env.FIELDWORK_TEST_PUBLIC_KEY;
  test.skip(
    !key,
    "Requires the dedicated local Auth stack and a local-configured build",
  );
  const url = "http://127.0.0.1:55431";
  const api = createClient(url, key!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const email = crypto.randomUUID() + "@example.test",
    password = crypto.randomUUID();
  const account = await api.auth.signUp({ email, password });
  expect(account.error?.message).toBeUndefined();
  expect(account.data.session).toBeTruthy();
  await page.route("**/*", (route) =>
    [url, "http://127.0.0.1:3137"].includes(
      new URL(route.request().url()).origin,
    )
      ? route.continue()
      : route.abort(),
  );
  await page.goto("/");
  async function login() {
    await page.getByLabel("邮箱").fill(email);
    await page.getByLabel("密码").fill(password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.locator("mark")).toHaveText("Private workspace");
  }
  await login();
  await expect(page.locator(".metric b").first()).toHaveText("0/0");
  await page
    .locator("nav")
    .getByRole("button", { name: "Research", exact: true })
    .click();

  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Calibration");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".researchProject")).toContainText("Calibration");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await page.getByLabel("Task title").fill("Check repeatability");
  await page
    .getByLabel("Project", { exact: true })
    .selectOption({ label: "Calibration" });
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(page.locator(".taskrow")).toContainText("Check repeatability");
  await page.reload();
  await expect(page.locator(".metric b").first()).toHaveText("0/1");
  if (process.env.FIELDWORK_SCREENSHOTS)
    await page.screenshot({
      path: path.join(process.env.FIELDWORK_SCREENSHOTS, "03-test-account.png"),
      fullPage: true,
    });
  await page.locator("nav").getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await login();
  await expect(
    page.getByRole("button", { name: "Pin Check repeatability", exact: true }),
  ).toBeVisible();
});
