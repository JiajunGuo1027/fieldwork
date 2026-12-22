import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { loadQA } from "./profile";

test("research tree and task list share durable records, protected relationships and portable backups", async ({
  page,
}) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(12000);
  const qa = loadQA(),
    api = () =>
      createClient(qa.url, qa.key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
  const a = api(),
    b = api();
  const owner = async (c: typeof a, who: "A" | "B") => {
    const r = await c.auth.signInWithPassword(qa.credentials(who));
    if (!r.data.user) throw Error("QA login failed");
    return r.data.user.id;
  };
  const A = await owner(a, "A"),
    B = await owner(b, "B");
  expect(A).not.toBe(B);
  const snapshot = async (c: typeof a) =>
    (await c.rpc("workspace_snapshot").throwOnError()).data;
  for (const c of [a, b]) {
    const w = await snapshot(c);
    for (const k of [
      "projects",
      "tasks",
      "milestones",
      "dependencies",
      "blocks",
      "suggestions",
    ])
      expect(w[k]).toEqual([]);
  }
  const token = crypto.randomUUID().slice(0, 8),
    project = "Precision calibration · " + token,
    quick = "Prepare reference dataset · " + token;
  const milestone = "Pilot measurements",
    parent = "Validate sensor alignment",
    child = "Compare repeatability";
  const snapDir = process.env.FIELDWORK_RESEARCH_SCREENSHOTS;
  async function screenshot(name: string) {
    if (snapDir) {
      await mkdir(snapDir, { recursive: true });
      await page.screenshot({ path: path.join(snapDir, name), fullPage: true });
    }
  }
  await page.route("**/*", (route) =>
    ["http://127.0.0.1:3141", qa.url].includes(
      new URL(route.request().url()).origin,
    )
      ? route.continue()
      : route.abort(),
  );
  const login = async () => {
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.locator("mark")).toHaveText("QA workspace");
  };
  async function nav(name: string) {
    const btn = page.locator("nav").getByRole("button", { name, exact: true });
    const menu = page.getByLabel("Open navigation");
    if (await menu.isVisible()) await menu.click();
    await btn.click();
  }
  const dialog = page.getByRole("dialog"),
    button = (name: string) => page.getByRole("button", { name, exact: true });
  async function title(name: string) {
    await dialog.getByLabel("Title", { exact: true }).fill(name);
  }
  async function save() {
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 12000 });
  }
  const row = (name: string) =>
    page.locator(".managerRow").filter({ has: button(name) });
  async function remove(buttonScope: ReturnType<typeof page.locator>) {
    page.once("dialog", (d) => d.accept());
    await buttonScope
      .getByRole("button", { name: "Delete", exact: true })
      .click();
  }
  const legacyId = crypto.randomUUID();
  try {
    // A genuine v1 payload with no new fields.
    await b
      .rpc("restore_workspace", {
        expected_owner: B,
        backup: {
          version: 1,
          projects: [
            {
              id: legacyId,
              title: "Legacy fixture",
              objective: "",
              created_at: "2026-01-01T00:00:00Z",
            },
          ],
          tasks: [],
          blocks: [],
          suggestions: [],
          preferences: { locale: "en", theme: "light" },
        },
      })
      .throwOnError();
    expect((await snapshot(b)).projects[0].description).toBe("");
    await b.from("projects").delete().eq("id", legacyId).throwOnError();
    await page.goto("/");
    await login();
    await nav("Tasks");
    await page.getByLabel("Quick task title").fill(quick);
    await button("Quick add").click();
    await expect(button(quick)).toBeVisible();
    await nav("Research");
    await expect(row(quick)).toHaveCount(0);
    await button("Create project").click();
    await title(project);
    await dialog
      .getByLabel("Research objective")
      .fill(
        "Estimate repeatability across three independent measurement sessions.",
      );
    await dialog.getByLabel("Description").fill("Synthetic QA project");
    await save();
    const card = page.locator(".researchProject").filter({ hasText: project });
    await card
      .getByRole("button", { name: "+ Milestone", exact: true })
      .click();
    await title(milestone);
    await dialog.getByLabel("Milestone deadline").fill("2027-01-18");
    await save();
    const m = card.locator(".milestoneBranch");
    await m.getByRole("button", { name: "+ Task", exact: true }).click();
    await title(parent);
    await dialog.getByLabel("Priority", { exact: true }).selectOption("P1");
    await save();
    await row(parent).getByRole("button", { name: "+ Subtask" }).click();
    await title(child);
    await dialog
      .getByLabel("Status", { exact: true })
      .selectOption("Waiting / Blocked");
    await dialog.getByLabel("Deadline precision").selectOption("time");
    await dialog.getByLabel("Deadline · Hong Kong").fill("2027-01-12T00:05");
    await dialog.getByLabel("Estimated minutes").fill("45");
    await dialog.getByLabel("Actual minutes").fill("15");
    await dialog
      .getByLabel("Notes / experiment log")
      .fill("Compare three independent trials.");
    await dialog
      .getByLabel("Reference links · one per line")
      .fill("https://example.org/reference");
    await dialog.getByLabel(quick, { exact: true }).check();
    await save();
    await expect(row(child)).toContainText("Waiting on");
    await expect(card.locator(".leafProgress").first()).toHaveText("0/1");
    await button("Collapse " + milestone).click();
    await expect(button(child)).toHaveCount(0);
    await button("Expand " + milestone).click();
    await screenshot("01-research-desktop.png");
    const w = await snapshot(a),
      task = w.tasks.find((t: { title: string }) => t.title === child),
      root = w.tasks.find((t: { title: string }) => t.title === parent);
    expect(Date.parse(task.due_at)).toBe(Date.parse("2027-01-11T16:05:00Z"));
    expect(task.due).toBeNull();
    expect(task.parent_id).toBe(root.id);
    expect(
      (await a.from("tasks").update({ parent_id: task.id }).eq("id", root.id))
        .error?.message,
    ).toContain("cycle");
    expect(
      (
        await a.from("task_dependencies").insert({
          task_id: w.dependencies[0].requires_id,
          requires_id: task.id,
        })
      ).error?.message,
    ).toContain("cycle");
    expect(
      (
        await b
          .from("tasks")
          .insert({ title: "Foreign child", parent_id: root.id })
      ).error?.code,
    ).toBe("23503");
    expect(
      (
        await b
          .from("milestones")
          .update({ title: "Other" })
          .eq("id", task.milestone_id)
          .select()
      ).data,
    ).toEqual([]);
    expect((await b.from("task_dependencies").select()).data).toEqual([]);
    const other = crypto.randomUUID();
    await b.from("tasks").insert({ id: other, title: quick }).throwOnError();
    expect(
      (
        await b
          .from("task_dependencies")
          .insert({ task_id: other, requires_id: task.id })
      ).error?.code,
    ).toBe("23503");
    await b.from("tasks").delete().eq("id", other).throwOnError();
    await nav("Deadlines");
    await expect(
      page.locator(".deadline").filter({ hasText: child }),
    ).toContainText("Jan");
    await nav("Today");
    await expect(page.locator(".metric b").first()).toHaveText("0/3");
    await nav("Tasks");
    await screenshot("02-tasks-desktop.png");
    await expect(row(quick)).toBeVisible();
    await expect(row(parent)).toHaveCount(0);
    await expect(row(child)).toHaveCount(0);
    await expect(page.getByLabel("Filter by project")).toHaveCount(0);
    await page.getByLabel("Search tasks").fill("repeatability");
    await page.getByLabel("Filter by status").selectOption("Waiting / Blocked");
    await page.getByLabel("Filter by priority").selectOption("P2");
    await page.getByLabel("Filter by deadline").selectOption("dated");
    await expect(page.locator(".managerRow")).toHaveCount(0);
    await nav("Research");
    await button("Toggle completion for " + child).click();
    await expect(card.locator(".leafProgress").first()).toHaveText("1/1");
    await page.reload();
    await nav("Research");
    await expect(card.locator(".leafProgress").first()).toHaveText("1/1");
    await nav("Settings");
    await button("Sign out").click();
    await login();
    await nav("Research");
    await expect(card.locator(".leafProgress").first()).toHaveText("1/1");
    await page.setViewportSize({ width: 390, height: 844 });
    await screenshot("03-research-mobile.png");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await nav("Tasks");
    await screenshot("04-tasks-mobile.png");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(row(child)).toHaveCount(0);
    await page.getByLabel("Sort tasks").selectOption("manual");
    await expect(page.locator(".recordTitle").first()).toHaveText(quick);
    await nav("Research");
    await button(child).click();
    await dialog.getByLabel("Display order · lower first").fill("-5");
    await dialog
      .getByLabel("Status", { exact: true })
      .selectOption("In Progress");
    await save();
    await row(child)
      .getByRole("button", { name: "Archive", exact: true })
      .click();
    await expect(button(child)).toHaveCount(0);
    await nav("Tasks");
    await page.getByLabel("Archived tasks").check();
    await expect(row(child)).toHaveCount(0);
    await nav("Research");
    await page.getByLabel("Include archived").check();
    await row(child)
      .getByRole("button", { name: "Restore", exact: true })
      .click();
    await expect(row(child).getByRole("button", { name: "Archive", exact: true })).toBeVisible();
    await page.getByLabel("Include archived").uncheck();
    await expect(row(child)).toBeVisible();
    const backup = await snapshot(a);
    const edited = backup.tasks.find((t: { id: string }) => t.id === task.id);
    expect(edited).toMatchObject({
      sort_order: -5,
      status: "In Progress",
      estimated_minutes: 45,
      actual_minutes: 15,
      notes: "Compare three independent trials.",
      reference_links: ["https://example.org/reference"],
    });

    expect(
      backup.tasks.find((t: { id: string }) => t.id === task.id).completed_at,
    ).toBeNull();
    await b
      .rpc("restore_workspace", { expected_owner: B, backup })
      .throwOnError();
    expect(await snapshot(b)).toEqual(backup);
    await remove(row(child));
    await expect(button(child)).toHaveCount(0);
    await nav("Research");
    await remove(row(parent));
    await expect(button(parent)).toHaveCount(0);
    await m
      .locator(".branchHead")
      .getByRole("button", { name: "Archive", exact: true })
      .click();
    await expect(m).toHaveCount(0);
    await page.getByLabel("Include archived").check();
    await m
      .locator(".branchHead")
      .getByRole("button", { name: "Restore", exact: true })
      .click();
    await page.getByLabel("Include archived").uncheck();
    await expect(m).toBeVisible();
    await m
      .locator(".branchHead")
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    await title("Pilot reviewed");
    await save();
    await remove(m.locator(".branchHead"));
    await expect(m).toHaveCount(0);
    await card
      .locator(".branchHead")
      .first()
      .getByRole("button", { name: "Archive", exact: true })
      .click();
    await expect(card).toHaveCount(0);
    await page.getByLabel("Include archived").check();
    await card
      .locator(".branchHead")
      .first()
      .getByRole("button", { name: "Restore", exact: true })
      .click();
    await page.getByLabel("Include archived").uncheck();
    await expect(card).toBeVisible();
    await card
      .locator(".branchHead")
      .first()
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    await dialog.getByLabel("Project status").selectOption("Completed");
    await save();
    await remove(card.locator(".branchHead").first());
    await expect(card).toHaveCount(0);
    expect(await snapshot(b)).toEqual(backup);
  } finally {
    // Scope cleanup to this run's UUID-tagged project and independently created task.
    for (const c of [a, b]) {
      const w = await snapshot(c),
        p = w.projects.find((x: { title: string }) => x.title === project);
      const ts = w.tasks.filter(
        (x: { title: string; project_id: string }) =>
          x.title === quick || (p && x.project_id === p.id),
      );
      if (ts.length)
        await c
          .from("tasks")
          .delete()
          .in(
            "id",
            ts.map((x: { id: string }) => x.id),
          )
          .throwOnError();
      if (p) {
        await c
          .from("milestones")
          .delete()
          .eq("project_id", p.id)
          .throwOnError();
        await c.from("projects").delete().eq("id", p.id).throwOnError();
      }
      await c.from("projects").delete().eq("id", legacyId).throwOnError();
    }
  }
});
