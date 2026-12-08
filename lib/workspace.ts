import { hkDay, offsetDay } from "./planning.ts";
export { hkDay, offsetDay, comparePriority } from "./planning.ts";
import { blocks, projectNames, tasksSeed, suggestions, demoDate } from "./demo.ts";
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
  remaining_minutes: null,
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
  remaining_minutes: number | null;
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
export const blockDefaults = {
  description: "",
  notes: "",
  color: null,
  category_id: null,
  event_source: "local",
  external_calendar_id: null,
  external_event_id: null,
  sync_status: "local",
  last_synced_at: null,
  external_revision: null,
  conflict_resolution: null,
};
export const defaultCalendar = {
  work_start: 540,
  work_end: 1080,
  show_weekends: true,
};
export type CalendarSettings = typeof defaultCalendar;
export type Category = { id: string; name: string; color: string };
export type EventFields = {
  google_transparent?: boolean | null;
  title: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  description: string;
  notes: string;
  location: string;
  category: string;
  category_id: string | null;
  color: string | null;
  calendar_reminders?: import("./reminders.ts").CalendarReminders | null;
  reminder_minutes: number | null;
};
export type CalendarException = EventFields & {
  block_id: string;
  ordinal: number;
  cancelled: boolean;
};
export type Block = EventFields & {
  google_sync?: boolean | null;
  revision: string;
  event_source: string;
  external_calendar_id: string | null;
  external_event_id: string | null;
  sync_status: string;
  last_synced_at: string | null;
  external_revision: string | null;
  conflict_resolution: string | null;
  id: string;
  task_id: string | null;
  timezone: string;
  recurrence_rule: string | null;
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
export type FocusRecord = { day: string; task_id: string; position: number };
export type WeeklyGoal = {
  id: string;
  week_start: string;
  title: string;
  project_id: string | null;
  milestone_id: string | null;
  task_id: string | null;
  revision: string;
};
export type Workspace = {
  version: 4;
  focus: FocusRecord[];
  goals: WeeklyGoal[];
  calendar: CalendarSettings;
  categories: Category[];
  exceptions: CalendarException[];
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
    version: 4,
    focus: [],
    goals: [],
    calendar: { ...defaultCalendar },
    categories: [],
    exceptions: [],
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
      ...blockDefaults,
      revision: String(i),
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
