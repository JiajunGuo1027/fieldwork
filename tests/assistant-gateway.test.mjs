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
    { body: { action: "assistant", request: { action: "read" } } },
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
