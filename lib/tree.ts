import type { Workspace, TaskRecord } from "./workspace";
import { manualOrder } from "./research.ts";
export type Entity = "projects" | "milestones" | "tasks";
export function siblings(w: Workspace, kind: Entity, id: string) {
  if (kind === "projects") return [...w.projects].sort(manualOrder);
  if (kind === "milestones") {
    const row = w.milestones.find((x) => x.id === id);
    return w.milestones
      .filter((x) => x.project_id === row?.project_id)
      .sort(manualOrder);
  }
  const row = w.tasks.find((x) => x.id === id);
  return w.tasks
    .filter(
      (x) =>
        x.parent_id === row?.parent_id &&
        x.project_id === row.project_id &&
        x.milestone_id === row.milestone_id,
    )
    .sort(manualOrder);
}
export function subtree(tasks: TaskRecord[], root: string) {
  const pending = [root],
    ids = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (ids.has(id)) continue;
    ids.add(id);
    for (const t of tasks) if (t.parent_id === id) pending.push(t.id);
  }
  return tasks.filter((t) => ids.has(t.id));
}
