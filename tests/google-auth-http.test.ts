import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { NextRequest } from "next/server.js";
import {
  googleAction,
  googleCallback,
  googleComplete,
} from "../lib/server/google-auth-routes.ts";
import {
  qaUrl,
  localCallback,
  googleScopes,
  seal,
} from "../lib/server/google-auth.ts";
import { appCreatedScope } from "../lib/google-calendar.ts";

const owner = "9b4e8c74-1824-4b17-a6ff-50ccd1d7eeea";
const { origin, host } = new URL(localCallback);
function syntheticConfig(t: TestContext) {
  const env: Record<string, string> = {
    NEXT_PUBLIC_SUPABASE_URL: qaUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
    SUPABASE_SECRET_KEY: "sb_secret_mocked",
    GOOGLE_CLIENT_ID: "test-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
    GOOGLE_REDIRECT_URI: localCallback,
    GOOGLE_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const original = Object.fromEntries(
    Object.keys(env).map((k) => [k, process.env[k]]),
  );
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return env;
}
test("first-sync confirmation is scoped to the signed-in grant, never writes Google and rejects stale review", async (t) => {
  const env = syntheticConfig(t);
  const generation = crypto.randomUUID(),
    id = crypto.randomUUID(),
    digest = "b".repeat(64);
  const scopes = [...googleScopes, appCreatedScope];
  const tokenCipher = seal(
    JSON.stringify({
      access: "fake",
      refresh: "fake",
      expires: Date.now() + 3600000,
      scopes,
    }),
    owner + ":tokens",
    Buffer.from(env.GOOGLE_TOKEN_ENCRYPTION_KEY, "base64"),
  );
  const calls: unknown[] = [];
  const outside: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.origin !== qaUrl) {
        outside.push(url.origin);
        throw Error("Unexpected provider call");
      }
      if (url.pathname === "/auth/v1/user")
        return Response.json({
          id: owner,
          aud: "authenticated",
          is_anonymous: false,
        });
      const { expected_owner, operation, payload } = await request.json();
      assert.equal(expected_owner, owner);
      if (url.pathname.endsWith("/google_calendar_store")) {
        if (operation === "session")
          return Response.json({ generation, tokenCipher });
        if (operation === "status")
          return Response.json({
            connected: true,
            scopes,
            events: [],
            calendars: [],
          });
      }
      if (url.pathname.endsWith("/google_sync_target")) {
        if (operation === "status")
          return Response.json({
            initialReview: { digest, items: [], total: 0 },
          });
        if (operation === "approve") {
          calls.push(payload);
          return Response.json(payload.digest === digest);
        }
      }
      throw Error("unexpected RPC");
    },
  );
  const post = (
    cmd: object,
    action: "bidirectional" | "job" = "bidirectional",
  ) =>
    googleAction(
      new NextRequest(origin + "/api/google/" + action, {
        method: "POST",
        headers: {
          host,
          origin,
          authorization: "Bearer synthetic-user",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(cmd),
      }),
      action,
    );
  const request = { operation: "approve", confirmed: true, digest, ids: [id] };
  assert.equal((await post({ ...request, owner })).status, 400);
  assert.equal(
    (await post({ operation: "configure", enabled: true }, "job")).status,
    409,
  );
  assert.equal(
    (await post({ ...request, digest: "a".repeat(64) })).status,
    409,
  );
  assert.equal((await post(request)).status, 200);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], {
    confirmed: true,
    digest,
    generation,
    ids: [id],
  });
  assert.deepEqual(outside, []);
});

