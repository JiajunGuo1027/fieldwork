import { tasksCSV, calendarICS, researchJSON } from "../lib/portability.ts";
import { searchWorkspace } from "../lib/search.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { googleAgenda } from "../lib/google-agenda.ts";
import { scheduleWarnings } from "../lib/calendar.ts";
import type {
  GoogleStatus,
  GoogleExternalEvent,
} from "../lib/google-calendar.ts";
import {
  deadlineGroup,
  focusPlan,
  midnight,
  monday,
  riskFor,
  workload,
  scheduleSummary,
  weekPlan,
} from "../lib/planner.ts";
import type { Block, TaskRecord, Workspace } from "../lib/workspace.ts";
const instant = (s: string) => new Date(s + "+08:00").toISOString(),
  now = Date.parse(instant("2026-12-07T09:00"));
function task(id: string, fields: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id,
    title: id,
    status: "Not Started",
    priority: "P2",
    project_id: null,
    milestone_id: null,
    parent_id: null,
    description: "",
    due: null,
    due_at: null,
    archived_at: null,
    created_at: instant("2026-12-01T09:00"),
    updated_at: instant("2026-12-01T09:00"),
    completed_at: null,
    estimated_minutes: null,
    actual_minutes: null,
    remaining_minutes: null,
    source: "Manual",
    sort_order: 0,
    notes: "",
    reference_links: [],
    ...fields,
  };
}
function block(
  id: string,
  from: string,
  to: string,
  props: Partial<Block> = {},
): Block {
  return {
    id,
    title: id,
    starts_at: instant(from),
    ends_at: instant(to),
    task_id: null,
    revision: id,
    category: "Research",
    all_day: false,
    category_id: null,
    color: null,
    location: "",
    description: "",
    notes: "",
    timezone: "Asia/Hong_Kong",
    recurrence_rule: null,
    reminder_minutes: null,
    event_source: "local",
    external_calendar_id: null,
    external_event_id: null,
    sync_status: "local",
    last_synced_at: null,
    external_revision: null,
    conflict_resolution: null,
    ...props,
  };
}
function workspace(fields: Partial<Workspace> = {}): Workspace {
  return {
    version: 4,
    focus: [],
    goals: [],
    blocks: [],
    tasks: [],
    categories: [],
    exceptions: [],
    projects: [],
    milestones: [],
    dependencies: [],
    suggestions: [],
    calendar: { work_start: 540, work_end: 1080, show_weekends: true },
    preferences: { locale: "en", theme: "light" },
    ...fields,
  };
}
test("Google overlays keep visibility, occupancy, task effort and identity independent", () => {
  const external: GoogleExternalEvent = {
    calendarId: "visible",
    id: "event",
    iCalUID: "meeting@qa",
    title: "Session",
    start: "2026-12-07T09:00:00+08:00",
    end: "2026-12-07T11:00:00+08:00",
    timeZone: "Asia/Hong_Kong",
    allDay: false,
    transparent: false,
  };
  const data: GoogleStatus = {
    connected: true,
    account: null,
    scopes: [],
    lastSync: null,
    error: null,
    windowStart: null,
    windowEnd: null,
    calendars: [
      { id: "hidden", name: "Busy only", visible: false, busy: true },
      { id: "visible", name: "Show only", visible: true, busy: false },
      { id: "both", name: "Both", visible: true, busy: true },
      { id: "off", name: "Disabled", visible: false, busy: false },
    ].map((c) => ({ ...c, timeZone: "Asia/Hong_Kong", primary: false })),
    events: [
      { ...external, calendarId: "hidden", id: "duplicate-with-other-id" },
      external,
      {
        ...external,
        calendarId: "both",
        id: "free",
        iCalUID: "free@qa",
        transparent: true,
        start: "2026-12-07T02:30:00Z",
        end: "2026-12-07T04:00:00Z",
      },
      {
        ...external,
        calendarId: "hidden",
        id: "hidden",
        iCalUID: undefined,
        start: "2026-12-07T03:30:00Z",
        end: "2026-12-07T04:00:00Z",
      },
      { ...external, calendarId: "off", id: "off", iCalUID: undefined },
      { ...external, calendarId: "missing", id: "removed", iCalUID: undefined },
    ],
  };
  const agenda = googleAgenda(data);
  assert.deepEqual(googleAgenda({ ...data, connected: false }), []);
  assert.equal(agenda.length, 3);
  // The visible copy supplies the metadata. The hidden copy supplies its busy flag.
  assert.equal(agenda[0].calendar.id, "visible");
  assert.equal(agenda[0].busy, true);
  const t = task("t", {
    due_at: instant("2026-12-07T12:00"),
    estimated_minutes: 240,
  });
  const w = workspace({
    tasks: [t],
    blocks: [
      block("local", "2026-12-07T10:00", "2026-12-07T10:30", { task_id: "t" }),
    ],
  });
  const summary = scheduleSummary(w, "2026-12-07", 1, agenda);
  assert.equal(summary.googleVisible.length, 2);
  assert.equal(summary.total, 240); // 30 local, 120 meeting, 90 transparent
  assert.equal(summary.occupied, 150); // 09–11, 11:30–12
  assert.equal(summary.research, 30);
  assert.equal(weekPlan(w, "2026-12-07", agenda).schedule.occupied, 150);
  const risk = riskFor(w, t, now, agenda);
  assert.equal(risk.free, 30);
  assert.equal(risk.capacity, 30);
  assert.equal(risk.planned, 30);
  const capacity = workload(w, now, 1, agenda);
  assert.equal(capacity.free, 390);
  assert.equal(capacity.reserved, 0);
  assert.equal(w.tasks[0].actual_minutes, null);
  function warnings(start: string, end: string) {
    return scheduleWarnings(
      w,
      {
        block: block("candidate", start, end),
        ordinal: null,
        previous: null,
        remove: false,
      },
      undefined,
      agenda,
    );
  }
  assert.ok(
    warnings("2026-12-07T09:15", "2026-12-07T09:30").includes("googleOverlap"),
  );
  assert.ok(
    warnings("2026-12-07T11:45", "2026-12-07T12:00").includes("googleOverlap"),
  );
  assert.ok(
    !warnings("2026-12-07T11:00", "2026-12-07T11:30").includes("googleOverlap"),
  );
});
test("Google all-day dates float across civil days and distinct recurring exceptions survive sharing", () => {
  const event: GoogleExternalEvent = {
    id: "a",
    calendarId: "test",
    title: "Visit",
    allDay: true,
    start: "2026-12-06",
    end: "2026-12-08",
    timeZone: "America/New_York",
    transparent: false,
  };
  const timed = {
    ...event,
    id: "r1",
    allDay: false,
    start: "2026-12-07T19:00:00-05:00",
    end: "2026-12-07T20:00:00-05:00",
    recurringEventId: "r",
    originalStart: "2026-12-06T00:00:00Z",
    iCalUID: "r@qa",
  };
  const agenda = googleAgenda({
    connected: true,
    account: null,
    scopes: [],
    lastSync: null,
    error: null,
    windowStart: null,
    windowEnd: null,
    calendars: [
      {
        id: "test",
        name: "Test",
        visible: true,
        busy: true,
        primary: true,
        timeZone: "America/New_York",
      },
    ],
    events: [
      event,
      timed,
      { ...timed, id: "r2", originalStart: "2026-12-07T00:00:00Z" },
    ],
  });
  assert.equal(
    scheduleSummary(workspace(), "2026-12-07", 1, agenda).occupied,
    1440,
  );
  const day = scheduleSummary(workspace(), "2026-12-08", 1, agenda);
  assert.equal(day.googleVisible.length, 2);
  assert.equal(day.total, 120);
  assert.equal(day.occupied, 60);
});
test("Hong Kong civil and precise deadlines have distinct boundaries and disjoint groups", () => {
  const t = task("x", { due: "2026-12-07" });
  assert.equal(deadlineGroup(t, midnight("2026-12-08") - 1), "today");
  assert.equal(deadlineGroup(t, midnight("2026-12-08")), "overdue");
  assert.equal(
    deadlineGroup(
      { ...t, due: null, due_at: instant("2026-12-07T08:59") },
      now,
    ),
    "overdue",
  );
  for (const [day, group] of [
    ["2026-12-08", "seven"],
    ["2026-12-14", "seven"],
    ["2026-12-15", "thirty"],
    ["2027-01-06", "thirty"],
    ["2027-01-07", "later"],
  ])
    assert.equal(deadlineGroup({ ...t, due: day }, now), group);
  assert.equal(deadlineGroup({ ...t, status: "Completed" }, now), "completed");
  assert.equal(monday("2026-12-13"), "2026-12-07");
});
test("daily and weekly aggregation clips multi-day and recurring events and merges overlaps", () => {
  const w = workspace({
    blocks: [
      block("a", "2026-12-06T23:00", "2026-12-07T01:00"),
      block("b", "2026-12-07T00:30", "2026-12-07T02:00", {
        recurrence_rule: "FREQ=DAILY;COUNT=2",
      }),
      block("c", "2026-12-07T00:00", "2026-12-08T00:00", {
        all_day: true,
        category: "Other",
      }),
    ],
  });
  const v = scheduleSummary(w, "2026-12-07", 1);
  assert.equal(v.events.length, 3);
  assert.equal(v.total, 1590);
  assert.equal(v.occupied, 1440);
  assert.equal(v.research, 150);
  assert.equal(weekPlan(w, "2026-12-07").schedule.occupied, 1530);
});
test("risk uses remaining effort, deduplicated future execution, available work hours and dependencies", () => {
  const t = task("x", {
    due_at: instant("2026-12-07T12:00"),
    estimated_minutes: 240,
    actual_minutes: 30,
    status: "Waiting / Blocked",
  });
  const w = workspace({
    tasks: [t, task("y")],
    dependencies: [{ task_id: "x", requires_id: "y" }],
    blocks: [
      block("x1", "2026-12-07T08:30", "2026-12-07T10:30", { task_id: "x" }),
      block("x2", "2026-12-07T10:00", "2026-12-07T11:00", { task_id: "x" }),
      block("busy", "2026-12-07T10:30", "2026-12-07T11:30"),
      block("late", "2026-12-07T11:45", "2026-12-07T12:30", { task_id: "x" }),
    ],
  });
  const r = riskFor(w, t, now);
  assert.equal(r.planned, 135);
  assert.equal(r.free, 15);
  assert.equal(r.capacity, 120);
  assert.equal(r.remaining, 210);
  assert.deepEqual(r.reasons.sort(), [
    "blocked",
    "capacity",
    "latePlan",
    "near",
    "prerequisite",
    "shortPlan",
  ]);
  assert.equal(
    riskFor(w, { ...t, remaining_minutes: 15 }, now).reasons.includes(
      "shortPlan",
    ),
    false,
  );
  assert.equal(
    riskFor(w, { ...t, estimated_minutes: null }, now).remaining,
    null,
  );
  assert.ok(
    riskFor(w, { ...t, estimated_minutes: null }, now).reasons.includes(
      "unknown",
    ),
  );
  assert.ok(
    riskFor(w, { ...t, actual_minutes: 240 }, now).reasons.includes(
      "reestimate",
    ),
  );
  assert.deepEqual(riskFor(w, { ...t, status: "Completed" }, now).reasons, []);
  assert.equal(t.actual_minutes, 30);
});
test("focus separates yesterday's unfinished work; weekly goals, completion and archived ancestors use task IDs", () => {
  const w = workspace({
    tasks: [
      task("carry", { priority: "P0" }),
      task("ready", { priority: "P1", project_id: "p" }),
      task("blocked", { priority: "P0", status: "Waiting / Blocked" }),
      task("done", {
        status: "Completed",
        completed_at: instant("2026-12-07T00:01"),
      }),
      task("hidden", { archived_at: instant("2026-12-06T10:00") }),
      task("sub", { parent_id: "hidden" }),
    ],
    focus: [{ day: "2026-12-06", task_id: "carry", position: 0 }],
    blocks: [
      block("plan", "2026-12-07T09:00", "2026-12-07T10:00", {
        task_id: "ready",
      }),
    ],
  });
  const f = focusPlan(w, "2026-12-07");
  assert.deepEqual(f.ids, []);
  assert.deepEqual(
    f.suggested.map((t) => t.id),
    ["ready", "blocked"],
  );
  assert.deepEqual(
    f.carry.map((t) => t.id),
    ["carry"],
  );
  const v = weekPlan(w, "2026-12-07");
  assert.equal(v.schedule.projects.get("p"), 60);
  assert.deepEqual(
    v.completed.map((t) => t.id),
    ["done"],
  );
  assert.deepEqual(
    v.blocked.map((t) => t.id),
    ["blocked"],
  );
  assert.deepEqual(
    v.unscheduled.map((t) => t.id),
    ["carry", "blocked"],
  );
});

