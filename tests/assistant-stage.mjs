// Offline preflight for the exact folder produced by cloud-assistant/stage.ps1.
// No site linking, real configuration, service requests or live user login.
import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile, lstat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = resolve(process.argv[2]);
const parent = join(process.env.LOCALAPPDATA, "Fieldwork", "Assistant-Stages");
assert.match(relative(parent, root), /^browser-[a-f0-9]{32}$/);
assert.ok(!(await lstat(root)).isSymbolicLink());
const expected = [
  "functions/assistant.mjs",
  "lib/portal.mjs",
  "netlify.toml",
  "public/_headers",
  "public/app.js",
  "public/cloud.css",
  "public/index.html",
  "public/mark.svg",
  "public/style.css",
];
const allowed = [...expected, "lib", "functions", "public"];
const entries = (await readdir(root, { recursive: true })).map((f) =>
  f.replaceAll("\\", "/"),
);
assert.ok(entries.length === allowed.length && entries.every((f) => allowed.includes(f)));
for (const name of allowed) {
  const file = join(root, name);
  const entry = await lstat(file);
  if (!expected.includes(name)) {
    assert.ok(entry.isDirectory() && !entry.isSymbolicLink());
    continue;
  }
  assert.ok(entry.isFile() && !entry.isSymbolicLink());
  const content = await readFile(file, "utf8");
  assert.ok(!/sb_secret_[\w-]{16,}|GOCSPX-[\w-]{12,}|-----BEGIN [\w ]*PRIVATE KEY-----|sb_publishable_[\w-]{16,}/.test(content));
  if (name.startsWith("public/"))
    assert.ok(!/supabase\.co|FW_ASSISTANT_|FW_QA_SESSION|SERVICE_ROLE|\.env\b|access_token|refresh_token/i.test(content));
}
const guards = await readFile(join(root, "public/_headers"), "utf8");
for (const directive of [
  "private, no-store", "frame-ancestors 'none'", "form-action 'none'",
  "connect-src 'self'", "script-src 'self'", "base-uri 'none'",
]) assert.ok(guards.includes(directive));

let requests = 0;
globalThis.fetch = async () => {
  requests++;
  throw Error("Stage verification is offline");
};
const runtime = new Map();
globalThis.Netlify = { env: { get: (key) => runtime.get(key) } };
const fn = await import(pathToFileURL(join(root, "functions/assistant.mjs")));
assert.deepEqual(fn.config.rateLimit, {
  action: "rate_limit",
  aggregateBy: ["ip", "domain"],
  windowSize: 60,
  windowLimit: 24,
});
const site = { id: randomUUID() };
const hosts = {
  qa: "https://fieldwork-qa-assistant.netlify.app",
  personal: "https://fieldwork-assistant.netlify.app",
};
const call = async (host, id = site.id) => {
  const req = new Request(host + "/.netlify/functions/assistant", {
    method: "POST",
    headers: {
      origin: host,
      host: new URL(host).host,
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
    },
    body: JSON.stringify({ action: "status" }),
  });
  const response = await fn.default(req, { site: { id } });
  assert.match(response.headers.get("cache-control"), /no-store/);
  return response.status;
};
for (const [environment, host] of Object.entries(hosts)) {
  runtime.clear();
  assert.equal(await call(host), 403);
  const cfg = {
    site: site.id, environment, key: "sb_publishable_test",
    emailHash: randomBytes(32).toString("hex"),
    user: randomUUID(), seal: randomBytes(32).toString("hex"),
  };
  runtime.set("FW_ASSISTANT_SESSION", Buffer.from(JSON.stringify(cfg)).toString("base64url"));
  runtime.set("FW_ASSISTANT_CONTEXT", "deploy-preview");
  assert.equal(await call(host), 403);
  runtime.set("FW_ASSISTANT_CONTEXT", "production");
  assert.equal(await call(host, randomUUID()), 403);
  assert.equal(await call(hosts[environment === "qa" ? "personal" : "qa"]), 403);
  assert.equal(await call(host), 401);
}
const restrictedSite = "c2622738-0408-4dfd-b394-d2c6c5afbfd3";
// The real QA site must never use the general-purpose credentials.
assert.equal(await call(hosts.qa, restrictedSite), 403);
runtime.clear();
const restricted = {
  key: "sb_publishable_test", project: randomUUID(), user: randomUUID(),
  seal: randomBytes(32).toString("hex"),
};
const configure = (value) => runtime.set("FW_QA_SESSION",
  Buffer.from(JSON.stringify(value)).toString("base64url"));
configure({...restricted, environment: "personal"});
assert.equal(await call(hosts.qa, restrictedSite), 403);
configure(restricted);
assert.equal(await call(hosts.qa), 403);
assert.equal(await call(hosts.personal, restrictedSite), 403);
assert.equal(await call("https://preview--fieldwork-qa-assistant.netlify.app", restrictedSite), 403);
assert.equal(await call(hosts.qa, restrictedSite), 401);
assert.equal(requests, 0);
console.log("PASS 9 staging files, headers, bundled Netlify entry, restricted QA site, host and context guards, anonymous denial, no network");
