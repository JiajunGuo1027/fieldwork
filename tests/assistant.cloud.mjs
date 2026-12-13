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
  // Exercise the owner web path with no desktop channel, first as an untrusted
  // document, then as a replay. Never automate the personal application.
  await page.goto(origin + "/assistant");
  const tools = page.locator(".assistant-tools");
  const contents = tools.locator("textarea");
  await contents.waitFor();
  const action = tools.getByRole("button", {
    name: /预览变更|Preview changes/,
  });
  const response = () =>
    page.waitForResponse((r) => r.url() === origin + "/api/assistant");
  const preview = async () => {
    const sent = response();
    await action.click();
    const result = await sent;
    assert.match(result.headers()["cache-control"], /no-store/);
    const body = await result.json();
    if (!result.ok()) throw Error("Preview returned " + body.error);
    return body;
  };
  const example = {
    source: "QA · 工作区初始化 " + id.slice(0, 8),
    changes: [
      op("project", "web.p", { title: "模拟课题 · 海湾采样" }),
      op("milestone", "web.m", {
        title: "第一轮校验",
        project_id: ref("web.p"),
      }),
      op("task", "web.t", {
        title: "复核样本编号",
        milestone_id: ref("web.m"),
        priority: "P1",
        estimated_minutes: 75,
        due: day,
      }),
      op("task", "web.s", { title: "核对缺失记录", parent_id: ref("web.t") }),
      op("block", "web.b", {
        title: "核对数据",
        task_id: ref("web.t"),
        starts_at: day + "T10:00:00+08:00",
        ends_at: day + "T11:00:00+08:00",
      }),
      {
        ...op("task", "web.q", { title: "确认是否需要开会" }),
        certain: false,
        evidence: "可能开会，尚未确定时间。",
      },
    ],
  };
  await contents.fill(
    JSON.stringify({
      source: example.source,
      changes: [
        op("block", "web.no", {
          title: "blocked",
          google_sync: true,
          starts_at: day + "T14:00:00+08:00",
          ends_at: day + "T15:00:00+08:00",
        }),
      ],
    }),
  );
  const rejected = response();
  await action.click();
  assert.equal((await (await rejected).json()).error, "protected_event");
  await contents.fill(JSON.stringify(example));
  const receipt = await preview();
  assert.equal(receipt.state, "pending");
  assert.equal(receipt.items.length, 6);
  assert.equal((await snapshot()).tasks.length, 0);
  assert.ok(
    (await b.rpc("assistant_apply_known", { target: receipt.batch })).error,
  );
  await tools
    .locator("input[type=file]")
    .setInputFiles({
      name: "plan.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(example, null, 2)),
    });
  await page.waitForFunction(() =>
    document
      .querySelector(".assistant-tools textarea")
      ?.value.includes("web.q"),
  );
  assert.equal((await preview()).batch, receipt.batch);
  assert.equal(await rpc(a, "assistant_pending_count"), 1);
  const group = (suffix) =>
    page
      .locator(".assistant-panel details")
      .filter({
        has: page
          .locator("summary b")
          .filter({ hasText: example.source + suffix }),
      });
  const known = page.getByRole("button", {
    name: /仅应用明确项|Apply confirmed only/,
  });
  await known.waitFor();
  const capture = async (name) => {
    if (process.env.FIELDWORK_CAPTURE_ASSISTANT === "1") {
      await page.setViewportSize({ width: 1370, height: 960 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo(0, 0);
      });
      await page.screenshot({
        path: "docs/screenshots/phase-5a-2/" + name + ".png",
        fullPage: true,
        animations: "disabled",
      });
    }
  };
  await capture("preview");
  page.once("dialog", (d) => d.accept());
  await known.click();
  const waiting = group(" · inbox");
  await waiting.waitFor();
  const v = await snapshot();
  assert.deepEqual(
    [v.projects.length, v.milestones.length, v.tasks.length, v.blocks.length],
    [1, 1, 2, 1],
  );
  assert.equal(v.blocks[0].google_sync, false);
  assert.equal(
    v.tasks.find((r) => r.parent_id).parent_id,
    v.tasks.find((r) => !r.parent_id).id,
  );
  assert.equal(await control(), oldCount);
  assert.equal(await rpc(a, "assistant_pending_count"), 1);
  await capture("review");
  const form = tools.locator("form");
  await tools.locator("summary").first().click();
  await form.locator("[type=date]").fill(day);
  await form.locator("[type=time]").first().fill("10:15");
  await form.locator("[type=time]").last().fill("10:45");
  const look = response();
  await form.locator("button").click();
  const current = await (await look).json();
  assert.equal(current.records.length, 5);
  assert.equal(current.conflicts.blocks.length, 1);
  const existing = current.records.find((r) => r.kind === "project");
  // Use a project title for the two successive undos. Tasks have a DB-generated
  // updated_at even when values are restored, so their older undo must stop.
  const revision = {
    source: example.source + " edit",
    changes: [
      {
        ...op("project", "web.edit", { title: "模拟课题 · 第二轮采样" }),
        id: existing.id,
        version: existing.version,
      },
    ],
  };
  await contents.fill(JSON.stringify(revision));
  const revised = await preview();
  assert.equal(revised.state, "pending");
  assert.equal((await snapshot()).projects[0].title, existing.title);
  const editGroup = group(" edit");
  page.once("dialog", (d) => d.accept());
  await editGroup
    .getByRole("button", { name: /应用本批次|Apply batch/ })
    .click();
  await editGroup
    .locator("summary strong")
    .filter({ hasText: /Applied|已写入/ })
    .waitFor();
  assert.equal((await snapshot()).projects[0].title, "模拟课题 · 第二轮采样");
  await waiting
    .getByRole("button", { name: /忽略本批次|Dismiss batch/ })
    .click();
  await waiting
    .locator("summary strong")
    .filter({ hasText: /Dismissed|已忽略/ })
    .waitFor();
  for (const part of [editGroup, group(" · ready")]) {
    if (!(await part.evaluate((d) => d.open)))
      await part.locator("summary").click();
    page.once("dialog", (d) => d.accept());
    await part.getByRole("button", { name: /撤销本批次|Undo batch/ }).click();
    await part
      .locator("summary strong")
      .filter({ hasText: /Undone|已撤销/ })
      .waitFor();
  }
  assert.equal((await read()).records.length, 0);
  assert.equal(await control(), oldCount);
  assert.equal(await rpc(a, "assistant_pending_count"), 0);
  await owner("off");
  await assert.rejects(read(), /assistant_off/);
});
