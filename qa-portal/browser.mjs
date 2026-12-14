// Opt-in, real hosted QA only. Never point this at the personal site.
import { chromium } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { profile, withQA } from "./profile.mjs";

const origin = "https://fieldwork-qa-assistant.netlify.app";
const api = origin + "/.netlify/functions/assistant";
const path = "docs/screenshots/phase-5a-2/";
const title = "模拟验收 · 待审测试 " + randomUUID().slice(0, 8);
const qa = profile();
const sessionOnly = process.argv.includes("--session-only");
function assert(ok, msg) {
  if (!ok) throw Error(msg);
}
async function rpc(db, name, args = {}) {
  const { data, error } = await db.rpc(name, args);
  assert(!error, "QA RPC");
  return data;
}
function verifyHTML(s) {
  // Netlify can add a hosting comment and an optional first-party toolbar.
  return s
    .replace(/<!--[^]*?-->/g, "")
    .replace(
      /<script async src="\/\.netlify\/scripts\/hud\?variant=public" data-nf-variant="public" data-netlify-site-id="c2622738-0408-4dfd-b394-d2c6c5afbfd3" data-app-host="app.netlify.com" data-account-tier="free"><\/script>/g,
      "",
    )
    .replace(/\s+/g, "");
}
async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const ctx = await browser.newContext({
      timezoneId: "Asia/Hong_Kong",
      viewport: { width: 1280, height: 865 },
      serviceWorkers: "block",
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    let appVerified = false;
    await ctx.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) return route.abort();
      if (u.pathname === "/app.js") {
        const response = await route.fetch({ maxRedirects: 0 });
        appVerified =
          response.status() === 200 &&
          (await response.text()).replaceAll("\r", "") ===
            readFileSync("qa-portal/public/app.js", "utf8").replaceAll(
              "\r",
              "",
            );
        if (!appVerified) return route.abort();
        return route.fulfill({ response });
      }
      return route.continue();
    });
    const result = await page.goto(origin + "/", { waitUntil: "load" });
    assert(
      result.status() === 200 &&
        !result.request().redirectedFrom() &&
        page.url() === origin + "/" &&
        appVerified,
      "direct login",
    );
    assert(
      verifyHTML(await result.text()) ===
        verifyHTML(readFileSync("qa-portal/public/index.html", "utf8")) &&
        result
          .headers()
          ["content-security-policy"]?.includes("connect-src 'self'"),
      "QA page verification",
    );
    assert(await page.locator("#enter").isEnabled(), "submit button");
    console.log("PASS hosted login", await page.title());
    if (!sessionOnly)
      await page.screenshot({
        path: path + "portal-login.png",
        fullPage: true,
      });
    const creds = qa.credentials("B");
    await page.locator("#email").fill(creds.email);
    await page.locator("#password").fill(creds.password);
    const request = (action) =>
      page.waitForResponse(
        (r) => r.url() === api && r.request().postDataJSON()?.action === action,
      );
    const login = request("login");
    await page.locator("#enter").click();
    assert((await login).status() === 200, "QA login");
    await page.locator("#workspace").waitFor({ state: "visible" });
    const body = await page.locator("#workspace").innerText();
    assert(
      [
        "海岸观测",
        "检查传感器数据",
        "核对缺失值",
        "2026-12-18",
        "90 分钟",
        "10:00",
        "11:00",
      ].every((t) => body.includes(t)),
      "actual QA rows",
    );
    assert(
      await page.evaluate(
        () =>
          document.cookie === "" &&
          localStorage.length === 0 &&
          Object.keys(sessionStorage).join() === "qa_login",
      ),
      "server session",
    );
    console.log("PASS authenticated QA tasks, local block and private session");
    if (sessionOnly) {
      // Measure the original QA login with real elapsed time. No keepalive,
      // no copied cookie and no workspace write, not even a preview.
      const started = Date.now();
      const report = (label, result) =>
        console.log(
          new Date().toISOString(),
          label,
          result,
          Math.floor((Date.now() - started) / 1000),
          "seconds",
        );
      const read = (tab) =>
        tab.evaluate(async (url) => {
          const r = await fetch(url, {
            method: "POST",
            credentials: "same-origin",
            redirect: "error",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "read", day: "2026-12-15" }),
          });
          return r.status;
        }, api);
      const second = await ctx.newPage();
      await second.goto(origin);
      await second.waitForLoadState("networkidle");
      report(
        "new-tab-project-visible",
        await second.locator("#workspace").isVisible(),
      );
      report("new-tab-read", await read(second));
      await second.close();
      const until = async (seconds) => {
        const left = started + seconds * 1000 - Date.now();
        if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
      };
      await until(29 * 60);
      const before = await read(page);
      report("before-expiry", before);
      await until(30 * 60 + 10);
      const after = await read(page);
      report("after-expiry", after);
      report("login-visible", await page.locator("#login").isVisible());
      assert(before === 200 && after === 401, "expiry boundary");
      return;
    }
    await page.screenshot({ path: path + "portal-tasks.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= 390),
      "mobile",
    );
    await page.locator("#day").fill("2026-12-16");
    await page.locator("#query button").click();
    await page.getByText("当天没有关联时间块").waitFor();
    console.log("PASS narrow screen and date change");
    await withQA("B", async (db) => {
      const workspace = async () =>
        JSON.stringify(await rpc(db, "workspace_snapshot"));
      const before = await workspace();
      const entries = async () =>
        (await rpc(db, "assistant_owner")).batches.filter(
          (b) =>
            b.source === "独立 QA · 海岸观测" &&
            b.plan.length === 1 &&
            b.plan[0].fields.title === title,
        );
      assert((await entries()).length === 0, "unique synthetic title");
      try {
        let receipt;
        for (let i = 0; i < 2; i++) {
          await page.locator("#titles").fill(title);
          const preview = request("preview");
          await page.locator("#proposal button").click();
          const r = await preview;
          assert(r.status() === 200, "submit preview " + r.status());
          const json = await r.json();
          assert(
            json.state === "pending" &&
              json.count === 1 &&
              (!i || (json.replayed && json.receipt === receipt)),
            "preview state",
          );
          receipt = json.receipt;
          await page
            .locator("#result")
            .filter({ hasText: i ? "未重复提交" : "已提交预览" })
            .waitFor();
        }
        const batches = await entries();
        assert(
          batches.length === 1 &&
            batches[0].state === "pending" &&
            batches[0].id.slice(0, 8) === receipt,
          "one audited preview",
        );
        assert(before === (await workspace()), "unchanged");
        console.log(
          "PASS one pending receipt, replay and unchanged workspace",
          receipt,
        );
      } finally {
        const own = await entries();
        if (own.length === 1 && own[0].state === "pending") {
          await rpc(db, "assistant_owner", {
            action: "dismiss",
            target: own[0].id,
          });
          assert((await entries())[0]?.state === "dismissed", "test dismissal");
          console.log("PASS dismissed only the generated test receipt");
        }
      }
    });
    await page.locator("#logout").click();
    await page.locator("#login").waitFor({ state: "visible" });
    assert(
      !(await ctx.cookies()).some((c) => c.name === "__Host-fw_qa"),
      "logout",
    );
    console.log("PASS logout");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  // Never include Playwright's input arguments or network traces.
  console.error(
    "QA browser check stopped",
    e.name,
    /^(direct login|QA login|actual QA rows|QA page verification|submit button|server session|mobile|preview state|submit preview \d+|one audited preview|unchanged|logout|QA RPC)$/.test(
      e.message,
    )
      ? e.message
      : "see step",
    e.stack?.match(/browser\.mjs:\d+/)?.[0],
  );
  process.exitCode = 1;
});
