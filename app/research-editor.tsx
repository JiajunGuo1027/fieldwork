"use client";
import {
  useEffect,
  useRef,
  useState,
  cloneElement,
  type ReactElement,
} from "react";
import { X } from "lucide-react";
import type {
  Workspace,
  Project,
  Milestone,
  TaskRecord,
} from "../lib/workspace";
import { priorities, statuses, reaches, hkInput } from "../lib/research";

export type Draft =
  | { kind: "projects"; row: Project }
  | { kind: "milestones"; row: Milestone }
  | { kind: "tasks"; row: TaskRecord };
export type Translate = (english: string, chinese: string) => string;
export default function ResearchEditor({
  initial,
  data,
  busy,
  save,
  close,
  l,
}: {
  initial: Draft;
  data: Workspace;
  busy: boolean;
  save: (draft: Draft, ids: string[], original?: Draft) => Promise<boolean>;
  close: () => void;
  l: Translate;
}) {
  const [draft, setDraft] = useState(initial);
  const [original] = useState(() =>
    data[initial.kind].some((r) => r.id === initial.row.id)
      ? initial
      : undefined,
  );
  const row = draft.row;
  const task = draft.kind === "tasks" ? draft.row : null;
  const milestone = draft.kind === "milestones" ? draft.row : null;
  const project = draft.kind === "projects" ? draft.row : null;
  const [ids, setIds] = useState(
    data.dependencies
      .filter((e) => e.task_id === row.id)
      .map((e) => e.requires_id),
  );
  const [deadline, setDeadline] = useState(
    task?.due_at ? "time" : task?.due ? "date" : "none",
  );
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function update(
    fields: Partial<Project & Milestone & TaskRecord> | Record<string, unknown>,
  ) {
    setDraft((d) => ({ ...d, row: { ...d.row, ...fields } }) as Draft);
  }
  function field(label: string, control: ReactElement<{ id?: string }>) {
    const id = "detail-" + label.replace(/\s/g, "-");
    return (
      <div className="detailField">
        <label htmlFor={id}>{label}</label>
        {cloneElement(control, { id })}
      </div>
    );
  }
  const blank = <option value="">—</option>;
  const projectId = task?.project_id ?? milestone?.project_id;
  const scopeMilestones = data.milestones.filter(
    (m) => m.project_id === projectId,
  );
  const parentEdges = data.tasks.flatMap((t) =>
    t.parent_id ? [{ task_id: t.id, requires_id: t.parent_id }] : [],
  );
  const parents = data.tasks.filter(
    (t) =>
      t.project_id === task?.project_id &&
      t.milestone_id === task?.milestone_id &&
      !reaches(parentEdges, t.id, row.id),
  );
  const existing = data[draft.kind].some((r) => r.id === row.id);
  return (
    <dialog
      ref={dialog}
      className="researchDialog"
      onCancel={close}
      aria-labelledby="detail-title"
    >
      <div className="dialoghead">
        <h2 id="detail-title">
          {project
            ? l("Project details", "项目详情")
            : milestone
              ? l("Milestone details", "里程碑详情")
              : l("Task details", "任务详情")}
        </h2>
        <button
          className="iconbtn"
          aria-label={l("Close details", "关闭详情")}
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!row.title.trim()) {
            setMessage(l("Enter a title.", "请输入标题。"));
            return;
          }
          if (
            project &&
            data.projects.some(
              (p) => p.id !== row.id && p.title === row.title.trim(),
            )
          ) {
            setMessage(
              l("A project already has this name.", "项目名称已存在。"),
            );
            return;
          }
          if (
            milestone &&
            data.tasks.some(
              (t) =>
                t.milestone_id === row.id &&
                t.project_id !== milestone.project_id,
            )
          ) {
            setMessage(
              l(
                "Move the milestone’s tasks before changing its project.",
                "请先移动里程碑中的任务，再修改所属项目。",
              ),
            );
            return;
          }
          if (
            task &&
            data.tasks.some(
              (t) =>
                t.parent_id === row.id &&
                (t.project_id !== task.project_id ||
                  t.milestone_id !== task.milestone_id),
            )
          ) {
            setMessage(
              l(
                "Move existing subtasks before changing this task’s project or milestone.",
                "请先移动现有子任务，再修改此任务的项目或里程碑。",
              ),
            );
            return;
          }
          if (
            task?.reference_links.some(
              (url) => url.trim() && !/^https?:\/\/[^\s]+$/i.test(url.trim()),
            )
          ) {
            setMessage(
              l(
                "Use one HTTP or HTTPS link per line.",
                "每行填写一个 HTTP 或 HTTPS 链接。",
              ),
            );
            return;
          }
          if (await save(draft, ids, original)) close();
          else
            setMessage(
              l(
                "Save failed. Close details to review the workspace error.",
                "保存失败。请关闭详情查看工作区错误提示。",
              ),
            );
        }}
      >
        {field(
          l("Title", "名称"),
          <input
            autoFocus
            required
            maxLength={160}
            value={row.title}
            onChange={(e) => update({ title: e.target.value })}
          />,
        )}
        {field(
          l("Description", "描述"),
          <textarea
            value={row.description}
            onChange={(e) => update({ description: e.target.value })}
          />,
        )}
        {project && (
          <>
            {field(
              l("Research objective", "研究目标"),
              <textarea
                value={project.objective}
                onChange={(e) => update({ objective: e.target.value })}
              />,
            )}
            <div className="fieldPair">
              {field(
                l("Color", "颜色"),
                <input
                  type="color"
                  value={project.color}
                  onChange={(e) => update({ color: e.target.value })}
                />,
              )}
              {field(
                l("Project status", "项目状态"),
                <select
                  value={project.status}
                  onChange={(e) => update({ status: e.target.value })}
                >
                  {["Active", "On hold", "Completed"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>,
              )}
            </div>
          </>
        )}
        {(task || milestone) &&
          field(
            l("Project", "项目"),
            <select
              required={!!milestone}
              value={projectId ?? ""}
              onChange={(e) =>
                update(
                  task
                    ? {
                        project_id: e.target.value || null,
                        milestone_id: null,
                        parent_id: null,
                      }
                    : { project_id: e.target.value },
                )
              }
            >
              {blank}
              {data.projects
                .filter((p) => !p.archived_at || p.id === projectId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
            </select>,
          )}
        {milestone &&
          field(
            l("Milestone deadline", "里程碑截止日期"),
            <input
              type="date"
              value={milestone.due ?? ""}
              onChange={(e) => update({ due: e.target.value || null })}
            />,
          )}
        {task && (
          <>
            <div className="fieldPair">
              {field(
                l("Milestone", "里程碑"),
                <select
                  value={task.milestone_id ?? ""}
                  onChange={(e) =>
                    update({
                      milestone_id: e.target.value || null,
                      parent_id: null,
                    })
                  }
                >
                  {blank}
                  {scopeMilestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>,
              )}
              {field(
                l("Parent task", "父任务"),
                <select
                  value={task.parent_id ?? ""}
                  onChange={(e) =>
                    update({ parent_id: e.target.value || null })
                  }
                >
                  {blank}
                  {parents.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>,
              )}
              {field(
                l("Status", "状态"),
                <select
                  value={task.status}
                  onChange={(e) => update({ status: e.target.value })}
                >
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>,
              )}
              {field(
                l("Priority", "优先级"),
                <select
                  value={task.priority}
                  onChange={(e) => update({ priority: e.target.value })}
                >
                  {priorities.map((p, i) => (
                    <option key={p} value={p}>
                      {p} · {["Critical", "High", "Normal", "Low"][i]}
                    </option>
                  ))}
                </select>,
              )}
            </div>
            {field(
              l("Deadline precision", "截止精度"),
              <select
                value={deadline}
                onChange={(e) => {
                  setDeadline(e.target.value);
                  update({ due: null, due_at: null });
                }}
              >
                <option value="none">{l("No deadline", "无截止日期")}</option>
                <option value="date">{l("Date only", "仅日期")}</option>
                <option value="time">{l("Date and time", "日期与时间")}</option>
              </select>,
            )}
            {deadline === "date" &&
              field(
                l("Deadline date", "截止日期"),
                <input
                  type="date"
                  required
                  value={task.due ?? ""}
                  onChange={(e) => update({ due: e.target.value || null })}
                />,
              )}
            {deadline === "time" &&
              field(
                l("Deadline · Hong Kong", "截止时间 · 香港"),
                <input
                  type="datetime-local"
                  required
                  value={task.due_at ? hkInput(task.due_at) : ""}
                  onChange={(e) =>
                    update({
                      due_at: e.target.value
                        ? new Date(e.target.value + ":00+08:00").toISOString()
                        : null,
                    })
                  }
                />,
              )}
            <div className="fieldPair">
              {(
                [
                  "estimated_minutes",
                  "actual_minutes",
                  "remaining_minutes",
                ] as const
              ).map((k, i) => (
                <label key={k}>
                  {i === 2
                    ? l("Remaining minutes override", "手动剩余工作量（分钟）")
                    : i
                      ? l("Actual minutes", "实际耗时（分钟）")
                      : l("Estimated minutes", "预计耗时（分钟）")}
                  <input
                    type="number"
                    min="0"
                    max="2147483647"
                    value={task[k] ?? ""}
                    onChange={(e) =>
                      update({
                        [k]:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </label>
              ))}
            </div>
            {field(
              l("Notes / experiment log", "笔记 / 实验记录"),
              <textarea
                value={task.notes}
                onChange={(e) => update({ notes: e.target.value })}
              />,
            )}
            {field(
              l("Reference links · one per line", "文献链接 · 每行一个"),
              <textarea
                value={task.reference_links.join("\n")}
                onChange={(e) =>
                  update({ reference_links: e.target.value.split("\n") })
                }
              />,
            )}
            {task.reference_links
              .filter((url) => /^https?:\/\//i.test(url))
              .map((url, i) => (
                <a
                  key={i}
                  className="referenceUrl"
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {url}
                </a>
              ))}
            <fieldset className="depChoices">
              <legend>{l("Depends on", "前置任务")}</legend>
              {data.tasks
                .filter((t) => !reaches(data.dependencies, t.id, row.id))
                .map((t) => (
                  <label key={t.id}>
                    <input
                      type="checkbox"
                      checked={ids.includes(t.id)}
                      onChange={(e) =>
                        setIds(
                          e.target.checked
                            ? [...ids, t.id]
                            : ids.filter((id) => id !== t.id),
                        )
                      }
                    />
                    {t.title}
                  </label>
                ))}
              {data.tasks.length <= Number(existing) && <small>—</small>}
            </fieldset>
            {field(
              l("Source", "来源"),
              <select
                value={task.source}
                onChange={(e) => update({ source: e.target.value })}
              >
                {["Manual", "Research Idea", "Gmail", "Outlook", "AI"].map(
                  (s) => (
                    <option key={s}>{s}</option>
                  ),
                )}
              </select>,
            )}
          </>
        )}
        {field(
          l("Display order · lower first", "显示顺序 · 小值优先"),
          <input
            type="number"
            min="-2147483648"
            max="2147483647"
            required
            value={row.sort_order}
            onChange={(e) => update({ sort_order: Number(e.target.value) })}
          />,
        )}
        {existing && (
          <small className="recordDates">
            {[
              [l("Created", "创建"), row.created_at],
              [l("Updated", "更新"), task?.updated_at],
              [l("Completed", "完成"), task?.completed_at],
              [l("Archived", "归档"), row.archived_at],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <span key={k}>
                  {k} · {hkInput(v!).replace("T", " ")} HKT
                </span>
              ))}
          </small>
        )}
        {message && <p role="alert">{message}</p>}
        <button className="primary" disabled={busy}>
          {l("Save changes", "保存更改")}
        </button>
      </form>
    </dialog>
  );
}
