import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { loadQA } from "./profile";

test("project and independent trees stay separate across moves, filters, archive and reload", async ({
  page,
}) => {
  const qa = loadQA();
  const db = createClient(qa.url, qa.key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data } = await db.auth.signInWithPassword(qa.credentials("A"));
  expect(data.user?.email).toBe("fieldwork-qa-regression-a@example.test");
  const [project, root, child, independent] = Array.from({ length: 4 }, () =>
    crypto.randomUUID(),
  );
  const prefix = project.slice(0, 8);
  const title = (suffix: string) => prefix + " " + suffix;
  const row = (suffix: string) =>
    page.locator(".managerRow").filter({
      has: page.getByRole("button", { name: title(suffix), exact: true }),
    });
  const nav = async (name: string) => {
    const menu = page.getByLabel("Open navigation");
    if (await menu.isVisible()) await menu.click();
    await page
      .locator("nav")
      .getByRole("button", { name, exact: true })
      .click();
  };
  const move = async (destination: string) => {
    await row("group").getByRole("button", { name: "Move tree" }).click();
    await page.getByLabel("Destination").selectOption(destination);
    await page.getByRole("button", { name: "Move subtree" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await page.route("**/*", (route) =>
    ["http://127.0.0.1:3141", qa.url].includes(
      new URL(route.request().url()).origin,
    )
      ? route.continue()
      : route.abort(),
  );
  try {
    await db
      .from("projects")
      .insert({ id: project, title: title("research") })
      .throwOnError();
    await db
      .from("tasks")
      .insert([
        { id: root, title: title("group"), project_id: project },
        {
          id: child,
          title: title("detail"),
          project_id: project,
          parent_id: root,
        },
        { id: independent, title: title("personal") },
      ])
      .throwOnError();
    await page.goto("/");
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.locator("mark")).toHaveText("QA workspace");
    await nav("Tasks");
    await expect(row("personal")).toBeVisible();
    await expect(row("group")).toHaveCount(0);
    await expect(row("detail")).toHaveCount(0);
    await nav("Research");
    await expect(row("personal")).toHaveCount(0);
    await expect(row("detail")).toBeVisible();
    await move("");
    await expect(page.locator("h1")).toHaveText("Tasks");
    await expect(row("group")).toBeVisible();
    await page.getByLabel("Search tasks").fill(title("detail"));
    await expect(row("detail")).toBeVisible();
    await expect(row("group")).toHaveCount(0);
    await page.reload();
    await nav("Tasks");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(row("detail")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await row("group")
      .getByRole("button", { name: "Archive", exact: true })
      .click();
    await expect(row("detail")).toHaveCount(0);
    await page.getByLabel("Archived tasks").check();
    await expect(row("detail")).toBeVisible();
    await row("group")
      .getByRole("button", { name: "Restore", exact: true })
      .click();
    await expect(row("detail")).toHaveCount(0);
    await page.getByLabel("Archived tasks").uncheck();
    await move("p:" + project);
    await expect(page.locator("h1")).toHaveText("Research");
    await expect(row("detail")).toBeVisible();
    await expect(row("personal")).toHaveCount(0);
    await nav("Tasks");
    await expect(row("detail")).toHaveCount(0);
    await expect(row("personal")).toBeVisible();
    const persisted = await db
      .from("tasks")
      .select("parent_id,project_id")
      .eq("id", child)
      .single()
      .throwOnError();
    expect(persisted.data).toEqual({ parent_id: root, project_id: project });
  } finally {
    await db
      .from("tasks")
      .delete()
      .in("id", [root, child, independent])
      .throwOnError();
    await db.from("projects").delete().eq("id", project).throwOnError();
    await db.auth.signOut({ scope: "local" });
  }
});
