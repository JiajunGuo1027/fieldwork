import test from "node:test";
import assert from "node:assert/strict";
import { appCreatedScope } from "../lib/google-calendar.ts";
import {
  googleBody,
  localFields,
  reconcile,
  remoteRow,
  type Series,
} from "../lib/server/google-merge.ts";
import {
  verifyTarget,
  createDedicatedCalendar,
} from "../lib/server/google-target.ts";
import { googleScopes } from "../lib/server/google-auth.ts";
import { synchroniseDedicated } from "../lib/server/google-bidirectional.ts";
import { syncCommand } from "../lib/server/google-auth-routes.ts";
import { originalStarts } from "../lib/calendar.ts";
import { scheduleSummary } from "../lib/planner.ts";
import { googleAgenda } from "../lib/google-agenda.ts";
import { demoWorkspace } from "../lib/workspace.ts";
import type { GoogleStatus } from "../lib/google-calendar.ts";

const event = {
  id: "qa123",
  summary: "Sample",
  start: { dateTime: "2026-12-08T18:00:00+09:00", timeZone: "Asia/Tokyo" },
  end: { dateTime: "2026-12-08T18:45:00+09:00", timeZone: "Asia/Tokyo" },
};
const base: Series = { master: remoteRow(event).value!, exceptions: {} };
const change = (fields: Partial<Series["master"]>): Series => ({
  master: { ...base.master, ...fields },
  exceptions: {},
});
test("three-way event changes keep independent fields and report delete/edit and series/instance conflicts", () => {
  assert.deepEqual(
    reconcile(base, change({ title: "L" }), change({ location: "G" })),
    { value: change({ title: "L", location: "G" }), conflicts: [] },
  );
  assert.deepEqual(
    reconcile(base, change({ title: "L" }), change({ title: "G" })).conflicts,
    ["event.title"],
  );
  assert.deepEqual(
    reconcile(base, null, change({ location: "edited" })).conflicts,
    ["event"],
  );
  assert.equal(reconcile(base, base, null).value, null);
  const modified = { ...base, exceptions: { [base.master.when.start]: null } };
  assert.deepEqual(
    reconcile(
      base,
      change({ when: { ...base.master.when, rule: "FREQ=DAILY" } }),
      modified,
    ).conflicts,
    ["series / exceptions"],
  );
});
test("first overrides of the same occurrence merge independent fields and protect cancellation against an edit", () => {
  const clock = base.master.when.start;
  const local = {
    ...base,
    exceptions: { [clock]: { ...base.master, title: "Local" } },
  };
  const google = {
    ...base,
    exceptions: { [clock]: { ...base.master, location: "Remote" } },
  };
  const combined = reconcile(base, local, google);
  assert.deepEqual(combined.conflicts, []);
  assert.equal(combined.value?.exceptions[clock]?.title, "Local");
  assert.equal(combined.value?.exceptions[clock]?.location, "Remote");
  assert.ok(
    reconcile(base, local, {
      ...base,
      exceptions: { [clock]: null },
    }).conflicts.includes(clock),
  );
});
test("calendar projection includes only event fields and preserves Tokyo instants and exclusive all-day dates", () => {
  assert.equal(localFields(base.master).starts_at, "2026-12-08T09:00:00.000Z");
  assert.equal(base.master.when.zone, "Asia/Tokyo");
  const value = remoteRow({
    ...event,
    start: { date: "2026-12-08" },
    end: { date: "2026-12-10" },
    transparency: "transparent",
  }).value!;
  assert.equal(localFields(value).ends_at, "2026-12-09T16:00:00.000Z");
  assert.deepEqual(
    googleBody({
      ...value,
      notes: "private",
      task_id: "private",
    } as typeof value),
    {
      summary: "Sample",
      reminders: { useDefault: true, overrides: [] },
      description: "",
      location: "",
      start: { date: "2026-12-08" },
      end: { date: "2026-12-10" },
      transparency: "transparent",
      recurrence: [],
    },
  );
});
test("target verification rejects a primary calendar and mismatched application receipt before any event write", async () => {
  const id = "abc@group.calendar.google.com",
    receipt = crypto.randomUUID();
  assert.ok(!googleScopes.includes(appCreatedScope));
  let gets = 0;
  const fetcher: typeof fetch = async (input, init) => {
    gets++;
    assert.equal(init?.method, "GET");
    return Response.json(
      String(input).includes("calendarList")
        ? { id, accessRole: "owner" }
        : { id, description: "another calendar" },
    );
  };
  await assert.rejects(
    verifyTarget("test", "primary", receipt, fetcher),
    /invalid_target/,
  );
  assert.equal(gets, 0);
  await assert.rejects(
    verifyTarget("test", id, receipt, fetcher),
    /target_verification_failed/,
  );
  assert.equal(gets, 2);
  let posts = 0;
  await assert.rejects(
    createDedicatedCalendar(
      { target: async <T>() => ({ reserved: false, receipt }) as T },
      { generation: "g", access: "test" },
      async (_, init) => {
        if (init?.method === "POST") posts++;
        return Response.json({ items: [] });
      },
    ),
    /creation_unconfirmed/,
  );
  assert.equal(posts, 0);
});
test("a disconnected cursor expires into one complete paginated snapshot; partial failure never advances it", async () => {
  const id = "sample@group.calendar.google.com",
    receipt = "sample",
    calls: string[] = [];
  let fail = true,
    finishes: Record<string, unknown>[] = [],
    stages: Record<string, unknown>[] = [];
  const store = {
    async target<T>(op: string, p: Record<string, unknown> = {}) {
      if (op === "finish") finishes.push(p);
      return (
        op === "begin"
          ? { calendarId: id, receipt, lease: "run", cursor: "outdated" }
          : id
      ) as T;
    },
    async mappings<T>(op: string, p: Record<string, unknown> = {}) {
      if (op === "stage") stages.push(p);
      return (op === "work" ? { items: [], resources: [] } : true) as T;
    },
  };
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal(init?.method, "GET");
    const u = new URL(String(input));
    if (u.pathname.includes("calendarList"))
      return Response.json({ id, accessRole: "owner" });
    if (!u.pathname.endsWith("/events"))
      return Response.json({
        id,
        description: "Fieldwork dedicated calendar / " + receipt,
      });
    if (u.searchParams.has("syncToken")) {
      calls.push("expired");
      return new Response(null, { status: 410 });
    }
    if (!u.searchParams.has("pageToken")) {
      calls.push("first");
      return Response.json({ items: [event], nextPageToken: "next" });
    }
    calls.push("last");
    if (fail) throw Error("network");
    return Response.json({ items: [], nextSyncToken: "fresh" });
  };
  const auth = { generation: "g", access: "fake" };
  await assert.rejects(
    synchroniseDedicated(store, auth, fetcher),
    /provider_network/,
  );
  assert.equal(stages.length, 0);
  assert.equal(finishes[0].cursor, undefined);
  fail = false;
  await synchroniseDedicated(store, auth, fetcher);
  assert.equal(stages[0].full, true);
  assert.equal(finishes[1].cursor, "fresh");
  assert.deepEqual(calls, [
    "expired",
    "first",
    "last",
    "expired",
    "first",
    "last",
  ]);
});
test("a provider response lost after insertion reuses the same ID and acknowledges the existing event", async () => {
  let remote: Record<string, unknown> | undefined,
    created = 0,
    settles = 0;
  const id = "owner@group.calendar.google.com",
    rootId = crypto.randomUUID().replaceAll("-", "");
  const block = {
    ...demoWorkspace().blocks[0],
    ...localFields(base.master),
    id: "block",
    revision: "r",
  };
  const map = {
    block_id: block.id,
    remote_id: rootId,
    binding: "marker",
    version: "v",
    source: "local",
    state: "pending",
    baseline: null,
  };
  let resources: unknown[] = [];
  const store = {
    async target<T>(op: string) {
      return (
        op === "begin"
          ? { calendarId: id, receipt: "receipt", lease: "l", cursor: null }
          : id
      ) as T;
    },
    async mappings<T>(op: string, p: Record<string, unknown> = {}) {
      if (op === "stage") resources = p.items as unknown[];
      if (op === "settle") settles++;
      return (
        op === "work"
          ? { items: [{ block, exceptions: [], map }], resources }
          : op === "check"
            ? rootId
            : true
      ) as T;
    },
  };
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input));
    if (u.pathname.includes("calendarList"))
      return Response.json({ id, accessRole: "owner" });
    if (!u.pathname.endsWith("/events"))
      return Response.json({
        id,
        description: "Fieldwork dedicated calendar / receipt",
      });
    if (init?.method === "POST") {
      created++;
      remote = { ...JSON.parse(String(init.body)), etag: "e" };
      throw Error("lost ACK");
    }
    return Response.json({
      items: remote ? [remote] : [],
      nextSyncToken: "c",
      timeZone: "Asia/Tokyo",
    });
  };
  const auth = { generation: "g", access: "fake" };
  const expired = AbortSignal.abort(new Error("deadline reached"));
  await assert.rejects(
    synchroniseDedicated(store, auth, fetcher, false, true, expired),
    /deadline reached/,
  );
  assert.equal(created, 0);
  assert.equal(settles, 0);
  assert.equal((await synchroniseDedicated(store, auth, fetcher)).failed, 1);
  assert.equal((await synchroniseDedicated(store, auth, fetcher)).synced, 1);
  assert.equal(created, 1);
  assert.equal(settles, 1);
});
test("first sync accepts only a reviewed snapshot and explicit independent IDs", () => {
  const id = crypto.randomUUID();
  const request = {
    operation: "approve",
    digest: "f".repeat(64),
    confirmed: true,
    ids: [id],
  };
  assert.deepEqual(syncCommand(request), request);
  for (const change of [
    { confirmed: false },
    { digest: "" },
    { ids: [id, id] },
    { ids: null },
    { ids: ["all"] },
    { owner: id },
    { calendarId: "primary" },
  ])
    assert.throws(
      () => syncCommand({ ...request, ...change }),
      /invalid_operation/,
    );
});
test("borrowed calendar identifiers are rejected, DST follows the event zone and a mirrored event occupies time once", () => {
  assert.throws(
    () => syncCommand({ operation: "sync", calendarId: "primary" }),
    /invalid_operation/,
  );
  assert.throws(
    () => syncCommand({ operation: "create", confirmed: false }),
    /invalid_operation/,
  );
  const w = demoWorkspace(),
    b = {
      ...w.blocks[0],
      id: "b",
      task_id: null,
      starts_at: "2027-03-12T15:00:00Z",
      ends_at: "2027-03-12T16:00:00Z",
      timezone: "America/New_York",
      recurrence_rule: "FREQ=DAILY;COUNT=4",
    };
  assert.equal(originalStarts(b, 3)[2], "2027-03-14T14:00:00.000Z");
  w.blocks = [{ ...b, recurrence_rule: null }];
  w.exceptions = [];
  const c = {
    id: "copy",
    name: "QA",
    busy: true,
    visible: true,
    primary: false,
    timeZone: "Asia/Hong_Kong",
  };
  const google: GoogleStatus = {
    connected: true,
    account: null,
    scopes: [],
    error: null,
    lastSync: null,
    windowStart: null,
    windowEnd: null,
    calendars: [c],
    events: [
      {
        id: "mirror",
        calendarId: c.id,
        title: "fixture",
        start: b.starts_at,
        end: b.ends_at,
        timeZone: b.timezone,
        transparent: false,
        allDay: false,
        iCalUID: "shared",
      },
    ],
    dedicated: {
      calendarId: "dedicated",
      mappings: [{ blockId: b.id, state: "synced", uid: "shared" }],
    },
  };
  assert.equal(googleAgenda(google).length, 0);
  assert.equal(
    scheduleSummary(w, "2027-03-12", 2, googleAgenda(google)).occupied,
    60,
  );
  w.blocks[0].google_transparent = true;
  assert.equal(scheduleSummary(w, "2027-03-12", 2).occupied, 0);
});
