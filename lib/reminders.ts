export type Reminder = { method: "popup" | "email"; minutes: number };
export type CalendarReminders = { useDefault: boolean; overrides: Reminder[] };
export const noReminders: CalendarReminders = {
  useDefault: false,
  overrides: [],
};
export const defaultReminders: CalendarReminders = {
  useDefault: true,
  overrides: [],
};
export const reminderPresets = [5, 15, 30, 60, 1440, 10080];

/** Canonical order makes a provider reorder a no-op in three-way comparisons. */
export function normalizeReminders(input: unknown): CalendarReminders {
  if (
    !input ||
    typeof input !== "object" ||
    !("useDefault" in input) ||
    typeof input.useDefault !== "boolean"
  )
    throw Error("invalid_reminders");
  const rows = "overrides" in input ? input.overrides : [];
  if (
    !Array.isArray(rows) ||
    rows.length > 5 ||
    (input.useDefault && rows.length)
  )
    throw Error("invalid_reminders");
  const normalized: Reminder[] = [];
  for (const row of rows) {
    if (
      !row ||
      !["popup", "email"].includes(row.method) ||
      !Number.isInteger(row.minutes) ||
      row.minutes < 0 ||
      row.minutes > 40320
    )
      throw Error("invalid_reminders");
    if (
      !normalized.some(
        (r) => r.method === row.method && r.minutes === row.minutes,
      )
    )
      normalized.push({ method: row.method, minutes: row.minutes });
  }
  return {
    useDefault: input.useDefault,
    overrides: normalized.sort(
      (a, b) => a.minutes - b.minutes || a.method.localeCompare(b.method),
    ),
  };
}

export function storedReminders(row: {
  calendar_reminders?: CalendarReminders | null;
  reminder_minutes?: number | null;
}) {
  if (row.calendar_reminders) return normalizeReminders(row.calendar_reminders);
  if (row.reminder_minutes != null)
    return normalizeReminders({
      useDefault: false,
      overrides: [{ method: "popup", minutes: row.reminder_minutes }],
    });
  return undefined;
}
