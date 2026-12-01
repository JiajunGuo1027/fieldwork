import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCalendarChange,
  deadline,
  hkInstant,
  inRange,
  localInput,
  occurrences,
  scheduleWarnings,
  scheduledMinutes,
} from "../lib/calendar.ts";
import type { Block, Workspace, TaskRecord } from "../lib/workspace.ts";
const b: Block = {
  id: "series",
  revision: "r",
  title: "Calibration",
  task_id: "t",
  starts_at: hkInstant("2027-01-31T00:15"),
  ends_at: hkInstant("2027-01-31T01:15"),
  category: "Research",
  category_id: null,
  color: null,
  location: "",
  description: "",
  notes: "",
  timezone: "Asia/Hong_Kong",
  all_day: false,
  recurrence_rule: "FREQ=MONTHLY;COUNT=3",
  reminder_minutes: null,
  event_source: "local",
  external_calendar_id: null,
  external_event_id: null,
  sync_status: "local",
  last_synced_at: null,
  external_revision: null,
  conflict_resolution: null,
};
const task = {
  id: "t",
  status: "Waiting / Blocked",
  estimated_minutes: 120,
  actual_minutes: 35,
  due: "2027-01-31",
  due_at: null,
} as TaskRecord;
const w = {
  version: 3,
  blocks: [b],
  exceptions: [],
  tasks: [task],
  dependencies: [],
  calendar: { work_start: 540, work_end: 1080, show_weekends: true },
} as unknown as Workspace;
test("HK month-end skips nonexistent dates and preserves local midnight across UTC boundary", () => {
  const es = occurrences(b, [], 0, Infinity);
  assert.deepEqual(
    es.map((e) => localInput(e.starts_at)),
    ["2027-01-31T00:15", "2027-03-31T00:15", "2027-05-31T00:15"],
  );
  assert.equal(scheduledMinutes(w, "t"), 180);
  assert.equal(localInput(deadline(task)), "2027-01-31T23:59");
});
test("moving or cancelling one occurrence recalculates all-time task totals; deleting the series retains the task", () => {
  const moved = {
    ...b,
    starts_at: hkInstant("2027-02-10T11:00"),
    ends_at: hkInstant("2027-02-10T11:30"),
  };
  let next = applyCalendarChange(w, {
    block: moved,
    previous: "r",
    ordinal: 1,
    remove: false,
  });
  assert.equal(scheduledMinutes(next, "t"), 150);
  assert.deepEqual(
    inRange(next, Date.parse("2027-02-09"), Date.parse("2027-02-11")).map(
      (e) => e.ordinal,
    ),
    [1],
  );
  next = applyCalendarChange(next, {
    block: b,
    previous: "r",
    ordinal: 2,
    remove: true,
  });
  assert.equal(scheduledMinutes(next, "t"), 90);
  next = applyCalendarChange(next, {
    block: b,
    previous: "r",
    ordinal: null,
    remove: true,
  });
  assert.equal(next.exceptions.length, 0);
  assert.equal(next.tasks[0], task);
  assert.equal(scheduledMinutes(next, "t"), 0);
});
test("overlap, after-deadline, outside-hours, blocked and estimate warnings are independent", () => {
  const newBlock = {
    ...b,
    id: "extra",
    recurrence_rule: null,
    starts_at: hkInstant("2027-03-31T00:30"),
    ends_at: hkInstant("2027-03-31T01:30"),
  };
  assert.deepEqual(
    scheduleWarnings(w, {
      block: newBlock,
      previous: null,
      ordinal: null,
      remove: false,
    }).sort(),
    ["blocked", "late", "outside", "over", "overlap"],
  );
  assert.equal(task.actual_minutes, 35);
  assert.equal(task.status, "Waiting / Blocked");
  const adjacent = {
    ...newBlock,
    starts_at: b.ends_at,
    ends_at: hkInstant("2027-01-31T02:15"),
  };
  assert.ok(
    !scheduleWarnings(w, {
      block: adjacent,
      previous: null,
      ordinal: null,
      remove: false,
    }).includes("overlap"),
  );
});
test("cross-day, all-day and weekly series use exclusive end; adjacent day is empty", () => {
  for (const all_day of [true, false]) {
    const series = {
      ...b,
      all_day,
      starts_at: hkInstant("2027-02-01" + (all_day ? "" : "T23:30")),
      ends_at: hkInstant("2027-02-03"),
      recurrence_rule: "FREQ=WEEKLY;COUNT=2",
    };
    const range = (date: string) => Date.parse(hkInstant(date));
    assert.equal(
      occurrences(series, [], range("2027-02-02"), range("2027-02-03")).length,
      1,
    );
    assert.equal(
      occurrences(series, [], range("2027-02-03"), range("2027-02-04")).length,
      0,
    );
  }
});

test("an all-day block can end at the exclusive midnight of its date-only deadline", () => {
  const item = {
    ...b,
    id: "all",
    all_day: true,
    recurrence_rule: null,
    starts_at: hkInstant("2027-01-31"),
    ends_at: hkInstant("2027-02-01"),
  };
  assert.ok(
    !scheduleWarnings(w, {
      block: item,
      previous: null,
      ordinal: null,
      remove: false,
    }).includes("late"),
  );
});
