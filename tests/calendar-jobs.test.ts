import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  normalizeReminders,
  defaultReminders,
  noReminders,
} from "../lib/reminders.ts";
import {
  googleBody,
  remoteRow,
  reconcile,
  localExceptions,
} from "../lib/server/google-merge.ts";
import {
  googleRequest,
  CalendarSyncError,
} from "../lib/server/google-target.ts";
import { jobFailure } from "../lib/server/google-job.ts";
import {
  googleEnvironment,
  matchesGoogleHost,
  productionDb,
  productionCallback,
  GoogleAuthError,
} from "../lib/server/google-auth.ts";

test("calendar reminder defaults, opt-out, provider order, limits and instance overrides", () => {
  const rows = normalizeReminders({
    useDefault: false,
    overrides: [
      { minutes: 40320, method: "email" },
      { minutes: 0, method: "popup" },
      { minutes: 0, method: "popup" },
    ],
  });
  assert.deepEqual(
    rows.overrides.map((r) => r.minutes),
    [0, 40320],
  );
  for (const invalid of [-1, 40321, 2.5])
    assert.throws(() =>
      normalizeReminders({
        useDefault: false,
        overrides: [{ method: "popup", minutes: invalid }],
      }),
    );
  assert.throws(() =>
    normalizeReminders({
      useDefault: false,
      overrides: Array(6).fill({ method: "popup", minutes: 10 }),
    }),
  );
  const input = {
    id: "qa",
    summary: "QA",
    start: { date: "2026-12-08" },
    end: { date: "2026-12-09" },
    recurrence: ["RRULE:FREQ=DAILY;COUNT=2"],
  };
  const master = remoteRow(input).value!;
  assert.deepEqual(master.reminders, defaultReminders);
  assert.deepEqual(
    googleBody({ ...master, reminders: noReminders }).reminders,
    noReminders,
  );
  const base = { master, exceptions: {} },
    local = { master: { ...master, reminders: rows }, exceptions: {} };
  const changed = {
    master: { ...master, reminders: noReminders },
    exceptions: {},
  };
  assert.deepEqual(reconcile(base, local, changed).conflicts, [
    "event.reminders",
  ]);
  assert.deepEqual(
    reconcile(base, local, { ...base, master: { ...master, location: "QA" } })
      .value?.master.reminders,
    rows,
  );
  const [exception] = localExceptions({
    ...base,
    exceptions: {
      "2026-12-09": {
        ...master,
        reminders: rows,
        when: {
          ...master.when,
          start: "2026-12-09",
          end: "2026-12-10",
          rule: null,
        },
      },
    },
  });
  assert.equal(exception.ordinal, 1);
  assert.deepEqual(exception.calendar_reminders, rows);
});

test("quota response and expired authorization yield bounded, non-sensitive recovery information", async () => {
  for (const status of [403, 429]) {
    await assert.rejects(
      googleRequest(
        "synthetic",
        "calendars/qa",
        {},
        {
          fetch: async () =>
            Response.json(
              { error: { errors: [{ reason: "userRateLimitExceeded" }] } },
              { status, headers: { "Retry-After": "120" } },
            ),
        },
      ),
      (e: unknown) =>
        e instanceof CalendarSyncError &&
        jobFailure(e) === "rate_limited" &&
        e.retryAfter === 120,
    );
  }
  assert.equal(
    jobFailure(new GoogleAuthError("reconnect_required")),
    "reconnect_required",
  );
  assert.equal(jobFailure(Error(), true), "timeout");
  assert.equal(jobFailure(new TypeError()), "network");
});

