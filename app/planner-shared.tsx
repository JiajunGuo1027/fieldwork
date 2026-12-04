"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import type { Client } from "../lib/supabase";
import type { TaskRecord, Workspace } from "../lib/workspace";
import { offsetDay } from "../lib/planning";
import type { L } from "./calendar-editor";
import type { GoogleStatus } from "../lib/google-calendar";
export type PlannerProps = {
  data: Workspace;
  google?: GoogleStatus | null;
  client: Client | null;
  owner: string;
  busy: boolean;
  l: L;
  run: (
    remote: () => Promise<void>,
    local: (w: Workspace) => Workspace,
  ) => Promise<boolean>;
};
export const numberMinutes = (n: number | null) =>
  n === null ? "—" : String(Math.round(n * 10) / 10);
export function DayControl({
  day,
  set,
  today,
  l,
}: {
  day: string;
  set: (d: string) => void;
  today: string;
  l: L;
}) {
  return (
    <div className="plannerDay">
      <button
        className="secondary"
        aria-label={l("Previous day", "上一天")}
        onClick={() => set(offsetDay(day, -1))}
      >
        ‹
      </button>
      <input
        aria-label={l("Planning date", "规划日期")}
        type="date"
        value={day}
        onChange={(e) => e.target.value && set(e.target.value)}
      />
      <button
        className="secondary"
        aria-label={l("Next day", "下一天")}
        onClick={() => set(offsetDay(day, 1))}
      >
        ›
      </button>
      <button className="secondary" onClick={() => set(today)}>
        {l("Today", "今天")}
      </button>
      <small>Asia/Hong_Kong</small>
    </div>
  );
}
export function taskWrite(
  p: PlannerProps,
  t: TaskRecord,
  patch: Partial<Pick<TaskRecord, "status" | "remaining_minutes">>,
) {
  const stamp = new Date().toISOString();
  return p.run(
    async () => {
      await p
        .client!.from("tasks")
        .update(patch)
        .eq("owner_id", p.owner)
        .eq("id", t.id)
        .eq("updated_at", t.updated_at)
        .select("id")
        .single()
        .throwOnError();
    },
    (w) => ({
      ...w,
      tasks: w.tasks.map((row) =>
        row.id === t.id
          ? {
              ...row,
              ...patch,
              updated_at: stamp,
              ...(patch.status
                ? { completed_at: patch.status === "Completed" ? stamp : null }
                : {}),
            }
          : row,
      ),
    }),
  );
}
export function TaskLine({
  p,
  t,
  children,
}: {
  p: PlannerProps;
  t: TaskRecord;
  children?: React.ReactNode;
}) {
  const done = t.status === "Completed";
  return (
    <div className="taskrow planLine">
      <button
        className={"check " + (done ? "checked" : "")}
        aria-pressed={done}
        aria-label={p.l("Toggle completion for ", "切换完成状态 ") + t.title}
        disabled={p.busy}
        onClick={() =>
          taskWrite(p, t, { status: done ? "Not Started" : "Completed" })
        }
      >
        {done && <Check size={14} />}
      </button>
      <div className="grow">
        <strong className={done ? "strike" : ""}>{t.title}</strong>
        <small>
          {[
            p.data.projects.find((x) => x.id === t.project_id)?.title,
            p.l(
              t.status,
              (
                {
                  Completed: "已完成",
                  "Waiting / Blocked": "等待 / 受阻",
                  "Not Started": "未开始",
                  "In Progress": "进行中",
                } as Record<string, string>
              )[t.status] ?? t.status,
            ),
            t.due_at
              ? new Intl.DateTimeFormat(p.data.preferences.locale, {
                  timeZone: "Asia/Hong_Kong",
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                  hourCycle: "h23",
                }).format(new Date(t.due_at))
              : t.due,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </div>
      <span className={"priority " + t.priority}>{t.priority}</span>
      {children}
    </div>
  );
}
export function RemainingEditor({ p, t }: { p: PlannerProps; t: TaskRecord }) {
  const [editing, setEditing] = useState(false),
    [value, set] = useState("");
  return editing ? (
    <form
      className="remainingForm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await taskWrite(p, t, {
            remaining_minutes: value === "" ? null : Number(value),
          })
        )
          setEditing(false);
      }}
    >
      <label>
        {p.l("Manual remaining minutes", "手动剩余分钟")}
        <input
          autoFocus
          type="number"
          min={0}
          max={2147483647}
          value={value}
          placeholder={p.l("Use estimate", "使用估时")}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <button className="secondary" disabled={p.busy}>
        {p.l("Save", "保存")}
      </button>
      <button type="button" onClick={() => setEditing(false)}>
        {p.l("Cancel", "取消")}
      </button>
    </form>
  ) : (
    <button
      className="planLink"
      onClick={() => {
        set(t.remaining_minutes?.toString() ?? "");
        setEditing(true);
      }}
    >
      {p.l("Adjust remaining work", "修正剩余工作量")}
    </button>
  );
}
