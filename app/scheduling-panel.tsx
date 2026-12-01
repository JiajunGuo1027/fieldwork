"use client";
import { useEffect, useRef, useState } from "react";
import { Draggable } from "@fullcalendar/interaction";
import { GripVertical, Plus } from "lucide-react";
import { activeTasks, priorities, statuses, taskOrder } from "../lib/research";
import { deadline, localInput, scheduledMinutes } from "../lib/calendar";
import type { Workspace, TaskRecord } from "../lib/workspace";
import type { L } from "./calendar-editor";
export default function SchedulingPanel({
  w,
  l,
  schedule,
  now,
}: {
  now: number;
  w: Workspace;
  l: L;
  schedule: (t: TaskRecord) => void;
}) {
  const [search, setSearch] = useState(""),
    [project, setProject] = useState(""),
    [priority, setPriority] = useState(""),
    [status, setStatus] = useState(""),
    [due, setDue] = useState(""),
    [include, setInclude] = useState(false);
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!container.current) return;
    const drag = new Draggable(container.current, {
      itemSelector: ".planTaskGrip",
      eventData: { create: false },
      longPressDelay: 400,
    });
    return () => drag.destroy();
  }, []);
  const rows = activeTasks(w)
    .filter((t) => t.status !== "Completed")
    .sort(taskOrder)
    .map((t) => ({ t, scheduled: scheduledMinutes(w, t.id) }))
    .filter(({ t, scheduled }) => {
      const limit = deadline(t);
      return (
        (include ||
          !scheduled ||
          (t.estimated_minutes !== null && scheduled < t.estimated_minutes)) &&
        t.title.toLowerCase().includes(search.trim().toLowerCase()) &&
        (!project || (t.project_id ?? "none") === project) &&
        (!priority || t.priority === priority) &&
        (!status || t.status === status) &&
        (!due ||
          (due === "none"
            ? limit === Infinity
            : due === "overdue"
              ? limit < now
              : limit !== Infinity))
      );
    });
  const options = (
    label: string,
    value: string,
    set: (v: string) => void,
    items: string[][],
  ) => (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{label}</option>
      {items.map(([v, n]) => (
        <option key={v} value={v}>
          {n}
        </option>
      ))}
    </select>
  );
  return (
    <section
      className="schedulingPanel"
      ref={container}
      aria-label={l("Unscheduled tasks", "待排程任务")}
    >
      <h2>{l("Unscheduled tasks", "待排程任务")}</h2>
      <input
        aria-label={l("Search planning tasks", "搜索待排程任务")}
        placeholder={l("Search tasks…", "搜索任务…")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="planFilters">
        {options(l("Project", "项目"), project, setProject, [
          ["none", l("No project", "独立任务")],
          ...w.projects.map((p) => [p.id, p.title]),
        ])}
        {options(
          l("Priority", "优先级"),
          priority,
          setPriority,
          priorities.map((p) => [p, p]),
        )}
        {options(
          l("Status", "状态"),
          status,
          setStatus,
          statuses
            .filter((s) => s !== "Completed")
            .map((s, i) => [s, l(s, ["未开始", "进行中", "等待 / 受阻"][i])]),
        )}
        {options(l("Deadline", "截止日期"), due, setDue, [
          ["dated", l("Has deadline", "有期限")],
          ["overdue", l("Overdue", "已逾期")],
          ["none", l("No deadline", "无期限")],
        ])}
      </div>
      <label className="calCheck">
        <input
          type="checkbox"
          checked={include}
          onChange={(e) => setInclude(e.target.checked)}
        />
        {l("Include fully scheduled", "包含已排足时间的任务")}
      </label>
      {rows.map(({ t, scheduled }) => (
        <article className="planTask" key={t.id}>
          <div className="planTaskHead">
            <span
              className="planTaskGrip"
              data-task={t.id}
              title={l("Drag to calendar", "拖到日历")}
            >
              <GripVertical size={17} />
            </span>
            <strong>{t.title}</strong>
            <span className={"priority " + t.priority}>{t.priority}</span>
          </div>
          <small>
            {w.projects.find((p) => p.id === t.project_id)?.title ??
              l("Independent task", "独立任务")}
            {(t.due || t.due_at) &&
              " · " + (t.due ?? localInput(t.due_at!).replace("T", " "))}
          </small>
          <dl>
            {[
              [l("Estimate", "预计"), t.estimated_minutes],
              [l("Planned", "已排"), scheduled],
              [
                l("Remaining", "待排"),
                t.estimated_minutes === null
                  ? null
                  : Math.max(0, t.estimated_minutes - scheduled),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>
                  {v ?? "—"}
                  {v !== null && <small> min</small>}
                </dd>
              </div>
            ))}
          </dl>
          {t.estimated_minutes !== null && scheduled > t.estimated_minutes && (
            <small>{l("Over estimate", "已超过预计耗时")}</small>
          )}
          <button className="secondary" onClick={() => schedule(t)}>
            <Plus size={14} />
            {l("Schedule", "排程")}
          </button>
        </article>
      ))}
      {!rows.length && <p>{l("No matching tasks.", "没有符合条件的任务。")}</p>}
    </section>
  );
}
