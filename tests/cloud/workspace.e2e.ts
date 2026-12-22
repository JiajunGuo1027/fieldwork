import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import path from "node:path";
import { loadQA } from "./profile";

test("two real cloud accounts, CRUD, reload, new login and portable backup", async ({
  page,
}) => {
  const qa = loadQA();
  const url = qa.url;
  const local = "http://127.0.0.1:3141";
  await page.route("**/*", (route) =>
    [local, url].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  const client = () =>
    createClient(url, qa.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  const a = client(),
    b = client();
  async function authenticate(api: typeof a, who: "A" | "B") {
    const { data, error } = await api.auth.signInWithPassword(
      qa.credentials(who),
    );
    if (error || !data.user)
      throw Error(
        "QA " +
          who +
          " login failed. Check local credentials and email confirmation.",
      );
    return data.user.id;
  }
  const ownerA = await authenticate(a, "A"),
    ownerB = await authenticate(b, "B");
  expect(ownerA).not.toBe(ownerB);
  const snapshot = async (api: typeof a) =>
    (await api.rpc("workspace_snapshot").throwOnError()).data;
  const blank = {
    version: 4,
    focus: [],
    goals: [],
    calendar: { work_start: 540, work_end: 1080, show_weekends: true },
    categories: [],
    exceptions: [],
    milestones: [],
    dependencies: [],
    projects: [],
    tasks: [],
    blocks: [],
    suggestions: [],
    preferences: { theme: "light", locale: "en" },
  };
  // Refuse accounts containing existing records. Never clean an entire table.
  for (const api of [a, b]) {
    const data = await snapshot(api);
    if (data.preferences.theme !== "light" || data.preferences.locale !== "en")
      throw Error("Use QA accounts with default preferences.");
    if (
      ["projects", "tasks", "blocks", "suggestions"].some(
        (k) => data[k]?.length !== 0,
      )
    )
      throw Error(
        "Use two empty QA accounts. Existing data was left untouched.",
      );
  }
  const id = crypto.randomUUID(),
    taskId = crypto.randomUUID(),
    blockId = crypto.randomUUID(),
    suggestionId = crypto.randomUUID();
  const title = "Calibration " + id.slice(0, 8);
  await a.from("projects").insert({ id, title }).throwOnError();
  await a
    .from("tasks")
    .insert({ id: taskId, project_id: id, title: "Check calibration" })
    .throwOnError();
  await a
    .from("tasks")
    .update({ priority: "P0" })
    .eq("id", taskId)
    .select()
    .single()
    .throwOnError();
  await a
    .from("scheduled_blocks")
    .insert({
      id: blockId,
      task_id: taskId,
      title: "Experiment",
      starts_at: "2026-12-01T09:00:00+08:00",
      ends_at: "2026-12-01T10:00:00+08:00",
    })
    .throwOnError();
  await a
    .from("suggestions")
    .insert({
      id: suggestionId,
      source: "Manual",
      source_key: id,
      title: "Follow up",
      project_id: id,
    })
    .throwOnError();
  await a
    .from("preferences")
    .upsert({ owner_id: ownerA, theme: "dark", locale: "en" })
    .throwOnError();
  const baseline = await snapshot(a);
  expect(baseline.tasks[0].priority).toBe("P0");
  expect(await snapshot(b)).toEqual(blank);
  const crossUpdate = await b
    .from("tasks")
    .update({ title: "Other account" })
    .eq("id", taskId)
    .select()
    .throwOnError();
  expect(crossUpdate.data).toHaveLength(0);
  expect(
    (await b.from("tasks").delete().eq("id", taskId).select().throwOnError())
      .data,
  ).toHaveLength(0);
  expect(
    (await b.from("tasks").insert({ title: "Foreign", owner_id: ownerA })).error
      ?.code,
  ).toBe("42501");
  expect(
    (await b.from("tasks").insert({ title: "Foreign project", project_id: id }))
      .error?.code,
  ).toBe("23503");
  expect(await snapshot(a)).toEqual(baseline);
  async function login(who: "A" | "B") {
    await page.getByLabel("邮箱").fill(qa.credentials(who).email);
    await page.getByLabel("密码").fill(qa.credentials(who).password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.locator("mark")).toHaveText("QA workspace");
  }
  const nav = (name: string) =>
    page.locator("nav").getByRole("button", { name, exact: true }).click();
  await page.goto("/");
  await login("A");
  await nav("Tasks");
  await expect(page.locator(".managerRow")).toHaveCount(0);
  await nav("Research");
  await page
    .getByRole("button", { name: "Toggle completion for Check calibration" })
    .click();
  await expect(page.locator(".taskrow .checked")).toHaveCount(1);
  await page.reload();
  await nav("Research");
  await expect(page.locator(".taskrow .checked")).toHaveCount(1);
  await nav("Settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login("A");
  await nav("Research");
  await expect(page.locator(".taskrow .checked")).toHaveCount(1);
  await nav("Settings");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const stream = await (await download).createReadStream();
  if (!stream) throw Error("Missing backup download");
  const chunks: Buffer[] = [];
  for await (const part of stream) chunks.push(Buffer.from(part));
  const file = Buffer.concat(chunks);
  const backup = JSON.parse(file.toString("utf8"));
  expect(backup).toEqual(await snapshot(a));
  expect(backup.tasks[0].status).toBe("Completed");
  await page.getByRole("button", { name: "Sign out" }).click();
  await login("B");
  await nav("Settings");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('input[type="file"]').setInputFiles({
    name: "fieldwork-qa.json",
    mimeType: "application/json",
    buffer: file,
  });
  await expect.poll(() => snapshot(b), { timeout: 15000 }).toEqual(backup);
  await page.reload();
  await nav("Research");
  await expect(page.locator(".taskrow .checked")).toHaveCount(1);
  if (process.env.FIELDWORK_SCREENSHOTS) {
    await page.screenshot({
      path: path.join(
        process.env.FIELDWORK_SCREENSHOTS,
        "03-cloud-restore.png",
      ),
      fullPage: true,
    });
  }
  const again = await b.rpc("restore_workspace", {
    expected_owner: ownerB,
    backup,
  });
  expect(again.error?.message).toContain("empty workspace");
  // Both owners now have identical IDs. Deleting A's own task must leave B's copy.
  for (const [table, row] of [
    ["suggestions", suggestionId],
    ["scheduled_blocks", blockId],
    ["tasks", taskId],
    ["projects", id],
  ]) {
    await a
      .from(table)
      .delete()
      .eq("owner_id", ownerA)
      .eq("id", row)
      .select("id")
      .single()
      .throwOnError();
  }
  const fresh = client();
  await authenticate(fresh, "A");
  expect((await snapshot(fresh)).tasks).toHaveLength(0);
  expect(await snapshot(b)).toEqual(backup);
  for (const [table, row] of [
    ["suggestions", suggestionId],
    ["scheduled_blocks", blockId],
    ["tasks", taskId],
    ["projects", id],
  ]) {
    await b
      .from(table)
      .delete()
      .eq("owner_id", ownerB)
      .eq("id", row)
      .select("id")
      .single()
      .throwOnError();
  }
  for (const [api, owner] of [
    [a, ownerA],
    [b, ownerB],
  ] as const) {
    await api
      .from("preferences")
      .upsert({ owner_id: owner, theme: "light", locale: "en" })
      .throwOnError();
    expect(await snapshot(api)).toEqual(blank);
  }
});
