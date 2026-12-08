import { it } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

it("isolates provider credentials, selections and versioned snapshots by authenticated owner", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,anon;`);
  await db.query("insert into auth.users values ($1),($2)", [a, b]);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).sort())
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  const rpc = async (owner, op, data = {}) =>
    (
      await db.query(
        "select public.google_calendar_store($1,$2,$3) as result",
        [owner, op, JSON.stringify(data)],
      )
    ).rows[0].result;
  const attempt = {
    stateHash: "test-state",
    browserHash: "test-binding",
    verifierCipher: "simulated-cipher",
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
  const grant = {
    stateHash: attempt.stateHash,
    tokenCipher: "synthetic-ciphertext",
    account: "Synthetic",
    scopes: ["readonly"],
  };
  await db.exec("set role service_role");
  await rpc(a, "begin", attempt);
  assert.equal(await rpc(b, "consume", attempt), null);
  assert.equal(
    await rpc(a, "consume", { ...attempt, browserHash: "other-browser" }),
    null,
  );
  assert.equal(await rpc(a, "connect", grant), false);
  assert.equal(
    await rpc(a, "stage", {
      ...attempt,
      browserHash: "wrong",
      codeCipher: "fake-code-cipher",
    }),
    false,
  );
  assert.equal(
    await rpc(a, "stage", { ...attempt, codeCipher: "fake-code-cipher" }),
    true,
  );
  assert.equal(
    await rpc(a, "stage", { ...attempt, codeCipher: "replacement" }),
    false,
  );
  assert.equal(await rpc(a, "consume", attempt), null);
  assert.equal(await rpc(b, "claimStaged", attempt), null);
  assert.equal(
    await rpc(a, "claimStaged", { ...attempt, browserHash: "other" }),
    null,
  );
  assert.deepEqual(await rpc(a, "claimStaged", attempt), {
    verifierCipher: attempt.verifierCipher,
    codeCipher: "fake-code-cipher",
  });
  assert.equal(await rpc(a, "claimStaged", attempt), null);
  assert.equal(await rpc(a, "consume", attempt), null);
  assert.equal(await rpc(a, "connect", grant), true);
  assert.equal(await rpc(a, "connect", grant), false);
  const { generation } = await rpc(a, "session");
  assert.equal(await rpc(b, "session"), null);
  assert.equal(
    await rpc(b, "rotate", {
      generation,
      oldCipher: grant.tokenCipher,
      newCipher: "changed",
    }),
    false,
  );
  assert.equal(
    await rpc(a, "rotate", {
      generation,
      oldCipher: grant.tokenCipher,
      newCipher: "new-cipher",
    }),
    true,
  );
  assert.equal(
    await rpc(a, "rotate", {
      generation,
      oldCipher: grant.tokenCipher,
      newCipher: "stale",
    }),
    false,
  );
  const calendar = {
    id: "synthetic-cal",
    name: "Synthetic calendar",
    primary: true,
    timeZone: "Asia/Hong_Kong",
  };
  const event = {
    id: "item",
    calendarId: calendar.id,
    title: "Synthetic external fixture",
    start: "2026-12-04",
    end: "2026-12-05",
    allDay: true,
  };
  const sync = {
    generation,
    calendars: [calendar],
    events: [event],
    windowStart: "2026-12-01T00:00:00Z",
    windowEnd: "2027-01-01T00:00:00Z",
  };
  const startSync = async () =>
    (await rpc(a, "startSync", { generation })).ticket;
  const install = (ticket, changes = {}) =>
    rpc(a, "finishSync", { ...sync, ticket, ...changes });
  assert.equal(await install(await startSync()), true);
  assert.deepEqual((await rpc(a, "status")).events, []); // a new calendar is opt-in
  assert.deepEqual((await rpc(b, "status")).calendars, []);
  const stale = await startSync();
  await rpc(a, "select", {
    calendars: [{ id: calendar.id, busy: true, visible: false }],
  });
  assert.equal(await install(stale), false);
  const older = await startSync(),
    current = await startSync();
  assert.equal(await install(older), false);
  assert.equal(await install(current), true);
  const status = await rpc(a, "status");
  assert.deepEqual(status.events, [event]);
  assert.equal(status.calendars[0].busy, true);
  assert.equal(status.calendars[0].visible, false);
  assert.doesNotMatch(
    JSON.stringify(status),
    /cipher|tokenCipher|stateHash|generation/,
  );
  await assert.rejects(
    install(await startSync(), { events: [event, event] }),
    /duplicate key/,
  );
  assert.deepEqual((await rpc(a, "status")).events, [event]);
  await assert.rejects(
    rpc(b, "select", {
      calendars: [{ id: calendar.id, busy: true, visible: true }],
    }),
    /Invalid selection/,
  );
  const outstanding = await startSync();
  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role; set role " + role);
    for (const id of [a, b]) {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      await assert.rejects(rpc(a, "status"), /permission denied/);
      await assert.rejects(
        db.query("select token_cipher from fieldwork_google.connections"),
        /permission denied/,
      );
      if (role === "authenticated") {
        const snapshot = (await db.query("select workspace_snapshot() as data"))
          .rows[0].data;
        assert.doesNotMatch(
          JSON.stringify(snapshot),
          /Synthetic external fixture|synthetic-cal|cipher/,
        );
      }
    }
  }
  await db.exec("reset role; set role service_role");
  await rpc(a, "begin", attempt);
  await rpc(a, "consume", attempt);
  const secondGrant = { ...grant, account: "Another QA Google fixture" };
  await rpc(b, "begin", attempt);
  await rpc(b, "consume", attempt);
  assert.equal(await rpc(b, "connect", secondGrant), true);
  await rpc(b, "begin", attempt);
  await rpc(b, "consume", attempt);
  assert.equal(
    await rpc(b, "connect", { ...grant, account: grant.account.toUpperCase() }),
    false,
  );
  assert.equal((await rpc(b, "status")).account, secondGrant.account);
  const reservation = await rpc(a, "disconnect");
  assert.equal(reservation.tokenCipher, "new-cipher");
  await rpc(b, "finishDisconnect", { claim: reservation.claim });
  assert.equal(await rpc(b, "connect", grant), false);
  await rpc(a, "finishDisconnect", { claim: reservation.claim });
  assert.equal(await rpc(b, "connect", grant), false);
  const otherGrant = await rpc(b, "disconnect");
  await rpc(b, "finishDisconnect", { claim: otherGrant.claim });
  await rpc(b, "begin", attempt);
  await rpc(b, "consume", attempt);
  assert.equal(await rpc(b, "connect", grant), true);
  assert.equal(await install(outstanding), false);
  assert.equal(await rpc(a, "connect", grant), false);
  assert.equal((await rpc(a, "status")).connected, false);
  assert.deepEqual((await rpc(a, "status")).events, []);
  await rpc(a, "begin", { ...attempt, expiresAt: "2000-01-01T00:00:00Z" });
  assert.equal(await rpc(a, "consume", attempt), null);
});

it("binds one secondary calendar per owner and rejects crossed leases, stale edits and browser access", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,anon;`);
  await db.query("insert into auth.users values ($1),($2)", [a, b]);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).sort())
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  const rpc = async (fn, uid, op, payload = {}) =>
    (
      await db.query("select public." + fn + "($1,$2,$3) as data", [
        uid,
        op,
        JSON.stringify(payload),
      ])
    ).rows[0].data;
  const target = "google_sync_target",
    map = "google_event_mapping",
    grants = "google_calendar_store";
  await db.exec("set role service_role");
  async function setup(owner, account) {
    const attempt = {
      stateHash: "s",
      browserHash: "b",
      verifierCipher: "dummy",
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    };
    await rpc(grants, owner, "begin", attempt);
    await rpc(grants, owner, "consume", attempt);
    await rpc(grants, owner, "connect", {
      stateHash: "s",
      tokenCipher: "dummy",
      account,
      scopes: ["https://www.googleapis.com/auth/calendar.app.created"],
    });
    const { generation } = await rpc(grants, owner, "session");
    const { receipt } = await rpc(target, owner, "reserve", { generation });
    assert.equal(
      (await rpc(target, owner, "reserve", { generation })).reserved,
      false,
    );
    await assert.rejects(
      rpc(target, owner, "bind", {
        generation,
        receipt,
        calendarId: "primary",
      }),
    );
    await rpc(target, owner, "bind", {
      generation,
      receipt,
      calendarId: account + "@group.calendar.google.com",
    });
    const { lease } = await rpc(target, owner, "begin", { generation });
    return { generation, lease };
  }
  const ga = await setup(a, "synthetic-a"),
    gb = await setup(b, "synthetic-b");
  await assert.rejects(rpc(map, b, "stage", { ...ga, items: [] }));
  assert.equal(
    await rpc(target, a, "begin", { generation: ga.generation }),
    null,
  );
  await rpc(map, a, "stage", {
    ...ga,
    full: true,
    items: [{ id: "remote1", value: { title: "synthetic" } }],
  });
  assert.equal((await rpc(map, b, "work", gb)).items.length, 0);
  const { items } = await rpc(map, a, "work", ga);
  assert.equal(items.length, 1);
  const guard = {
    ...ga,
    blockId: items[0].map.block_id,
    version: items[0].map.version,
    revision: null,
  };
  await rpc(map, a, "issue", {
    ...guard,
    conflict: { fields: ["event.title"] },
  });
  await assert.rejects(rpc(map, a, "check", guard));
  const [link] = await rpc(map, a, "status");
  await assert.rejects(
    rpc(map, b, "resolve", {
      blockId: link.blockId,
      version: link.version,
      choice: "google",
    }),
  );
  await rpc(map, a, "resolve", {
    blockId: link.blockId,
    version: link.version,
    choice: "later",
  });
  await rpc(target, a, "finish", { ...ga, cursor: "abc" });
  await assert.rejects(rpc(map, a, "work", ga));
  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role; set role " + role);
    for (const owner of [a, b])
      for (const fn of [target, map])
        await assert.rejects(rpc(fn, owner, "status"), /permission denied/);
  }
});