test("Postgres isolates jobs, serializes browser and cron work, recovers leases, retains edits and stops on disconnect", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const one = async (sql: string, args: unknown[] = []) =>
    (await db.query<{ v: any }>(sql, args)).rows[0]?.v;
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; grant usage on schema auth to authenticated,anon;`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const f of (await readdir(dir)).sort())
    await db.exec(await readFile(new URL(f, dir), "utf8"));
  await db.query("insert into auth.users values ($1),($2)", [a, b]);
  await db.query(
    "insert into fieldwork_google.connections(owner_id,token_cipher,account,scopes) values ($1,'mock','QA','[]')",
    [a],
  );
  const job = (op: string, p: Record<string, unknown> = {}, owner = a) =>
    one("select public.google_calendar_job($1,$2,$3) v", [
      owner,
      op,
      JSON.stringify(p),
    ]);
  const claim = (trigger: string) => job("claim", { trigger });
  const tick = () => one("select fieldwork_google.issue_calendar_tick() v");
  const redeem = (s: string) =>
    one("select public.claim_calendar_tick($1) v", [s]);
  const nonce = await tick();
  await db.exec("set role authenticated");
  await assert.rejects(job("status"), /permission denied/);
  await assert.rejects(tick(), /permission denied/);
  await assert.rejects(redeem(nonce), /permission denied/);
  await db.exec("reset role;set role service_role");
  assert.equal(await redeem(nonce), true);
  assert.equal(await redeem(nonce), false);
  assert.equal(await job("status", {}, b), null);
  assert.equal(await claim("cron"), null);
  await job("configure", { enabled: true });
  const first = await claim("cron");
  assert.ok(first.lease);
  assert.equal(await claim("manual"), null);
  await db.exec("reset role");
  await db.query(
    "insert into public.scheduled_blocks(owner_id,title,starts_at,ends_at,google_sync) values ($1,'Synthetic',now(),now()+interval '1 hour',true)",
    [a],
  );
  await db.exec("set role service_role");
  await job("finish", { ...first, audited: true });
  assert.equal((await job("status")).pending, true);
  const edit = await claim("edit");
  assert.ok(edit.lease);
  await job("finish", edit);
  await db.exec("reset role");
  assert.equal(
    await one("select due_at = date_bin(interval '15 minutes', last_success, timestamptz '2000-01-01 00:00+00') + interval '15 minutes' v from fieldwork_google.calendar_jobs where owner_id=$1", [a]),
    true,
  );
  await db.exec("set role service_role");
  const quotaTest = await claim("manual");
  await job("finish", { ...quotaTest, error: "rate_limited", retryAfter: 120 });
  let state = await job("status");
  assert.ok(Date.parse(state.retryAt) - Date.now() > 118000);
  assert.equal(await claim("foreground"), null);
  const manual = await claim("manual");
  await db.exec("reset role");
  await db.query(
    "update fieldwork_google.calendar_jobs set lease_until=now()-interval '1 minute' where owner_id=$1",
    [a],
  );
  await db.exec("set role service_role");
  const recovery = await claim("manual");
  assert.ok(recovery.lease !== manual.lease);
  assert.equal(await job("finish", manual), false);
  await job("finish", { ...recovery, error: "reconnect_required" });
  assert.equal(await claim("cron"), null);
  assert.equal((await job("status")).state, "reconnect");
  await db.exec("reset role");
  await db.query("delete from fieldwork_google.connections where owner_id=$1", [
    a,
  ]);
  assert.equal(await job("status"), null);
  assert.equal(
    await one(
      "select count(*)::int v from public.scheduled_blocks where owner_id=$1",
      [a],
    ),
    1,
  );
});

test("hosted Google routes require an explicit production-only origin/project pairing", () => {
  const env = {
    FIELDWORK_GOOGLE_ENV: "production",
    NEXT_PUBLIC_SUPABASE_URL: productionDb,
    GOOGLE_REDIRECT_URI: productionCallback,
    CONTEXT: "production",
    BRANCH: "production",
  };
  assert.ok(googleEnvironment(env));
  assert.equal(googleEnvironment({ ...env, CONTEXT: "deploy-preview" }), null);
  assert.equal(googleEnvironment({ ...env, BRANCH: "codex/phase-4c" }), null);
  assert.equal(googleEnvironment({ ...env, FIELDWORK_GOOGLE_ENV: "qa" }), null);
  const host = new URL(productionCallback).host;
  assert.ok(
    matchesGoogleHost(
      new Request(productionCallback, { headers: { host } }),
      productionCallback,
    ),
  );
  assert.equal(
    matchesGoogleHost(
      new Request("https://preview.example/api/google/callback", {
        headers: { host },
      }),
      productionCallback,
    ),
    false,
  );
});
