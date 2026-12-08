import type {
  Workspace,
  TaskRecord,
  CalendarSettings,
  WeeklyGoal,
} from "./workspace";
import {
  hkInstant,
  inRange,
  localInput,
  occurrences,
  repeatParts,
} from "./calendar.ts";
import { googleInRange, type GoogleAgendaItem } from "./google-agenda.ts";
import { activeTasks } from "./research.ts";
import { offsetDay } from "./planning.ts";

const minute = 60000,
  dayMs = 86400000;
export const civilDay = (time: number) => localInput(time).slice(0, 10);
export const midnight = (day: string) => Date.parse(hkInstant(day));
export const monday = (day: string) =>
  offsetDay(day, -((new Date(day + "T12:00Z").getUTCDay() + 6) % 7));
export type Interval = [number, number];
function clipped(
  events: { starts_at: string; ends_at: string }[],
  lo: number,
  hi: number,
): Interval[] {
  return events
    .map(
      (e) =>
        [
          Math.max(lo, Date.parse(e.starts_at)),
          Math.min(hi, Date.parse(e.ends_at)),
        ] as Interval,
    )
    .filter(([a, b]) => b > a);
}
export function merged(intervals: Interval[]): Interval[] {
  const output: Interval[] = [];
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    const last = output.at(-1);
    if (last && last[1] >= a) last[1] = Math.max(last[1], b);
    else output.push([a, b]);
  }
  return output;
}
const length = (xs: Interval[]) =>
  xs.reduce((sum, [a, b]) => sum + (b - a) / minute, 0);
function workingMinutes(lo: number, hi: number, s: CalendarSettings) {
  if (hi <= lo) return 0;
  const first = midnight(civilDay(lo)),
    last = midnight(civilDay(hi));
  const slice = (d: number) =>
    Math.max(
      0,
      Math.min(hi, d + s.work_end * minute) -
        Math.max(lo, d + s.work_start * minute),
    ) / minute;
  if (first === last) return slice(first);
  return (
    slice(first) +
    slice(last) +
    Math.max(0, (last - first) / dayMs - 1) * (s.work_end - s.work_start)
  );
}
export function scheduleSummary(
  w: Workspace,
  firstDay: string,
  days: number,
  agenda: GoogleAgendaItem[] = [],
) {
  const lo = midnight(firstDay),
    hi = lo + days * dayMs,
    events = inRange(w, lo, hi);
  const categories = new Map<string, number>(),
    projects = new Map<string | null, number>();
  const taskProjects = new Map(w.tasks.map((t) => [t.id, t.project_id]));
  const names = new Map(w.categories.map((c) => [c.id, c.name]));
  let research = 0;
  for (const e of events) {
    const minutes = length(clipped([e], lo, hi));
    const category = (e.category_id && names.get(e.category_id)) || e.category;
    categories.set(category, (categories.get(category) ?? 0) + minutes);
    if (!e.category_id && e.category === "Research") research += minutes;
    const p = (e.task_id && taskProjects.get(e.task_id)) || null;
    projects.set(p, (projects.get(p) ?? 0) + minutes);
  }
  const intervals = clipped(events, lo, hi);
  const googleVisible = googleInRange(agenda, lo, hi, "visible");
  const googleBusy = clipped(googleInRange(agenda, lo, hi, "busy"), lo, hi);
  return {
    lo,
    hi,
    events,
    googleVisible,
    googleBusy: length(merged(googleBusy)),
    total: length(intervals) + length(clipped(googleVisible, lo, hi)),
    occupied: length(
      merged([
        ...clipped(
          events.filter((e) => !e.google_transparent),
          lo,
          hi,
        ),
        ...googleBusy,
      ]),
    ),
    research,
    categories,
    projects,
  };
}
export const groups = [
  "overdue",
  "today",
  "seven",
  "thirty",
  "later",
  "completed",
] as const;
export type Group = (typeof groups)[number];
export const taskDay = (t: TaskRecord) =>
  t.due ?? (t.due_at ? civilDay(Date.parse(t.due_at)) : null);
export const cutoff = (t: TaskRecord) =>
  t.due_at ? Date.parse(t.due_at) : t.due ? midnight(t.due) + dayMs : null;
