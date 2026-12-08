import * as recurrence from "rrule";
import { DateTime } from "luxon";
import { googleInRange, type GoogleAgendaItem } from "./google-agenda.ts";
import type {
  Block,
  CalendarException,
  EventFields,
  Workspace,
  TaskRecord,
} from "./workspace.ts";
// Native Node loads rrule's CJS entry; the browser bundler uses its ESM entry.
const RRule: typeof recurrence.RRule =
  recurrence.RRule ?? Reflect.get(recurrence, "default").RRule;
const hour = 3600000,
  offset = 8 * hour;
export const standardCategories: Record<string, string> = {
  Research: "#587a68",
  Academic: "#7862a4",
  Meetings: "#447da1",
  Administration: "#a06e43",
  Personal: "#a25b77",
  Other: "#586779",
};
export const localInput = (instant: string | number) =>
  new Date(
    (typeof instant === "string" ? Date.parse(instant) : instant) + offset,
  )
    .toISOString()
    .slice(0, 16);
export const hkInstant = (local: string) =>
  new Date(
    local + (local.length === 10 ? "T00:00" : "") + ":00+08:00",
  ).toISOString();
export const clockText = (minutes: number) =>
  String(Math.floor(minutes / 60)).padStart(2, "0") +
  ":" +
  String(minutes % 60).padStart(2, "0");
