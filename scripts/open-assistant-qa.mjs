// Local test viewer. Serve our own build on a fresh loopback port. Never hand
// login details to an existing listener or attach to a personal browser profile.
import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import next from "next";
import { chromium } from "@playwright/test";
import { loadQA } from "../tests/cloud/profile.ts";
import { exchange } from "../plugins/fieldwork-qa/scripts/channel.mjs";

process.env.FIELDWORK_QA_PAIR = "regression";
const qa = loadQA();
const check = process.argv.includes("--check");
const hostname = "127.0.0.1";
let child, server, app, browser;
const probe = async () => {
  const r = await exchange({
    action: "read",
    search: "__qa_connection_check__",
  });
  if (
    !(r.ok && r.environment === "fieldwork-qa") &&
    r.error !== "assistant_off"
  )
    throw Error();
};
let step = "QA build";
try {
  const root = ".next/static/chunks";
  let ready = false;
  for (const name of await readdir(root, { recursive: true })) {
    if (!name.endsWith(".js")) continue;
    const str = await readFile(join(root, name), "utf8");
    if (str.includes(qa.url) && str.includes(qa.key)) {
      ready = true;
      break;
    }
  }
  if (!ready) throw Error();
  step = "QA assistant";
  try {
    await probe();
  } catch {
    child = fork(new URL("./assistant-qa-host.mjs", import.meta.url), [], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      windowsHide: true,
    });
    const signal = AbortSignal.timeout(18000);
    const [result] = await Promise.race([
      once(child, "message", { signal }),
      once(child, "exit", { signal }),
    ]);
    if (result !== "ready") throw Error();
    await probe();
  }
  step = "QA web";
  process.env.NEXT_PUBLIC_SUPABASE_URL = qa.url;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = qa.key;
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  let handler;
  server = createServer((req, res) => {
    const asset = req.method === "GET" && (
      req.url === "/" || req.url === "/assistant" ||
      req.url.startsWith("/_next/static/") || req.url === "/favicon.ico"
    );
    const proposal = req.method === "POST" && req.url === "/api/assistant";
    if (
      !handler ||
      req.headers.host !== hostname + ":" + server.address().port ||
      !(asset || proposal)
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    return handler(req, res);
  });
  server.listen(0, hostname);
  await once(server, "listening");
  app = next({ dev: false, hostname, port: server.address().port });
  await app.prepare();
  handler = app.getRequestHandler();
  const origin = "http://" + hostname + ":" + server.address().port;
  step = "isolated Chrome";
  browser = await chromium.launch({ channel: "chrome", headless: check });
  const context = await browser.newContext({
    serviceWorkers: "block",
    timezoneId: "Asia/Hong_Kong",
    viewport: null,
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === origin ||
      (url.origin === qa.url && /^\/(auth|rest)\/v1\//.test(url.pathname))
    )
      return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(16000);
  await page.goto(origin);
  step = "QA sign in";
  const account = qa.credentials("B");
  await page.getByLabel("邮箱").fill(account.email);
  await page.getByLabel("密码").fill(account.password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  const nav = page.locator("nav").first();
  await nav.waitFor({ state: "attached" });
  if (await page.locator(".mobilebtn").isVisible())
    await page.locator(".mobilebtn").click();
  await nav.getByRole("button", { name: /AI Inbox|AI 收件箱/ }).click();
  await page
    .locator(".assistant-access button[aria-pressed=true]")
    .first()
    .waitFor();
  if (check && await page.locator(".assistant-access button").first().getAttribute("aria-pressed") === "false") {
    step = "authenticated assistant web query";
    await page.locator(".assistant-tools summary").first().click();
    const response = page.waitForResponse(r => r.url() === origin + "/api/assistant");
    await page.locator(".assistant-query button").click();
    if (!(await response).ok()) throw Error();
    await page.locator(".assistant-results").waitFor();
  }
  console.log(
    "Fieldwork QA | AI Inbox ready. Keep this window open for local testing. No production access.",
  );
  if (!check) await page.waitForEvent("close", { timeout: 0 });
} catch (error) {
  if (check)
    console.error(
      "QA check",
      String(error.name),
      error.message
        .split(":", 1)[0]
        .replace(/[^a-zA-Z.]/g, "")
        .slice(0, 40),
    );
  console.error(
    "Fieldwork QA stopped at " +
      step +
      ". Check the QA build, sign-in, network and port 3158.",
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.close();
  await app?.close().catch(() => {});
  if (child?.connected) child.disconnect();
  if (child && child.exitCode === null) child.kill();
}
process.exit(process.exitCode || 0);