export function deadlineGroup(t: TaskRecord, now: number): Group | null {
  const due = cutoff(t),
    day = taskDay(t);
  if (due === null || !day) return null;
  if (t.status === "Completed") return "completed";
  if (t.due ? now >= due : now > due) return "overdue";
  const diff = (midnight(day) - midnight(civilDay(now))) / dayMs;
  return diff <= 0
    ? "today"
    : diff <= 7
      ? "seven"
      : diff <= 30
        ? "thirty"
        : "later";
}
export function prerequisites(w: Workspace, id: string) {
  const ids = new Set(
    w.dependencies.filter((e) => e.task_id === id).map((e) => e.requires_id),
  );
  return w.tasks.filter((t) => ids.has(t.id));
}
export type Reason =
  | "overdue"
  | "near"
  | "shortPlan"
  | "prerequisite"
  | "blocked"
  | "latePlan"
  | "capacity"
  | "unknown"
  | "reestimate";
export function remainingWork(t: TaskRecord) {
  return t.status === "Completed"
    ? 0
    : (t.remaining_minutes ??
        (t.estimated_minutes !== null &&
        t.estimated_minutes > (t.actual_minutes ?? 0)
          ? t.estimated_minutes - (t.actual_minutes ?? 0)
          : null));
}
export function workload(
  w: Workspace,
  now: number,
  days: 1 | 7,
  agenda: GoogleAgendaItem[] = [],
) {
  const end = midnight(civilDay(now)) + days * dayMs,
    active = activeTasks(w),
    parents = new Set(active.map((t) => t.parent_id));
  const tasks = active.filter(
    (t) =>
      !parents.has(t.id) &&
      t.status !== "Completed" &&
      (cutoff(t) ?? Infinity) <= end,
  );
  const deadlines = new Map(tasks.map((t) => [t.id, cutoff(t)!]));
  const events = [
    ...inRange(w, now, end).filter((e) => !e.google_transparent),
    ...googleInRange(agenda, now, end, "busy"),
  ];
  // Split at event and deadline boundaries. Credit a booked minute only to its sole task.
  const points = [
    ...new Set([
      now,
      end,
      ...[...deadlines.values()].filter((d) => d > now),
      ...clipped(events, now, end).flat(),
    ]),
  ].sort((a, b) => a - b);
  const booked = new Map<string, number>();
  let free = 0,
    shortfall = 0,
    first: number | null = null;
  function check(at: number) {
    const demand = tasks
      .filter((t) => cutoff(t)! <= at)
      .reduce(
        (n, t) =>
          n + Math.max(0, (remainingWork(t) ?? 0) - (booked.get(t.id) ?? 0)),
        0,
      );
    const gap = Math.ceil(demand - free);
    if (gap > 0) {
      shortfall = Math.max(shortfall, gap);
      first ??= at;
    }
  }
  check(now);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      owners = new Set(
        events
          .filter(
            (e) => Date.parse(e.starts_at) < b && Date.parse(e.ends_at) > a,
          )
          .map((e) => e.task_id),
      );
    if (!owners.size) free += workingMinutes(a, b, w.calendar);
    else if (owners.size === 1) {
      const id = [...owners][0];
      if (id && (deadlines.get(id) ?? 0) >= b)
        booked.set(id, (booked.get(id) ?? 0) + (b - a) / minute);
    }
    if ([...deadlines.values()].includes(b)) check(b);
  }
  return {
    count: tasks.length,
    free: Math.floor(free),
    shortfall,
    first,
    remaining: tasks.reduce((n, t) => n + (remainingWork(t) ?? 0), 0),
    reserved: Math.floor(
      tasks.reduce(
        (n, t) => n + Math.min(remainingWork(t) ?? 0, booked.get(t.id) ?? 0),
        0,
      ),
    ),
    unknown: tasks.filter((t) => remainingWork(t) === null).length,
    blocked: tasks.filter(
      (t) =>
        t.status === "Waiting / Blocked" ||
        prerequisites(w, t.id).some((p) => p.status !== "Completed"),
    ).length,
  };
}
export function riskFor(
  w: Workspace,
  t: TaskRecord,
  now: number,
  agenda: GoogleAgendaItem[] = [],
) {
  const group = deadlineGroup(t, now),
    until = cutoff(t);
  const deps = prerequisites(w, t.id),
    missing = deps.filter((d) => d.status !== "Completed");
  const remaining = remainingWork(t);
  const active =
    t.status !== "Completed" && activeTasks(w).some((x) => x.id === t.id);
  const events =
    active && until !== null && until > now
      ? [
          ...inRange(w, now, until).filter((e) => !e.google_transparent),
          ...googleInRange(agenda, now, until, "busy"),
        ]
      : [];
  const end = until ?? now;
  const all = merged(clipped(events, now, end)),
    other = merged(
      clipped(
        events.filter((e) => e.task_id !== t.id),
        now,
        end,
      ),
    );
  const planned = length(
    merged(
      clipped(
        events.filter((e) => e.task_id === t.id),
        now,
        end,
      ),
    ),
  );
  const free = Math.max(
    0,
    workingMinutes(now, end, w.calendar) -
      all.reduce((n, [a, b]) => n + workingMinutes(a, b, w.calendar), 0),
  );
  const capacity = free + length(all) - length(other);
  const reasons: Reason[] = [];
  if (active) {
    if (group === "overdue") reasons.push("overdue");
    else if (group === "today" || group === "seven") reasons.push("near");
    if (missing.length) reasons.push("prerequisite");
    if (t.status === "Waiting / Blocked") reasons.push("blocked");
    if (t.estimated_minutes === null) reasons.push("unknown");
    else if (remaining === null) reasons.push("reestimate");
    if (until !== null) {
      if (remaining !== null && remaining > planned) reasons.push("shortPlan");
      if (remaining !== null && remaining > capacity) reasons.push("capacity");
      if (
        w.blocks.some(
          (b) =>
            b.task_id === t.id &&
            (repeatParts(b.recurrence_rule)?.count === Infinity ||
              occurrences(b, w.exceptions, until, Infinity).length > 0),
        )
      )
        reasons.push("latePlan");
    }
  }
  return {
    taskId: t.id,
    asOf: now,
    group,
    cutoff: until,
    priority: t.priority,
    status: t.status,
    estimated: t.estimated_minutes,
    actual: t.actual_minutes,
    remaining,
    manual: t.remaining_minutes !== null,
    planned,
    free,
    capacity,
    prerequisites: deps.map((d) => d.id),
    unfinished: missing.map((d) => d.id),
    reasons,
  };
}
export function focusIds(w: Workspace, day: string) {
  return w.focus
    .filter((f) => f.day === day)
    .sort((a, b) => a.position - b.position)
    .map((f) => f.task_id);
}
export function focusPlan(w: Workspace, day: string) {
  const ids = focusIds(w, day),
    yesterday = focusIds(w, offsetDay(day, -1));
  const open = activeTasks(w).filter(
    (t) => t.status !== "Completed" && !ids.includes(t.id),
  );
  const blocked = (t: TaskRecord) =>
    Number(
      t.status === "Waiting / Blocked" ||
        prerequisites(w, t.id).some((d) => d.status !== "Completed"),
    );
  const order = (a: TaskRecord, b: TaskRecord) =>
    blocked(a) - blocked(b) ||
    a.priority.localeCompare(b.priority) ||
    (cutoff(a) ?? Infinity) - (cutoff(b) ?? Infinity) ||
    Number(b.status === "In Progress") - Number(a.status === "In Progress") ||
    a.id.localeCompare(b.id);
  open.sort(order);
  return {
    ids,
    available: open,
    suggested: open.filter((t) => !yesterday.includes(t.id)).slice(0, 3),
    carry: yesterday.flatMap((id) => open.filter((t) => t.id === id)),
  };
}
export function weekPlan(
  w: Workspace,
  start: string,
  agenda: GoogleAgendaItem[] = [],
) {
  const schedule = scheduleSummary(w, start, 7, agenda),
    last = offsetDay(start, 7);
  const tasks = activeTasks(w),
    open = tasks.filter((t) => t.status !== "Completed");
  const goals = w.goals.filter((g) => g.week_start === start);
  const pinned = new Set(
    w.focus.filter((f) => f.day >= start && f.day < last).map((f) => f.task_id),
  );
  const scheduled = new Set(schedule.events.map((e) => e.task_id));
  const due = tasks
    .filter((t) => {
      const d = taskDay(t);
      return d && d >= start && d < last;
    })
    .sort((a, b) => cutoff(a)! - cutoff(b)!);
  const linked = (g: WeeklyGoal, t: TaskRecord) =>
    g.task_id === t.id ||
    (!!g.project_id && g.project_id === t.project_id) ||
    (!!g.milestone_id && g.milestone_id === t.milestone_id);
  const important = (t: TaskRecord) =>
    t.priority <= "P1" || pinned.has(t.id) || goals.some((g) => linked(g, t));
  const relevant = (t: TaskRecord) =>
    important(t) || scheduled.has(t.id) || due.some((d) => d.id === t.id);
  return {
    schedule,
    goals,
    due,
    completed: tasks.filter(
      (t) =>
        t.completed_at &&
        Date.parse(t.completed_at) >= schedule.lo &&
        Date.parse(t.completed_at) < schedule.hi,
    ),
    unscheduled: open.filter((t) => important(t) && !scheduled.has(t.id)),
    blocked: open.filter(
      (t) =>
        relevant(t) &&
        (t.status === "Waiting / Blocked" ||
          prerequisites(w, t.id).some((p) => p.status !== "Completed")),
    ),
  };
}
