import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { portal } from "../cloud-assistant/portal.mjs";
const origin = "https://fieldwork-qa-assistant.netlify.app";
const path = "/.netlify/functions/assistant";
const site = randomUUID();
const settings = {
  environment: "qa",
  site,
  user: randomUUID(),
  key: "sb_publishable_test",
  seal: randomBytes(32).toString("hex"),
  emailHash: createHash("sha256")
    .update("synthetic@example.test")
    .digest("hex"),
};
const encode = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const request = ({
  body = { action: "status" },
  url = origin + path,
  headers = {},
  remove = [],
  method = "POST",
  deployment = "production",
  id = site,
  cfg = settings,
} = {}) => {
  const h = new Headers({
    origin,
    "content-type": "application/json",
    "sec-fetch-site": "same-origin",
    ...headers,
  });
  for (const k of remove) h.delete(k);
  return portal(
    new Request(url, {
      method,
      headers: h,
      ...(method === "GET"
        ? {}
        : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
    id,
    encode(cfg),
    deployment,
  );
};
test("Cloud gateway • only same-origin configured requests, no ambient or caller-supplied credentials", async () => {
  for (const opts of [
    { remove: ["origin"] },
    { remove: ["sec-fetch-site"] },
    { headers: { "sec-fetch-site": "cross-site" } },
    { headers: { host: "another.example.test" } },
    { headers: { origin: "https://another.example.test" } },
    { headers: { "content-type": "text/plain" } },
    { headers: { authorization: "synthetic" } },
    { url: origin + path + "?q=x" },
    { method: "GET" },
    { deployment: "deploy-preview" },
    { deployment: undefined, id: randomUUID() },
    { cfg: { ...settings, environment: "personal" } },
    { cfg: { ...settings, key: "other" } },
    { cfg: { ...settings, unwanted: true } },
    { cfg: { ...settings, seal: "invalid" } },
    { url: origin.replace("https:", "http:") + path },
  ]) {
    const r = await request(opts);
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    assert.match(r.headers.get("cache-control"), /no-store/);
  }
});
test("Cloud gateway • missing, invalid or duplicate session, unsupported methods and oversized batches", async () => {
  for (const opts of [
    {},
    {
      body: {
        action: "assistant",
        device: "1234abcd",
        request: { action: "read" },
      },
    },
    { headers: { cookie: "__Host-fw_gateway=bogus" } },
    { headers: { cookie: "__Host-fw_gateway=x; __Host-fw_gateway=y" } },
    {
      body: {
        action: "login",
        agent: "Dot",
        email: "wrong@example.test",
        password: "test",
      },
    },
  ]) {
    const r = await request(opts);
    assert.equal(r.status, 401);
    const set = r.headers.get("set-cookie");
    for (const flag of [
      "__Host-",
      "HttpOnly",
      "Secure",
      "SameSite=Strict",
      "Max-Age=0",
      "Path=/",
    ])
      assert.ok(set.includes(flag));
    assert.deepEqual(await r.json(), { error: "sign_in" });
  }
  for (const body of [
    { action: "approve" },
    { action: "logout", all: true },
    { action: "rpc" },
    { action: "assistant", request: {}, level: "routine" },
    "invalid",
  ])
    assert.equal((await request({ body })).status, 400);
  assert.equal((await request({ body: "x".repeat(49153) })).status, 413);
  assert.equal((await request({ body: { action: "logout" } })).status, 200);
});

// Auth provider test double only. The rotation behavior covered here is
// separate from live QA and the physical cloud-browser run.
test("Cloud gateway • renews near expiry, binds encrypted cookies and stops revoked sessions", async (t) => {
  const saved = globalThis.fetch;
  const cfg = { ...settings };
  const email = "synthetic@example.test";
  const user = {
    id: cfg.user,
    email,
    email_confirmed_at: new Date().toISOString(),
    is_anonymous: false,
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
  };
  let renewals = 0,
    mode = "ok",
    expiry = Date.now() + 3600_000,
    revoked = false,
    reads = 0;
  const timeline = [];
  const secret = randomBytes(32).toString("hex");
  const token = (n) => ({
    access_token: "access-" + secret + "-" + n,
    refresh_token: "refresh-" + secret + "-" + n,
    expires_in: n ? 3600 : 61,
    expires_at: Math.floor(Date.now() / 1000) + (n ? 3600 : 61),
    token_type: "bearer",
    user,
  });
  const response = (status, body) => Response.json(body, { status });
  globalThis.fetch = async (url, opts) => {
    const req = new Request(url, opts);
    const u = new URL(req.url);
    timeline.push(u.pathname);
    assert.equal(u.origin, "https://mfpaslmieuhdradwvynv.supabase.co");
    if (u.pathname === "/auth/v1/token") {
      const input = await req.json();
      if (u.searchParams.get("grant_type") === "password") {
        assert.equal(input.email, email);
        return response(200, token(0));
      }
      assert.equal(u.searchParams.get("grant_type"), "refresh_token");
      assert.equal(input.refresh_token, token(renewals).refresh_token);
      renewals++;
      return response(200, token(renewals));
    }
    if (u.pathname === "/auth/v1/user") return response(200, user);
    if (u.pathname === "/auth/v1/logout") {
      assert.equal(u.searchParams.get("scope"), "local");
      return new Response(null, { status: 204 });
    }
    if (u.pathname === "/rest/v1/rpc/assistant_device") {
      if (revoked)
        return response(400, { message: "device_inactive", code: "P0001" });
      if (mode === "unavailable")
        return response(400, {
          message: "some private issue: " + secret,
          code: "unknown",
        });
      return response(200, {
        state: "read",
        code: "1234abcd",
        agent: "Work",
        expires: new Date(expiry).toISOString(),
      });
    }
    reads++;
    return response(404, { message: "unknown" });
  };
  t.after(() => {
    globalThis.fetch = saved;
  });
  const login = await request({
    body: { action: "login", agent: "Work", email, password: "test-only" },
  });
  assert.equal(login.status, 200);
  const header = login.headers.get("set-cookie");
  const first = header.split(";")[0];
  assert.ok(!header.includes(secret));
  assert.ok(header.includes("HttpOnly") && header.includes("SameSite=Strict"));
  assert.ok(!(await login.text()).includes(secret));
  const at = timeline.length;
  const changed =
    first.slice(0, -6) + (first.at(-6) === "a" ? "b" : "a") + first.slice(-5);
  for (const opt of [
    { headers: { cookie: changed } },
    { headers: { cookie: first }, cfg: { ...cfg, user: randomUUID() } },
    {
      headers: { cookie: first },
      cfg: { ...cfg, seal: randomBytes(32).toString("hex") },
    },
  ])
    assert.equal((await request(opt)).status, 401);
  assert.equal(timeline.length, at);
  mode = "unavailable";
  const next = await request({ headers: { cookie: first } });
  assert.equal(next.status, 503);
  assert.ok(!(await next.text()).includes(secret));
  mode = "ok";
  assert.equal(renewals, 1);
  const second = next.headers.get("set-cookie").split(";")[0];
  assert.notEqual(second, first);
  assert.ok(!second.includes(secret));
  const other = await request({
    headers: { cookie: second },
    body: {
      action: "assistant",
      device: "deadbeef",
      request: { action: "read" },
    },
  });
  assert.equal(other.status, 409);
  const forbidden = await request({
    headers: { cookie: second },
    body: {
      action: "assistant",
      device: "1234abcd",
      request: { action: "routine" },
    },
  });
  assert.equal(forbidden.status, 403);
  assert.equal(reads, 0);
  assert.equal(renewals, 1);
  mode = "unavailable";
  const error = await request({ headers: { cookie: second } });
  assert.equal(error.status, 503);
  assert.ok(!(await error.text()).includes(secret));
  revoked = true;
  const last = await request({ headers: { cookie: second } });
  assert.equal(last.status, 401);
  assert.match(last.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal(timeline.at(-1), "/auth/v1/logout");
  assert.equal(reads, 0);
});