test("shared capacity checks earlier deadlines, leaf work and competing reservations once", () => {
  const due_at = instant("2026-12-07T10:00"),
    tasks = [
      task("parent", { due_at, estimated_minutes: 500 }),
      task("a", { parent_id: "parent", due_at, estimated_minutes: 45 }),
      task("b", { due_at, remaining_minutes: 45 }),
      task("c", { due: "2026-12-13", status: "Waiting / Blocked" }),
    ];
  const w = workspace({
    tasks,
    blocks: [
      block("a1", "2026-12-07T09:00", "2026-12-07T09:30", { task_id: "a" }),
      block("b1", "2026-12-07T09:00", "2026-12-07T09:30", { task_id: "b" }),
    ],
  });
  const r = workload(w, now, 1);
  assert.equal(r.count, 2);
  assert.equal(r.remaining, 90);
  assert.equal(r.reserved, 0);
  assert.equal(r.shortfall, 60);
  assert.equal(r.first, Date.parse(due_at));
  assert.equal(workload({ ...w, blocks: [] }, now, 7).shortfall, 30);
  assert.equal(workload(w, now, 7).unknown, 1);
  assert.equal(workload(w, now, 7).blocked, 1);
});

test("portable exports preserve Chinese, immutable IDs, HK recurrence identities and escaped fields", () => {
  const b = block("series", "2026-12-01T00:00", "2026-12-02T00:00", {
    all_day: true,
    recurrence_rule: "FREQ=MONTHLY;COUNT=3",
    task_id: "t",
    title: "观测".repeat(42),
  });
  const t = task("t", {
    title: '=1,"测试"',
    notes: "ＦＩＥＬＤ 实验",
    source: "Research Idea",
  });
  const w = workspace({
    tasks: [t],
    blocks: [b],
    exceptions: [
      {
        ...b,
        block_id: b.id,
        ordinal: 1,
        cancelled: false,
        all_day: false,
        starts_at: instant("2027-01-02T08:30"),
        ends_at: instant("2027-01-02T09:30"),
      },
    ],
  });
  assert.throws(
    () =>
      calendarICS({
        ...w,
        blocks: [{ ...b, recurrence_rule: "FREQ=DAILY\r\ninvalid" }],
      }),
    /Invalid recurrence/,
  );
  const ics = calendarICS(w);
  assert.ok(ics.includes("RECURRENCE-ID;VALUE=DATE:20270101"));
  assert.ok(ics.includes("DTSTART;TZID=Asia/Hong_Kong:20270102T083000"));
  assert.ok(ics.includes("X-FIELDWORK-TASK-ID:t"));
  assert.ok(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(tasksCSV(w).includes(`"'=1,""测试"""`));
  assert.deepEqual(JSON.parse(researchJSON(w)).tasks, [t]);
  assert.equal(searchWorkspace(w, "field 实验")[0].row.id, t.id);
});
