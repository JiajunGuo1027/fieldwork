import test from "node:test";
import assert from "node:assert/strict";
import {
  activeTasks,
  leafProgress,
  taskOrder,
  hkInput,
  reaches,
} from "../lib/research.ts";
import type { Workspace, TaskRecord } from "../lib/workspace.ts";
function task(fields: Partial<TaskRecord> & { id: string }): TaskRecord {
  return {
    title: "Fixture",
    description: "",
    archived_at: null,
    sort_order: 0,
    project_id: null,
    milestone_id: null,
    parent_id: null,
    remaining_minutes: null,
    estimated_minutes: null,
    actual_minutes: null,
    notes: "",
    reference_links: [],
    completed_at: null,
    priority: "P1",
    status: "Not Started",
    due: null,
    due_at: null,
    source: "Manual",
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    ...fields,
  };
}
test("progress counts visible leaves and archiving an ancestor hides its whole branch", () => {
  const tasks = [
    { id: "root", status: "Completed" },
    { id: "child", parent_id: "root", status: "In Progress" },
    { id: "hidden", parent_id: "root", archived_at: "2026-01-01" },
    { id: "done", status: "Completed" },
  ].map(task);
  const w = { tasks, projects: [], milestones: [] } as unknown as Workspace;
  assert.deepEqual(leafProgress(activeTasks(w)), { complete: 1, total: 2 });
  tasks[0].archived_at = "2026-01-01";
  assert.deepEqual(
    activeTasks(w).map((t) => t.id),
    ["done"],
  );
  tasks[0].archived_at = null;
  assert.deepEqual(
    activeTasks(w).map((t) => t.id),
    ["root", "child", "done"],
  );
});
test("HK timed deadline precedes end-of-day then undated, ties follow display order, creation and id", () => {
  const items = [
    { id: "nil" },
    { id: "date", due: "2026-12-02" },
    { id: "timed", due_at: "2026-12-01T16:05:00Z" },
    { id: "z" },
    { id: "a", sort_order: -1 },
  ].map(task);
  assert.equal(hkInput(items[2].due_at!), "2026-12-02T00:05");
  assert.deepEqual(
    items.sort(taskOrder).map((x) => x.id),
    ["timed", "date", "a", "nil", "z"],
  );
  assert.equal(
    reaches(
      [
        { task_id: "A", requires_id: "B" },
        { task_id: "B", requires_id: "C" },
      ],
      "A",
      "C",
    ),
    true,
  );
});
