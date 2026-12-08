import {
  defaultReminders,
  normalizeReminders,
  storedReminders,
  type CalendarReminders,
} from "../reminders.ts";
import { isDeepStrictEqual } from "node:util";
import { DateTime } from "luxon";
import {
  hkInstant,
  localInput,
  originalStarts,
  repeatParts,
} from "../calendar.ts";
import type { Block, CalendarException } from "../workspace.ts";
import { CalendarSyncError } from "./google-target.ts";

export type When = {
  start: string;
  end: string;
  allDay: boolean;
  zone: string;
  rule: string | null;
};
export type EventValue = {
  title: string;
  description: string;
  location: string;
  free: boolean;
  reminders?: CalendarReminders;
  when: When;
};
export type Series = {
  master: EventValue;
  exceptions: Record<string, EventValue | null>;
};
export type GoogleDate = {
  date?: string;
  dateTime?: string;
  timeZone?: string;
};
export type GoogleResource = {
  id: string;
  etag?: string;
  iCalUID?: string;
  status?: string;
  summary?: string;
  start?: GoogleDate;
  end?: GoogleDate;
  originalStartTime?: GoogleDate;
  recurringEventId?: string;
  recurrence?: string[];
  location?: string;
  description?: string;
  transparency?: string;
  reminders?: unknown;
  eventType?: string;
  attendees?: { self?: boolean }[];
  attendeesOmitted?: boolean;
  locked?: boolean;
  organizer?: { self?: boolean };
  extendedProperties?: { private?: { fieldworkBinding?: string } };
};
export type RemoteRow = {
  id: string;
  etag: string | null;
  uid: string | null;
  parent: string | null;
  original: string | null;
  marker: string | null;
  value: EventValue | null;
  protected: boolean;
  unsupported: boolean;
};
const hk = "Asia/Hong_Kong";
const error = () => new CalendarSyncError("unsupported_event");
export const equal = isDeepStrictEqual;
export function inherited(master: EventValue, original: string): EventValue {
  const end =
    Date.parse(original) +
    Date.parse(master.when.end) -
    Date.parse(master.when.start);
  const iso = new Date(end).toISOString();
  return {
    ...master,
    when: {
      ...master.when,
      start: original,
      end: master.when.allDay ? iso.slice(0, 10) : iso,
      rule: null,
    },
  };
}
function canonicalRule(input: string | null): string | null {
  if (!input) return null;
  const raw = input.replace(/^RRULE:/i, "").toUpperCase();
  if (!repeatParts(raw)) throw error();
  return raw
    .split(";")
    .filter((v) => v !== "INTERVAL=1")
    .sort()
    .join(";");
}
function instant(d: GoogleDate | undefined, zone: string) {
  if (
    d?.date &&
    /^\d{4}-\d{2}-\d{2}$/.test(d.date) &&
    DateTime.fromISO(d.date).isValid
  )
    return d.date;
  const value =
    d?.dateTime &&
    DateTime.fromISO(d.dateTime, { zone: d.timeZone || zone, setZone: true })
      .toUTC()
      .toISO();
  if (!value) throw error();
  return value;
}
export function remoteRow(e: GoogleResource, zone = hk): RemoteRow {
  if (
    !e.id ||
    e.id.length > 1024 ||
    /[\s/?#]/.test(e.id) ||
    e.id === ".." ||
    e.id === "."
  )
    throw new CalendarSyncError("provider_format");
  const result: RemoteRow = {
    id: e.id,
    etag: e.etag ?? null,
    uid: e.iCalUID ?? null,
    parent: e.recurringEventId ?? null,
    original: e.originalStartTime ? instant(e.originalStartTime, zone) : null,
    marker: e.extendedProperties?.private?.fieldworkBinding ?? null,
    value: null,
    protected: !!(
      e.attendees?.length ||
      e.attendeesOmitted ||
      e.locked ||
      e.organizer?.self === false ||
      (e.eventType && e.eventType !== "default")
    ),
    unsupported: false,
  };
  if (e.status === "cancelled") return result;
  try {
    if (
      (e.recurrence?.length ?? 0) > 1 ||
      (e.recurrence?.length && !e.recurrence[0].startsWith("RRULE:"))
    )
      throw error();
    const start = instant(e.start, zone),
      end = instant(e.end, zone);
    const title = e.summary || "(Untitled)";
    if (
      !title.trim() ||
      [...title].length > 160 ||
      !!e.start?.date !== !!e.end?.date ||
      end <= start
    )
      throw error();
    result.value = {
      title,
      reminders: normalizeReminders(e.reminders ?? defaultReminders),
      description: e.description || "",
      location: e.location || "",
      free: e.transparency === "transparent",
      when: {
        start,
        end,
        allDay: !!e.start?.date,
        zone: e.start?.date ? hk : e.start?.timeZone || zone,
        rule: canonicalRule(e.recurrence?.[0] ?? null),
      },
    };
  } catch {
    result.unsupported = true;
  }
  return result;
}
export function googleBody(v: EventValue) {
  const d = (s: string) =>
    v.when.allDay ? { date: s } : { dateTime: s, timeZone: v.when.zone };
  return {
    ...(v.reminders ? { reminders: v.reminders } : {}),
    summary: v.title,
    description: v.description,
    location: v.location,
    start: d(v.when.start),
    end: d(v.when.end),
    transparency: v.free ? "transparent" : "opaque",
    recurrence: v.when.rule ? ["RRULE:" + v.when.rule] : [],
  };
}
function valueFromLocal(
  b: Block,
  fields: Block | CalendarException,
  rule: string | null,
): EventValue {
  const value = (s: string) =>
    fields.all_day ? localInput(s).slice(0, 10) : new Date(s).toISOString();
  const reminders = storedReminders(fields) ?? storedReminders(b);
  return {
    ...(reminders ? { reminders } : {}),
    title: fields.title,
    description: fields.description,
    location: fields.location,
    free: fields.google_transparent ?? b.google_transparent ?? false,
    when: {
      start: value(fields.starts_at),
      end: value(fields.ends_at),
      allDay: fields.all_day,
      zone: fields.all_day ? hk : b.timezone || hk,
      rule: canonicalRule(rule),
    },
  };
}
export function localSeries(
  b: Block | null,
  exceptions: CalendarException[],
): Series | null {
  if (!b) return null;
  const master = valueFromLocal(b, b, b.recurrence_rule);
  const entries: Series["exceptions"] = {};
  if (exceptions.length) {
    const last = Math.max(...exceptions.map((e) => e.ordinal));
    if (last > 10000 || !b.recurrence_rule) throw error();
    const starts = originalStarts(b, last);
    for (const e of exceptions) {
      if (!starts[e.ordinal]) throw error();
      const key = b.all_day
        ? localInput(starts[e.ordinal]).slice(0, 10)
        : new Date(starts[e.ordinal]).toISOString();
      const value = e.cancelled ? null : valueFromLocal(b, e, null);
      if (!equal(value, inherited(master, key))) entries[key] = value;
    }
  }
  return { master, exceptions: entries };
}
export function remoteSeries(
  root: RemoteRow | undefined,
  children: RemoteRow[],
): Series | null {
  if (root?.unsupported || children.some((c) => c.unsupported)) throw error();
  if (!root?.value) return null;
  const exceptions: Series["exceptions"] = {};
  for (const c of children)
    if (c.original && !equal(c.value, inherited(root.value, c.original)))
      exceptions[c.original] = c.value;
  return { master: root.value, exceptions };
}
const keys = [
  "title",
  "description",
  "location",
  "free",
  "when",
  "reminders",
] as const;
function mergeValue(
  base: EventValue | null | undefined,
  local: EventValue | null | undefined,
  remote: EventValue | null | undefined,
  path: string,
  conflicts: string[],
) {
  if (equal(local, remote) || equal(remote, base)) return local;
  if (equal(local, base)) return remote;
  if (!base || !local || !remote) {
    conflicts.push(path);
    return local;
  }
  const result = { ...local };
  for (const field of keys) {
    if (equal(local[field], remote[field]) || equal(remote[field], base[field]))
      continue;
    if (equal(local[field], base[field]))
      Object.assign(result, { [field]: remote[field] });
    else conflicts.push(path + "." + field);
  }
  return result;
}
export function reconcile(
  base: Series | null,
  local: Series | null,
  remote: Series | null,
) {
  const conflicts: string[] = [];
  if (equal(local, remote) || equal(remote, base))
    return { value: local, conflicts };
  if (equal(local, base)) return { value: remote, conflicts };
  if (!base || !local || !remote) return { value: local, conflicts: ["event"] };
  // An instance's original time is defined by its series. Do not silently
  // attach exceptions to a different occurrence when both sides change.
  if (
    (!equal(local.master.when, base.master.when) &&
      !equal(remote.exceptions, base.exceptions)) ||
    (!equal(remote.master.when, base.master.when) &&
      !equal(local.exceptions, base.exceptions))
  )
    return { value: local, conflicts: ["series / exceptions"] };
  const master = mergeValue(
    base.master,
    local.master,
    remote.master,
    "event",
    conflicts,
  )!;
  const exceptions: Series["exceptions"] = {};
  for (const key of new Set([
    ...Object.keys(base.exceptions),
    ...Object.keys(local.exceptions),
    ...Object.keys(remote.exceptions),
  ])) {
    // Before its first override, an instance already has the inherited event
    // fields. Two first-time overrides can edit different fields of that event.
    const effective = (series: Series) =>
      Object.hasOwn(series.exceptions, key)
        ? series.exceptions[key]
        : inherited(series.master, key);
    const v = mergeValue(
      effective(base),
      effective(local),
      effective(remote),
      key,
      conflicts,
    );
    if (v !== undefined && !equal(v, inherited(master, key)))
      exceptions[key] = v;
  }
  return { value: { master, exceptions }, conflicts };
}
export function localFields(v: EventValue) {
  const instant = (s: string) => (v.when.allDay ? hkInstant(s) : s);
  return {
    ...(v.reminders ? { calendar_reminders: v.reminders } : {}),
    title: v.title,
    description: v.description,
    location: v.location,
    google_transparent: v.free,
    starts_at: instant(v.when.start),
    ends_at: instant(v.when.end),
    all_day: v.when.allDay,
    timezone: v.when.zone,
    recurrence_rule: v.when.rule,
  };
}
export function localExceptions(series: Series) {
  const entries = Object.entries(series.exceptions);
  if (!entries.length) return [];
  const b = { ...localFields(series.master), id: "series" } as Block;
  const last = entries
    .map(([k]) => k)
    .sort()
    .at(-1)!;
  // Walk only as far as the last exception, never expand an unbounded rule.
  const lookup = new Map<string, number>();
  for (let limit = 15; limit <= 16383; limit = limit * 2 + 1) {
    const starts = originalStarts(b, Math.min(limit, 10000));
    for (const [index, start] of starts.entries())
      lookup.set(
        b.all_day
          ? localInput(start).slice(0, 10)
          : new Date(start).toISOString(),
        index,
      );
    if (
      [...lookup.keys()].at(-1)! >= last ||
      starts.length <= limit ||
      limit >= 10000
    )
      break;
  }
  return entries.map(([key, v]) => {
    const ordinal = lookup.get(key);
    if (ordinal === undefined) throw error();
    return {
      ...localFields(v ?? series.master),
      ordinal,
      cancelled: v === null,
    };
  });
}
