export function hkDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
export function offsetDay(day: string, n: number) {
  return new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);
}
export function comparePriority(
  a: { priority: string; due: string; id: string },
  b: typeof a,
) {
  return (
    a.priority.localeCompare(b.priority) ||
    (a.due || "9999-99-99").localeCompare(b.due || "9999-99-99") ||
    a.id.localeCompare(b.id)
  );
}
