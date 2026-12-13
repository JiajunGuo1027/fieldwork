import { it } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

it("upgrades v0.2.0 without enrolling old blocks, then binds a revision-checked owner selection", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to anon,authenticated;`);
  await db.query("insert into auth.users values ($1),($2)", [a, b]);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const files = (await readdir(dir)).sort();
  const migrate = async (list) => {
    for (const name of list)
      await db.exec(await readFile(new URL(name, dir), "utf8"));
  };
  assert.match(files[6], /guard_research_headers/);
  await migrate(files.slice(0, 7));
  const owner = async (uid) => {
    await db.exec("reset role; set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      uid,
    ]);
  };
  const snapshot = async () =>
    (await db.query("select public.workspace_snapshot() s")).rows[0].s;
  await owner(a);
  await db.exec(`insert into projects(title) values('Synthetic project');
    insert into tasks(title,project_id,due) select 'Synthetic task',id,'2026-12-21' from projects;
    insert into scheduled_blocks(title,task_id,starts_at,ends_at,reminder_minutes,notes,recurrence_rule)
    select '研究',id,'2026-12-01 09:00+08','2026-12-01 11:00+08',15,'private fixture','FREQ=DAILY;COUNT=2' from tasks;
    insert into weekly_goals(week_start,title,task_id) select '2026-11-30','Readout',id from tasks;`);
  const stable = await snapshot();
  const oldId = stable.blocks[0].id;
  await owner(b);
  const other = (
    await db.query(
      "insert into scheduled_blocks(title,starts_at,ends_at) values('Other account','2026-12-01 11:00+08','2026-12-01 12:00+08') returning id",
    )
  ).rows[0].id;
  await db.exec("reset role");
  await migrate(files.slice(7));
  await owner(a);
  const upgraded = await snapshot();
  for (const [k, v] of Object.entries(stable)) {
    if (k === "blocks") {
      assert.equal(upgraded.blocks.length, 1);
      // 4C backfills a reminder. The normal revision trigger must invalidate stale editors.
      for (const [field, val] of Object.entries(v[0])) {
        if (field === "revision")
          assert.notEqual(upgraded.blocks[0].revision, val);
        else assert.deepEqual(upgraded.blocks[0][field], val, field);
      }
      assert.deepEqual(upgraded.blocks[0].calendar_reminders, {
        useDefault: false,
        overrides: [{ method: "popup", minutes: 15 }],
      });
      assert.equal(upgraded.blocks[0].google_sync, null);
    } else assert.deepEqual(upgraded[k], v, k);
  }
  await assert.rejects(
    db.query("select public.restore_workspace($1,$2)", [
      a,
      JSON.stringify(stable),
    ]),
    /empty workspace/,
  );
  const recovery = crypto.randomUUID();
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1)", [recovery]);
  await owner(recovery);
  await db.query("select public.restore_workspace($1,$2)", [
    recovery,
    JSON.stringify(stable),
  ]);
  assert.equal((await snapshot()).blocks[0].id, oldId);
  assert.equal((await snapshot()).blocks[0].reminder_minutes, 15);
  assert.equal((await snapshot()).blocks[0].google_sync, null);
  await db.exec("reset role");
  const rpc = async (fn, op, payload = {}) =>
    (
      await db.query("select public." + fn + "($1,$2,$3) s", [
        a,
        op,
        JSON.stringify(payload),
      ])
    ).rows[0].s;
  const target = (op, payload) => rpc("google_sync_target", op, payload);
  const grants = (op, payload) => rpc("google_calendar_store", op, payload);
  const attempt = {
    stateHash: "synthetic",
    browserHash: "test",
    verifierCipher: "fake",
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
  await grants("begin", attempt);
  await grants("consume", attempt);
  await grants("connect", {
    stateHash: "synthetic",
    tokenCipher: "fake",
    account: "a@example.test",
    scopes: ["https://www.googleapis.com/auth/calendar.app.created"],
  });
  const { generation } = await grants("session");
  const { receipt } = await target("reserve", { generation });
  await target("bind", {
    generation,
    receipt,
    calendarId: "dedicated@group.calendar.google.com",
    name: "Fieldwork",
  });
  const first = (await target("status")).initialReview;
  assert.equal(first.total, 1);
  assert.equal(first.items[0].id, oldId);
  assert.ok(!JSON.stringify(first).includes("private fixture"));
  const approve = (digest, ids) =>
    target("approve", { generation, confirmed: true, digest, ids });
  for (const selection of [[other], [oldId, oldId], ["*"]])
    assert.equal(await approve(first.digest, selection), false);
  await db.query(
    "insert into scheduled_blocks(owner_id,title,starts_at,ends_at,google_sync) values($1,'Before consent','2026-12-01 15:00+08','2026-12-01 16:00+08',true)",
    [a],
  );
  assert.equal(await approve(first.digest, [oldId]), false);
  assert.equal((await target("status")).enabled, false);
  const second = (await target("status")).initialReview;
  assert.equal(second.items.length, 2);
  await db.query(
    "update scheduled_blocks set title='new revision' where id=$1",
    [oldId],
  );
  assert.equal(await approve(second.digest, [oldId]), false);
  const final = (await target("status")).initialReview;
  assert.equal(await approve(final.digest, [oldId]), true);
  assert.equal((await target("status")).enabled, true);
  assert.equal((await rpc("google_calendar_job", "status")).enabled, false);
  assert.deepEqual(
    (await rpc("google_event_mapping", "status")).map((m) => m.blockId),
    [oldId],
  );
  await owner(b);
  assert.equal((await snapshot()).blocks[0].google_sync, null);
});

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
    const pending = await rpc(target, owner, "status");
    assert.equal(pending.enabled, false);
    assert.deepEqual(pending.initialReview.items, []);
    await assert.rejects(
      rpc(target, owner, "enable", { generation }),
      /Review/,
    );
    await assert.rejects(rpc(target, owner, "begin", { generation }), /Review/);
    const confirm = {
      generation,
      confirmed: true,
      digest: pending.initialReview.digest,
      ids: [],
    };
    assert.equal(await rpc(target, owner, "approve", confirm), true);
    assert.equal(await rpc(target, owner, "approve", confirm), false);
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
      for (const fn of [target, map, "google_sync_target_before_review"])
        await assert.rejects(rpc(fn, owner, "status"), /permission denied/);
  }
});
