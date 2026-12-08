import type {
  GoogleCalendar,
  GoogleExternalEvent,
  GoogleStatus,
} from "./google-calendar.ts";

/** Read-only projection. It never enters the workspace, exports or task records. */
export type GoogleAgendaItem = {
  key: string;
  event: GoogleExternalEvent;
  calendar: GoogleCalendar;
  starts_at: string;
  ends_at: string;
  visible: boolean;
  busy: boolean;
  task_id: null;
};

export function googleAgenda(
  google?: GoogleStatus | null,
  blocks?: ReadonlyArray<{ id: string }>,
): GoogleAgendaItem[] {
  if (!google?.connected) return [];
  const calendars = new Map(google.calendars.map((c) => [c.id, c]));
  const rows = new Map<string, GoogleAgendaItem>();
  const localIds = blocks && new Set(blocks.map((b) => b.id));
  const mapped = new Set(
    google.dedicated?.mappings
      .filter(
        (m) =>
          m.uid && (localIds ? localIds.has(m.blockId) : m.state !== "held"),
      )
      .map((m) => m.uid),
  );
  for (const event of google.events) {
    if (
      event.calendarId === google.dedicated?.calendarId ||
      (event.iCalUID && mapped.has(event.iCalUID))
    )
      continue;
    const calendar = calendars.get(event.calendarId);
    if (!calendar || (!calendar.visible && !calendar.busy)) continue;
    // Google's date-only events occupy civil dates in the displayed calendar.
    // Timed instances already have explicit offsets, including DST exceptions.
    const instant = (value: string) =>
      Date.parse(event.allDay ? value + "T00:00:00+08:00" : value);
    const start = instant(event.start),
      end = instant(event.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      continue;
    // Different calendars may expose the same meeting. Original start distinguishes
    // recurrence instances, including two instances moved onto the same start.
    const key = event.iCalUID
      ? JSON.stringify([
          "ical",
          event.iCalUID,
          event.originalStart ?? "",
          event.allDay,
          start,
          end,
        ])
      : JSON.stringify(["google", calendar.id, event.id]);
    const busy = calendar.busy && !event.transparent;
    const existing = rows.get(key);
    if (existing) {
      if (!existing.visible && calendar.visible) {
        existing.event = event;
        existing.calendar = calendar;
      }
      existing.visible ||= calendar.visible;
      existing.busy ||= busy;
    } else {
      rows.set(key, {
        key,
        calendar,
        event,
        starts_at: new Date(start).toISOString(),
        ends_at: new Date(end).toISOString(),
        visible: calendar.visible,
        busy,
        task_id: null,
      });
    }
  }
  return [...rows.values()].sort(
    (a, b) =>
      a.starts_at.localeCompare(b.starts_at) || a.key.localeCompare(b.key),
  );
}

export function googleInRange(
  agenda: GoogleAgendaItem[],
  lo: number,
  hi: number,
  flag: "visible" | "busy",
) {
  return agenda.filter(
    (e) =>
      e[flag] && Date.parse(e.starts_at) < hi && Date.parse(e.ends_at) > lo,
  );
}
