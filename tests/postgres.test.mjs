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
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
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
  await t.test(
    "nested tasks, graph constraints, owner boundaries and v1 migration",
    async () => {
      const mid = crypto.randomUUID(),
        child = crypto.randomUUID(),
        grandchild = crypto.randomUUID();
      await query(
        "insert into milestones(id,project_id,title) values($1,$2,'Pilot')",
        [mid, pid],
      );
      await query("update tasks set milestone_id=$1 where id=$2", [mid, tid]);
      await query(
        "insert into tasks(id,title,project_id,milestone_id,parent_id) values($1,'Child',$2,$3,$4)",
        [child, pid, mid, tid],
      );
      await query(
        "insert into tasks(id,title,project_id,milestone_id,parent_id) values($1,'Leaf',$2,$3,$4)",
        [grandchild, pid, mid, child],
      );
      await assert.rejects(
        query("update tasks set parent_id=$1 where id=$2", [grandchild, tid]),
        /Parent cycle/,
      );
      await assert.rejects(
        query("update tasks set milestone_id=null where id=$1", [child]),
        /must share/,
      );
      await query(
        "insert into task_dependencies(task_id,requires_id) values($1,$2),($2,$3)",
        [child, tid, grandchild],
      );
      await assert.rejects(
        query(
          "insert into task_dependencies(task_id,requires_id) values($1,$2)",
          [grandchild, child],
        ),
        /Dependency cycle/,
      );
      await assert.rejects(
        query("update tasks set due=current_date,due_at=now() where id=$1", [
          child,
        ]),
        /check constraint/,
      );
      await query(
        "insert into scheduled_blocks(task_id,title,starts_at,ends_at) values($1,'Second session','2026-12-02 09:00+08','2026-12-02 10:00+08')",
        [tid],
      );
      const graph = await snapshot();
      assert.equal(
        graph.blocks.filter((block) => block.task_id === tid).length,
        2,
      );
      await user(b);
      await assert.rejects(
        query("insert into tasks(title,parent_id) values('Foreign',$1)", [
          child,
        ]),
        /foreign key/,
      );
      await assert.rejects(
        query("insert into milestones(project_id,title) values($1,'Foreign')", [
          pid,
        ]),
        /foreign key/,
      );
      await restore(b, graph);
      assert.deepEqual(await snapshot(), graph);
      await query("delete from scheduled_blocks");
      await query("delete from suggestions");
      await query("delete from tasks");
      await query("delete from milestones");
      await query("delete from projects");
      const oldV2 = {
        ...backup,
        version: 2,
        blocks: backup.blocks.map(
          ({
            id,
            title,
            task_id,
            starts_at,
            ends_at,
            timezone,
            all_day,
            category,
            location,
            reminder_minutes,
            recurrence_rule,
          }) => ({
            id,
            title,
            task_id,
            starts_at,
            ends_at,
            timezone,
            all_day,
            category,
            location,
            reminder_minutes,
            recurrence_rule,
          }),
        ),
      };
      delete oldV2.categories;
      delete oldV2.exceptions;
      delete oldV2.calendar;
      await restore(b, oldV2);
      const upgraded = await snapshot();
      assert.equal(upgraded.version, 4);
      assert.equal(upgraded.blocks[0].event_source, "local");
      assert.equal(upgraded.blocks[0].task_id, tid);
      await query("delete from scheduled_blocks");
      await query("delete from suggestions");
      await query("delete from tasks");
      await query("delete from projects");
      const legacy = { ...backup, version: 1 };
      delete legacy.dependencies;
      delete legacy.milestones;
      await restore(b, legacy);
      assert.equal(
        (await snapshot()).tasks.find((x) => x.id === tid).status,
        "Completed",
      );
      await user(a);
    },
  );
  await t.test(
    "planning focus rollback, stale protection and goal retention after deleting a linked task",
    async () => {
      await user(a);
      const task = crypto.randomUUID(),
        goal = crypto.randomUUID(),
        day = "2026-12-07";
      await query(
        "insert into tasks(id,title,remaining_minutes) values($1,'Planning fixture',45)",
        [task],
      );
      await query(
        "insert into weekly_goals(id,week_start,title,task_id) values($1,$2,'Readout',$3)",
        [goal, day, task],
      );
      const set = (owner, prev, next) =>
        query("select set_daily_focus($1,$2,$3::uuid[],$4::uuid[])", [
          owner,
          day,
          prev,
          next,
        ]);
      await set(a, [], [task]);
      await assert.rejects(set(a, [], []), /changed/);
      await assert.rejects(set(a, [task], [task, task]), /duplicate/);
      assert.equal((await snapshot()).focus[0].task_id, task);
      await user(b);
      await assert.rejects(set(b, [], [task]), /foreign key/);
      assert.equal((await snapshot()).goals.length, 0);
      await user(a);
      await query("delete from tasks where id=$1", [task]);
      assert.deepEqual((await snapshot()).focus, []);
      assert.equal(
        (await snapshot()).goals.find((g) => g.id === goal).task_id,
        null,
      );
    },
  );
  await t.test(
    "milestone, task and nested sibling ordering reject stale or incomplete permutations",
    async () => {
      const p = crypto.randomUUID(),
        [m, n, r, s, c, d] = Array.from({ length: 6 }, () =>
          crypto.randomUUID(),
        );
      await query("insert into projects(id,title) values($1,'Order fixture')", [
        p,
      ]);
      await query(
        "insert into milestones(id,title,project_id,sort_order) values($1,'M',$3,1),($2,'N',$3,2)",
        [m, n, p],
      );
      await query(
        "insert into tasks(id,title,project_id,milestone_id,sort_order) values($1,'R',$3,$4,1),($2,'S',$3,$4,2)",
        [r, s, p, m],
      );
      await query(
        "insert into tasks(id,title,project_id,milestone_id,parent_id,sort_order) values($1,'C',$3,$4,$5,1),($2,'D',$3,$4,$5,2)",
        [c, d, p, m, r],
      );
      for (const [kind, x, y] of [
        ["milestones", m, n],
        ["tasks", r, s],
        ["tasks", c, d],
      ]) {
        const reorder = (prev, next) =>
          query("select reorder_research($1,$2,$3,$4::uuid[],$5::uuid[])", [
            a,
            kind,
            x,
            prev,
            next,
          ]);
        await reorder([x, y], [y, x]);
        await assert.rejects(reorder([x, y], [x, y]), /changed/);
        await assert.rejects(reorder([y, x], [x, x]), /changed/);
        assert.equal(
          (await snapshot())[kind].find((row) => row.id === y).sort_order,
          1,
        );
      }
    },
  );
  await t.test(
    "project snapshots guard long descriptions, deletion and stale changes",
    async () => {
      const id = crypto.randomUUID();
      await query(
        "insert into projects(id,title) values($1,'Header fixture')",
        [id],
      );
      const before = (await snapshot()).projects.find((x) => x.id === id),
        description = "实验数据".repeat(3000);
      const write = (row, changes) =>
        query(
          "select change_research_header($1,'projects',$2::jsonb,$3::jsonb)",
          [
            a,
            JSON.stringify(row),
            changes === null ? null : JSON.stringify(changes),
          ],
        );
      await write(before, { description });
      await assert.rejects(write(before, { title: "stale" }), /changed/);
      await assert.rejects(write(before, null), /changed/);
      const fresh = (await snapshot()).projects.find((x) => x.id === id);
      assert.equal(fresh.description, description);
      await write(fresh, null);
    },
  );
  const finalGraph = await snapshot();
  const archive = await db.dumpDataDir();
  await db.close();
  db = new PGlite({ loadDataDir: archive });
  await user(a);
  assert.deepEqual(await snapshot(), finalGraph);
});
