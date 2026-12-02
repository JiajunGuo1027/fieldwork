"use client";
import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Flag,
  Folder,
  Layers3,
  ListChecks,
  Plus,
} from "lucide-react";
import {
  projectDefaults,
  taskDefaults,
  hkDay,
  type Workspace,
  type TaskRecord,
  type Project,
  type Milestone,
} from "../lib/workspace";
import {
  activeTasks,
  hkInput,
  leafProgress,
  manualOrder,
  priorities,
  statuses,
  taskOrder,
} from "../lib/research";
import type { Client } from "../lib/supabase";
import { TaskSummary } from "./task-summary";
import ResearchEditor, { type Draft, type Translate } from "./research-editor";

type Props = {
  mode: "Tasks" | "Research";
  data: Workspace;
  client: Client | null;
  owner: string;
  busy: boolean;
  l: Translate;
  run: (
    remote: () => Promise<void>,
    local: (d: Workspace) => Workspace,
  ) => Promise<boolean>;
};
export default function ResearchManager({
  mode,
  data,
  client,
  owner,
  busy,
  l,
  run,
}: Props) {
  const research = mode === "Research";
  const [draft, setDraft] = useState<Draft | null>(null),
    [collapsed, setCollapsed] = useState<string[]>([]);
  const [archived, setArchived] = useState(false),
    [query, setQuery] = useState(""),
    [project, setProject] = useState(""),
    [status, setStatus] = useState(""),
    [priority, setPriority] = useState(""),
    [due, setDue] = useState(""),
    [order, setOrder] = useState("priority"),
    [notice, setNotice] = useState("");
  const active = activeTasks(data),
    activeIds = new Set(active.map((t) => t.id));
  const today = hkDay();
  function base(title = "") {
    return {
      id: crypto.randomUUID(),
      title,
      description: "",
      sort_order: 0,
      archived_at: null,
      created_at: new Date().toISOString(),
    };
  }
  function newTask(
    project_id: string | null = null,
    milestone_id: string | null = null,
    parent_id: string | null = null,
    title = "",
  ): Draft {
    const row = base(title);
    return {
      kind: "tasks",
      row: {
        ...taskDefaults,
        ...row,
        project_id,
        milestone_id,
        parent_id,
        priority: "P2",
        status: "Not Started",
        due: null,
        source: "Manual",
        updated_at: row.created_at,
      },
    };
  }
  async function save(d: Draft, ids: string[]) {
    const exists = data[d.kind].some((r) => r.id === d.row.id);
    const row = { ...d.row, title: d.row.title.trim() };
    if (!row.title) return false;
    const task =
      d.kind === "tasks"
        ? {
            ...d.row,
            title: row.title,
            reference_links: d.row.reference_links
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : null;
    return run(
      async () => {
        if (task) {
          await client!
            .rpc("save_research_task", {
              expected_owner: owner,
              item: task,
              prerequisites: ids,
              previous_stamp: exists ? task.updated_at : null,
            })
            .throwOnError();
        } else {
          const table = client!.from(d.kind);
          const op = exists
            ? table.update(row).eq("owner_id", owner).eq("id", row.id)
            : table.insert({ ...row, owner_id: owner });
          await op.select("id").single().throwOnError();
        }
      },
      (w) => {
        const stamp = new Date().toISOString();
        const next = task
          ? {
              ...task,
              updated_at: stamp,
              completed_at:
                task.status === "Completed"
                  ? (task.completed_at ?? stamp)
                  : null,
            }
          : row;
        return {
          ...w,
          [d.kind]: exists
            ? w[d.kind].map((r) => (r.id === row.id ? next : r))
            : [...w[d.kind], next],
          dependencies: task
            ? [
                ...w.dependencies.filter((e) => e.task_id !== task.id),
                ...ids.map((requires_id) => ({
                  task_id: task.id,
                  requires_id,
                })),
              ]
            : w.dependencies,
        };
      },
    );
  }
  async function action(d: Draft, op: "archive" | "delete" | "complete") {
    const { kind, row } = d;
    setNotice("");
    const hasTimeBlocks =
      kind === "tasks" && data.blocks.some((b) => b.task_id === row.id);
    if (
      hasTimeBlocks &&
      op === "archive" &&
      !row.archived_at &&
      !confirm(
        l(
          "Archive this task and keep its linked calendar blocks?",
          "归档此任务并保留其关联日程？",
        ),
      )
    )
      return;
    if (hasTimeBlocks && op === "delete") {
      setNotice(
        l(
          "Calendar blocks still reference this task. Archive it to preserve its history, or unlink those blocks before deleting.",
          "日程仍关联此任务。可归档任务保留历史，或先解除时间块关联再删除。",
        ),
      );
      return;
    }
    if (op === "delete") {
      const linked =
        kind === "projects"
          ? data.tasks.some((t) => t.project_id === row.id) ||
            data.milestones.some((m) => m.project_id === row.id) ||
            data.suggestions.some((s) => s.project_id === row.id)
          : kind === "milestones"
            ? data.tasks.some((t) => t.milestone_id === row.id)
            : data.tasks.some((t) => t.parent_id === row.id) ||
              data.suggestions.some((s) => s.task_id === row.id);
      if (linked) {
        setNotice(
          l(
            "This record still has linked items. Move them first or archive the record.",
            "此记录仍有关联项，请先移动关联项或归档此记录。",
          ),
        );
        return;
      }
      if (!confirm(l("Permanently delete ", "永久删除 ") + row.title + "?"))
        return;
    }
    const stamp = new Date().toISOString();
    const patch =
      op === "complete"
        ? {
            status:
              d.kind === "tasks" && d.row.status !== "Completed"
                ? "Completed"
                : "Not Started",
          }
        : { archived_at: row.archived_at ? null : stamp };
    await run(
      async () => {
        const table = client!.from(kind);
        let req = (op === "delete" ? table.delete() : table.update(patch))
          .eq("owner_id", owner)
          .eq("id", row.id);
        if (d.kind === "tasks") req = req.eq("updated_at", d.row.updated_at);
        await req.select("id").single().throwOnError();
      },
      (w) => ({
        ...w,
        [kind]:
          op === "delete"
            ? w[kind].filter((r) => r.id !== row.id)
            : w[kind].map((r) =>
                r.id === row.id
                  ? {
                      ...r,
                      ...patch,
                      ...(kind === "tasks" ? { updated_at: stamp } : {}),
                      ...(op === "complete"
                        ? {
                            completed_at:
                              patch.status === "Completed" ? stamp : null,
                          }
                        : {}),
                    }
                  : r,
              ),
        focus:
          op === "delete" && kind === "tasks"
            ? w.focus.filter((f) => f.task_id !== row.id)
            : w.focus,
        goals:
          op === "delete"
            ? w.goals.map((g) => {
                const key =
                  kind === "tasks"
                    ? "task_id"
                    : kind === "milestones"
                      ? "milestone_id"
                      : "project_id";
                return g[key] === row.id
                  ? { ...g, [key]: null, revision: crypto.randomUUID() }
                  : g;
              })
            : w.goals,
        dependencies:
          op === "delete" && kind === "tasks"
            ? w.dependencies.filter(
                (e) => e.task_id !== row.id && e.requires_id !== row.id,
              )
            : w.dependencies,
      }),
    );
  }
  function controls(d: Draft) {
    return (
      <div className="recordActions">
        <button disabled={busy} onClick={() => setDraft(d)}>
          {l("Edit", "编辑")}
        </button>
        <button disabled={busy} onClick={() => action(d, "archive")}>
          {d.row.archived_at ? l("Restore", "恢复") : l("Archive", "归档")}
        </button>
        <button disabled={busy} onClick={() => action(d, "delete")}>
          {l("Delete", "删除")}
        </button>
      </div>
    );
  }
  function expander(key: string, title: string) {
    const open = !collapsed.includes(key);
    return (
      <button
        className="expander"
        aria-label={
          (open ? l("Collapse ", "折叠 ") : l("Expand ", "展开 ")) + title
        }
        aria-expanded={open}
        onClick={() =>
          setCollapsed(
            open ? [...collapsed, key] : collapsed.filter((id) => id !== key),
          )
        }
      >
        {open ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
      </button>
    );
  }
  function progress(tasks: TaskRecord[]) {
    const p = leafProgress(tasks);
    return (
      <span className="leafProgress">
        <progress value={p.complete} max={p.total || 1} />
        {p.complete}/{p.total}
      </span>
    );
  }
  const visible = archived ? data.tasks : active;
  function taskRow(t: TaskRecord, tree: boolean): React.ReactNode {
    const d: Draft = { kind: "tasks", row: t };
    const children = tree
      ? visible.filter((x) => x.parent_id === t.id).sort(manualOrder)
      : [];
    const prereqs = data.dependencies
      .filter((e) => e.task_id === t.id)
      .map((e) => data.tasks.find((x) => x.id === e.requires_id)!);
    return (
      <div key={t.id} className="taskBranch">
        <div className="taskrow managerRow">
          {children.length > 0 && expander("t" + t.id, t.title)}
          <button
            className={"check " + (t.status === "Completed" ? "checked" : "")}
            disabled={busy}
            aria-pressed={t.status === "Completed"}
            aria-label={l("Toggle completion for ", "切换完成状态 ") + t.title}
            onClick={() => action(d, "complete")}
          >
            {t.status === "Completed" && <Check size={14} />}
          </button>
          <TaskSummary
            task={t}
            projectTitle={
              tree
                ? undefined
                : data.projects.find((p) => p.id === t.project_id)?.title
            }
            prereqs={prereqs}
            archived={!activeIds.has(t.id)}
            onOpen={() => setDraft(d)}
            l={l}
          />
          {tree && (
            <button
              className="addChild"
              onClick={() =>
                setDraft(newTask(t.project_id, t.milestone_id, t.id))
              }
            >
              + {l("Subtask", "子任务")}
            </button>
          )}
          {controls(d)}
        </div>
        {children.length > 0 && !collapsed.includes("t" + t.id) && (
          <div className="branchChildren">
            {children.map((child) => taskRow(child, true))}
          </div>
        )}
      </div>
    );
  }
  function milestoneRow(m: Milestone) {
    const tasks = visible
      .filter((t) => t.milestone_id === m.id && !t.parent_id)
      .sort(manualOrder);
    return (
      <section className="milestoneBranch" key={m.id}>
        <div className="branchHead">
          {expander("m" + m.id, m.title)}
          <Flag size={16} />
          <div className="grow">
            <strong>{m.title}</strong>
            <small>
              {[m.due, m.archived_at && l("Archived", "已归档")]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
          {progress(active.filter((t) => t.milestone_id === m.id))}
          <button
            className="addChild"
            onClick={() => setDraft(newTask(m.project_id, m.id))}
          >
            + {l("Task", "任务")}
          </button>
          {controls({ kind: "milestones", row: m })}
        </div>
        {!collapsed.includes("m" + m.id) && (
          <div className="branchChildren">
            {tasks.map((t) => taskRow(t, true))}
          </div>
        )}
      </section>
    );
  }
  function projectCard(p: Project) {
    return (
      <section
        className="card researchProject"
        key={p.id}
        style={{ borderTopColor: p.color }}
      >
        <div className="branchHead">
          {expander("p" + p.id, p.title)}
          <Folder size={20} color={p.color} />
          <div className="grow">
            <h2>{p.title}</h2>
            <small>{p.archived_at ? l("Archived", "已归档") : p.status}</small>
          </div>
          {progress(active.filter((t) => t.project_id === p.id))}
          {controls({ kind: "projects", row: p })}
        </div>
        {!collapsed.includes("p" + p.id) && (
          <>
            {p.objective && <p className="objective">{p.objective}</p>}
            <div className="branchTools">
              <button
                className="addChild"
                onClick={() =>
                  setDraft({
                    kind: "milestones",
                    row: { ...base(), project_id: p.id, due: null },
                  })
                }
              >
                + {l("Milestone", "里程碑")}
              </button>
              <button
                className="addChild"
                onClick={() => setDraft(newTask(p.id))}
              >
                + {l("Task", "任务")}
              </button>
            </div>
            {data.milestones
              .filter(
                (m) => m.project_id === p.id && (archived || !m.archived_at),
              )
              .sort(manualOrder)
              .map(milestoneRow)}
            {visible
              .filter(
                (t) => t.project_id === p.id && !t.milestone_id && !t.parent_id,
              )
              .sort(manualOrder)
              .map((t) => taskRow(t, true))}
          </>
        )}
      </section>
    );
  }
  const list = (
    archived ? data.tasks.filter((t) => !activeIds.has(t.id)) : active
  )
    .filter((t) => {
      const date = t.due ?? (t.due_at ? hkInput(t.due_at).slice(0, 10) : "");
      return (
        (!query ||
          [t.title, t.description, t.notes]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())) &&
        (!project || (t.project_id ?? "none") === project) &&
        (!status || t.status === status) &&
        (!priority || t.priority === priority) &&
        (!due ||
          (due === "none"
            ? !date
            : due === "overdue"
              ? date && date < today && t.status !== "Completed"
              : due === "today"
                ? date === today
                : !!date))
      );
    })
    .sort(order === "manual" ? manualOrder : taskOrder);
  const standalone = visible
    .filter((t) => !t.project_id && !t.parent_id)
    .sort(manualOrder);
  return (
    <div className="researchManager">
      <div className="managementBar">
        <button
          className="primary"
          onClick={() =>
            setDraft(
              research
                ? {
                    kind: "projects",
                    row: { ...projectDefaults, ...base(), objective: "" },
                  }
                : newTask(),
            )
          }
        >
          <Plus size={16} />
          {research
            ? l("Create project", "新建项目")
            : l("Task details", "详细新建")}
        </button>
        <label className="archiveSwitch">
          <input
            type="checkbox"
            checked={archived}
            onChange={(e) => setArchived(e.target.checked)}
          />
          {research
            ? l("Include archived", "包含归档")
            : l("Archived tasks", "已归档任务")}
        </label>
      </div>
      {notice && <p role="status">{notice}</p>}
      {research ? (
        <>
          {data.projects
            .filter((p) => archived || !p.archived_at)
            .sort(manualOrder)
            .map(projectCard)}
          <section className="card">
            <header className="cardhead">
              <h2>
                <Layers3 />
                {l("Independent tasks", "独立任务")}
              </h2>
              <button className="addChild" onClick={() => setDraft(newTask())}>
                + {l("Task", "任务")}
              </button>
            </header>
            {standalone.map((t) => taskRow(t, true))}
            {!standalone.length && (
              <small>{l("No independent tasks", "暂无独立任务")}</small>
            )}
          </section>
        </>
      ) : (
        <section className="card">
          <header className="cardhead">
            <h2>
              <ListChecks />
              {l("Task list", "任务列表")}
            </h2>
            <small>{list.length}</small>
          </header>
          <form
            className="quickCreate"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const title = String(new FormData(form).get("title")).trim();
              if (title && (await save(newTask(null, null, null, title), [])))
                form.reset();
            }}
          >
            <input
              name="title"
              aria-label={l("Quick task title", "快速任务标题")}
              required
              maxLength={160}
              placeholder={l("Add a task by title…", "输入任务标题…")}
            />
            <button className="secondary" disabled={busy}>
              {l("Quick add", "快速添加")}
            </button>
          </form>
          <div className="taskFilters">
            <input
              aria-label={l("Search tasks", "搜索任务")}
              placeholder={l("Search tasks", "搜索任务")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label={l("Filter by project", "按项目筛选")}
              value={project}
              onChange={(e) => setProject(e.target.value)}
            >
              <option value="">{l("All projects", "全部项目")}</option>
              <option value="none">{l("No project", "无项目")}</option>
              {data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <select
              aria-label={l("Filter by status", "按状态筛选")}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">{l("All statuses", "全部状态")}</option>
              {statuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label={l("Filter by priority", "按优先级筛选")}
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              <option value="">{l("All priorities", "全部优先级")}</option>
              {priorities.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label={l("Filter by deadline", "按截止日期筛选")}
              value={due}
              onChange={(e) => setDue(e.target.value)}
            >
              {[
                ["", l("All deadlines", "全部期限")],
                ["dated", l("Has deadline", "有期限")],
                ["none", l("No deadline", "无期限")],
                ["today", l("Due today", "今日截止")],
                ["overdue", l("Past due date", "日期已逾期")],
              ].map(([v, s]) => (
                <option key={v} value={v}>
                  {s}
                </option>
              ))}
            </select>
            <select
              aria-label={l("Sort tasks", "任务排序")}
              value={order}
              onChange={(e) => setOrder(e.target.value)}
            >
              <option value="priority">
                {l("Priority → deadline", "优先级 → 截止时间")}
              </option>
              <option value="manual">{l("Display order", "显示顺序")}</option>
            </select>
          </div>
          {list.map((t) => taskRow(t, false))}
          {!list.length && (
            <p>{l("No matching tasks.", "没有符合条件的任务。")}</p>
          )}
        </section>
      )}
      {draft && (
        <ResearchEditor
          key={draft.row.id}
          initial={draft}
          data={data}
          busy={busy}
          save={save}
          close={() => setDraft(null)}
          l={l}
        />
      )}
    </div>
  );
}
