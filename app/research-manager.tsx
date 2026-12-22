"use client";
import { siblings, subtree } from "../lib/tree";
import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Flag,
  Folder,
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
  initial?: Draft | null;
  mode: "Tasks" | "Research";
  onNavigate: (mode: "Tasks" | "Research") => void;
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
  onNavigate,
  initial,
  data,
  client,
  owner,
  busy,
  l,
  run,
}: Props) {
  const [move, setMove] = useState<{
    root: TaskRecord;
    stamps: Record<string, string>;
  } | null>(null);
  const research = mode === "Research";
  const [draft, setDraft] = useState<Draft | null>(() =>
      initial
        ? ({
            kind: initial.kind,
            row:
              data[initial.kind].find((r) => r.id === initial.row.id) ??
              initial.row,
          } as Draft)
        : null,
    ),
    [collapsed, setCollapsed] = useState<string[]>([]);
  const [archived, setArchived] = useState(false),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState(""),
    [priority, setPriority] = useState(""),
    [due, setDue] = useState(""),
    [order, setOrder] = useState("priority"),
    [notice, setNotice] = useState("");
  const active = activeTasks(data),
    activeIds = new Set(active.map((t) => t.id));
  const filtered = !!(query || status || priority || due);
  const showTree = research || (!archived && !filtered);
  const canReorder = research || (showTree && order === "manual");
  function followTask(projectId: string | null) {
    const destination = projectId ? "Research" : "Tasks";
    if (destination !== mode) onNavigate(destination);
  }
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
  async function changeHeader(original: Draft, changes: object | null) {
    await client!
      .rpc("change_research_header", {
        expected_owner: owner,
        entity: original.kind,
        original: original.row,
        changes,
      })
      .throwOnError();
  }
  async function save(d: Draft, ids: string[], original?: Draft) {
    const exists = !!original;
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
    const saved = await run(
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
          if (original) await changeHeader(original, row);
          else
            await client!
              .from(d.kind)
              .insert({ ...row, owner_id: owner })
              .throwOnError();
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
    if (saved && task) followTask(task.project_id);
    return saved;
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
        if (d.kind !== "tasks") {
          await changeHeader(d, op === "delete" ? null : patch);
          return;
        }
        const table = client!.from(kind);
        let req = (op === "delete" ? table.delete() : table.update(patch))
          .eq("owner_id", owner)
          .eq("id", row.id);
        req = req.eq("updated_at", d.row.updated_at);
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
  async function reorder(d: Draft, from: string, to: string) {
    const rows = siblings(data, d.kind, d.row.id),
      previous = rows.map((x) => x.id),
      next = [...previous];
    if (from === to || !next.includes(from) || !next.includes(to)) return;
    next.splice(next.indexOf(from), 1);
    next.splice(previous.indexOf(to), 0, from);
    await run(
      async () => {
        await client!
          .rpc("reorder_research", {
            expected_owner: owner,
            entity: d.kind,
            anchor: d.row.id,
            previous_ids: previous,
            ordered_ids: next,
          })
          .throwOnError();
      },
      (w) => ({
        ...w,
        [d.kind]: w[d.kind].map((x) =>
          next.includes(x.id)
            ? { ...x, sort_order: next.indexOf(x.id) + 1 }
            : x,
        ),
      }),
    );
  }
  function dragTarget(d: Draft) {
    return {
      onDragOver: (event: React.DragEvent) => {
        if (event.dataTransfer.types.includes("application/fieldwork-order"))
          event.preventDefault();
      },
      onDrop: (event: React.DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        void reorder(
          d,
          event.dataTransfer.getData("application/fieldwork-order"),
          d.row.id,
        );
      },
    };
  }
  function controls(d: Draft) {
    const rows = canReorder
        ? siblings(data, d.kind, d.row.id).filter(
            (x) => archived || !x.archived_at,
          )
        : [],
      i = rows.findIndex((x) => x.id === d.row.id);
    return (
      <div className="recordActions">
        {canReorder && (
          <>
            <span
              draggable={!busy}
              className="grip"
              title={l("Drag to reorder siblings", "拖动调整同级顺序")}
              aria-label={l("Drag ", "拖动 ") + d.row.title}
              onDragStart={(e) => {
                e.dataTransfer.setData("application/fieldwork-order", d.row.id);
                e.dataTransfer.effectAllowed = "move";
              }}
            >
              ⠿
            </span>
            <button
              aria-label={l("Move up ", "上移 ") + d.row.title}
              disabled={busy || i <= 0}
              onClick={() => reorder(d, d.row.id, rows[i - 1].id)}
            >
              ↑
            </button>
            <button
              aria-label={l("Move down ", "下移 ") + d.row.title}
              disabled={busy || i < 0 || i >= rows.length - 1}
              onClick={() => reorder(d, d.row.id, rows[i + 1].id)}
            >
              ↓
            </button>
          </>
        )}
        {d.kind === "tasks" && (
          <button
            disabled={busy}
            onClick={() => {
              setNotice("");
              setMove({
                root: d.row,
                stamps: Object.fromEntries(
                  subtree(data.tasks, d.row.id).map((t) => [
                    t.id,
                    t.updated_at,
                  ]),
                ),
              });
            }}
          >
            {l("Move tree", "移动子树")}
          </button>
        )}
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
  const visible = (archived ? data.tasks : active).filter((task) => {
    if (research) return !!task.project_id;
    return !task.project_id && (!archived || !activeIds.has(task.id));
  });
  const sortTasks = research || order === "manual" ? manualOrder : taskOrder;
  const childrenByParent = new Map<string, TaskRecord[]>();
  if (showTree) {
    for (const task of visible) {
      if (!task.parent_id) continue;
      const siblings = childrenByParent.get(task.parent_id) ?? [];
      siblings.push(task);
      childrenByParent.set(task.parent_id, siblings);
    }
    for (const children of childrenByParent.values()) children.sort(sortTasks);
  }
  function taskRow(t: TaskRecord): React.ReactNode {
    const d: Draft = { kind: "tasks", row: t };
    const children = childrenByParent.get(t.id) ?? [];
    const prereqs = data.dependencies
      .filter((e) => e.task_id === t.id)
      .map((e) => data.tasks.find((x) => x.id === e.requires_id)!);
    return (
      <div key={t.id} className="taskBranch">
        <div
          className="taskrow managerRow"
          {...(canReorder ? dragTarget(d) : {})}
        >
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
            parentTitle={
              !showTree && t.parent_id
                ? data.tasks.find((p) => p.id === t.parent_id)?.title
                : undefined
            }
            prereqs={prereqs}
            archived={!activeIds.has(t.id)}
            onOpen={() => setDraft(d)}
            l={l}
          />
          {(research || !archived) && (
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
          <div className="branchChildren">{children.map(taskRow)}</div>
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
        <div
          className="branchHead"
          {...dragTarget({ kind: "milestones", row: m })}
        >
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
          <div className="branchChildren">{tasks.map(taskRow)}</div>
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
        <div
          className="branchHead"
          {...dragTarget({ kind: "projects", row: p })}
        >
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
              .map(taskRow)}
          </>
        )}
      </section>
    );
  }
  const projects = data.projects
    .filter((p) => archived || !p.archived_at)
    .sort(manualOrder);
  // A matching subtask stays reachable when its parent is filtered out.
  const list = research
    ? []
    : visible
        .filter((t) => {
          if (showTree) return !t.parent_id;
          const date =
            t.due ?? (t.due_at ? hkInput(t.due_at).slice(0, 10) : "");
          return (
            (!query ||
              [t.title, t.description, t.notes]
                .join(" ")
                .toLowerCase()
                .includes(query.toLowerCase())) &&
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
        .sort(sortTasks);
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
          {projects.map(projectCard)}
          {!projects.length && (
            <p className="card">
              {l("No research projects yet.", "暂无研究项目。")}
            </p>
          )}
        </>
      ) : (
        <section className="card">
          <header className="cardhead">
            <h2>
              <ListChecks />
              {l("Independent tasks", "独立任务")}
            </h2>
            <small>{showTree ? visible.length : list.length}</small>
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
          {list.map(taskRow)}
          {!list.length && (
            <p>
              {filtered || archived
                ? l("No matching tasks.", "没有符合条件的任务。")
                : l(
                    "No independent tasks yet. Project tasks are in Research.",
                    "暂无独立任务。项目任务可在「研究项目」中查看。",
                  )}
            </p>
          )}
        </section>
      )}
      {move && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => setMove(null)}
        >
          <h2>{l("Move task tree", "移动任务子树")}</h2>
          <p>
            {move.root.title} · {Object.keys(move.stamps).length}{" "}
            {l("tasks, including descendants", "项任务（含后代）")}
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const dest = String(
                new FormData(e.currentTarget).get("destination"),
              );
              const m = data.milestones.find((x) => "m:" + x.id === dest);
              const project =
                  m?.project_id ??
                  (dest.startsWith("p:") ? dest.slice(2) : null),
                milestone = m?.id ?? null;
              if (
                await run(
                  async () => {
                    await client!
                      .rpc("move_task_tree", {
                        expected_owner: owner,
                        root_id: move.root.id,
                        destination_project: project,
                        destination_milestone: milestone,
                        expected_tree: move.stamps,
                      })
                      .throwOnError();
                  },
                  (w) => ({
                    ...w,
                    tasks: w.tasks.map((t) =>
                      t.id in move.stamps
                        ? {
                            ...t,
                            project_id: project,
                            milestone_id: milestone,
                            parent_id:
                              t.id === move.root.id ? null : t.parent_id,
                            updated_at: new Date().toISOString(),
                          }
                        : t,
                    ),
                  }),
                )
              ) {
                setMove(null);
                followTask(project);
              } else
                setNotice(
                  l(
                    "Move failed. Close and reopen the tree to check changes.",
                    "移动失败，请关闭并重新选择子树以核对最新记录。",
                  ),
                );
            }}
          >
            {notice && <p role="alert">{notice}</p>}
            <label>
              {l("Destination", "目标位置")}
              <select
                name="destination"
                defaultValue={
                  move.root.milestone_id
                    ? "m:" + move.root.milestone_id
                    : move.root.project_id
                      ? "p:" + move.root.project_id
                      : ""
                }
              >
                <option value="">{l("Independent tasks", "独立任务")}</option>
                {data.projects
                  .filter((p) => !p.archived_at)
                  .map((p) => (
                    <optgroup key={p.id} label={p.title}>
                      <option value={"p:" + p.id}>{p.title}</option>
                      {data.milestones
                        .filter((m) => m.project_id === p.id && !m.archived_at)
                        .map((m) => (
                          <option key={m.id} value={"m:" + m.id}>
                            {p.title} / {m.title}
                          </option>
                        ))}
                    </optgroup>
                  ))}
              </select>
            </label>
            <button className="primary" disabled={busy}>
              {l("Move subtree", "确认移动")}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setMove(null)}
            >
              {l("Cancel", "取消")}
            </button>
          </form>
        </dialog>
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
