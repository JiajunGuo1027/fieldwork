"use client";
import { useMemo, useState } from "react";
import { googleAgenda } from "../lib/google-agenda";
import { GoogleCoverage } from "./google-event-details";
import { activeTasks, priorities, statuses } from "../lib/research";
import {
  cutoff,
  groups,
  riskFor,
  type Reason,
  type Group,
} from "../lib/planner";
import { localInput } from "../lib/calendar";
import {
  numberMinutes,
  RemainingEditor,
  TaskLine,
  type PlannerProps,
} from "./planner-shared";
const names: Record<Group, [string, string]> = {
  overdue: ["Overdue", "已逾期"],
  today: ["Due today", "今日截止"],
  seven: ["Next 7 days", "未来 7 天"],
  thirty: ["Next 30 days", "第 8–30 天"],
  later: ["Later", "更晚"],
  completed: ["Completed", "已完成"],
};
const reasons: Record<Reason, [string, string]> = {
  overdue: ["Deadline has passed", "已超过截止时间"],
  near: ["Due within seven days", "七天内截止"],
  shortPlan: ["Insufficient future time blocks", "截止前安排不足"],
  prerequisite: ["Unfinished prerequisite", "前置任务尚未完成"],
  blocked: ["Waiting / blocked", "等待或受阻"],
  latePlan: ["Work scheduled after deadline", "执行时间晚于截止"],
  capacity: ["Insufficient available time", "截止前可用时间不足"],
  unknown: ["No total estimate", "缺少总估时"],
  reestimate: ["Review remaining effort", "已达到原估时，请修正剩余工作量"],
};
export default function DeadlinePlanner(p: PlannerProps & { now: number }) {
  const { data: w, l, now } = p;
  const agenda = useMemo(
    () => googleAgenda(p.google, p.data.blocks),
    [p.google, p.data.blocks],
  );
  const [search, setSearch] = useState(""),
    [project, setProject] = useState(""),
    [status, setStatus] = useState(""),
    [priority, setPriority] = useState(""),
    [desc, setDesc] = useState(false);
  const list = activeTasks(w)
    .filter(
      (t) =>
        cutoff(t) !== null &&
        (!search ||
          t.title.toLowerCase().includes(search.trim().toLowerCase())) &&
        (!project || (t.project_id ?? "none") === project) &&
        (!status || t.status === status) &&
        (!priority || t.priority === priority),
    )
    .sort(
      (a, b) =>
        (desc ? -1 : 1) * (cutoff(a)! - cutoff(b)!) || a.id.localeCompare(b.id),
    )
    .map((t) => ({ t, r: riskFor(w, t, now, agenda) }));
  const count = (g: Group) => list.filter((x) => x.r.group === g).length;
  return (
    <div className="plannerPage">
      <div className="taskFilters">
        <input
          aria-label={l("Search deadlines", "搜索截止任务")}
          placeholder={l("Search deadlines", "搜索截止任务")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label={l("Deadline project", "截止任务项目")}
          value={project}
          onChange={(e) => setProject(e.target.value)}
        >
          <option value="">{l("All projects", "全部项目")}</option>
          <option value="none">{l("No project", "独立任务")}</option>
          {w.projects.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
            </option>
          ))}
        </select>
        <select
          aria-label={l("Deadline status", "截止任务状态")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">{l("All statuses", "全部状态")}</option>
          {statuses.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label={l("Deadline priority", "截止任务优先级")}
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
        >
          <option value="">{l("All priorities", "全部优先级")}</option>
          {priorities.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          aria-label={l("Date order", "日期排序")}
          value={desc ? "desc" : "asc"}
          onChange={(e) => setDesc(e.target.value === "desc")}
        >
          <option value="asc">{l("Earliest first", "日期升序")}</option>
          <option value="desc">{l("Latest first", "日期降序")}</option>
        </select>
      </div>
      <div className="groupIndex" aria-label={l("Deadline groups", "截止分组")}>
        {groups.map((g) => (
          <button
            key={g}
            className="planLink"
            onClick={() =>
              document
                .getElementById("due-" + g)
                ?.scrollIntoView({ block: "start" })
            }
          >
            {l(...names[g])} · {count(g)}
          </button>
        ))}
      </div>
      {groups.map((group) => {
        const entries = list.filter((x) => x.r.group === group);
        return (
          <section
            id={"due-" + group}
            key={group}
            className="card deadlineGroup"
            aria-label={l(...names[group])}
          >
            <header className="cardhead">
              <h2>{l(...names[group])}</h2>
              <small>{entries.length}</small>
            </header>
            {entries.map(({ t, r }) => {
              const diff = Math.abs(r.cutoff! - now),
                span =
                  diff >= 3600000 && diff < 86400000
                    ? Math.floor(diff / 3600000) +
                      " " +
                      l("h", "小时") +
                      " " +
                      (Math.floor(diff / 60000) % 60) +
                      " " +
                      l("min", "分钟")
                    : diff < 86400000
                      ? Math.max(1, Math.ceil(diff / 60000)) +
                        " " +
                        l("min", "分钟")
                      : Math.floor(diff / 86400000) + " " + l("days", "天");
              return (
                <article key={t.id} className="deadline plannerDeadline">
                  <TaskLine p={p} t={t} />
                  <div className="deadlineTime">
                    {t.due_at
                      ? localInput(t.due_at).replace("T", " ") + " HKT"
                      : t.due +
                        " · " +
                        l("end of Hong Kong day", "香港当日结束")}
                    {group !== "completed" &&
                      " · " +
                        (group === "overdue"
                          ? l("Overdue by ", "已逾期 ")
                          : l("Remaining ", "距截止 ")) +
                        span}
                  </div>
                  <dl className="effortGrid">
                    {[
                      [l("Estimate", "预计"), r.estimated],
                      [l("Actual · lifetime", "累计实际"), r.actual],
                      [
                        r.manual && t.status !== "Completed"
                          ? l("Remaining · manual", "剩余 · 手动")
                          : l("Remaining work", "剩余工作量"),
                        r.remaining,
                      ],
                      ...(group === "completed"
                        ? []
                        : [
                            [
                              l("Scheduled before due", "截止前已排"),
                              r.planned,
                            ],
                            [l("Free working time", "空闲工作时间"), r.free],
                            [l("Usable capacity", "可用容量"), r.capacity],
                          ]),
                    ].map(([label, n]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{numberMinutes(n as number | null)} min</dd>
                      </div>
                    ))}
                  </dl>
                  {group !== "completed" && r.cutoff && r.cutoff > now && (
                    <GoogleCoverage
                      google={p.google}
                      lo={now}
                      hi={r.cutoff}
                      l={l}
                    />
                  )}
                  {r.prerequisites.length > 0 && (
                    <small>
                      {l("Depends on", "前置任务")} ·{" "}
                      {r.prerequisites
                        .map((id) => w.tasks.find((t) => t.id === id)?.title)
                        .join(", ")}
                    </small>
                  )}
                  {r.reasons.length > 0 && (
                    <ul className="riskReasons">
                      {r.reasons.map((reason) => (
                        <li key={reason} data-reason={reason}>
                          {l(...reasons[reason])}
                        </li>
                      ))}
                    </ul>
                  )}
                  {group !== "completed" && <RemainingEditor p={p} t={t} />}
                </article>
              );
            })}
            {!entries.length && (
              <small>
                {l("No matching deadlines.", "没有符合条件的截止任务。")}
              </small>
            )}
          </section>
        );
      })}
    </div>
  );
}
