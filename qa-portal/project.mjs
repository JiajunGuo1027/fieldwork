// The public QA site is permanently bound to a synthetic project. No global
// record listing, calendar writes, owner actions, or configurable approvals.
import { createHash } from "node:crypto";
import { assistant, AssistantError } from "../lib/server/assistant.ts";
import { localInput } from "../lib/calendar.ts";

export const qaSite = "c2622738-0408-4dfd-b394-d2c6c5afbfd3";
export const qaMail = "fieldwork-qa-regression-b@example.test";

export async function readProject(db, projectId, day) {
  const { records } = await assistant(db, { action: "read", day });
  const project = records.find(
    (r) => r.kind === "project" && r.id === projectId,
  );
  if (!project || project.title !== "海岸观测")
    throw new AssistantError("workspace");
  const items = records.filter(
    (r) =>
      ["task", "milestone"].includes(r.kind) && r.project_id === project.id,
  );
  const tasks = items.filter((r) => r.kind === "task");
  const label = (k) => items.find((r) => r.id === k)?.title;
  const blocks = records.filter(
    (r) =>
      r.kind === "block" &&
      !r.google_sync &&
      tasks.some((t) => t.id === r.task_id),
  );
  return {
    project: project.title,
    tasks: tasks.map((t) => ({
      title: t.title,
      parent: label(t.parent_id),
      milestone: label(t.milestone_id),
      priority: t.priority,
      due: t.due_at ? localInput(t.due_at).replace("T", " ") : t.due,
      minutes: t.estimated_minutes,
      status: t.status,
    })),
    blocks: blocks.map((b) => ({
      title: b.title,
      start: localInput(b.starts_at),
      end: localInput(b.ends_at),
    })),
  };
}

export async function projectPreview(db, projectId, submitted) {
  if (
    submitted.some(
      (t) =>
        typeof t !== "string" ||
        !t.trim() ||
        t.length > 80 ||
        /[\x00-\x1f\x7f<>]/.test(t),
    )
  )
    throw new AssistantError("invalid");
  const titles = submitted.map((t) => t.trim().normalize("NFKC"));
  if (new Set(titles).size !== titles.length) throw new AssistantError("invalid");
  const { records } = await assistant(db, {
    action: "read",
    kind: "project",
  });
  if (!records.some((r) => r.id === projectId && r.title === "海岸观测"))
    throw new AssistantError("workspace");
  const changes = titles.map((title) => ({
    kind: "task",
    key:
      "portal." +
      createHash("sha256")
        .update(projectId + "|" + title)
        .digest("hex"),
    fields: { title, project_id: projectId },
    certain: true,
    evidence: "独立 QA 网页提交的模拟任务，仅供本人审核。",
  }));
  return { action: "preview", source: "独立 QA · 海岸观测", changes };
}