test("QA HTTP handlers verify the Fieldwork identity, use an HttpOnly binding, and consume consent denial once", async (t) => {
  const env = syntheticConfig(t);
  let attempt:
    | { stateHash: string; browserHash: string; verifierCipher: string }
    | undefined;
  let seenAuth = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init),
        path = new URL(request.url);
      assert.equal(path.origin, qaUrl);
      if (path.pathname === "/auth/v1/user") {
        seenAuth++;
        assert.equal(
          request.headers.get("apikey"),
          env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        );
        if (request.headers.get("authorization") !== "Bearer synthetic-user")
          return Response.json({ message: "denied" }, { status: 401 });
        return Response.json({
          id: owner,
          aud: "authenticated",
          is_anonymous: false,
        });
      }
      assert.equal(path.pathname, "/rest/v1/rpc/google_calendar_store");
      assert.equal(request.headers.get("apikey"), env.SUPABASE_SECRET_KEY);
      const { expected_owner, operation, payload } = await request.json();
      assert.equal(expected_owner, owner);
      if (operation === "begin") {
        attempt = payload;
        return Response.json(null);
      }
      if (operation === "consume") {
        if (
          !attempt ||
          attempt.stateHash !== payload.stateHash ||
          attempt.browserHash !== payload.browserHash
        )
          return Response.json(null);
        const cipher = attempt.verifierCipher;
        attempt = undefined;
        return Response.json(cipher);
      }
      throw Error("Unexpected test operation");
    },
  );
  const connect = (headers: Record<string, string>) =>
    new NextRequest(origin + "/api/google/connect", {
      method: "POST",
      headers: { host, ...headers },
    });
  assert.equal(
    (await googleAction(connect({ origin }), "connect")).status,
    401,
  );
  assert.equal(
    (
      await googleAction(
        connect({ origin, authorization: "Bearer wrong" }),
        "connect",
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await googleAction(
        connect({
          origin: "https://example.org",
          authorization: "Bearer synthetic-user",
        }),
        "connect",
      )
    ).status,
    403,
  );
  assert.equal(seenAuth, 1);
  const start = await googleAction(
    connect({ origin, authorization: "Bearer synthetic-user" }),
    "connect",
  );
  assert.equal(start.status, 200);
  const cookie = start.headers.get("set-cookie") ?? "";
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\/api\/google\/callback/);
  const { url } = await start.json();
  const state = new URL(url).searchParams.get("state");
  assert.ok(state);
  const callback = (withCookie: boolean, requestHost = host) =>
    new NextRequest(localCallback + "?error=access_denied&state=" + state, {
      headers: withCookie
        ? { host: requestHost, cookie: cookie.split(";")[0] }
        : { host: requestHost },
    });
  const wrongHost = await googleCallback(callback(true, "localhost:3000"));
  assert.equal(wrongHost.headers.get("location"), "/?google=error");
  const missing = await googleCallback(callback(false));
  assert.equal(missing.status, 303);
  assert.equal(missing.headers.get("location"), "/?google=error");
  const denied = await googleCallback(callback(true));
  assert.equal(denied.headers.get("location"), "/?google=denied");
  assert.match(denied.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(denied.headers.get("referrer-policy"), "no-referrer");
  assert.match(denied.headers.get("set-cookie") ?? "", /Max-Age=0/);
  assert.equal(
    (await googleCallback(callback(true))).headers.get("location"),
    "/?google=error",
  );
  assert.equal(seenAuth, 2);
  const broken = new NextRequest(origin + "/api/google/selection", {
    method: "POST",
    headers: {
      host,
      origin,
      authorization: "Bearer synthetic-user",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      calendars: [
        { id: "dup", visible: true, busy: false },
        { id: "dup", visible: false, busy: true },
      ],
    }),
  });
  assert.equal((await googleAction(broken, "selection")).status, 400);
});

