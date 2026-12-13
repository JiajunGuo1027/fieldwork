import test from "node:test";
import assert from "node:assert/strict";
import { webProposal } from "../lib/server/assistant.ts";
import {
  allowsAssistant,
  handleAssistant,
} from "../lib/server/assistant-web.ts";

const qa = {
  key: "sb_publishable_fixture",
  url: "https://mfpaslmieuhdradwvynv.supabase.co",
};
const production = "https://fieldwork-personal-beta.netlify.app";
const release = {
  ...qa,
  url: "https://mwqbkkzzgxjoddhlfzhc.supabase.co",
  origin: production,
  enabled: "production",
  deployment: "production",
};
const local = "http://127.0.0.1:3100",
  hosted = "https://fw-isolated.netlify.app";
function req(
  origin = local,
  headers: Record<string, string> = {},
  body = "{}",
) {
  return new Request(origin + "/api/assistant", {
    method: "POST",
    headers: {
      origin,
      host: new URL(origin).host,
      "Content-Type": "application/json",
      ...headers,
    },
    body,
  });
}
test("Assistant enforces exact origin, project and release switches", () => {
  assert.ok(allowsAssistant(req(), qa));
  const normalized = new Request("http://localhost:3100/api/assistant", {
    method: "POST",
    headers: req().headers,
  });
  assert.ok(allowsAssistant(normalized, qa));
  assert.ok(!allowsAssistant(normalized, { ...qa, origin: hosted }));
  assert.ok(!allowsAssistant(req(), release));
  assert.ok(!allowsAssistant(req(production), { ...qa, origin: production }));
  assert.ok(!allowsAssistant(req(hosted), qa));
  assert.ok(allowsAssistant(req(hosted), { ...qa, origin: hosted }));
  assert.ok(!allowsAssistant(req(hosted), { ...release, origin: hosted }));
  assert.ok(allowsAssistant(req(production), release));
  for (const key of ["origin", "enabled", "deployment", "key"]) {
    assert.ok(
      !allowsAssistant(req(production), { ...release, [key]: undefined }),
    );
  }
  assert.ok(!allowsAssistant(req(local, { host: "localhost:3100" }), qa));
  assert.ok(!allowsAssistant(req(local, { origin: hosted }), qa));
  assert.ok(
    !allowsAssistant(req(local, { "sec-fetch-site": "cross-site" }), qa),
  );
});
test("Assistant stops unauthenticated, oversized or malformed input before DB access", async () => {
  const auth = { authorization: "Bearer dummy.for.parser" };
  for (const [request, status] of [
    [req(), 401],
    [req(local, { origin: "null" }), 403],
    [req(local, { "content-type": "text/plain" }), 415],
    [req(local, auth, "x".repeat(49153)), 413],
    [req(local, auth, "{"), 400],
    [req(local, auth, '{"action":"approve"}'), 400],
  ] as const) {
    const res = await handleAssistant(request, qa);
    assert.equal(res.status, status);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    assert.doesNotMatch(await res.text(), /dummy|parser|Bearer|sb_publishable/);
  }
});
test("Assistant web imports have stable keys and no trusted operations", () => {
  const changes = [{ kind: "task", key: "example", fields: { title: "one" } }];
  const a = webProposal({ source: "daily", action: "initialize", changes });
  const b = webProposal({ changes, action: "initialize", source: "daily" });
  assert.equal(a.origin, "external");
  assert.match(String(a.request), /^web\.[a-f0-9]{64}$/);
  assert.equal(a.request, b.request);
  for (const action of [
    "auto",
    "submit",
    "approve",
    "undo",
    "known",
    "dismiss",
    "off",
  ]) {
    assert.throws(() => webProposal({ changes, action }));
  }
  assert.throws(() =>
    webProposal({ changes, action: "preview", origin: "chat" }),
  );
  assert.throws(() =>
    webProposal({ changes, action: "initialize", owner_id: "fake" }),
  );
});
