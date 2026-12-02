import { originalStarts } from "./calendar.ts";
import type { Workspace, EventFields, Block } from "./workspace";
export function tasksCSV(w: Workspace) {
  const columns = [
    "id",
    "title",
    "description",
    "project_id",
    "milestone_id",
    "parent_id",
    "status",
    "priority",
    "due",
    "due_at",
    "estimated_minutes",
    "remaining_minutes",
    "actual_minutes",
    "notes",
    "reference_links",
    "source",
    "archived_at",
    "created_at",
    "updated_at",
    "completed_at",
    "sort_order",
  ] as const;
  function cell(value: unknown) {
    let s = Array.isArray(value) ? JSON.stringify(value) : String(value ?? "");
    if (/^\s*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  }
  return (
    "\uFEFF" +
    [
      [...columns, "dependencies"],
      ...w.tasks.map((t) => [
        ...columns.map((k) => t[k]),
        w.dependencies
          .filter((e) => e.task_id === t.id)
          .map((e) => e.requires_id),
      ]),
    ]
      .map((row) => row.map(cell).join(","))
      .join("\r\n") +
    "\r\n"
  );
}
export function researchJSON(w: Workspace) {
  const { projects, milestones, tasks, dependencies } = w;
  return JSON.stringify(
    {
      format: "fieldwork-research",
      version: 1,
      projects,
      milestones,
      tasks,
      dependencies,
    },
    null,
    2,
  );
}
const esc = (s: string) =>
  s
    .replaceAll("\\", "\\\\")
    .replace(/\r\n|[\r\n]/g, "\\n")
    .replace(/[,;]/g, (x) => "\\" + x);
function dateProperty(name: string, value: string, allDay: boolean) {
  const local = new Date(Date.parse(value) + 8 * 3600000)
    .toISOString()
    .replace(/[-:]/g, "");
  return allDay
    ? name + ";VALUE=DATE:" + local.slice(0, 8)
    : name + ";TZID=Asia/Hong_Kong:" + local.slice(0, 15);
}
function fold(line: string) {
  const encoder = new TextEncoder();
  let out = "",
    bytes = 0;
  for (const char of line) {
    const n = encoder.encode(char).length;
    if (bytes + n > 75) {
      out += "\r\n ";
      bytes = 1;
    }
    out += char;
    bytes += n;
  }
  return out;
}
export function calendarICS(w: Workspace, now = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Fieldwork//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Hong_Kong",
    "BEGIN:STANDARD",
    "DTSTART:19790101T000000",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:HKT",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];
  const stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  function event(
    b: Block,
    e: EventFields,
    recurrence: string[],
    status?: string,
  ) {
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + esc(b.id) + "@fieldwork",
      "DTSTAMP:" + stamp,
      ...recurrence,
      dateProperty("DTSTART", e.starts_at, e.all_day),
      dateProperty("DTEND", e.ends_at, e.all_day),
      "SUMMARY:" + esc(e.title),
      "LOCATION:" + esc(e.location),
      "DESCRIPTION:" + esc([e.description, e.notes].filter(Boolean).join("\n")),
      "CATEGORIES:" +
        esc(
          w.categories.find((c) => c.id === e.category_id)?.name ?? e.category,
        ),
    );
    if (b.task_id) lines.push("X-FIELDWORK-TASK-ID:" + esc(b.task_id));
    if (status) lines.push("STATUS:" + status);
    lines.push("END:VEVENT");
  }
  for (const b of w.blocks) {
    if (b.recurrence_rule && /[\u0000-\u001f\u007f]/.test(b.recurrence_rule))
      throw Error("Invalid recurrence rule in calendar export");
    event(
      b,
      b,
      b.recurrence_rule
        ? ["RRULE:" + b.recurrence_rule.replace(/^RRULE:/, "")]
        : [],
    );
    const exceptions = w.exceptions.filter((e) => e.block_id === b.id);
    if (!exceptions.length) continue;
    const starts = originalStarts(
      b,
      Math.max(...exceptions.map((e) => e.ordinal)),
    );
    for (const e of exceptions)
      if (starts[e.ordinal])
        event(
          b,
          e,
          [dateProperty("RECURRENCE-ID", starts[e.ordinal], b.all_day)],
          e.cancelled ? "CANCELLED" : undefined,
        );
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
