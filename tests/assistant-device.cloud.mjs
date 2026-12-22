// Real QA Auth and Postgres, two isolated Chrome profiles, loopback HTTP.
// The deployed Netlify portal and the other user's records are not modified.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { profile, withQA } from "../qa-portal/profile.mjs";
import { openTestGateway } from "./assistant-loopback.mjs";

const qa = profile(),
  home = "http://127.0.0.1:3157";
const api = "/.netlify/functions/assistant";
const id = randomUUID().slice(0, 8),
  title = "设备校验 " + id;
const root = "docs/screenshots/phase-5a-3/";
const rolling = process.env.FIELDWORK_QA_ROLLING === "1";
function enrollRegressionDot(deviceId) {
  assert.match(deviceId, /^[a-f0-9-]{36}$/);
  assert.equal(qa.credentials("A").email, "fieldwork-qa-regression-a@example.test");
  // The gateway cannot opt itself in. Use the operator's QA-only CLI to
  // shorten this new grant, then observe both server and browser renewal.
  const sql = `update fieldwork_ai.devices d
    set rolling_since=clock_timestamp(),expires_at=now()+interval '1 hour'
    from auth.users u where u.id=d.owner_id and u.email='fieldwork-qa-regression-a@example.test'
    and d.id='${deviceId}' and d.agent='Dot' and d.access_level='routine'
    and d.revoked_at is null and d.approved_at>now()-interval '2 minutes'
    and d.rolling_since is null returning 'opted_in' as result`;
  const result = execFileSync("pwsh.exe", ["-NoProfile", "-Command",
    `pnpm.cmd dlx supabase@3.4.0 db query --remote=mfpaslmieuhdradwvynv --yes @'
${sql.replace(/\s+/g, " ")}
'@
exit $LASTEXITCODE`], { windowsHide: true, stdio: "pipe", encoding: "utf8" });
  assert.ok(result.includes("opted_in"));
}
const save =
  process.argv.includes("--pictures") ||
  process.env.FIELDWORK_QA_CAPTURE === "1";
