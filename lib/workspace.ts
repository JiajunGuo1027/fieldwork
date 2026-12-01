import { hkDay, offsetDay } from "./planning";
export { hkDay, offsetDay, comparePriority } from "./planning";
import { blocks, projectNames, tasksSeed, suggestions, demoDate } from "./demo";
export const projectDefaults = {
  description: "",
  color: "#48765f",
  status: "Active",
  archived_at: null,
  sort_order: 0,
};
export const taskDefaults = {
  description: "",
  milestone_id: null,
  parent_id: null,
  due_at: null,
  estimated_minutes: null,
  actual_minutes: null,
  notes: "",
  reference_links: [] as string[],
  completed_at: null,
  archived_at: null,
  sort_order: 0,
};
export type OrderedRecord = {
  id: string;
  title: string;
  description: string;
  created_at: string;
  archived_at: string | null;
  sort_order: number;
};
export type Milestone = OrderedRecord & {
  project_id: string;
  due: string | null;
};
export type Dependency = { task_id: string; requires_id: string };
export type Project = OrderedRecord & {
  color: string;
  status: string;
  objective: string;
};
export type TaskRecord = OrderedRecord & {
  milestone_id: string | null;
  parent_id: string | null;
  due_at: string | null;
  estimated_minutes: number | null;
  actual_minutes: number | null;
  notes: string;
  reference_links: string[];
  completed_at: string | null;
  project_id: string | null;
  priority: string;
  status: string;
  due: string | null;
  source: string;
  updated_at: string;
};
export type Block = {
  id: string;
  task_id: string | null;
  title: string;
  starts_at: string;
  ends_at: string;
  category: string;
  location: string;
  timezone: string;
  all_day: boolean;
  recurrence_rule: string | null;
  reminder_minutes: number | null;
};
export type Suggestion = {
  id: string;
  title: string;
  project_id: string | null;
  source: string;
  sender: string;
  evidence: string;
  source_key: string;
  due: string | null;
  priority: string;
  state: string;
  task_id: string | null;
};
export type Workspace = {
  version: 2;
  milestones: Milestone[];
  dependencies: Dependency[];
  projects: Project[];
  tasks: TaskRecord[];
  blocks: Block[];
  suggestions: Suggestion[];
  preferences: { locale: string; theme: string };
};
export function demoWorkspace(): Workspace {
  const day = hkDay(),
    stamp = new Date().toISOString();
  const shift = (s: string) =>
    offsetDay(
      day,
      Math.round((Date.parse(s) - Date.parse(demoDate)) / 86400000),
    );
  return {
    version: 2,
    milestones: [],
    dependencies: [],
    preferences: { theme: "light", locale: "en" },
    projects: projectNames.map((title, i) => ({
      ...projectDefaults,
      id: String(i),
      title,
      objective: [
        "Estimate joint offsets and validate end-effector accuracy.",
        "Evaluate controller robustness on uneven ground.",
        "Prepare the methods and results for submission.",
      ][i],
      created_at: stamp,
    })),
    tasks: tasksSeed.map((t) => ({
      ...taskDefaults,
      completed_at: t.done ? stamp : null,
      id: t.id,
      title: t.title,
      priority: t.priority,
      due: shift(t.due),
      project_id: String(projectNames.indexOf(t.project)),
      status: t.done ? "Completed" : "Not Started",
      source: "Manual",
      created_at: stamp,
      updated_at: stamp,
    })),
    blocks: blocks.map((b, i) => ({
      id: String(i),
      task_id: null,
      title: b.title,
      starts_at: day + "T" + b.start + ":00+08:00",
      ends_at: day + "T" + b.end + ":00+08:00",
      timezone: "Asia/Hong_Kong",
      category: b.category,
      location: b.location,
      all_day: false,
      recurrence_rule: null,
      reminder_minutes: null,
    })),
    suggestions: suggestions.map((s) => ({
      ...s,
      project_id: String(projectNames.indexOf(s.project)),
      due: shift(s.due),
      priority: "P2",
      state: "pending",
      source_key: s.id,
      task_id: null,
    })),
  };
}
