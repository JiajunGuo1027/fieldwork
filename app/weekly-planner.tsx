"use client";
import { useState } from "react";
import { weekPlan, monday } from "../lib/planner";
import { offsetDay } from "../lib/planning";
import { activeTasks } from "../lib/research";
import type { TaskRecord, WeeklyGoal } from "../lib/workspace";
import { numberMinutes, type PlannerProps } from "./planner-shared";
import type { GoogleAgendaItem } from "../lib/google-agenda";
import { GoogleCoverage } from "./google-event-details";
function Goals({ p, week }: { p: PlannerProps; week: string }) {
  const { data: w, l } = p;
  const [editing, setEditing] = useState<WeeklyGoal | null>(null),
    [title, setTitle] = useState(""),
    [link, setLink] = useState("");
  const activeIds = new Set(activeTasks(w).map((t) => t.id));
  const goals = w.goals.filter((g) => g.week_start === week);
  const targets = [
    ...w.projects.map((p) => ({
      key: "project_id:" + p.id,
      name: l("Project", "项目") + " · " + p.title,
      hidden: !!p.archived_at,
    })),
    ...w.milestones.map((m) => ({
      key: "milestone_id:" + m.id,
      name: l("Milestone", "里程碑") + " · " + m.title,
      hidden:
        !!m.archived_at ||
        w.projects.some((p) => p.id === m.project_id && p.archived_at),
    })),
    ...w.tasks.map((t) => ({
      key: "task_id:" + t.id,
      name: l("Task", "任务") + " · " + t.title,
      hidden: !activeIds.has(t.id),
    })),
  ];
  const linkOf = (g: WeeklyGoal) =>
    g.project_id
      ? "project_id:" + g.project_id
      : g.milestone_id
        ? "milestone_id:" + g.milestone_id
        : g.task_id
          ? "task_id:" + g.task_id
          : "";
  function clear() {
    setEditing(null);
    setTitle("");
    setLink("");
  }
  async function save() {
    if (!title.trim()) return;
    const id = editing?.id ?? crypto.randomUUID(),
      [k, target] = link.split(":");
    const row = {
      id,
      title: title.trim(),
      week_start: week,
      project_id: k === "project_id" ? target : null,
      milestone_id: k === "milestone_id" ? target : null,
      task_id: k === "task_id" ? target : null,
    };
    const ok = await p.run(
      async () => {
        const table = p.client!.from("weekly_goals");
        await (
          editing
            ? table
                .update(row)
                .eq("owner_id", p.owner)
                .eq("id", id)
                .eq("revision", editing.revision)
            : table.insert({ ...row, owner_id: p.owner })
        )
          .select("id")
          .single()
          .throwOnError();
      },
      (d) => ({
        ...d,
        goals: [
          ...d.goals.filter((g) => g.id !== id),
          { ...row, revision: crypto.randomUUID() },
        ],
      }),
    );
    if (ok) clear();
  }
  async function remove(g: WeeklyGoal) {
    if (!confirm(l("Delete this weekly goal?", "删除此周目标？"))) return;
    const ok = await p.run(
      async () => {
        await p
          .client!.from("weekly_goals")
          .delete()
          .eq("owner_id", p.owner)
          .eq("id", g.id)
          .eq("revision", g.revision)
          .select("id")
          .single()
          .throwOnError();
      },
      (w) => ({ ...w, goals: w.goals.filter((x) => x.id !== g.id) }),
    );
    if (ok && editing?.id === g.id) clear();
  }
  return (
    <div>
      <h3>{l("Research goals", "科研目标")}</h3>
      {goals.map((g) => (
        <div className="goalRow" key={g.id}>
          <div className="grow">
            <strong>{g.title}</strong>
            <small>{targets.find((t) => t.key === linkOf(g))?.name}</small>
          </div>
          <button
            className="planLink"
            onClick={() => {
              setEditing(g);
              setTitle(g.title);
              setLink(linkOf(g));
            }}
          >
            {l("Edit goal", "编辑目标")}
          </button>
          <button
            className="planLink"
            disabled={p.busy}
            onClick={() => remove(g)}
          >
            {l("Delete goal", "删除目标")}
          </button>
        </div>
      ))}
      <form
        className="goalForm"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          aria-label={l("Weekly goal", "周目标")}
          placeholder={l("Weekly research goal", "本周科研目标")}
          required
          maxLength={240}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <select
          aria-label={l("Goal link", "目标关联")}
          value={link}
          onChange={(e) => setLink(e.target.value)}
        >
          <option value="">{l("Independent goal", "独立文字目标")}</option>
          {targets
            .filter((t) => !t.hidden || t.key === link)
            .map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
        </select>
        <button className="secondary" disabled={p.busy}>
          {editing ? l("Save goal", "保存目标") : l("Add goal", "添加目标")}
        </button>
        {editing && (
          <button type="button" onClick={clear}>
            {l("Cancel", "取消")}
          </button>
        )}
      </form>
    </div>
  );
}
export default function WeeklyPlanner({
  p,
  day,
  agenda,
}: {
  p: PlannerProps;
  day: string;
  agenda: GoogleAgendaItem[];
}) {
  const [offset, set] = useState(0);
  const week = offsetDay(monday(day), offset * 7),
    v = weekPlan(p.data, week, agenda),
    { l } = p;
  function list(title: string, ts: TaskRecord[]) {
    return (
      <div className="weekList">
        <h3>
          {title} <small>{ts.length}</small>
        </h3>
        {ts.length ? (
          <ul>
            {ts.map((t) => (
              <li key={t.id}>{t.title}</li>
            ))}
          </ul>
        ) : (
          <small>—</small>
        )}
      </div>
    );
  }
  return (
    <section
      className="card weeklyCard"
      aria-label={l("This week", "本周规划")}
    >
      <header className="cardhead">
        <h2>{l("This week", "本周规划")}</h2>
        <div className="weekNav">
          <button
            aria-label={l("Previous week", "上一周")}
            onClick={() => set(offset - 1)}
          >
            ‹
          </button>
          <span>
            {week} — {offsetDay(week, 6)}
          </span>
          <button
            aria-label={l("Next week", "下一周")}
            onClick={() => set(offset + 1)}
          >
            ›
          </button>
          <button onClick={() => set(0)}>
            {l("Selected week", "所选日期所在周")}
          </button>
        </div>
      </header>
      <div className="weekMetrics">
        <span>
          {l("Planned event time", "计划事件时长")}{" "}
          <b>{numberMinutes(v.schedule.total)} min</b>
        </span>
        <span>
          {l("Time occupied", "计划占用（去重）")}{" "}
          <b>{numberMinutes(v.schedule.occupied)} min</b>
        </span>
        <span>
          {l("Tasks completed this week", "本周完成任务")}{" "}
          <b>{v.completed.length}</b>
        </span>
        {v.schedule.googleBusy > 0 && (
          <span>
            {l("Google busy time", "Google 忙碌时长")}{" "}
            <b>{numberMinutes(v.schedule.googleBusy)} min</b>
          </span>
        )}
      </div>
      <GoogleCoverage
        google={p.google}
        lo={v.schedule.lo}
        hi={v.schedule.hi}
        l={l}
      />
      <Goals key={week} p={p} week={week} />
      <h3>{l("Planned time by project", "各项目计划时长")}</h3>
      {[...v.schedule.projects].map(([id, n]) => (
        <div className="projectMinutes" key={id ?? "independent"}>
          <span>
            {p.data.projects.find((x) => x.id === id)?.title ??
              l("Unassigned events", "无项目日程")}
          </span>
          <progress value={n} max={v.schedule.total || 1} />
          <small>{numberMinutes(n)} min</small>
        </div>
      ))}
      {!v.schedule.projects.size && <small>—</small>}
      <div className="weekColumns">
        {list(l("Deadlines this week", "本周截止"), v.due)}
        {list(l("Unscheduled priorities", "本周未排程重点任务"), v.unscheduled)}
        {list(l("Blocked this week", "本周受阻任务"), v.blocked)}
      </div>
    </section>
  );
}
