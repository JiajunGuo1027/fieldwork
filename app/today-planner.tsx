"use client";
import { useMemo, useState } from "react";
import { googleAgenda } from "../lib/google-agenda";
import { GoogleEventDetails, GoogleCoverage } from "./google-event-details";
import { ArrowDown, ArrowUp, Pin, PinOff, CalendarDays } from "lucide-react";
import { activeTasks } from "../lib/research";
import {
  civilDay,
  deadlineGroup,
  cutoff,
  focusPlan,
  midnight,
  prerequisites,
  scheduleSummary,
} from "../lib/planner";
import { localInput, type Occurrence } from "../lib/calendar";
import {
  DayControl,
  numberMinutes,
  TaskLine,
  type PlannerProps,
} from "./planner-shared";
import { workload } from "../lib/planner";
import WeeklyPlanner from "./weekly-planner";
import type { TaskRecord } from "../lib/workspace";
function Focus({ p, day }: { p: PlannerProps; day: string }) {
  const { data: w, l } = p,
    model = focusPlan(w, day);
  const [pick, setPick] = useState("");
  async function replace(ids: string[]) {
    const ok = await p.run(
      async () => {
        await p
          .client!.rpc("set_daily_focus", {
            expected_owner: p.owner,
            focus_day: day,
            previous_ids: model.ids,
            task_ids: ids,
          })
          .throwOnError();
      },
      (d) => ({
        ...d,
        focus: [
          ...d.focus.filter((f) => f.day !== day),
          ...ids.map((task_id, position) => ({ day, task_id, position })),
        ],
      }),
    );
    if (ok) setPick("");
  }
  const pin = (t: TaskRecord) => replace([...model.ids, t.id]);
  function move(i: number, delta: number) {
    const copy = [...model.ids];
    [copy[i], copy[i + delta]] = [copy[i + delta], copy[i]];
    void replace(copy);
  }
  const active = new Set(activeTasks(w).map((t) => t.id));
  function suggestions(title: string, ts: TaskRecord[]) {
    return (
      ts.length > 0 && (
        <div className="focusSuggestions">
          <h3>{title}</h3>
          {ts.map((t) => (
            <button
              className="suggestPin"
              disabled={p.busy}
              key={t.id}
              onClick={() => pin(t)}
              aria-label={l("Pin ", "固定 ") + t.title}
            >
              <Pin size={13} />
              {t.title}
              <small>{t.priority}</small>
            </button>
          ))}
        </div>
      )
    );
  }
  return (
    <section
      className="card focusCard"
      aria-label={l("Today’s focus", "每日核心任务")}
    >
      <header className="cardhead">
        <h2>
          <Pin />
          {l("Today’s focus", "每日核心任务")}
        </h2>
        <small>
          {model.ids.length} {l("pinned", "项已固定")}
        </small>
      </header>
      {model.ids.map((id, i) => {
        const t = w.tasks.find((t) => t.id === id);
        if (!t) return null;
        const tools = (
          <div className="focusOrder">
            <button
              aria-label={l("Move up ", "上移 ") + t.title}
              disabled={p.busy || i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUp size={15} />
            </button>
            <button
              aria-label={l("Move down ", "下移 ") + t.title}
              disabled={p.busy || i === model.ids.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown size={15} />
            </button>
            <button
              disabled={p.busy}
              aria-label={l("Unpin ", "取消固定 ") + t.title}
              onClick={() => replace(model.ids.filter((x) => x !== id))}
            >
              <PinOff size={15} />
            </button>
          </div>
        );
        return active.has(id) ? (
          <TaskLine key={id} t={t} p={p}>
            {tools}
          </TaskLine>
        ) : (
          <div key={id} className="goalRow">
            {t.title} · {l("Archived", "已归档")}
            {tools}
          </div>
        );
      })}
      {!model.ids.length && (
        <p>
          {l(
            "Choose the tasks you want to focus on for this date.",
            "选择这一天要集中处理的任务。",
          )}
        </p>
      )}
      <form
        className="goalForm"
        onSubmit={(e) => {
          e.preventDefault();
          if (pick) void replace([...model.ids, pick]);
        }}
      >
        <select
          disabled={p.busy}
          aria-label={l("Focus task", "核心任务")}
          required
          value={pick}
          onChange={(e) => setPick(e.target.value)}
        >
          <option value="">
            {l("Choose an existing task", "选择已有任务")}
          </option>
          {model.available.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <button className="secondary" disabled={p.busy || !pick}>
          {l("Pin task", "固定任务")}
        </button>
      </form>
      {suggestions(l("Suggested focus", "建议的核心任务"), model.suggested)}
      {model.suggested.length > 0 && (
        <small>
          {l(
            "Ready tasks first, then priority, deadline and in-progress status.",
            "优先推荐可执行任务，再按优先级、期限与进行中状态排序。",
          )}
        </small>
      )}
      {suggestions(l("Continue from yesterday", "可从昨日延续"), model.carry)}
    </section>
  );
}
export default function TodayPlanner({
  p,
  day,
  setDay,
  now,
  openCalendar,
}: {
  p: PlannerProps;
  day: string;
  setDay: (s: string) => void;
  now: number;
  openCalendar: (day: string, e?: Occurrence) => void;
}) {
  const { data: w, l } = p,
    today = civilDay(now),
    ref = day === today ? now : midnight(day);
  const agenda = useMemo(
    () => googleAgenda(p.google, p.data.blocks),
    [p.google, p.data.blocks],
  );
  const [externalKey, setExternalKey] = useState<string | null>(null);
  const selectedGoogle = agenda.find((e) => e.key === externalKey && e.visible);
  const s = scheduleSummary(w, day, 1, agenda),
    active = activeTasks(w),
    done = active.filter((t) => t.status === "Completed"),
    dailyDone = done.filter(
      (t) => t.completed_at && civilDay(Date.parse(t.completed_at)) === day,
    );
  const focus = focusPlan(w, day).ids.filter((id) =>
      active.some((t) => t.id === id),
    ),
    focusDone = done.filter((t) => focus.includes(t.id)).length;
  const open = active
    .filter((t) => t.status !== "Completed")
    .sort(
      (a, b) =>
        (cutoff(a) ?? Infinity) - (cutoff(b) ?? Infinity) ||
        a.priority.localeCompare(b.priority) ||
        a.id.localeCompare(b.id),
    );
  function section(title: string, list: TaskRecord[]) {
    return (
      <section className="card" aria-label={title}>
        <header className="cardhead">
          <h2>{title}</h2>
          <small>{list.length}</small>
        </header>
        {list.map((t) => (
          <TaskLine key={t.id} p={p} t={t} />
        ))}
        {!list.length && (
          <small>{l("No tasks in this group.", "此分组暂无任务。")}</small>
        )}
      </section>
    );
  }
  const entries = [
    ...s.events.map((e) => ({
      key: e.id + ":" + e.ordinal,
      title: e.title,
      allDay: e.all_day,
      start: e.starts_at,
      end: e.ends_at,
      subtitle: [
        w.categories.find((c) => c.id === e.category_id)?.name ?? e.category,
        e.location,
      ]
        .filter(Boolean)
        .join(" · "),
      open: () => openCalendar(day, e),
    })),
    ...s.googleVisible.map((e) => ({
      key: "google:" + e.key,
      title: e.event.title || l("Untitled event", "未命名日程"),
      allDay: e.event.allDay,
      start: e.starts_at,
      end: e.ends_at,
      subtitle: "Google · " + e.calendar.name + " · " + l("Read only", "只读"),
      open: () => setExternalKey(e.key),
    })),
  ].sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) ||
      Date.parse(a.start) - Date.parse(b.start) ||
      a.key.localeCompare(b.key),
  );
  return (
    <div className="plannerPage">
      <DayControl day={day} set={setDay} today={today} l={l} />
      {day !== today && (
        <small>
          {l(
            "Planning view uses current task records and the start of the selected day.",
            "此规划视图使用当前任务记录，并以所选日期的零点分组。",
          )}
        </small>
      )}
      <Focus key={"focus-" + day} p={p} day={day} />
      <section className="card" aria-label={l("Daily progress", "每日进展")}>
        <header className="cardhead">
          <h2>{l("Daily progress", "每日进展")}</h2>
        </header>
        <div className="dailyMetrics">
          {[
            [
              l("Workspace completed", "工作区已完成"),
              done.length + "/" + active.length,
            ],
            [l("Completed on this date", "所选日期完成"), dailyDone.length],
            [
              l("Focus completed", "核心任务完成"),
              focusDone + "/" + focus.length,
            ],
          ].map(([name, n]) => (
            <div className="metric" key={name}>
              <div>
                <small>{name}</small>
                <b>{n}</b>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="card" aria-label={l("Today’s schedule", "当日安排")}>
        <header className="cardhead">
          <h2>
            <CalendarDays />
            {l("Today’s schedule", "当日安排")}
          </h2>
          <button className="planLink" onClick={() => openCalendar(day)}>
            {l("Open calendar", "打开日历")}
          </button>
        </header>
        <div className="weekMetrics">
          <span>
            {l("Event duration sum", "计划事件时长合计")}{" "}
            <b>{numberMinutes(s.total)} min</b>
          </span>
          <span>
            {l("Time occupied · overlaps merged", "占用时长 · 重叠已合并")}{" "}
            <b>{numberMinutes(s.occupied)} min</b>
          </span>
          <span>
            {l("Research planned", "科研计划")}{" "}
            <b>{numberMinutes(s.research)} min</b>
          </span>
          {s.googleBusy > 0 && (
            <span>
              {l("Google busy time", "Google 忙碌时长")}{" "}
              <b>{numberMinutes(s.googleBusy)} min</b>
            </span>
          )}
        </div>
        <small>
          {[...s.categories]
            .map(([name, n]) => name + " " + numberMinutes(n) + " min")
            .join(" · ")}
        </small>
        <GoogleCoverage google={p.google} lo={s.lo} hi={s.hi} l={l} />
        {entries.map((e) => (
          <button key={e.key} className="dailyEvent" onClick={e.open}>
            <b>
              {e.allDay
                ? l("All day", "全天")
                : (Date.parse(e.start) < s.lo
                    ? "00:00"
                    : localInput(e.start).slice(11)) +
                  "–" +
                  (Date.parse(e.end) >= s.hi
                    ? "24:00"
                    : localInput(e.end).slice(11))}
            </b>
            <span>
              {e.title}
              <small>{e.subtitle}</small>
            </span>
            <span>›</span>
          </button>
        ))}
        {!entries.length && (
          <p>{l("No events scheduled.", "当天暂无日程。")}</p>
        )}
        <small>
          {l(
            "Schedule totals are planned minutes. Actual effort is recorded per task.",
            "以上为计划分钟数，实际耗时按任务单独记录。",
          )}
        </small>
      </section>
      <div className="plannerGroups">
        {section(
          l("Due today", "当日截止"),
          open.filter((t) => deadlineGroup(t, ref) === "today"),
        )}
        {section(
          l("Upcoming deadlines", "未来七天截止"),
          open.filter((t) => deadlineGroup(t, ref) === "seven"),
        )}
        {section(
          l("Overdue tasks", "已逾期任务"),
          open.filter((t) => deadlineGroup(t, ref) === "overdue"),
        )}
        {section(
          l("Waiting / blocked tasks", "等待或受阻任务"),
          open.filter(
            (t) =>
              t.status === "Waiting / Blocked" ||
              prerequisites(w, t.id).some((d) => d.status !== "Completed"),
          ),
        )}
      </div>
      {day === today && (
        <section className="card">
          <header className="cardhead">
            <h2>{l("Workload capacity", "工作负载与容量")}</h2>
          </header>
          <p>
            {l(
              "Open leaf tasks due by each cutoff share one pool of free working time. Overlapping bookings for different tasks earn no reserved credit.",
              "截至各期限的未完成叶子任务共用同一份空闲工作时间。不同任务重叠的安排不计入专属时间。",
            )}
          </p>
          {([1, 7] as const).map((days) => {
            const r = workload(w, now, days, agenda);
            return (
              <div className="capacityRow" key={days}>
                <strong>
                  {days === 1
                    ? l("Today", "今日")
                    : l("Next seven days", "未来七天")}
                </strong>
                <p>
                  {r.count} {l("due tasks", "项到期任务")} ·{" "}
                  {l("Known remaining", "已知剩余")} {r.remaining} min ·{" "}
                  {l("Reserved", "专属已排")} {r.reserved} min ·{" "}
                  {l("Free", "空闲")} {r.free} min
                </p>
                {r.shortfall ? (
                  <b>
                    {l("At least ", "至少缺少 ")}
                    {r.shortfall} min ·{" "}
                    {l("First capacity warning", "首次容量预警")}{" "}
                    {new Date(r.first!).toLocaleString(
                      w.preferences.locale === "zh" ? "zh-CN" : "en-GB",
                      { timeZone: "Asia/Hong_Kong" },
                    )}
                  </b>
                ) : (
                  <small>
                    {l(
                      "No measured shortfall. Completion still depends on estimates and dependencies.",
                      "已知工作量未显示缺口，能否按时完成仍取决于估时和依赖。",
                    )}
                  </small>
                )}
                <small>
                  {l("Missing remaining estimate", "缺少剩余估时")} {r.unknown}{" "}
                  ·{" "}
                  {l(
                    "Blocked or waiting on dependencies",
                    "受阻或等待前置任务",
                  )}{" "}
                  {r.blocked}
                </small>
              </div>
            );
          })}
        </section>
      )}
      <WeeklyPlanner key={"week-" + day} day={day} p={p} agenda={agenda} />
      {selectedGoogle && (
        <GoogleEventDetails
          item={selectedGoogle}
          close={() => setExternalKey(null)}
          l={l}
        />
      )}
    </div>
  );
}
