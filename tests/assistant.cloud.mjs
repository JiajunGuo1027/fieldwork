// Opt-in. Isolated Supabase Cloud regression A only. B is a read-only control.
// The browser and owner RPC exercise the real review and undo flow. No reset,
// OAuth, calendar credential, service role, pre-existing record or real account.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
import { loadQA } from "./cloud/profile.ts";
import { assistant } from "../lib/server/assistant.ts";

process.env.FIELDWORK_QA_PAIR = "regression";
const qa = loadQA(),
  origin = "http://127.0.0.1:3157";
async function signIn(label) {
  const client = createClient(qa.url, qa.key, {
    auth: {
      persistSession: false,
      detectSessionInUrl: false,
      autoRefreshToken: false,
    },
  });
  if ((await client.auth.signInWithPassword(qa.credentials(label))).error)
    throw Error("QA sign-in failed");
  return client;
}
async function rpc(db, name, params = {}) {
  const { data, error } = await db.rpc(name, params);
  if (error) throw Error("QA RPC failed: " + name);
  return data;
}
test("QA Cloud • isolated preview, real web approval, concurrent replay, authorization, undo", async (t) => {
  const a = await signIn("A"),
    b = await signIn("B");
  const owner = (action, target) =>
    rpc(a, "assistant_owner", { action, target });
  const snapshot = () => rpc(a, "workspace_snapshot");
  const control = async () => rpc(b, "assistant_pending_count");
  const before = await owner("list");
  const w = await snapshot();
  if (
    before.mode !== "off" ||
    before.batches.some((x) => x.state === "pending") ||
    w.blocks.length ||
    w.tasks.length ||
    w.projects.length
  )
    throw Error("Expected unused regression A");
  const id = randomUUID(),
    day = "2031-02-12",
    title = "QA Review " + id.slice(0, 8);
  const call = (q) => assistant(a, q);
  const read = () => call({ action: "read", day, includeCompleted: true });
  const op = (kind, key, fields) => ({
    kind,
    key: id + "." + key,
    fields,
    certain: true,
    evidence: "Synthetic cloud check",
  });
  const ref = (k) => "$" + id + "." + k;
  const initial = {
    action: "initialize",
    origin: "chat",
    source: title,
    request: id,
    changes: [
      op("project", "p", { title }),
      op("milestone", "m", { title: title + " M", project_id: ref("p") }),
      op("task", "t", {
        title: title + " T",
        milestone_id: ref("m"),
        priority: "P1",
        due: day,
        estimated_minutes: 70,
      }),
      op("task", "s", { title: title + " S", parent_id: ref("t") }),
      op("block", "b", {
        title: title + " B",
        task_id: ref("t"),
        starts_at: day + "T10:00:00+08:00",
        ends_at: day + "T11:00:00+08:00",
      }),
    ],
  };
  await assert.rejects(read(), /assistant_off/);
  const oldCount = await control();
  await owner("auto");
  t.after(async () => {
    await owner("off");
  });
  const [one, two] = await Promise.all([call(initial), call(initial)]);
  assert.equal(one.state, "pending");
  assert.equal(one.batch, two.batch);
  assert.notEqual(one.replayed, two.replayed);
  assert.equal((await snapshot()).tasks.length, 0);
  assert.equal(await rpc(a, "assistant_pending_count"), 1);
  assert.equal(await control(), oldCount);
  assert.ok(
    (await b.rpc("assistant_owner", { action: "approve", target: one.batch }))
      .error,
  );
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    serviceWorkers: "block",
    timezoneId: "Asia/Hong_Kong",
  });
  page.setDefaultTimeout(15000);
  await page.route("**/*", (route) =>
    [origin, qa.url].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  await page.goto(origin);
  await page.getByLabel("邮箱").fill(qa.credentials("A").email);
  await page.getByLabel("密码").fill(qa.credentials("A").password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  const nav = page.locator("nav").first();
  const inbox = nav.getByRole("button", { name: /AI Inbox|AI 收件箱/ });
  await inbox.click();
  const batch = page
    .locator(".assistant-panel details")
    .filter({ hasText: title });
  const approve = batch.getByRole("button", { name: /Apply batch|应用本批次/ });
  await approve.waitFor();
  assert.match(await inbox.innerText(), /1$/);
  page.once("dialog", (d) => d.accept());
  await approve.click();
  await batch
    .locator("summary strong")
    .filter({ hasText: /Applied|已写入/ })
    .waitFor();
  const rows = await read();
  assert.equal(rows.records.length, 5);
  const [p, m, task, sub, block] = one.items;
  assert.equal(rows.records.find((x) => x.id === sub.id).parent_id, task.id);
  assert.equal(rows.records.find((x) => x.id === task.id).milestone_id, m.id);
  assert.equal(rows.records.find((x) => x.id === block.id).google_sync, false);
  assert.equal(
    (await rpc(b, "workspace_snapshot")).projects.some((x) => x.id === p.id),
    false,
  );
  assert.ok(
    (await b.rpc("assistant_owner", { action: "undo", target: one.batch }))
      .error,
  );
  await nav.getByRole("button", { name: /Research|研究项目/ }).click();
  await page
    .getByText(title + " S", { exact: true })
    .first()
    .waitFor();
  const project = rows.records.find((r) => r.id === p.id);
  const patch = {
    ...op("project", "edit", { title: title + " Updated" }),
    id: project.id,
    version: project.version,
  };
  const edit = await call({
    ...initial,
    request: id + ".edit",
    action: "submit",
    changes: [patch],
  });
  assert.equal(edit.state, "applied");
  assert.equal((await snapshot()).projects[0].title, title + " Updated");
  await assert.rejects(
    call({
      ...initial,
      request: id + ".stale",
      action: "submit",
      changes: [patch],
    }),
    /stale_record/,
  );
  await assert.rejects(owner("undo", one.batch));
  await owner("undo", edit.batch);
  assert.equal((await snapshot()).projects[0].title, title);
  await page.reload();
  await inbox.click();
  await batch
    .locator("summary")
    .filter({ hasText: /Applied|已写入/ })
    .click();
  page.once("dialog", (d) => d.accept());
  await batch.getByRole("button", { name: /Undo batch|撤销本批次/ }).click();
  await page
    .locator(".assistant-panel details summary")
    .filter({ hasText: title })
    .filter({ hasText: /Undone|已撤销/ })
    .nth(1)
    .waitFor();
  assert.equal((await read()).records.length, 0);
  assert.equal((await call(initial)).state, "undone");
  await owner("off");
  await assert.rejects(read(), /assistant_off/);
});
