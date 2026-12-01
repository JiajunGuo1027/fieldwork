import type { TaskRecord } from "../lib/workspace";
import { hkInput } from "../lib/research";
import type { Translate } from "./research-editor";

export function TaskSummary({
  task: t,
  projectTitle,
  prereqs,
  archived,
  onOpen,
  l,
}: {
  task: TaskRecord;
  projectTitle?: string;
  prereqs: TaskRecord[];
  archived: boolean;
  onOpen: () => void;
  l: Translate;
}) {
  const blocked =
    t.status !== "Completed" && prereqs.some((p) => p.status !== "Completed");
  const inheritedArchive = archived && !t.archived_at;
  const deadline = t.due_at
    ? hkInput(t.due_at).replace("T", " ") + " HKT"
    : t.due;
  return (
    <>
      <div className="grow">
        <button
          className={
            "recordTitle " + (t.status === "Completed" ? "strike" : "")
          }
          onClick={onOpen}
        >
          {t.title}
        </button>
        <small>
          {[
            projectTitle,
            t.status,
            deadline,
            archived && l("Archived", "已归档"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
        {inheritedArchive && (
          <small>
            {l(
              "Restore the archived ancestor in Research.",
              "请在研究树中恢复已归档的上级记录。",
            )}
          </small>
        )}
        {prereqs.length > 0 && (
          <small className={blocked ? "blocked" : ""}>
            {blocked ? l("Waiting on", "等待") : l("Depends on", "前置任务")} ·{" "}
            {prereqs.map((p) => p.title).join(", ")}
          </small>
        )}
      </div>
      <span className={"priority " + t.priority}>{t.priority}</span>
    </>
  );
}