async function rpc(db, name, params = {}) {
  const { data, error } = await db.rpc(name, params);
  if (error) throw Error("QA RPC: " + name + " " + error.code);
  return data;
}
test("Browser grant • real QA A owner and separate QA device, QA B stays unchanged", async () => {
  assert.equal(qa.url, "https://mfpaslmieuhdradwvynv.supabase.co");
  await withQA("B", async (other) =>
    withQA("A", async (db, ownerId) => {
      const owner = (action = "list", target = null) =>
        rpc(db, "assistant_owner", { action, target });
      const devices = () => rpc(db, "assistant_devices");
      const snapshot = () => rpc(db, "workspace_snapshot");
      const control = () => rpc(other, "assistant_pending_count");
      const before = await owner(),
        w = await snapshot(),
        bCount = await control();
      assert.equal(before.mode, "off");
      assert.ok(!before.batches.some((b) => b.state === "pending"));
      assert.ok(!w.tasks.length && !w.blocks.length && !w.projects.length);
      const site = randomUUID();
      const credentials = qa.credentials("A");
      const cfg = Buffer.from(
        JSON.stringify({
          environment: "qa",
          site,
          key: qa.key,
          user: ownerId,
          emailHash: createHash("sha256")
            .update(credentials.email)
            .digest("hex"),
          seal: randomBytes(32).toString("hex"),
        }),
      ).toString("base64url");
      const browser = await chromium.launch({
        channel: "chrome",
        headless: true,
      });
      let gateway, grantId;
      try {
        gateway = await openTestGateway(site, cfg, [
          credentials.email,
          credentials.password,
          qa.key,
          cfg,
          "access_token",
          "refresh_token",
          "password_hash",
        ]);
        const { host, results } = gateway;
        await owner("auto");
        async function loginOwner() {
          const p = await browser.newPage({
            serviceWorkers: "block",
            timezoneId: "Asia/Hong_Kong",
            viewport: { width: 1260, height: 920 },
          });
          p.setDefaultTimeout(13000);
          await p.route("**/*", (route) =>
            [home, qa.url].includes(new URL(route.request().url()).origin)
              ? route.continue()
              : route.abort(),
          );
          // Exercise clipboard-denied fallback without changing the Windows clipboard.
          await p.addInitScript(() => {
            Object.defineProperty(navigator, "clipboard", { value: undefined });
          });
          await p.goto(home);
          await p.getByLabel("邮箱").fill(credentials.email);
          await p.getByLabel("密码").fill(credentials.password);
          await p.getByRole("button", { name: "登录", exact: true }).click();
          return p;
        }
        async function openInbox(p) {
          await p
            .locator("nav")
            .first()
            .getByRole("button", { name: /AI Inbox|AI 收件箱/ })
            .click();
        }
        const p = await loginOwner();
        await openInbox(p);
        const devicePanel = p.locator(".device-access");
        await devicePanel.waitFor({ state: "visible" });
        const c = await browser.newContext({
          serviceWorkers: "block",
          timezoneId: "Asia/Hong_Kong",
          viewport: { width: 1200, height: 910 },
        });
        await c.route("**/*", (route) =>
          new URL(route.request().url()).origin === host
            ? route.continue()
            : route.abort(),
        );
        const cloud = await c.newPage();
        cloud.setDefaultTimeout(14000);
        const response = await cloud.goto(host);
        assert.match(
          response.headers()["content-security-policy"],
          /connect-src 'self'/,
        );
        await cloud.locator("#email").fill(credentials.email);
        await cloud.locator("#password").fill(credentials.password);
        await cloud.locator("#enter").click();
        await cloud.locator("#code").waitFor({ timeout: 5000 });
        const num = await cloud.locator("#code").textContent();
        assert.ok(/^[a-f0-9]{8}$/.test(num));
        const sealed = (await c.cookies()).filter(
          (x) => x.name === "__Host-fw_gateway" && x.httpOnly && x.secure &&
            x.path === "/" && x.sameSite === "Strict",
        );
        assert.equal(sealed.length, 1);
        assert.ok(!(await cloud.locator("#email").inputValue()));
        assert.ok(!(await cloud.locator("#password").inputValue()));
        assert.ok(
          await cloud.evaluate(
            () =>
              !document.cookie &&
              !localStorage.length &&
              !sessionStorage.length,
          ),
        );
        assert.equal(
          await cloud.evaluate(
            async (api) =>
              (
                await fetch(api, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "assistant",
                    device: document.getElementById("code").textContent,
                    request: { action: "read" },
                  }),
                })
              ).status,
            api,
          ),
          403,
        );
        const row = (await devices()).find((r) => r.id.startsWith(num));
        assert.ok(row);
        grantId = row.id;
        assert.ok(
          (
            await other.rpc("assistant_devices", {
              action: "approve",
              target: row.id,
              permission: "routine",
              valid_days: 30,
            })
          ).error,
        );
        await devicePanel.locator("summary").click();
        const item = devicePanel.locator("form").filter({ hasText: num });
        await item.locator('[name="permission"]').selectOption("routine");
        await item.locator('[name="days"]').selectOption("7");
        if (save) await devicePanel.screenshot({ path: root + "owner.png" });
        p.once("dialog", (d) => d.accept());
        await item.locator('[type="submit"]').click();
        await item.getByRole("button", { name: /撤销授权|Revoke/ }).waitFor();
        for (const [label, expected] of [
          [/复制首次整理指令|Copy initial review request/, /整批预览|one preview/],
          [/复制日常维护指令|Copy routine request/, /无变化|if unchanged/],
        ]) {
          await item.getByRole("button", { name: label }).click();
          const brief = await devicePanel.locator("textarea").inputValue();
          assert.match(brief, expected);
          assert.match(brief, /合成资料|synthetic inputs/);
          assert.ok(!brief.includes(num));
        }
        await p.setViewportSize({ width: 390, height: 844 });
        assert.ok(await devicePanel.evaluate((panel) =>
          panel.scrollWidth <= panel.clientWidth + 1 &&
          document.documentElement.scrollWidth <= 390,
        ));
        await p.setViewportSize({ width: 1260, height: 920 });
        if (rolling) enrollRegressionDot(row.id);
        await cloud.locator("#resume").click();
        await cloud.locator("#workspace").waitFor();
        if (rolling) {
          const expiresIn = async () => (await c.cookies()).find(
            (x) => x.name === "__Host-fw_gateway",
          ).expires - Date.now() / 1000;
          assert.match(await cloud.locator("#expiry").textContent(), /自动续期/);
          assert.ok(await expiresIn() < 3700);
          await cloud.locator("#search button").click();
          await cloud.locator("#found").filter({ hasText: "本页" }).waitFor();
          assert.ok(await expiresIn() > 29 * 86400);
          const renewed = (await devices()).find((d) => d.id === row.id);
          assert.ok(Date.parse(renewed.expires) > Date.now() + 29 * 86400000);
          console.log("PASS QA active read extends owner deadline and sealed browser cookie");
        }
        const tab = await c.newPage();
        await tab.goto(host);
        await tab.locator("#workspace").waitFor({ timeout: 12000 });
        await tab.close();
        const doc = {
          source: title,
          changes: [
            {
              kind: "task",
              key: "pair." + id,
              certain: true,
              fields: { title, priority: "P1", estimated_minutes: 40 },
              evidence: "独立测试账号的明确要求",
            },
          ],
        };
        async function submit(kind, src) {
          await cloud.locator("#kind").selectOption(kind);
          await cloud.locator("#sourceType").selectOption("conversation");
          await cloud.locator("#payload").fill(JSON.stringify(src));
          const done = cloud.waitForResponse(
            (r) =>
              r.url() === host + api &&
              r.request().postDataJSON().action === "assistant",
          );
          await cloud.locator("#submit").click();
          assert.equal((await done).status(), 200);
          await cloud.locator("#result").waitFor();
          await cloud.waitForFunction(
            () => document.getElementById("payload").value === "",
          );
          return cloud.locator("#result").textContent();
        }
        const preview = await submit("initialize", doc);
        assert.match(preview, /待本人确认/);
        assert.equal((await snapshot()).tasks.length, 0);
        let review = (await owner()).batches.find(
          (b) => b.state === "pending" && b.source.endsWith(title),
        );
        assert.ok(review);
        const receipt = review.id.slice(0, 8);
        assert.ok(preview.includes(receipt));
        await p.getByRole("button", {name: /刷新助手记录|Refresh assistant/}).click();
        const summary = p.locator(".assistant-panel .batch-reference code")
          .filter({hasText: receipt});
        await summary.waitFor();
        assert.equal(await summary.count(), 1);
        await owner("dismiss", review.id);
        const first = await submit("routine", doc);
        assert.match(first, /已写入/);
        const repeat = await submit("routine", doc);
        assert.match(repeat, /已有回执/);
        assert.equal((await snapshot()).tasks.length, 1);
        await cloud.locator("#search button").click();
        await cloud
          .locator("#records")
          .getByText(title, { exact: false })
          .first()
          .waitFor();
        assert.equal(await control(), bCount);
        // A separate owner login must see exactly the same task and receipt
        // before and after reloading. Do not reuse the gateway cookie.
        const applied = (await owner()).batches.find(
          (b) => b.state === "applied" && b.source.endsWith(title),
        );
        assert.ok(applied && first.includes(applied.id.slice(0, 8)));
        const fresh = await loginOwner();
        for (const reload of [false, true]) {
          if (reload) await fresh.reload();
          await openInbox(fresh);
          await fresh.locator(".batch-reference code")
            .filter({ hasText: applied.id.slice(0, 8) }).waitFor();
          await fresh.locator(".assistant-tools summary").first().click();
          const form = fresh.locator(".assistant-query");
          await form.getByLabel(/关键词|Keyword/).fill(title);
          await form.locator("button").click();
          const matches = fresh.locator(".assistant-results summary")
            .filter({ hasText: title });
          await matches.first().waitFor();
          assert.equal(await matches.count(), 1);
          assert.match(await matches.first().innerText(), /P1/);
        }
        await fresh.close();
        await cloud.setViewportSize({ width: 390, height: 844 });
        assert.ok(
          await cloud.evaluate(
            () => document.documentElement.scrollWidth <= 390,
          ),
        );
        if (save)
          await cloud.screenshot({
            path: root + "gateway-mobile.png",
            fullPage: true,
          });
        await cloud.setViewportSize({ width: 1200, height: 910 });
        if (save)
          await cloud.screenshot({
            path: root + "gateway.png",
            fullPage: true,
          });
        await item.getByRole("button", { name: /撤销授权|Revoke/ }).click();
        await item.waitFor({ state: "detached" });
        await cloud.locator("#search button").click();
        await cloud.locator("#login").waitFor();
        assert.equal(results.at(-1).status, 401);
        assert.ok(results.every((r) => r.sameOrigin && r.private));
        assert.ok(results.every((r) => [200, 401, 403].includes(r.status)));
        assert.equal(results.filter((r) => r.status === 403).length, 1);
        console.log(
          "PASS live QA pairing, second tab, initialize, routine write, retry, query, fresh owner login, reload, isolation, revoke",
        );
      } finally {
        gateway?.close();
        await browser.close();
        const h = await owner();
        for (const x of h.batches.filter((r) => r.source.endsWith(title))) {
          if (x.state === "applied") await owner("undo", x.id);
          if (x.state === "pending") await owner("dismiss", x.id);
        }
        for (const d of await devices()) {
          assert.equal(d.id, grantId);
          await rpc(db, "assistant_devices", {
            action: "revoke",
            target: d.id,
          });
        }
        await owner("off");
        assert.equal((await snapshot()).tasks.length, 0);
        assert.equal(await control(), bCount);
      }
    }),
  );
});
