// Deliberate split: real QA Auth and Postgres, real Chrome, local server handler.
// Static files and Netlify function routing are intercepted *only* inside the
// disposable browser context. The currently published portal is never changed.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { profile, withQA } from "../qa-portal/profile.mjs";
import { portal } from "../cloud-assistant/portal.mjs";

const qa = profile(),
  home = "http://127.0.0.1:3157",
  host = "https://fieldwork-qa-assistant.netlify.app";
const api = "/.netlify/functions/assistant";
const id = randomUUID().slice(0, 8),
  title = "设备校验 " + id;
const root = "docs/screenshots/phase-5a-3/";
const save =
  process.argv.includes("--pictures") ||
  process.env.FIELDWORK_QA_CAPTURE === "1";
const assets = new Map([
  ["/", "index.html"],
  ["/app.js", "app.js"],
  ["/cloud.css", "cloud.css"],
  ["/style.css", "style.css"],
  ["/mark.svg", "mark.svg"],
]);
const types = {
  css: "text/css",
  js: "text/javascript",
  html: "text/html",
  svg: "image/svg+xml",
};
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
      try {
        await owner("auto");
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
        await p.goto(home);
        await p.getByLabel("邮箱").fill(credentials.email);
        await p.getByLabel("密码").fill(credentials.password);
        await p.getByRole("button", { name: "登录", exact: true }).click();
        await p
          .locator("nav")
          .first()
          .getByRole("button", { name: /AI Inbox|AI 收件箱/ })
          .click();
        const devicePanel = p.locator(".device-access");
        await devicePanel.waitFor({ state: "visible" });
        const c = await browser.newContext({
          serviceWorkers: "block",
          timezoneId: "Asia/Hong_Kong",
          viewport: { width: 1200, height: 910 },
        });
        const tested = [];
        await c.route("**/*", async (route) => {
          const source = route.request(),
            url = new URL(source.url());
          if (url.origin !== host) return route.abort();
          if (url.pathname === api && source.method() === "POST") {
            const headers = await source.allHeaders();
            // Playwright's pre-network interception precedes Chromium's Fetch Metadata.
            // Supply only the browser-same-origin case in this isolated test. The
            // gateway contract suite separately tests missing and cross-site metadata.
            if (
              headers.origin === host &&
              new URL(source.frame().url()).origin === host
            )
              headers["sec-fetch-site"] ??= "same-origin";
            const req = new Request(source.url(), {
              method: "POST",
              headers,
              body: source.postDataBuffer(),
            });
            const r = await portal(req, site, cfg, "production");
            const body = await r.text();
            const code = JSON.parse(body).error;
            tested.push(r.status);
            if (![200, 401].includes(r.status))
              console.log(
                "QA request status",
                r.status,
                /^[a-z_]+$/.test(code) ? code : "invalid",
              );
            if (
              [
                credentials.email,
                credentials.password,
                qa.key,
                cfg,
                "access_token",
                "refresh_token",
                "password_hash",
              ].some((s) => body.includes(s))
            ) {
              await route.abort();
              throw Error("unexpected data");
            }
            return route.fulfill({
              status: r.status,
              headers: Object.fromEntries(r.headers),
              body,
            });
          }
          const f = assets.get(url.pathname);
          if (!f) return route.abort();
          const folder = ["style.css", "mark.svg"].includes(f)
            ? "qa-portal"
            : "cloud-assistant";
          return route.fulfill({
            status: 200,
            contentType: types[f.split(".").pop()] + "; charset=utf-8",
            body: await readFile(folder + "/public/" + f),
          });
        });
        const cloud = await c.newPage();
        cloud.setDefaultTimeout(14000);
        await cloud.goto(host);
        await cloud.locator("#email").fill(credentials.email);
        await cloud.locator("#password").fill(credentials.password);
        await cloud.locator("#enter").click();
        await cloud.locator("#code").waitFor({ timeout: 5000 });
        const num = await cloud.locator("#code").textContent();
        assert.ok(/^[a-f0-9]{8}$/.test(num));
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
        await cloud.locator("#resume").click();
        await cloud.locator("#workspace").waitFor();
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
        assert.match(await submit("initialize", doc), /待本人确认/);
        assert.equal((await snapshot()).tasks.length, 0);
        let review = (await owner()).batches.find(
          (b) => b.state === "pending" && b.source.endsWith(title),
        );
        assert.ok(review);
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
        assert.equal(tested.at(-1), 401);
        console.log(
          "PASS live QA pairing, second tab, initialize, routine write, retry, query, isolation, revoke",
        );
      } finally {
        await browser.close();
        const h = await owner();
        for (const x of h.batches.filter((r) => r.source.endsWith(title))) {
          if (x.state === "applied") await owner("undo", x.id);
          if (x.state === "pending") await owner("dismiss", x.id);
        }
        for (const d of await devices())
          await rpc(db, "assistant_devices", {
            action: "revoke",
            target: d.id,
          });
        await owner("off");
        assert.equal((await snapshot()).tasks.length, 0);
        assert.equal(await control(), bCount);
      }
    }),
  );
});
