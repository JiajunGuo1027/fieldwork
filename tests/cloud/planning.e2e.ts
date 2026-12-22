import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { loadQA } from "./profile";
import { civilDay, focusIds, monday, weekPlan } from "../../lib/planner";
import { hkInstant } from "../../lib/calendar";
import { offsetDay } from "../../lib/planning";
import type { Workspace } from "../../lib/workspace";

test("daily decisions, risk, weekly goals and v4 restore across real QA accounts", async ({
  page,
}) => {
  test.setTimeout(220000);
  page.setDefaultTimeout(10000);
  const qa = loadQA();
  expect(qa.url).toBe("https://mfpaslmieuhdradwvynv.supabase.co");
  const client = () =>
    createClient(qa.url, qa.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  const a = client(),
    b = client(),
    owners: string[] = [];
  for (const [c, id] of [
    [a, "A"],
    [b, "B"],
  ] as const) {
    const r = await c.auth.signInWithPassword(qa.credentials(id));
    if (!r.data.user) throw Error("QA authentication failed");
    owners.push(r.data.user.id);
  }
  const [A, B] = owners;
  expect(A).not.toBe(B);
  const snap = async (c = a): Promise<Workspace> =>
    (await c.rpc("workspace_snapshot").throwOnError()).data;
  const empty = await snap();
  for (const c of [a, b]) {
    const w = await snap(c);
    for (const k of [
      "projects",
      "tasks",
      "blocks",
      "suggestions",
      "milestones",
      "categories",
      "exceptions",
      "dependencies",
      "focus",
      "goals",
    ] as const)
      expect(w[k]).toEqual([]);
    expect(w.preferences).toEqual({ locale: "en", theme: "light" });
  }
  const id = () => crypto.randomUUID(),
    pid = id(),
    mid = id(),
    ids = Array.from({ length: 6 }, id),
    blockIds = Array.from({ length: 4 }, id),
    legacy = id(),
    tag = pid.slice(0, 8);
  const today = civilDay(Date.now()),
    yesterday = offsetDay(today, -1),
    tomorrow = offsetDay(today, 1),
    week = monday(today);
  const titles = [
      "Compare sensor traces",
      "Draft experiment protocol",
      "Review instrument booking",
      "Confirm reference sample",
      "Close pilot run",
      "Triage drift measurements",
    ],
    goal = "Validate calibration repeatability",
    independent = "Independent objective " + tag;
  const btn = (s: string) => page.getByRole("button", { name: s, exact: true });
  async function nav(s: string) {
    const menu = page.getByLabel("Open navigation");
    if (await menu.isVisible()) await menu.click();
    await page
      .locator("nav")
      .getByRole("button", { name: s, exact: true })
      .click();
  }
  async function login() {
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await btn("登录").click();
    await expect(page.locator("mark")).toHaveText("QA workspace");
  }
  const focus = page.getByRole("region", {
      name: "Today’s focus",
      exact: true,
    }),
    weekly = page.getByRole("region", { name: "This week", exact: true }),
    sched = page.getByRole("region", { name: "Today’s schedule", exact: true });
  const pin = async (i: number) => {
    await focus.getByLabel("Focus task").selectOption(ids[i]);
    await focus.getByRole("button", { name: "Pin task", exact: true }).click();
    await expect(
      focus.getByRole("button", { name: "Unpin " + titles[i], exact: true }),
    ).toBeVisible();
  };
  async function shot(filename: string, section?: typeof focus) {
    const dir = process.env.FIELDWORK_PLANNING_SCREENSHOTS;
    if (!dir) return;
    await mkdir(dir, { recursive: true });
    if (section) await section.screenshot({ path: path.join(dir, filename) });
    else {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(dir, filename), fullPage: true });
    }
  }
  await page.route("**/*", (r) =>
    ["http://127.0.0.1:3141", qa.url].includes(
      new URL(r.request().url()).origin,
    )
      ? r.continue()
      : r.abort(),
  );
  page.on("dialog", (d) => d.accept());
  try {
    const old = { ...empty, version: 3, projects: [], tasks: [], blocks: [] };
    const { focus: unusedFocus, goals: unusedGoals, ...v3 } = old;
    await b
      .rpc("restore_workspace", {
        expected_owner: B,
        backup: {
          ...v3,
          projects: [
            {
              id: legacy,
              title: "Legacy project",
              objective: "",
              created_at: new Date().toISOString(),
              description: "",
              color: "#476954",
              status: "Active",
              archived_at: null,
              sort_order: 0,
            },
          ],
        },
      })
      .throwOnError();
    expect((await snap(b)).goals).toEqual([]);
    await b.from("projects").delete().eq("id", legacy).throwOnError();
    await a
      .from("projects")
      .insert({ id: pid, title: "Optical calibration", color: "#487969" })
      .throwOnError();
    await a
      .from("milestones")
      .insert({ id: mid, project_id: pid, title: "Pilot validation" })
      .throwOnError();
    await a
      .from("tasks")
      .insert(
        titles.map((title, i) => ({
          id: ids[i],
          title,
          project_id: pid,
          milestone_id: mid,
          priority: ["P1", "P2", "P1", "P0", "P2", "P0"][i],
          status: [
            "In Progress",
            "Not Started",
            "Waiting / Blocked",
            "Not Started",
            "Completed",
            "Not Started",
          ][i],
          due: [today, null, yesterday, null, yesterday, null][i],
          due_at: i === 5 ? hkInstant(tomorrow + "T12:00") : null,
          estimated_minutes: i === 2 ? null : 120,
          actual_minutes: i === 5 ? 15 : 0,
        })),
      )
      .throwOnError();
    await a
      .from("task_dependencies")
      .insert({ task_id: ids[5], requires_id: ids[3] })
      .throwOnError();
    await a
      .from("scheduled_blocks")
      .insert([
        {
          id: blockIds[0],
          title: "Overnight acquisition",
          starts_at: hkInstant(yesterday + "T23:30"),
          ends_at: hkInstant(today + "T00:30"),
          task_id: null,
          category: "Research",
          all_day: false,
          recurrence_rule: null,
        },
        {
          id: blockIds[1],
          title: "Calibration session",
          starts_at: hkInstant(today + "T10:00"),
          ends_at: hkInstant(today + "T11:00"),
          task_id: ids[0],
          category: "Research",
          all_day: false,
          recurrence_rule: "FREQ=DAILY;COUNT=2",
        },
        {
          id: blockIds[2],
          title: "Methods review",
          starts_at: hkInstant(today + "T10:30"),
          ends_at: hkInstant(today + "T11:30"),
          task_id: ids[1],
          category: "Academic",
          all_day: false,
          recurrence_rule: null,
        },
        {
          id: blockIds[3],
          title: "Lab access",
          starts_at: hkInstant(today),
          ends_at: hkInstant(tomorrow),
          task_id: null,
          category: "Other",
          all_day: true,
          recurrence_rule: null,
        },
      ])
      .throwOnError();
    await a
      .rpc("set_daily_focus", {
        expected_owner: A,
        focus_day: yesterday,
        previous_ids: [],
        task_ids: [ids[1]],
      })
      .throwOnError();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    await login();
    await expect(focus).toContainText("0 pinned");
    await expect(focus).toContainText("Continue from yesterday");
    await expect(sched).toContainText("1590 min");
    await expect(sched).toContainText("1440 min");
    await pin(0);
    await focus
      .getByRole("button", { name: "Pin " + titles[1], exact: true })
      .click();
    await expect(
      focus.getByRole("button", { name: "Unpin " + titles[1] }),
    ).toBeVisible();
    await pin(3);
    await pin(5);
    expect(focusIds(await snap(), today)).toEqual([
      ids[0],
      ids[1],
      ids[3],
      ids[5],
    ]);
    await focus.getByRole("button", { name: "Move up " + titles[1] }).click();
    await expect
      .poll(async () => focusIds(await snap(), today)[0])
      .toBe(ids[1]);
    await focus.getByRole("button", { name: "Unpin " + titles[3] }).click();
    await expect
      .poll(async () => focusIds(await snap(), today))
      .toEqual([ids[1], ids[0], ids[5]]);
    expect(
      (
        await a.rpc("set_daily_focus", {
          expected_owner: A,
          focus_day: today,
          previous_ids: [],
          task_ids: [],
        })
      ).error?.message,
    ).toContain("changed");
    expect(
      (
        await a.rpc("set_daily_focus", {
          expected_owner: A,
          focus_day: today,
          previous_ids: [ids[1], ids[0], ids[5]],
          task_ids: [ids[1], ids[1]],
        })
      ).error?.code,
    ).toBe("23505");
    expect(focusIds(await snap(), today)).toHaveLength(3);
    await focus
      .getByRole("button", { name: "Toggle completion for " + titles[0] })
      .click();
    await expect(
      focus.getByRole("button", { name: "Toggle completion for " + titles[0] }),
    ).toHaveAttribute("aria-pressed", "true");
    await nav("Tasks");
    await expect(btn("Toggle completion for " + titles[0])).toHaveCount(0);
    await nav("Research");
    await expect(btn("Toggle completion for " + titles[0])).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await nav("Today");
    await page.getByLabel("Planning date").fill(tomorrow);
    await expect(focus).toContainText("0 pinned");
    await expect(sched).toContainText("Calibration session");
    await expect(sched).not.toContainText("Methods review");
    await sched.getByRole("button", { name: /Calibration session/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName("Edit event");
    await dialog
      .getByLabel("Title", { exact: true })
      .fill("Repeat calibration");
    await dialog.getByRole("button", { name: "Save event" }).click();
    await expect(dialog).toHaveCount(0);
    await nav("Today");
    await expect(sched).toContainText("Repeat calibration");
    await page.getByLabel("Planning date").fill(today);
    await weekly.getByLabel("Weekly goal", { exact: true }).fill(goal);
    await weekly.getByLabel("Goal link").selectOption("milestone_id:" + mid);
    await weekly.getByRole("button", { name: "Add goal" }).click();
    await expect(weekly.locator(".goalRow")).toContainText("Pilot validation");
    await weekly.getByRole("button", { name: "Edit goal" }).click();
    await weekly.getByLabel("Goal link").selectOption("task_id:" + ids[5]);
    await weekly.getByRole("button", { name: "Save goal" }).click();
    await expect(weekly.locator(".goalRow")).toContainText(titles[5]);
    await weekly.getByRole("button", { name: "Edit goal" }).click();
    await weekly.getByLabel("Goal link").selectOption("project_id:" + pid);
    await weekly.getByRole("button", { name: "Save goal" }).click();
    await expect(weekly.locator(".goalRow")).toContainText(
      "Optical calibration",
    );
    await weekly.getByRole("button", { name: "Next week" }).click();
    await expect(weekly.locator(".goalRow")).toHaveCount(0);
    await weekly.getByLabel("Weekly goal", { exact: true }).fill(independent);
    await weekly.getByRole("button", { name: "Add goal" }).click();
    await expect(weekly.locator(".goalRow")).toHaveCount(1);
    await weekly.getByRole("button", { name: "Delete goal" }).click();
    await expect(weekly.locator(".goalRow")).toHaveCount(0);
    await weekly.getByRole("button", { name: "Previous week" }).click();
    await expect(weekly.locator(".goalRow")).toContainText(goal);
    expect(weekPlan(await snap(), week).completed.map((t) => t.id)).toContain(
      ids[0],
    );
    await shot("03-weekly.png", weekly);
    await shot("01-today.png");
    await nav("Deadlines");
    const group = (name: string) =>
      page.getByRole("region", { name, exact: true });
    await expect(group("Completed")).toContainText(titles[0]);
    await expect(group("Completed").locator("[data-reason]")).toHaveCount(0);
    await expect(group("Overdue")).toContainText(titles[2]);
    await expect(
      group("Overdue").locator('[data-reason="unknown"]'),
    ).toBeVisible();
    const card = group("Next 7 days")
      .locator(".plannerDeadline")
      .filter({ hasText: titles[5] });
    await expect(card.locator('[data-reason="prerequisite"]')).toBeVisible();
    await expect(card.locator('[data-reason="shortPlan"]')).toBeVisible();
    await card.getByRole("button", { name: "Adjust remaining work" }).click();
    await card.getByLabel("Manual remaining minutes").fill("75");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await snap()).tasks.find((t) => t.id === ids[5])?.remaining_minutes,
      )
      .toBe(75);
    await page.getByLabel("Search deadlines").fill("drift");
    await page.getByLabel("Deadline project").selectOption(pid);
    await page.getByLabel("Deadline priority").selectOption("P0");
    await page.getByLabel("Deadline status").selectOption("Not Started");
    await page.getByLabel("Date order").selectOption("desc");
    await expect(page.locator(".plannerDeadline")).toHaveCount(1);
    await page.getByLabel("Search deadlines").fill("");
    for (const label of [
      "Deadline project",
      "Deadline priority",
      "Deadline status",
    ])
      await page.getByLabel(label).selectOption("");
    await shot("02-deadlines.png");
    await page.reload();
    await expect(focus).toContainText("3 pinned");
    await expect(weekly.locator(".goalRow")).toContainText(goal);
    await nav("Settings");
    await btn("Sign out").click();
    await login();
    await expect(focus).toContainText("3 pinned");
    await page.setViewportSize({ width: 390, height: 844 });
    await focus.getByRole("button", { name: "Move down " + titles[1] }).click();
    await expect
      .poll(async () => focusIds(await snap(), today)[0])
      .toBe(ids[0]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await shot("04-mobile-today.png");
    await nav("Deadlines");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await shot("05-mobile-deadlines.png");
    const backup = await snap();
    expect(backup.version).toBe(4);
    expect(backup.tasks.find((t) => t.id === ids[5])?.actual_minutes).toBe(15);
    expect((await snap(b)).focus).toEqual([]);
    expect((await snap(b)).goals).toEqual([]);
    expect(
      (
        await b.rpc("set_daily_focus", {
          expected_owner: B,
          focus_day: today,
          previous_ids: [],
          task_ids: [ids[0]],
        })
      ).error?.code,
    ).toBe("23503");
    for (const [key, ref] of [
      ["task_id", ids[0]],
      ["project_id", pid],
      ["milestone_id", mid],
    ])
      expect(
        (
          await b
            .from("weekly_goals")
            .insert({ week_start: week, title: independent, [key]: ref })
        ).error?.code,
      ).toBe("23503");
    expect(
      (
        await b
          .from("weekly_goals")
          .update({ title: independent })
          .eq("id", backup.goals[0].id)
          .select()
      ).data,
    ).toEqual([]);
    const broken = {
      ...backup,
      focus: [{ day: today, task_id: id(), position: 0 }],
    };
    expect(
      (await b.rpc("restore_workspace", { expected_owner: B, backup: broken }))
        .error?.code,
    ).toBe("23503");
    expect((await snap(b)).tasks).toEqual([]);
    await b
      .rpc("restore_workspace", {
        expected_owner: B,
        backup: JSON.parse(JSON.stringify(backup)),
      })
      .throwOnError();
    expect(await snap(b)).toEqual(backup);
    await b
      .rpc("set_daily_focus", {
        expected_owner: B,
        focus_day: today,
        previous_ids: focusIds(backup, today),
        task_ids: [],
      })
      .throwOnError();
    expect(focusIds(await snap(), today)).toHaveLength(3);
  } finally {
    for (const c of [a, b]) {
      const w = await snap(c);
      const goals = w.goals.filter(
        (g) =>
          g.project_id === pid ||
          g.milestone_id === mid ||
          ids.includes(g.task_id ?? "") ||
          g.title === independent,
      );
      if (goals.length)
        await c
          .from("weekly_goals")
          .delete()
          .in(
            "id",
            goals.map((g) => g.id),
          )
          .throwOnError();
      await c
        .from("scheduled_blocks")
        .delete()
        .in("id", blockIds)
        .throwOnError();
      await c.from("tasks").delete().in("id", ids).throwOnError();
      await c.from("milestones").delete().eq("id", mid).throwOnError();
      await c.from("projects").delete().in("id", [pid, legacy]).throwOnError();
    }
  }
});
