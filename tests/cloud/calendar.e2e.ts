import { test, expect, type Locator } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { loadQA } from "./profile";
import { localInput, hkInstant, scheduledMinutes } from "../../lib/calendar";
import type { Workspace } from "../../lib/workspace";

test("calendar views, pointer scheduling, recurring exceptions, durable accounting and two-owner restore", async ({
  page,
}) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(9000);
  await page.setViewportSize({ width: 1500, height: 980 });
  const qa = loadQA();
  expect(qa.url).toBe("https://mfpaslmieuhdradwvynv.supabase.co");
  const api = () =>
    createClient(qa.url, qa.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  const a = api(),
    b = api();
  const auth = async (c: typeof a, who: "A" | "B") => {
    const r = await c.auth.signInWithPassword(qa.credentials(who));
    if (!r.data.user) throw Error("QA login failed");
    return r.data.user.id;
  };
  const A = await auth(a, "A"),
    B = await auth(b, "B");
  expect(A).not.toBe(B);
  const snap = async (c = a): Promise<Workspace> =>
    (await c.rpc("workspace_snapshot").throwOnError()).data;
  for (const c of [a, b]) {
    const w = await snap(c);
    for (const k of [
      "blocks",
      "projects",
      "tasks",
      "categories",
      "exceptions",
      "milestones",
      "dependencies",
      "suggestions",
    ] as const)
      expect(w[k]).toEqual([]);
    expect(w.calendar).toEqual({
      work_start: 540,
      work_end: 1080,
      show_weekends: true,
    });
  }
  const initialSettings = await Promise.all(
    [a, b].map(
      async (c) =>
        (
          await c
            .from("calendar_settings")
            .select("work_start,work_end,show_weekends")
            .maybeSingle()
            .throwOnError()
        ).data,
    ),
  );
  const pid = crypto.randomUUID(),
    tid = crypto.randomUUID(),
    tid2 = crypto.randomUUID(),
    seeds = [crypto.randomUUID(), crypto.randomUUID()],
    legacy = crypto.randomUUID(),
    foreign = crypto.randomUUID();
  const token = pid.slice(0, 8),
    task = "Calibrate optical stage",
    other = "Review pilot observations",
    series = "Lab access · " + token,
    cat = "Field study · " + token;
  const today = localInput(Date.now()).slice(0, 10),
    local = (t: string) => today + "T" + t;
  const dayPlus = (n: number) =>
    localInput(Date.parse(hkInstant(today)) + n * 86400000).slice(0, 10);
  const btn = (s: string) => page.getByRole("button", { name: s, exact: true });
  const dialog = page.getByRole("dialog");
  const panel = page.locator(".schedulingPanel");
  const cal = page.locator(".calendarGrid");
  const nav = async (s: string) => {
    const menu = page.getByLabel("Open navigation");
    if (await menu.isVisible()) await menu.click();
    await page
      .locator("nav")
      .getByRole("button", { name: s, exact: true })
      .click();
  };
  async function login() {
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await btn("登录").click();
    await expect(page.locator("mark")).toHaveText("Private workspace");
  }
  await page.route("**/*", (r) =>
    ["http://127.0.0.1:3141", qa.url].includes(
      new URL(r.request().url()).origin,
    )
      ? r.continue()
      : r.abort(),
  );
  let accept = true;
  const messages: string[] = [];
  page.on("dialog", async (d) => {
    messages.push(d.message());
    if (accept) await d.accept();
    else await d.dismiss();
  });
  const seedTitles = ["Instrument alignment", "Research discussion"];
  const shot = async (name: string, target?: Locator) => {
    const folder = process.env.FIELDWORK_CALENDAR_SCREENSHOTS;
    if (folder) {
      await mkdir(folder, { recursive: true });
      if (target) await target.screenshot({ path: path.join(folder, name) });
      else
        await page.screenshot({
          path: path.join(folder, name),
          fullPage: true,
        });
    }
  };
  async function save() {
    await dialog
      .getByRole("button", { name: "Save event", exact: true })
      .click();
    await expect(dialog).toHaveCount(0, { timeout: 15000 });
  }
  async function pointer(
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 6, from.y + 2, { steps: 3 });
    await page.waitForTimeout(120);
    await page.mouse.move(to.x, to.y, { steps: 18 });
    await page.waitForTimeout(180);
    await page.mouse.up();
  }
  async function slot(date: string, time: string) {
    const lane = cal.locator(
      '.fc-timegrid-slot-lane[data-time="' + time + ':00"]',
    );
    await lane.scrollIntoViewIfNeeded();
    const row = await lane.boundingBox(),
      col = await cal
        .locator('.fc-timegrid-col[data-date="' + date + '"]')
        .boundingBox();
    if (!row || !col) throw Error("Missing slot");
    return {
      x: col.x + col.width / 2,
      y: row.y + row.height / 3,
      height: row.height,
      width: col.width,
    };
  }
  try {
    // Restore an actual v2-shaped block with no calendar extension columns.
    await b
      .rpc("restore_workspace", {
        expected_owner: B,
        backup: {
          version: 2,
          projects: [],
          milestones: [],
          tasks: [],
          dependencies: [],
          blocks: [
            {
              id: legacy,
              title: "Legacy time block",
              task_id: null,
              starts_at: hkInstant(local("08:00")),
              ends_at: hkInstant(local("09:00")),
              category: "Research",
              timezone: "Asia/Hong_Kong",
              location: "",
              all_day: false,
              recurrence_rule: null,
              reminder_minutes: null,
            },
          ],
          suggestions: [],
          preferences: { theme: "light", locale: "en" },
        },
      })
      .throwOnError();
    expect((await snap(b)).blocks[0]).toMatchObject({
      id: legacy,
      event_source: "local",
      sync_status: "local",
    });
    await b.from("scheduled_blocks").delete().eq("id", legacy).throwOnError();
    await a
      .from("projects")
      .insert({ id: pid, title: "Optics measurements", color: "#47786a" })
      .throwOnError();
    await a
      .from("tasks")
      .insert([
        {
          id: tid,
          title: task,
          project_id: pid,
          priority: "P1",
          status: "Not Started",
          estimated_minutes: 150,
          actual_minutes: 10,
          due_at: hkInstant(local("17:00")),
        },
        {
          id: tid2,
          title: other,
          project_id: pid,
          priority: "P0",
          estimated_minutes: 45,
          actual_minutes: 0,
          due: dayPlus(-1),
          status: "Waiting / Blocked",
        },
      ])
      .throwOnError();
    await a
      .from("scheduled_blocks")
      .insert(
        seeds.map((id, i) => ({
          id,
          title: seedTitles[i],
          starts_at: hkInstant(local(i ? "14:00" : "09:00")),
          ends_at: hkInstant(local(i ? "15:00" : "09:45")),
          category: i ? "Meetings" : "Academic",
        })),
      )
      .throwOnError();
    await page.goto("/");
    await login();
    await nav("Calendar");
    await expect(cal.locator(".fc-timeGridWeek-view")).toBeVisible();
    await expect(
      cal.locator(".calendarDeadline").filter({ hasText: task }),
    ).toBeVisible();
    await panel.getByLabel("Search planning tasks").fill("optical");
    await expect(panel.locator(".planTask")).toHaveCount(1);
    await panel.getByLabel("Search planning tasks").fill("");
    for (const [label, value] of [
      ["Project", pid],
      ["Priority", "P0"],
      ["Status", "Waiting / Blocked"],
      ["Deadline", "overdue"],
    ])
      await panel.getByLabel(label, { exact: true }).selectOption(value);
    await expect(panel.locator(".planTask")).toHaveCount(1);
    await expect(panel.locator(".planTask")).toContainText(other);
    for (const label of ["Project", "Priority", "Status", "Deadline"])
      await panel.getByLabel(label, { exact: true }).selectOption("");
    await expect(cal.locator(".fc-col-header-cell").first()).toHaveClass(
      /fc-day-mon/,
    );
    const grip = panel.locator('[data-task="' + tid + '"]');
    await grip.scrollIntoViewIfNeeded();
    const dest = await slot(today, "10:00"),
      g = await grip.boundingBox();
    if (!g) throw Error("Missing task grip");
    await pointer({ x: g.x + g.width / 2, y: g.y + g.height / 2 }, dest);
    await expect(dialog.getByLabel("Linked task", { exact: true })).toHaveValue(
      tid,
    );
    await dialog.getByLabel("Location", { exact: true }).fill("Optics lab");
    await dialog
      .getByLabel("Notes", { exact: true })
      .fill("Run three measurements.");
    await dialog.getByLabel("Reminder policy").selectOption("custom");
    await dialog.getByLabel("Minutes before start").fill("10");
    await dialog.getByRole("button", { name: "Add notification" }).click();
    await dialog
      .locator(".event-reminders li")
      .filter({ hasText: "15 minutes" })
      .getByRole("button", { name: "Remove" })
      .click();
    await save();
    let w = await snap();
    const first = w.blocks.find((x) => x.task_id === tid)!;
    expect(first.location).toBe("Optics lab");
    expect(first.calendar_reminders).toEqual({
      useDefault: false,
      overrides: [{ method: "popup", minutes: 10 }],
    });
    expect(scheduledMinutes(w, tid)).toBe(60);
    const ev = cal.locator(".fc-timegrid-event").filter({ hasText: task });
    await expect(ev).toHaveCount(1);
    await shot("04-unscheduled-tasks.png", panel);
    await ev.click();
    await expect(dialog).toHaveAccessibleName("Edit event");
    await dialog
      .getByLabel("Description", { exact: true })
      .fill("Three independent calibration trials.");
    await shot("05-event-editor.png", dialog);
    await save();
    await ev.scrollIntoViewIfNeeded();
    const box = await ev.boundingBox();
    if (!box) throw Error("Missing scheduled event");
    const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const sign = new Date(today + "T12:00Z").getUTCDay() === 0 ? -1 : 1;
    await pointer(origin, { x: origin.x + sign * dest.width, y: origin.y });
    await expect
      .poll(async () =>
        localInput(
          (await snap()).blocks.find((x) => x.id === first.id)!.starts_at,
        ).slice(0, 10),
      )
      .toBe(dayPlus(sign));
    // The DB commit can precede the post-save snapshot redraw. Hover the
    // editable event in its destination column before locating its resize handle.
    const moved = cal
      .locator(
        '.fc-timegrid-col[data-date="' +
          dayPlus(sign) +
          '"] .fc-event-resizable',
      )
      .filter({ hasText: task });
    await expect(moved).toBeVisible();
    await moved.hover();
    const handle = moved.locator(".fc-event-resizer-end");
    await expect(handle).toBeVisible();
    const h = await handle.boundingBox();
    if (!h) throw Error("Missing resize handle");
    await pointer(
      { x: h.x + h.width / 2, y: h.y + h.height / 2 },
      { x: h.x + h.width / 2, y: h.y + h.height / 2 + dest.height },
    );
    await expect.poll(async () => scheduledMinutes(await snap(), tid)).toBe(90);
    const stale = await a.rpc("change_calendar_event", {
      expected_owner: A,
      item: first,
      previous_revision: first.revision,
      occurrence: null,
      remove_event: false,
    });
    expect(stale.error?.message).toContain("changed");
    expect(scheduledMinutes(await snap(), tid)).toBe(90);
    await btn("Day").click();
    await expect(cal.locator(".fc-timeGridDay-view")).toBeVisible();
    const point = await slot(today, "12:30");
    await page.mouse.click(point.x, point.y);
    await dialog.getByLabel("Linked task", { exact: true }).selectOption(tid);
    await dialog.getByLabel("Start · Hong Kong").fill(local("09:30"));
    await dialog.getByLabel("End · Hong Kong").fill(local("10:45"));
    accept = false;
    await dialog.getByRole("button", { name: "Save event" }).click();
    await expect(dialog).toBeVisible();
    await expect.poll(() => messages.at(-1)).toContain("Overlaps");
    expect(scheduledMinutes(await snap(), tid)).toBe(90);
    accept = true;
    await save();
    w = await snap();
    expect(scheduledMinutes(w, tid)).toBe(165);
    expect(w.tasks.find((t) => t.id === tid)).toMatchObject({
      actual_minutes: 10,
      status: "Not Started",
      due_at: expect.any(String),
    });
    await btn("Calendar settings").click();
    await dialog.getByLabel("Category name").fill(cat);
    await dialog.getByRole("button", { name: "Save category" }).click();
    await expect(dialog.getByLabel("Category name")).toHaveValue("");
    await dialog.getByLabel("Work starts").fill("08:00");
    await dialog.getByRole("button", { name: "Save settings" }).click();
    await expect(dialog).toHaveCount(0);
    await btn("New event").click();
    await dialog.getByLabel("Title", { exact: true }).fill(series);
    await dialog.getByLabel("All day", { exact: true }).check();
    await dialog.getByLabel("Start · Hong Kong").fill(today);
    await dialog.getByLabel("End · exclusive").fill(dayPlus(2));
    await dialog.getByLabel("Repeat", { exact: true }).selectOption("DAILY");
    await dialog.getByLabel("Occurrences").fill("3");
    await dialog
      .getByLabel("Category", { exact: true })
      .selectOption({ label: cat });
    await save();
    await cal
      .locator(".fc-daygrid-event")
      .filter({ hasText: series })
      .first()
      .click();
    await expect(dialog.getByLabel("Apply changes to")).toHaveValue("one");
    await dialog
      .getByLabel("Title", { exact: true })
      .fill(series + " · briefing");
    await save();
    await shot("01-day.png");
    await btn("Next period").click();
    await cal
      .locator(".fc-daygrid-event")
      .filter({ hasText: series })
      .filter({ hasNotText: "briefing" })
      .first()
      .click();
    await dialog.getByRole("button", { name: "Delete event" }).click();
    await expect(dialog).toHaveCount(0);
    await page
      .locator(".calNav")
      .getByRole("button", { name: "Today", exact: true })
      .click();
    await btn("Week").click();
    await shot("02-week.png");
    await btn("Month").click();
    await expect(cal.locator(".fc-dayGridMonth-view")).toBeVisible();
    await shot("03-month.png");
    const backup = await snap();
    expect(backup.exceptions.map((e) => e.cancelled).sort()).toEqual([
      false,
      true,
    ]);
    expect(backup.categories).toHaveLength(1);
    expect(backup.calendar.work_start).toBe(480);
    const isolated = await snap(b);
    expect(isolated.exceptions).toHaveLength(0);
    expect(isolated.blocks).toHaveLength(0);
    expect(isolated.categories).toHaveLength(0);
    expect(isolated.calendar.work_start).toBe(540);
    expect(
      (
        await b.from("scheduled_blocks").insert({
          id: foreign,
          title: "Foreign category",
          category_id: backup.categories[0].id,
          starts_at: first.starts_at,
          ends_at: first.ends_at,
        })
      ).error?.code,
    ).toBe("23503");
    expect(
      (
        await b
          .from("scheduled_blocks")
          .update({ title: "Foreign" })
          .eq("id", first.id)
          .select()
      ).data,
    ).toEqual([]);
    expect(
      (
        await b.from("scheduled_blocks").insert({
          id: foreign,
          title: "Foreign link",
          task_id: tid,
          starts_at: first.starts_at,
          ends_at: first.ends_at,
        })
      ).error?.code,
    ).toBe("23503");
    const e = backup.exceptions[0];
    expect((await b.from("calendar_exceptions").insert(e)).error?.code).toBe(
      "23503",
    );
    await b
      .rpc("restore_workspace", { expected_owner: B, backup })
      .throwOnError();
    // Portability preserves calendar content. A restored task block requires
    // explicit opt-in before it can issue any Google write on the new account.
    const restoredBackup = {
      ...backup,
      blocks: backup.blocks.map((row) => ({ ...row, google_sync: null })),
    };
    expect(await snap(b)).toEqual(restoredBackup);
    await page.reload();
    await nav("Calendar");
    await expect(
      cal.getByText(series + " · briefing", { exact: true }).first(),
    ).toBeVisible();
    await nav("Settings");
    await btn("Sign out").click();
    await login();
    await page.setViewportSize({ width: 390, height: 844 });
    await nav("Calendar");
    await expect(cal.locator(".fc-timeGridDay-view")).toBeVisible();
    await shot("06-mobile-day.png");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await btn("Unscheduled tasks").click();
    await panel.getByLabel("Include fully scheduled").check();
    await panel
      .locator(".planTask")
      .filter({ hasText: task })
      .getByRole("button", { name: "Schedule" })
      .click();
    await expect(dialog.getByLabel("Linked task")).toHaveValue(tid);
    await dialog.getByLabel("Start · Hong Kong").fill(local("11:00"));
    await dialog.getByLabel("End · Hong Kong").fill(local("11:30"));
    await save();
    await btn("Unscheduled tasks").click();
    const mobileEvent = cal
      .locator(".fc-timegrid-event")
      .filter({ hasText: task })
      .last();
    await mobileEvent.click();
    await dialog.getByRole("button", { name: "Delete event" }).click();
    await expect(dialog).toHaveCount(0);
    expect(scheduledMinutes(await snap(), tid)).toBe(165);
    await cal
      .getByText(series + " · briefing", { exact: true })
      .first()
      .click();
    await dialog.getByLabel("Apply changes to").selectOption("all");
    await dialog.getByLabel("Location", { exact: true }).fill("Main lab");
    await save();
    await cal
      .getByText(series + " · briefing", { exact: true })
      .first()
      .click();
    await dialog.getByLabel("Apply changes to").selectOption("all");
    await dialog.getByRole("button", { name: "Delete event" }).click();
    await expect(dialog).toHaveCount(0);
    expect((await snap()).exceptions).toEqual([]);
    await a
      .from("tasks")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", tid)
      .throwOnError();
    expect((await snap()).blocks.filter((x) => x.task_id === tid)).toHaveLength(
      2,
    );
    expect((await a.from("tasks").delete().eq("id", tid)).error?.code).toBe(
      "23503",
    );
    expect(await snap(b)).toEqual(restoredBackup);
  } finally {
    for (const [i, c] of [a, b].entries()) {
      const w = await snap(c);
      const ids = w.blocks
        .filter(
          (x) =>
            seeds.includes(x.id) ||
            x.id === legacy ||
            x.id === foreign ||
            x.task_id === tid ||
            x.title.startsWith(series),
        )
        .map((x) => x.id);
      if (ids.length)
        await c.from("scheduled_blocks").delete().in("id", ids).throwOnError();
      await c
        .from("calendar_categories")
        .delete()
        .eq("name", cat)
        .throwOnError();
      await c.from("tasks").delete().in("id", [tid, tid2]).throwOnError();
      await c.from("projects").delete().eq("id", pid).throwOnError();
      const owner = i ? B : A;
      if (initialSettings[i])
        await c
          .from("calendar_settings")
          .upsert({ ...initialSettings[i], owner_id: owner })
          .throwOnError();
      else
        await c
          .from("calendar_settings")
          .delete()
          .eq("owner_id", owner)
          .throwOnError();
    }
  }
});