export const minutesOf = (clock: string) =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
export type Occurrence = Block & { ordinal: number };
export type CalendarChange = {
  block: Block;
  previous: string | null;
  ordinal: number | null;
  remove: boolean;
};
export function repeatParts(rule: string | null) {
  if (!rule) return { freq: "", count: 1, interval: 1 };
  const parts = Object.fromEntries(
    rule
      .replace(/^RRULE:/, "")
      .split(";")
      .map((p) => p.split("=")),
  );
  if (
    !["DAILY", "WEEKLY", "MONTHLY"].includes(parts.FREQ) ||
    Object.keys(parts).some(
      (k) =>
        !["FREQ", "COUNT", "INTERVAL", "BYDAY", "UNTIL", "WKST"].includes(k),
    ) ||
    (parts.BYDAY &&
      !/^(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU))*$/.test(
        parts.BYDAY,
      )) ||
    (parts.WKST && !/^(MO|TU|WE|TH|FR|SA|SU)$/.test(parts.WKST)) ||
    (parts.UNTIL && (parts.COUNT || !/^\d{8}(T\d{6}Z)?$/.test(parts.UNTIL)))
  )
    return null;
  const count = parts.COUNT === undefined ? Infinity : Number(parts.COUNT),
    interval = Number(parts.INTERVAL ?? 1);
  if (
    !(
      count === Infinity ||
      (Number.isSafeInteger(count) && count >= 1 && count <= 10000)
    ) ||
    !Number.isSafeInteger(interval) ||
    interval < 1 ||
    interval > 999
  )
    return null;
  return { freq: parts.FREQ, count, interval };
}
export function eventFields(b: EventFields): EventFields {
  const {
    title,
    starts_at,
    ends_at,
    all_day,
    location,
    category,
    category_id,
    color,
    description,
    notes,
    reminder_minutes,
    google_transparent,
  } = b;
  return {
    title,
    starts_at,
    ends_at,
    all_day,
    location,
    category,
    category_id,
    color,
    description,
    notes,
    reminder_minutes,
    ...(b.calendar_reminders ? {calendar_reminders: b.calendar_reminders} : {}),
    ...(google_transparent != null ? { google_transparent } : {}),
  };
}
export function applyCalendarChange(
  w: Workspace,
  c: CalendarChange,
): Workspace {
  const { block, ordinal, remove } = c;
  const blocks = w.blocks.filter(
    (b) => !(remove && ordinal === null && b.id === block.id),
  );
  let exceptions = w.exceptions;
  const revision = crypto.randomUUID();
  if (ordinal !== null) {
    exceptions = [
      ...exceptions.filter(
        (e) => e.block_id !== block.id || e.ordinal !== ordinal,
      ),
      { ...eventFields(block), block_id: block.id, ordinal, cancelled: remove },
    ];
  } else if (remove)
    exceptions = exceptions.filter((e) => e.block_id !== block.id);
  if (!c.previous) blocks.push({ ...block, revision });
  return {
    ...w,
    blocks: blocks.map((b) =>
      b.id === block.id ? { ...(ordinal === null ? block : b), revision } : b,
    ),
    exceptions,
  };
}
function wallClock(timestamp: number, b: Block, toWall: boolean) {
  if (b.all_day || !b.timezone || b.timezone === "Asia/Hong_Kong")
    return timestamp + (toWall ? offset : -offset);
  return DateTime.fromMillis(timestamp, { zone: toWall ? b.timezone : "UTC" })
    .setZone(toWall ? "UTC" : b.timezone, { keepLocalTime: true })
    .toMillis();
}
function floatingSeries(
  b: Block,
  rule: NonNullable<ReturnType<typeof repeatParts>>,
) {
  const options = RRule.parseString(b.recurrence_rule!.replace(/^RRULE:/, ""));
  if (options.until) {
    const natural = /UNTIL=\d{8}(?:;|$)/.test(b.recurrence_rule!);
    options.until = new Date(
      natural
        ? options.until.getTime() + 86400000 - 1
        : wallClock(options.until.getTime(), b, true),
    );
  }
  return new RRule(
    {
      ...options,
      freq: RRule[rule.freq as "DAILY" | "WEEKLY" | "MONTHLY"],
      count: Number.isFinite(rule.count) ? rule.count : undefined,
      interval: rule.interval,
      dtstart: new Date(wallClock(Date.parse(b.starts_at), b, true)),
    },
    true,
  );
}
export function originalStarts(b: Block, last: number) {
  const rule = repeatParts(b.recurrence_rule);
  if (!rule?.freq) return [b.starts_at];
  return floatingSeries(b, rule)
    .all((_, i) => i <= last)
    .map((date) => new Date(wallClock(date.getTime(), b, false)).toISOString());
}
export function occurrences(
  b: Block,
  exceptions: CalendarException[],
  lo: number,
  hi: number,
): Occurrence[] {
  const from = Date.parse(b.starts_at),
    duration = Date.parse(b.ends_at) - from;
  const rule = repeatParts(b.recurrence_rule);
  const overrides = new Map(
    exceptions.filter((e) => e.block_id === b.id).map((e) => [e.ordinal, e]),
  );
  const result: Occurrence[] = [];
  function add(fields: EventFields, ordinal: number) {
    if (Date.parse(fields.starts_at) < hi && Date.parse(fields.ends_at) > lo)
      result.push({ ...b, ...fields, ordinal });
  }
  if (!rule?.freq) {
    add(b, 0);
    return result;
  }
  const series = floatingSeries(b, rule);
  // Floating Hong Kong wall time preserves the local weekday and month at UTC date boundaries.
  series.all((date, ordinal) => {
    const start = wallClock(date.getTime(), b, false);
    if (start >= hi) return false;
    if (!overrides.has(ordinal) && start + duration > lo)
      add(
        {
          ...b,
          starts_at: new Date(start).toISOString(),
          ends_at: new Date(start + duration).toISOString(),
        },
        ordinal,
      );
    return true;
  });
  for (const e of overrides.values())
    if (!e.cancelled && e.ordinal < rule.count) add(e, e.ordinal);
  return result;
}
export function inRange(
  w: Pick<Workspace, "blocks" | "exceptions">,
  lo: number,
  hi: number,
) {
  return w.blocks
    .flatMap((b) => occurrences(b, w.exceptions, lo, hi))
    .sort(
      (a, b) =>
        Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
        a.id.localeCompare(b.id) ||
        a.ordinal - b.ordinal,
    );
}
export function scheduledMinutes(
  w: Pick<Workspace, "blocks" | "exceptions">,
  taskId: string,
) {
  let total = 0;
  for (const b of w.blocks.filter((b) => b.task_id === taskId)) {
    let count = repeatParts(b.recurrence_rule)?.count ?? 1;
    if (count === Infinity && b.recurrence_rule?.includes("UNTIL="))
      count = floatingSeries(b, repeatParts(b.recurrence_rule)!).count();
    if (!Number.isFinite(count)) return Infinity;
    const duration = (Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60000;
    total += count * duration;
    for (const e of w.exceptions.filter(
      (e) => e.block_id === b.id && e.ordinal < count,
    ))
      total +=
        (e.cancelled
          ? 0
          : (Date.parse(e.ends_at) - Date.parse(e.starts_at)) / 60000) -
        duration;
  }
  return total;
}
export function deadline(t: TaskRecord) {
  return t.due_at
    ? Date.parse(t.due_at)
    : t.due
      ? Date.parse(t.due + "T23:59:59.999+08:00")
      : Infinity;
}
export function eventColor(w: Workspace, b: Block) {
  const t = w.tasks.find((t) => t.id === b.task_id);
  return (
    b.color ??
    w.projects.find((p) => p.id === t?.project_id)?.color ??
    w.categories.find((c) => c.id === b.category_id)?.color ??
    standardCategories[b.category] ??
    standardCategories.Other
  );
}
export type Warning =
  | "overlap"
  | "googleOverlap"
  | "outside"
  | "blocked"
  | "late"
  | "over"
  | "legacy";
export function scheduleWarnings(
  w: Workspace,
  c: CalendarChange,
  conflicts?: Set<string>,
  agenda: GoogleAgendaItem[] = [],
): Warning[] {
  if (c.remove) return [];
  const b = c.block,
    task = w.tasks.find((t) => t.id === b.task_id),
    warnings = new Set<Warning>();
  const next = applyCalendarChange(w, c);
  const rule = repeatParts(b.recurrence_rule);
  const hi =
    rule?.count === Infinity
      ? Date.parse(b.starts_at) + 366 * 24 * hour
      : Infinity;
  if (hi !== Infinity) warnings.add("legacy");
  const updated = next.blocks.find((x) => x.id === b.id)!;
  const candidates = occurrences(
    updated,
    next.exceptions,
    -Infinity,
    hi,
  ).filter((e) => c.ordinal === null || e.ordinal === c.ordinal);
  if (candidates.length) {
    const lo = Math.min(...candidates.map((e) => Date.parse(e.starts_at))),
      end = Math.max(...candidates.map((e) => Date.parse(e.ends_at)));
    const others = inRange(next, lo, end);
    const external = googleInRange(agenda, lo, end, "busy");
    for (const e of candidates) {
      const start = Date.parse(e.starts_at),
        finish = Date.parse(e.ends_at);
      for (const other of external) {
        if (
          e.google_transparent ||
          Date.parse(other.starts_at) >= finish ||
          Date.parse(other.ends_at) <= start
        )
          continue;
        warnings.add("googleOverlap");
        conflicts?.add(
          JSON.stringify([
            "google",
            e.ordinal,
            other.key,
            other.starts_at,
            other.ends_at,
          ]),
        );
      }
      for (const o of others)
        if (
          !o.google_transparent &&
          !e.google_transparent &&
          (o.id !== e.id || o.ordinal !== e.ordinal) &&
          Date.parse(o.starts_at) < finish &&
          Date.parse(o.ends_at) > start
        ) {
          warnings.add("overlap");
          conflicts?.add(
            [e.ordinal, o.id, o.ordinal, o.starts_at, o.ends_at].join("/"),
          );
        }
      const startLocal = localInput(start),
        last = localInput(finish - 1);
      if (
        !e.all_day &&
        ((startLocal.slice(0, 10) !== last.slice(0, 10) &&
          (w.calendar.work_start !== 0 || w.calendar.work_end !== 1440)) ||
          minutesOf(startLocal.slice(11)) < w.calendar.work_start ||
          minutesOf(last.slice(11)) >= w.calendar.work_end)
      )
        warnings.add("outside");
      if (task && (task.due_at ? finish : finish - 1) > deadline(task))
        warnings.add("late");
    }
  }
  if (task) {
    if (
      task.status === "Waiting / Blocked" ||
      w.dependencies.some(
        (e) =>
          e.task_id === task.id &&
          w.tasks.some(
            (t) => t.id === e.requires_id && t.status !== "Completed",
          ),
      )
    )
      warnings.add("blocked");
    if (
      task.estimated_minutes !== null &&
      scheduledMinutes(next, task.id) > task.estimated_minutes
    )
      warnings.add("over");
  }
  return [...warnings];
}