test("staged consent completes once for the current initiator and refresh retries a rejected access token", async (t) => {
  const config = syntheticConfig(t);
  const otherOwner = "c5134dff-a399-486b-842a-bfa0b238a108";
  const account = "primary@example.test",
    code = "synthetic-google-code";
  let challenge = "",
    tokenCipher = "",
    access = "sample-initial-access";
  let exchangeCalls = 0,
    refreshCalls = 0,
    revoked = false,
    denyNextRead = false;
  let attempt:
    | {
        stateHash: string;
        browserHash: string;
        verifierCipher: string;
        codeCipher?: string;
        claimed?: boolean;
      }
    | undefined;
  const readFailures: string[] = [];
  const status = () => ({
    connected: !!tokenCipher,
    account: tokenCipher ? account : null,
    scopes: tokenCipher ? googleScopes : [],
    calendars: [],
    events: [],
  });
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init),
        url = new URL(request.url);
      if (url.origin === qaUrl && url.pathname === "/auth/v1/user") {
        assert.equal(
          request.headers.get("apikey"),
          config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        );
        const user =
          request.headers.get("authorization") === "Bearer sample-A"
            ? owner
            : otherOwner;
        return Response.json({
          id: user,
          aud: "authenticated",
          is_anonymous: false,
        });
      }
      if (
        url.origin === qaUrl &&
        url.pathname === "/rest/v1/rpc/google_calendar_job"
      ) {
        const input = await request.json();
        assert.equal(input.expected_owner, owner);
        assert.equal(input.operation, "status");
        return Response.json({ enabled: false, state: "off" });
      }
      if (
        url.origin === qaUrl &&
        url.pathname === "/rest/v1/rpc/google_calendar_store"
      ) {
        assert.equal(request.headers.get("apikey"), config.SUPABASE_SECRET_KEY);
        const { expected_owner, operation, payload } = await request.json();
        assert.equal(expected_owner, owner);
        switch (operation) {
          case "begin":
            attempt = payload;
            return Response.json(null);
          case "stage":
            if (
              !attempt ||
              attempt.stateHash !== payload.stateHash ||
              attempt.browserHash !== payload.browserHash ||
              attempt.codeCipher
            )
              return Response.json(false);
            assert.notEqual(payload.codeCipher, code);
            attempt.codeCipher = payload.codeCipher;
            return Response.json(true);
          case "claimStaged":
            if (
              !attempt?.codeCipher ||
              attempt.claimed ||
              attempt.stateHash !== payload.stateHash ||
              attempt.browserHash !== payload.browserHash
            )
              return Response.json(null);
            attempt.claimed = true;
            return Response.json({
              verifierCipher: attempt.verifierCipher,
              codeCipher: attempt.codeCipher,
            });
          case "connect":
            assert.equal(payload.account, account);
            assert.deepEqual(payload.scopes, googleScopes);
            tokenCipher = payload.tokenCipher;
            assert.ok(!tokenCipher.includes(access));
            return Response.json(true);
          case "session":
            return Response.json(
              tokenCipher
                ? { generation: "sample-generation", tokenCipher }
                : null,
            );
          case "rotate":
            assert.equal(payload.oldCipher, tokenCipher);
            tokenCipher = payload.newCipher;
            return Response.json(true);
          case "startSync":
            return Response.json({ ticket: "sample-ticket", calendars: [] });
          case "finishSync":
            return Response.json(true);
          case "failSync":
            readFailures.push(payload.code);
            return Response.json(null);
          case "status":
            return Response.json(status());
          case "disconnect": {
            const previous = tokenCipher;
            tokenCipher = "";
            return Response.json({
              tokenCipher: previous,
              claim: "sample-claim",
            });
          }
          case "finishDisconnect":
            assert.equal(payload.claim, "sample-claim");
            return Response.json(null);
          default:
            assert.fail("unexpected store operation");
        }
      }
      if (url.href === "https://oauth2.googleapis.com/token") {
        assert.equal(request.method, "POST");
        const params = new URLSearchParams(await request.text());
        if (params.get("grant_type") === "authorization_code") {
          assert.equal(params.get("code"), code);
          assert.equal(params.get("redirect_uri"), localCallback);
          assert.equal(
            createHash("sha256")
              .update(params.get("code_verifier")!)
              .digest("base64url"),
            challenge,
          );
          exchangeCalls++;
          return Response.json({
            token_type: "Bearer",
            access_token: access,
            refresh_token: "sample-refresh",
            scope: googleScopes.join(" "),
            expires_in: 3600,
          });
        }
        assert.equal(params.get("grant_type"), "refresh_token");
        assert.equal(params.get("refresh_token"), "sample-refresh");
        refreshCalls++;
        access = "sample-fresh-access";
        return Response.json({
          token_type: "Bearer",
          access_token: access,
          expires_in: 3600,
        });
      }
      if (url.href === "https://oauth2.googleapis.com/revoke") {
        assert.equal(tokenCipher, "");
        assert.equal(request.method, "POST");
        assert.equal(
          new URLSearchParams(await request.text()).get("token"),
          "sample-refresh",
        );
        revoked = true;
        return new Response(null);
      }
      assert.equal(
        url.origin + url.pathname,
        "https://www.googleapis.com/calendar/v3/users/me/calendarList",
      );
      assert.equal(request.method, "GET");
      assert.equal(request.headers.get("authorization"), "Bearer " + access);
      if (denyNextRead) {
        denyNextRead = false;
        return Response.json({ error: {} }, { status: 401 });
      }
      return Response.json({ items: [{ id: account, primary: true }] });
    },
  );
  function post(
    route: string,
    user = "sample-A",
    extras: Record<string, string> = {},
  ) {
    return new NextRequest(origin + "/api/google/" + route, {
      method: "POST",
      headers: { host, origin, authorization: "Bearer " + user, ...extras },
    });
  }
  const start = await googleAction(post("connect"), "connect");
  assert.equal(start.status, 200);
  const auth = new URL((await start.json()).url);
  challenge = auth.searchParams.get("code_challenge")!;
  const callbackUrl = new URL(localCallback);
  callbackUrl.search = new URLSearchParams({
    state: auth.searchParams.get("state")!,
    code,
  }).toString();
  const callback = () =>
    new NextRequest(callbackUrl, {
      headers: { host, cookie: start.headers.getSetCookie()[0].split(";")[0] },
    });
  const staged = await googleCallback(callback());
  const location = staged.headers.get("location") || "";
  assert.match(location, /^\/api\/google\/confirm#[A-Za-z0-9_-]{43}$/);
  const hash = location.split("#")[1];
  const receipt = staged.headers
    .getSetCookie()
    .find((header) => header.startsWith("fieldwork_finish_"));
  assert.ok(receipt);
  assert.match(receipt, /HttpOnly; SameSite=Strict/);
  assert.ok(!receipt.includes(code));
  assert.equal(
    (await googleCallback(callback())).headers.get("location"),
    "/?google=error",
  );
  assert.equal(exchangeCalls, 0);
  const proof = { cookie: receipt.split(";")[0], "x-fieldwork-attempt": hash };
  assert.notEqual(
    (await googleComplete(post("complete", "sample-B", proof))).status,
    200,
  );
  assert.equal(exchangeCalls, 0);
  const completed = await googleComplete(post("complete", "sample-A", proof));
  assert.equal(completed.status, 200);
  assert.deepEqual(await completed.json(), { connected: true });
  const verified = await googleAction(
    new NextRequest(origin + "/api/google/status", {
      headers: { host, authorization: "Bearer sample-A" },
    }),
    "status",
  );
  assert.equal(verified.status, 200);
  const { grant: metadata, job, ...publicStatus } = await verified.json();
  assert.deepEqual(publicStatus, { ...status(), configured: true });
  assert.ok(Number.isFinite(Date.parse(metadata.grantedAt)));
  assert.equal(metadata.refreshExpiresAt, null);
  assert.equal(job.enabled, false);
  assert.notEqual(
    (await googleComplete(post("complete", "sample-A", proof))).status,
    200,
  );
  assert.equal(exchangeCalls, 1);
  denyNextRead = true;
  const synced = await googleAction(post("refresh"), "refresh");
  assert.equal(synced.status, 200);
  assert.deepEqual(await synced.json(), { ...status(), configured: true });
  assert.equal(refreshCalls, 1);
  assert.deepEqual(readFailures, ["calendar_unauthorized"]);
  const disconnected = await googleAction(post("disconnect"), "disconnect");
  assert.deepEqual(await disconnected.json(), {
    disconnected: true,
    revoked: true,
  });
  assert.equal(revoked, true);
});
