import type {
  Dependency,
  OrderedRecord,
  TaskRecord,
  Workspace,
} from "./workspace";

export const statuses = [
  "Not Started",
  "In Progress",
  "Waiting / Blocked",
  "Completed",
];
export const priorities = ["P0", "P1", "P2", "P3"];
export function manualOrder(a: OrderedRecord, b: OrderedRecord) {
  return (
    a.sort_order - b.sort_order ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id)
  );
}
export function deadlineValue(t: TaskRecord) {
  return t.due_at
    ? Date.parse(t.due_at)
    : t.due
      ? Date.parse(t.due + "T23:59:59.999+08:00")
      : Infinity;
}
export function taskOrder(a: TaskRecord, b: TaskRecord) {
  return (
    a.priority.localeCompare(b.priority) ||
    deadlineValue(a) - deadlineValue(b) ||
    manualOrder(a, b)
  );
}
export function hkInput(instant: string) {
  return new Date(Date.parse(instant) + 8 * 3600000).toISOString().slice(0, 16);
}
export function activeTasks(data: Workspace) {
  const hiddenProjects = new Set(
    data.projects.filter((p) => p.archived_at).map((p) => p.id),
  );
  const hiddenMilestones = new Set(
    data.milestones.filter((m) => m.archived_at).map((m) => m.id),
  );
  const byId = new Map(data.tasks.map((t) => [t.id, t]));
  const visible = new Map<string, boolean>();
  function active(t: TaskRecord): boolean {
    if (visible.has(t.id)) return visible.get(t.id)!;
    visible.set(t.id, false);
    const parent = t.parent_id && byId.get(t.parent_id);
    const result =
      !t.archived_at &&
      !(t.project_id && hiddenProjects.has(t.project_id)) &&
      !(t.milestone_id && hiddenMilestones.has(t.milestone_id)) &&
      (!parent || active(parent));
    visible.set(t.id, result);
    return result;
  }
  return data.tasks.filter(active);
}
export function leafProgress(active: TaskRecord[]) {
  const parents = new Set(active.map((t) => t.parent_id));
  const leaves = active.filter((t) => !parents.has(t.id));
  return {
    complete: leaves.filter((t) => t.status === "Completed").length,
    total: leaves.length,
  };
}
export function reaches(edges: Dependency[], start: string, target: string) {
  const pending = [start],
    seen = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges) if (e.task_id === id) pending.push(e.requires_id);
  }
  return false;
}
// A future board can group these same records by status without copying tasks.
export function tasksByStatus(tasks: TaskRecord[]) {
  return statuses.map((status) => ({
    status,
    tasks: tasks.filter((t) => t.status === status).sort(taskOrder),
  }));
}
