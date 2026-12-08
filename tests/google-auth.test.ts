import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { appCreatedScope } from "../lib/google-calendar.ts";
import {
  checkGoogleOrigin,
  claimGoogleAttempt,
  disconnectGoogle,
  finishGoogle,
  googleConfig,
  googleScopes,
  localCallback,
  qaUrl,
  readGoogleState,
  seal,
  startGoogle,
  unseal,
  validGoogleAccess,
} from "../lib/server/google-auth.ts";

const owner = "27527ccd-ed0a-4f00-810e-f0670548cf71";
const config = {
  key: randomBytes(32),
  clientId: "synthetic.apps.googleusercontent.com",
  secret: "mock-secret",
  redirect: localCallback,
};
const digest = (v: string) =>
  createHash("sha256").update(v).digest("base64url");
const tokenData = {
  token_type: "Bearer",
  access_token: "mock-access",
  refresh_token: "mock-refresh",
  scope: googleScopes.join(" "),
  expires_in: 3600,
};
function encrypted(access: string, expires: number) {
  return seal(
    JSON.stringify({
      access,
      expires,
      scopes: googleScopes,
      refresh: "mock-refresh",
    }),
    owner + ":tokens",
    config.key,
  );
}

test("integration requires explicit QA environment and a 256-bit server key", () => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: qaUrl,
    GOOGLE_CLIENT_ID: config.clientId,
    GOOGLE_CLIENT_SECRET: config.secret,
    GOOGLE_REDIRECT_URI: localCallback,
    GOOGLE_TOKEN_ENCRYPTION_KEY: config.key.toString("base64"),
  };
  assert.ok(googleConfig(env));
  for (const bad of [
    { GOOGLE_TOKEN_ENCRYPTION_KEY: "small" },
    { GOOGLE_CLIENT_SECRET: "" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://production.example" },
    { GOOGLE_REDIRECT_URI: localCallback + "?next=elsewhere" },
  ])
    assert.equal(googleConfig({ ...env, ...bad }), null);
});

test("OAuth requires the QA Host and POST Origin even when Next normalizes the loopback URL", () => {
  const { origin: here, host } = new URL(localCallback);
  const normalized = "http://localhost:3000";
  const req = (url: string, headers: Record<string, string>) =>
    new Request(url + "/api/google/connect", { method: "POST", headers });
  for (const url of [here, normalized]) {
    assert.doesNotThrow(() =>
      checkGoogleOrigin(req(url, { host, origin: here })),
    );
    const invalidHeaders: Record<string, string>[] = [
      { host },
      { origin: here },
      { host: "localhost:3000", origin: here },
      { host: "elsewhere.example", origin: here, "x-forwarded-host": host },
      { host: "127.0.0.1:3001", origin: here },
      { host, origin: normalized },
      { host, origin: "https://elsewhere.example" },
      { host, origin: here, "sec-fetch-site": "cross-site" },
    ];
    for (const headers of invalidHeaders) {
      assert.throws(
        () => checkGoogleOrigin(req(url, headers)),
        /invalid_origin/,
      );
    }
  }
  for (const r of [
    req("https://elsewhere.example", { host, origin: here }),
    req("http://localhost:3001", { host, origin: here }),
    req("https://localhost:3000", { host, origin: here }),
  ])
    assert.throws(() => checkGoogleOrigin(r), /invalid_origin/);
});

test("encrypted values reject another user, another purpose and changed ciphertext", () => {
  const value = seal("synthetic-token", owner + ":tokens", config.key);
  assert.equal(unseal(value, owner + ":tokens", config.key), "synthetic-token");
  assert.throws(() => unseal(value, owner + ":pkce", config.key));
  assert.throws(() => unseal(value, "other:tokens", config.key));
  const changed = value.split(".");
  changed[2] = (changed[2][0] === "A" ? "B" : "A") + changed[2].slice(1);
  assert.throws(() => unseal(changed.join("."), owner + ":tokens", config.key));
});

test("state is short lived, one-time, bound to browser and PKCE S256", async () => {
  let stored: { hash: string; binding: string; cipher: string } | undefined;
  const store = {
    begin: async (hash: string, binding: string, cipher: string) => {
      stored = { hash, binding, cipher };
    },
    consume: async (hash: string, binding: string) => {
      if (!stored || hash !== stored.hash || binding !== stored.binding)
        return null;
      const { cipher } = stored;
      stored = undefined;
      return cipher;
    },
  };
  const now = Date.now();
  const { url, binding } = await startGoogle(config, owner, store, now);
  const auth = new URL(url);
  assert.equal(auth.origin, "https://accounts.google.com");
  assert.equal(auth.searchParams.get("scope"), googleScopes.join(" "));
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  const state = auth.searchParams.get("state")!;
  assert.throws(() => readGoogleState(state, config, now + 600_000));
  const { stateHash } = readGoogleState(state, config, now);
  await assert.rejects(
    claimGoogleAttempt(
      store,
      owner,
      stateHash,
      randomBytes(32).toString("base64url"),
      config,
    ),
    /invalid_state/,
  );
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      claimGoogleAttempt(store, owner, stateHash, binding, config),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const winner = results.find((r) => r.status === "fulfilled");
  assert.ok(winner?.status === "fulfilled");
  assert.equal(digest(winner.value), auth.searchParams.get("code_challenge"));
});

