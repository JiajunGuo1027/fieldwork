import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const a = "00000000-0000-4000-8000-00000000000a",
  b = "00000000-0000-4000-8000-00000000000b";
const directory = new URL("../supabase/migrations/", import.meta.url);
test("fresh migrations, constraints, RLS, restore and restart", async (t) => {
  let db = new PGlite();
  t.after(() => db.close());
  const query = (sql, params = []) => db.query(sql, params);
  async function user(id) {
    await db.exec("reset role;set role authenticated");
    await query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  }
  const snapshot = async () =>
    (await query("select public.workspace_snapshot() as d")).rows[0].d;
  const restore = (id, payload) =>
    query("select public.restore_workspace($1,$2)", [
      id,
      JSON.stringify(payload),
    ]);
  // Only Supabase's platform-owned auth schema/roles are simulated here.
  await db.exec(`create role anon; create role authenticated; create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;`);
  await query("insert into auth.users values($1),($2)", [a, b]);
  for (const file of (await readdir(directory)).sort()) {
    await db.exec(await readFile(new URL(file, directory), "utf8"));
  }
  await db.exec("set role anon");
  await assert.rejects(
    query("select * from public.tasks"),
    /permission denied/,
  );
  await assert.rejects(
    query("select public.workspace_snapshot()"),
    /permission denied/,
  );
  await user(a);
  const {
    rows: [{ id: pid }],
  } = await query(
    "insert into projects(title) values('Research') returning id",
  );
  const {
    rows: [{ id: tid }],
  } = await query(
    "insert into tasks(title,project_id) values('Measure',$1) returning id",
    [pid],
  );
  const {
    rows: [{ id: sid }],
  } = await query(
    "insert into suggestions(title,source,source_key) values('Follow up','Manual','example') returning id",
  );
  await query("select review_suggestion($1,$2,true)", [a, sid]);
  await query("select review_suggestion($1,$2,true)", [a, sid]);
  assert.equal((await snapshot()).tasks.length, 2);
  await query("update projects set objective='Validate accuracy' where id=$1", [
    pid,
  ]);
  await query("update tasks set status='Completed' where id=$1", [tid]);
  await query(
    "insert into scheduled_blocks(task_id,title,starts_at,ends_at) values($1,'Lab','2026-12-01 09:00+08','2026-12-01 11:00+08')",
    [tid],
  );
  await query("update scheduled_blocks set ends_at='2026-12-01 12:00+08'");
  await query("insert into preferences(locale,theme) values('zh','dark')");
  await assert.rejects(
    query("update scheduled_blocks set ends_at=starts_at"),
    /check constraint/,
  );
  const backup = await snapshot();
  await t.test(
    "other authenticated identity cannot read, mutate, forge ownership or attach to foreign project",
    async () => {
      await user(b);
      for (const table of [
        "projects",
        "tasks",
        "suggestions",
        "scheduled_blocks",
        "preferences",
      ]) {
        assert.equal((await query("select * from " + table)).rows.length, 0);
        assert.equal(
          (await query("delete from " + table + " returning *")).rows.length,
          0,
        );
      }
      assert.equal(
        (await query("update tasks set title='changed' returning id")).rows
          .length,
        0,
      );
      await assert.rejects(
        query("insert into tasks(owner_id,title) values($1,'foreign')", [a]),
        /row-level security/,
      );
      await assert.rejects(
        query("insert into tasks(project_id,title) values($1,'foreign')", [
          pid,
        ]),
        /foreign key/,
      );
      await assert.rejects(
        query("select review_suggestion($1,$2,false)", [a, sid]),
        /Session changed/,
      );
    },
  );
  await t.test(
    "restore is atomic and preserves every collection and relation",
    async () => {
      const broken = structuredClone(backup);
      broken.blocks[0].task_id = crypto.randomUUID();
      await assert.rejects(restore(b, broken), /foreign key/);
      assert.equal((await snapshot()).projects.length, 0);
      await restore(b, backup);
      assert.deepEqual(await snapshot(), backup);
      await assert.rejects(restore(b, backup), /empty workspace/);
      await query("delete from scheduled_blocks");
      await query("delete from suggestions");
      await query("delete from tasks");
      await query("delete from projects");
      assert.equal((await snapshot()).projects.length, 0);
      await user(a);
      assert.deepEqual(await snapshot(), backup);
    },
  );
  const archive = await db.dumpDataDir();
  await db.close();
  db = new PGlite({ loadDataDir: archive });
  await user(a);
  assert.deepEqual(await snapshot(), backup);
});
