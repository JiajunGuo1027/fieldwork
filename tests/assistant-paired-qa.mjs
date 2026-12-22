// Restricted public-site contract. Chrome is real and the transport is the
// same loopback harness used for managed QA. Provider and database responses
// here are synthetic so no grant or preview touches the operator's account.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import { qaMail, qaSite } from "../qa-portal/project.mjs";
import { openTestGateway } from "./assistant-loopback.mjs";

test("QA • a new tab recovers a paired login, restricted to 24h and one project preview", async (t) => {
  const now = Date.now();
  const user = {
    id: randomUUID(), email: qaMail, email_confirmed_at: new Date().toISOString(),
    is_anonymous: false, app_metadata: {}, user_metadata: {}, aud: "authenticated",
  };
  const project = randomUUID(), other = randomUUID();
  const pwd = randomBytes(24).toString("hex");
  const seal = randomBytes(32).toString("hex");
  const cfg = Buffer.from(JSON.stringify({
    project, user: user.id, seal, key: "sb_publishable_test",
  })).toString("base64url");
  const code = "1234abcd";
  const workspace = {
    projects: [{ id: project, title: "海岸观测" }, { id: other, title: "other-project" }],
    tasks: [
      { id: randomUUID(), title: "已核实的测试项", project_id: project, priority: "P1", status: "In progress" },
      { id: randomUUID(), title: "other-task", project_id: other, priority: "P0" },
    ],
    calendar: { work_start: 540, work_end: 1080 },
    dependencies: [], milestones: [], exceptions: [], blocks: [],
  };
  let level = "pending", grants = 0, unauthorized = 0;
  const submissions = [];
  const saved = globalThis.fetch;
  t.after(() => { globalThis.fetch = saved; });
  globalThis.fetch = async (url, opts) => {
    const req = new Request(url, opts);
    const u = new URL(req.url);
    assert.equal(u.origin, "https://mfpaslmieuhdradwvynv.supabase.co");
    if (u.pathname === "/auth/v1/token") {
      grants++;
      return Response.json({
        access_token: "synthetic-access", refresh_token: "synthetic-refresh",
        token_type: "bearer", user, expires_in: 3600, expires_at: Math.floor(Date.now()/1000)+3600,
      });
    }
    if (u.pathname === "/auth/v1/user") return Response.json(user);
    if (u.pathname === "/auth/v1/logout") return new Response(null, {status: 204});
    if (u.pathname === "/rest/v1/rpc/assistant_device") {
      if ((await req.json()).action === "revoke") return Response.json({state: "revoked"});
      return Response.json({agent: "Dot", code, state: level,
        expires: new Date(now + (level === "pending" ? 600_000 : 30 * 86400_000)).toISOString()});
    }
    if (u.pathname === "/rest/v1/rpc/assistant_context")
      return Response.json({ workspace, versions: {}, basis: "test", receipt: null, mode: "auto",
        agenda: {busy: [], protected: [], available: false, cachedAt: null} });
    if (u.pathname === "/rest/v1/rpc/assistant_submit") {
      submissions.push(await req.json());
      return Response.json({batch: "abcdef01-" + randomUUID().slice(9),
        state: "pending", replayed: false, reasons: ["preview"]});
    }
    unauthorized++;
    throw Error("Unexpected endpoint");
  };
  const gateway = await openTestGateway(qaSite, cfg, [
    project, other, pwd, seal, qaMail, user.id, "synthetic-access", "synthetic-refresh",
    "other-project", "other-task", "access_token", "refresh_token",
  ]);
  t.after(gateway.close);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({
    serviceWorkers: "block", timezoneId: "Asia/Hong_Kong",
    viewport: {width: 390, height: 840},
  });
  context.setDefaultTimeout(5000);
  await context.route("**/*", (rt) =>
    new URL(rt.request().url()).origin === gateway.host ? rt.continue() : rt.abort());
  const first = await context.newPage();
  await first.goto(gateway.host);
  await first.locator("#email").fill(qaMail);
  await first.locator("#password").fill(pwd);
  await first.locator("#enter").click();
  await first.locator("#code").waitFor({state: "visible"});
  assert.equal(await first.locator("#code").textContent(), code);
  async function ask(page, request) {
    return page.evaluate(async ({request, code}) => {
      const res = await fetch("/.netlify/functions/assistant", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({action: "assistant", device: code, request}),
      });
      return [res.status, (await res.json()).error];
    }, {request, code});
  }
  const read = {action: "read", day: "2026-12-15"};
  const preview = {action: "preview", title: "待审浏览器测试"};
  assert.deepEqual(await ask(first, read), [403,"approval_required"]);
  level = "read";
  await first.locator("#resume").click();
  await first.locator("#read").waitFor({state:"visible"});
  assert.ok(await first.locator("#changes").isHidden());
  assert.deepEqual(await ask(first, preview), [403,"read_only"]);
  await first.close();
  // Simulate a broader grant returned by the provider. Site ceiling still wins.
  level = "routine";
  const page = await context.newPage();
  await page.goto(gateway.host);
  await page.locator("#workspace").waitFor({state:"visible"});
  assert.equal(grants, 1);
  assert.match(await page.locator("#access").textContent(), /读取与提议/);
  const [cookie] = await context.cookies();
  assert.ok(cookie.secure && cookie.httpOnly && cookie.sameSite === "Strict");
  assert.ok(cookie.expires*1000 <= Date.now()+86_401_000 && cookie.expires*1000 > now+86_390_000);
  assert.ok(await page.locator("#kind").isHidden());
  assert.deepEqual(await ask(page, preview), [409,"query_first"]);
  await page.getByRole("button", {name: "查询项目和任务"}).click();
  await page.getByText("已核实的测试项").waitFor();
  assert.match(await page.locator("#found").textContent(), /海岸观测 · 1 个任务 · 查询于/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  for (const request of [
    {...read, search:"other"}, {...preview, project:other}, {...preview, changes:[]},
    {action:"routine"}, {action:"initialize"}, {action:"approve"}, {action:"delete"},
  ]) assert.deepEqual(await ask(page, request), [403,"preview_only"]);
  assert.equal(submissions.length, 0);
  await page.getByLabel("模拟任务标题").fill(preview.title);
  await page.getByRole("button",{name: "提交至 QA 待确认"}).click();
  await page.getByText("待本人确认 · 回执 abcdef01").waitFor();
  assert.equal(submissions.length, 1);
  const [plan] = submissions;
  assert.match(plan.request_id, /^agent\.preview\.[0-9a-f]{64}$/);
  assert.ok(plan.flags.includes("preview") && plan.flags.includes("external"));
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0].kind, "task");
  assert.equal(plan.changes[0].fields.project_id, project);
  assert.equal(plan.changes[0].fields.title, preview.title);
  await page.locator("#logout").click();
  await page.locator("#email").waitFor({state:"visible"});
  assert.equal((await context.cookies()).length, 0);
  assert.equal(unauthorized, 0);
  assert.ok(gateway.results.every((r)=>r.sameOrigin && r.private && r.status<500));
});