test("Google code exchange uses PKCE, only allowed scopes and encrypted storage; disconnect wins a late exchange", async (t) => {
  let offeredScopes = tokenData.scope,
    saved = "",
    generationCurrent = true;
  let resolveFetch!: () => void;
  let delayed = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    const body = init.body as URLSearchParams;
    assert.equal(body.get("code_verifier"), "synthetic-verifier");
    assert.equal(body.get("redirect_uri"), localCallback);
    if (delayed)
      await new Promise<void>((r) => {
        resolveFetch = r;
      });
    return Response.json({ ...tokenData, scope: offeredScopes });
  });
  const store = {
    connect: async (_state: string, cipher: string) => {
      if (!generationCurrent) return false;
      saved = cipher;
      return true;
    },
  };
  const run = () =>
    finishGoogle(
      config,
      owner,
      store,
      "stateHash",
      "synthetic-verifier",
      "code",
      async () => "primary@example.test",
    );
  await run();
  assert.ok(!saved.includes("mock-access"));
  assert.equal(
    JSON.parse(unseal(saved, owner + ":tokens", config.key)).refresh,
    "mock-refresh",
  );
  offeredScopes = googleScopes[0];
  await assert.rejects(run(), /scope_mismatch/);
  offeredScopes = tokenData.scope + " https://www.googleapis.com/auth/calendar";
  await assert.rejects(run(), /scope_mismatch/);
  offeredScopes = tokenData.scope;
  delayed = true;
  const running = run();
  generationCurrent = false;
  resolveFetch();
  await assert.rejects(running, /connection_changed/);
});

test("access refresh reuses unexpired tokens and handles expiry, CAS races and revoked grants", async (t) => {
  let cipher = encrypted("initial", Date.now() + 900_000);
  let competing = false,
    revoked = false;
  let count = 0;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    count++;
    assert.equal(
      (init.body as URLSearchParams).get("refresh_token"),
      "mock-refresh",
    );
    if (revoked)
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    return Response.json({
      access_token: "fresh",
      expires_in: 3600,
      token_type: "Bearer",
    });
  });
  const store = {
    session: async () => ({ generation: "g", tokenCipher: cipher }),
    rotate: async (_: string, old: string, next: string) => {
      assert.equal(old, cipher);
      cipher = competing
        ? encrypted("another-worker", Date.now() + 3600_000)
        : next;
      return !competing;
    },
  };
  assert.equal(
    (await validGoogleAccess(config, owner, store)).access,
    "initial",
  );
  assert.equal(count, 0);
  cipher = encrypted("expired", Date.now() - 1);
  assert.equal((await validGoogleAccess(config, owner, store)).access, "fresh");
  assert.equal(count, 1);
  competing = true;
  assert.equal(
    (await validGoogleAccess(config, owner, store, "g")).access,
    "another-worker",
  );
  await assert.rejects(
    validGoogleAccess(config, owner, store, "obsolete-generation"),
    /connection_changed/,
  );
  revoked = true;
  await assert.rejects(
    validGoogleAccess(config, owner, store, "g"),
    /reconnect_required/,
  );
});

test("dedicated calendar consent is bound to the attempt and retained on refresh", async (t) => {
  const scopes = [...googleScopes, appCreatedScope];
  const now = Date.now();
  const attempt = await startGoogle(config, owner, { begin: async () => {} }, now, "sync");
  const auth = new URL(attempt.url);
  assert.deepEqual(auth.searchParams.get("scope")?.split(" "), scopes);
  const intent = readGoogleState(auth.searchParams.get("state")!, config, now);
  assert.equal(intent.consent, "sync");
  let returned = scopes.join(" ");
  let cipher = "";
  t.mock.method(globalThis, "fetch", async () => Response.json({ ...tokenData, scope: returned }));
  const store = {
    connect: async (_state: string, sealed: string) => { cipher = sealed; return true; },
    session: async () => ({ generation: "g", tokenCipher: cipher }),
    rotate: async (_generation: string, old: string, next: string) => {
      assert.equal(old, cipher);
      cipher = next;
      return true;
    },
  };
  const exchange = (mode: "read" | "sync") =>
    finishGoogle(config, owner, store, intent.stateHash, "verifier", "code", async () => "qa", mode);
  await assert.rejects(exchange("read"), /scope_mismatch/);
  await exchange(intent.consent);
  await validGoogleAccess(config, owner, store, "g");
  assert.deepEqual(JSON.parse(unseal(cipher, owner + ":tokens", config.key)).scopes, scopes);
  returned = googleScopes.join(" ");
  await assert.rejects(exchange("sync"), /scope_mismatch/);
  await assert.rejects(validGoogleAccess(config, owner, store, "g"), /scope_mismatch/);
  returned = scopes.join(" ") + " https://www.googleapis.com/auth/calendar.events";
  await assert.rejects(exchange("sync"), /scope_mismatch/);
});

test("disconnect clears local credentials before revocation and reports network failure", async (t) => {
  const cipher = encrypted("mock-access", Date.now());
  let present = true;
  let released = 0;
  const store = {
    disconnect: async () => {
      if (!present) return null;
      present = false;
      return { tokenCipher: cipher, claim: "revocation-claim" };
    },
    finishDisconnect: async (claim: string) => {
      assert.equal(claim, "revocation-claim");
      released++;
    },
  };
  let response = 200;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(present, false);
    assert.equal(url, "https://oauth2.googleapis.com/revoke");
    assert.equal((init.body as URLSearchParams).get("token"), "mock-refresh");
    return Response.json({}, { status: response });
  });
  assert.equal(await disconnectGoogle(config, owner, store), true);
  assert.equal(await disconnectGoogle(config, owner, store), true);
  present = true;
  response = 503;
  assert.equal(await disconnectGoogle(config, owner, store), false);
  assert.equal(present, false);
  assert.equal(released, 1);
});
