import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { mkdir, readFile } from "node:fs/promises";
import { loadQA } from "./profile";
import type { Workspace } from "../../lib/workspace";
import { localInput, hkInstant } from "../../lib/calendar";
test("shared research order, atomic moves, global commands, two sessions, calendar races and portable downloads", async ({
  page,
  browser,
}) => {
  test.setTimeout(190000);
  const qa = loadQA(),
    api = () =>
      createClient(qa.url, qa.key, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    a = api(),
    b = api();
  const A = (await a.auth.signInWithPassword(qa.credentials("A"))).data.user!
      .id,
    B = (await b.auth.signInWithPassword(qa.credentials("B"))).data.user!.id;
  const snap = async (c = a): Promise<Workspace> =>
    (await c.rpc("workspace_snapshot").throwOnError()).data;
  const base = await snap(),
    other = await snap(b);
  expect([
    base.tasks,
    base.projects,
    base.blocks,
    other.tasks,
    other.projects,
    other.blocks,
  ]).toEqual([[], [], [], [], [], []]);
  const [p, q, m, t, child, leaf, block, foreign, clash, clash2] = Array.from(
    { length: 10 },
    () => crypto.randomUUID(),
  );
  const prefix = "QA " + p.slice(0, 6) + " ",
    idea = prefix + "实验 idea",
    title = prefix + "Signal analysis",
    event = prefix + "Writing session",
    day = localInput(Date.now()).slice(0, 10);
  const css = ".researchProject",
    bt = (pg: Page, s: string) =>
      pg.getByRole("button", { name: s, exact: true });
  const nav = async (pg: Page, s: string) => {
    const menu = pg.getByLabel("Open navigation");
    if (await menu.isVisible()) await menu.click();
    await pg
      .locator("nav")
      .getByRole("button", { name: s, exact: true })
      .click();
  };
  const ctx = await browser.newContext({
      baseURL: "http://127.0.0.1:3141",
      timezoneId: "Asia/Hong_Kong",
    }),
    second = await ctx.newPage();
  async function login(pg: Page) {
    await pg.route("**/*", (r) =>
      ["http://127.0.0.1:3141", qa.url].includes(
        new URL(r.request().url()).origin,
      )
        ? r.continue()
        : r.abort(),
    );
    await pg.goto("/");
    await pg.getByLabel("邮箱").fill(qa.credentials("A").email);
    await pg.getByLabel("密码").fill(qa.credentials("A").password);
    await bt(pg, "登录").click();
    await expect(pg.locator("h1")).toHaveText("Today’s overview");
  }
  async function search(pg: Page, term: string) {
    await bt(pg, "Search").click();
    await pg.getByLabel("Search workspace").fill(term);
  }
  const shot = async (name: string, pg = page) => {
    const dir = process.env.FIELDWORK_RELIABILITY_SCREENSHOTS;
    if (dir) {
      await mkdir(dir, { recursive: true });
      await pg.screenshot({ path: dir + "/" + name + ".png" });
    }
  };
  const seedEvent = (id: string, name: string, clock: string, end: string) => ({
    id,
    title: name,
    starts_at: hkInstant(day + "T" + clock),
    ends_at: hkInstant(day + "T" + end),
  });
  try {
    await a
      .from("projects")
      .insert([
        { id: p, title: prefix + "Optics", sort_order: 1 },
        { id: q, title: prefix + "Field trials", sort_order: 2 },
      ])
      .throwOnError();
    await b
      .from("projects")
      .insert({ id: foreign, title: prefix + "Private B" })
      .throwOnError();
    await a
      .from("milestones")
      .insert({ id: m, title: prefix + "Pilot", project_id: q })
      .throwOnError();
    await a
      .from("tasks")
      .insert(
        [
          { id: t, project_id: p, title, sort_order: 1 },
          {
            id: child,
            project_id: p,
            parent_id: t,
            title: prefix + "校准",
            notes: "Original observations",
            reference_links: ["https://example.org/reference"],
            due: day,
            remaining_minutes: 180,
          },
          {
            id: leaf,
            project_id: p,
            title: prefix + "Controls",
            sort_order: 2,
            due: day,
            estimated_minutes: 300,
          },
        ],
        { defaultToNull: false },
      )
      .throwOnError();
    await a
      .from("task_dependencies")
      .insert({ task_id: child, requires_id: leaf })
      .throwOnError();
    await a
      .from("scheduled_blocks")
      .insert({
        ...seedEvent(block, prefix + "Bench", "08:00", "08:30"),
        task_id: child,
      })
      .throwOnError();
    await page.setViewportSize({ width: 1440, height: 940 });
    await login(page);
    await login(second);
    await page.keyboard.press("Alt+n");
    await expect(
      page.getByRole("heading", { name: "Quick Add", exact: true }),
    ).toBeVisible();
    await shot("01-quick-add");
    await bt(page, "Research idea").click();
    await page.getByLabel("Task title").fill(idea);
    await bt(page, "Save idea").click();
    await expect
      .poll(
        async () => (await snap()).tasks.find((x) => x.title === idea)?.source,
      )
      .toBe("Research Idea");
    await second.evaluate(() => window.dispatchEvent(new Event("focus")));
    await search(second, "实验 IDEA");
    await expect(
      second.getByRole("dialog").getByText(idea, { exact: true }),
    ).toBeVisible();
    await shot("02-search", second);
    await second.getByRole("dialog").getByText(idea, { exact: true }).click();
    await second.getByLabel("Title", { exact: true }).fill(idea + " stale");
    await search(page, idea);
    await page.getByRole("dialog").getByText(idea, { exact: true }).click();
    await page.getByLabel("Title", { exact: true }).fill(idea + " revised");
    await bt(page, "Save changes").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await bt(second, "Save changes").click();
    await expect(second.getByRole("dialog").getByRole("alert")).toBeVisible();
    expect(
      (await snap()).tasks.some((x) => x.title === idea + " revised"),
    ).toBe(true);
    await second.keyboard.press("Escape");
    await search(page, "Private B");
    await expect(page.getByText("No matching records.")).toBeVisible();
    await page.keyboard.press("Escape");
    for (const query of [
      prefix + "Optics",
      prefix + "Pilot",
      prefix + "校准",
      prefix + "Bench",
    ]) {
      await page.keyboard.press("Control+k");
      await page.getByLabel("Search workspace").fill(query);
      await page.getByRole("dialog").getByText(query, { exact: true }).click();
      await expect(
        page.getByRole("dialog").getByLabel("Title", { exact: true }),
      ).toHaveValue(query);
      await page.keyboard.press("Escape");
    }
    await nav(page, "Research");
    const first = page.locator(css).filter({
      has: page.getByRole("heading", {
        name: prefix + "Optics",
        exact: true,
      }),
    });
    await page
      .getByLabel("Drag " + prefix + "Field trials", { exact: true })
      .dragTo(first.locator(".branchHead").first());
    await expect
      .poll(
        async () => (await snap()).projects.find((x) => x.id === q)?.sort_order,
      )
      .toBe(1);
    const head = page.locator(".managerRow").filter({ has: bt(page, title) });
    await head.getByRole("button", { name: "Move tree", exact: true }).click();
    await page.getByLabel("Destination").selectOption("m:" + m);
    await shot("03-move-tree");
    await bt(page, "Move subtree").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const moved = await snap();
    expect(moved.tasks.find((x) => x.id === child)).toMatchObject({
      parent_id: t,
      project_id: q,
      milestone_id: m,
      notes: "Original observations",
      reference_links: ["https://example.org/reference"],
    });
    expect(moved.blocks[0].task_id).toBe(child);
    expect(moved.dependencies).toEqual([{ task_id: child, requires_id: leaf }]);
    const args = {
      expected_owner: A,
      root_id: t,
      destination_project: foreign,
      destination_milestone: null,
      expected_tree: Object.fromEntries(
        moved.tasks
          .filter((x) => [t, child].includes(x.id))
          .map((x) => [x.id, x.updated_at]),
      ),
    };
    expect((await a.rpc("move_task_tree", args)).error).toBeTruthy();
    expect(
      (await b.rpc("move_task_tree", { ...args, expected_owner: B })).error,
    ).toBeTruthy();
    expect(
      (
        await a.rpc("move_task_tree", {
          ...args,
          destination_project: p,
          expected_tree: {},
        })
      ).error,
    ).toBeTruthy();
    expect(await snap()).toEqual(moved);
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByLabel("Move down " + prefix + "Field trials", { exact: true })
      .click();
    await expect
      .poll(
        async () => (await snap()).projects.find((x) => x.id === q)?.sort_order,
      )
      .toBe(2);
    await expect(page.locator(".content")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await shot("04-mobile-research");
    await bt(page, "Quick Add…").click();
    await bt(page, "Calendar event").click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Title", { exact: true }).fill(event);
    await dlg.getByLabel("Start · Hong Kong").fill(day + "T11:00");
    await dlg.getByLabel("End · Hong Kong").fill(day + "T12:00");
    await a
      .from("scheduled_blocks")
      .insert(seedEvent(clash, prefix + "Preflight conflict", "11:00", "11:20"))
      .throwOnError();
    let confirmed = false;
    page.on("dialog", async (d) => {
      confirmed = d.message().includes("Overlaps");
      await d.accept();
    });
    await page.route(
      qa.url + "/rest/v1/rpc/change_calendar_event",
      async (route) => {
        await a
          .from("scheduled_blocks")
          .insert(
            seedEvent(clash2, prefix + "Concurrent booking", "11:30", "12:00"),
          )
          .throwOnError();
        await route.continue();
      },
      { times: 1 },
    );
    await bt(page, "Save event").click();
    await expect(
      page.getByText(/Saved. Another booking now overlaps/),
    ).toBeVisible();
    expect(confirmed).toBe(true);
    expect((await snap()).blocks.length).toBe(4);
    await nav(page, "Settings");
    for (const [label, str] of [
      ["Tasks CSV", "Original observations"],
      ["Calendar ICS", "X-FIELDWORK-TASK-ID:" + child],
      ["Research JSON", m],
    ]) {
      const downloaded = page.waitForEvent("download");
      await bt(page, label).click();
      const f = await downloaded;
      expect(await readFile((await f.path())!, "utf8")).toContain(str);
    }
    await page.setViewportSize({ width: 1440, height: 940 });
    await nav(page, "Today");
    await page
      .getByRole("heading", { name: "Workload capacity" })
      .scrollIntoViewIfNeeded();
    await shot("05-workload");
    await page.context().setOffline(true);
    await expect(
      page.getByText("Offline · showing last snapshot"),
    ).toBeVisible();
    await page.context().setOffline(false);
    await expect(page.getByText("Offline · showing last snapshot")).toHaveCount(
      0,
    );
    expect((await snap(b)).tasks).toEqual([]);
    await b.from("projects").delete().eq("id", foreign).throwOnError();
    const backup = await snap();
    await b
      .rpc("restore_workspace", { expected_owner: B, backup })
      .throwOnError();
    expect(await snap(b)).toEqual(backup);
  } finally {
    await ctx.close();
    for (const account of [a, b]) {
      const w = await snap(account);
      for (const [table, ids] of [
        [
          "scheduled_blocks",
          w.blocks.filter((x) => x.title.startsWith(prefix)).map((x) => x.id),
        ],
        [
          "tasks",
          w.tasks.filter((x) => x.title.startsWith(prefix)).map((x) => x.id),
        ],
        ["milestones", [m]],
        ["projects", [p, q]],
      ] as const) {
        if (ids.length)
          await account
            .from(table)
            .delete()
            .in("id", [...ids])
            .throwOnError();
      }
    }
    await b.from("projects").delete().eq("id", foreign).throwOnError();
  }
});
