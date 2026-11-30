"use client";
import { useState, useEffect, useRef } from "react";
import {
  Activity,
  Sun,
  CalendarDays,
  Layers3,
  ListChecks,
  Flag,
  Inbox,
  Settings,
  Plus,
  ChevronRight,
  ChevronLeft,
  PanelLeft,
  Clock3,
  Target,
  FlaskConical,
  Check,
  MapPin,
  SlidersHorizontal,
  X,
  Folder,
  Moon,
  ArrowUpRight,
  Menu,
} from "lucide-react";
import {
  comparePriority,
  hkDay,
  offsetDay,
  type Workspace,
  type TaskRecord,
} from "../lib/workspace";
import { snapshot, repository, type Client } from "../lib/supabase";
type ViewTask = {
  id: string;
  title: string;
  project: string;
  priority: string;
  due: string;
  done: boolean;
};
type Props = {
  data: Workspace;
  client: Client | null;
  owner: string;
  busy: boolean;
  leave: () => Promise<void>;
  run: (
    remote: () => Promise<void>,
    local: (data: Workspace) => Workspace,
  ) => Promise<boolean>;
};
const pages = [
  "Today",
  "Calendar",
  "Research",
  "Tasks",
  "Deadlines",
  "AI Inbox",
  "Settings",
] as const;
type Page = (typeof pages)[number];
const zhPages = [
  "今日",
  "日历",
  "研究项目",
  "任务",
  "截止日期",
  "AI 收件箱",
  "设置",
];
const icons = [Sun, CalendarDays, Layers3, ListChecks, Flag, Inbox, Settings];
type Modal = "new" | "project" | "block" | null;
export default function Dashboard({
  data,
  client,
  owner,
  run,
  busy,
  leave,
}: Props) {
  const [page, setPage] = useState<Page>("Today"),
    [mobile, setMobile] = useState(false);
  const [today, setToday] = useState(() => hkDay());
  useEffect(() => {
    const timer = setInterval(() => setToday(hkDay()), 30000);
    return () => clearInterval(timer);
  }, []);
  const db = client ? repository(client, owner) : null;
  const { projects, suggestions } = data;
  const projectNames = projects.map((p) => p.title);
  const tasks: ViewTask[] = data.tasks.map((t) => ({
    id: t.id,
    title: t.title,
    priority: t.priority,
    due: t.due ?? "",
    done: t.status === "Completed",
    project: projects.find((p) => p.id === t.project_id)?.title ?? "—",
  }));
  const dark = data.preferences.theme === "dark",
    zh = data.preferences.locale === "zh";
  const dayOffset = (date: string) =>
    Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
  async function preference(field: "theme" | "locale", value: string) {
    await run(
      () => db!.preference(field, value),
      (d) => ({ ...d, preferences: { ...d.preferences, [field]: value } }),
    );
  }
  async function toggle(t: ViewTask) {
    const previous = data.tasks.find((x) => x.id === t.id)!;
    const status = t.done ? "Not Started" : "Completed";
    await run(
      () => db!.complete(previous, status),
      (d) => ({
        ...d,
        tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, status } : x)),
      }),
    );
  }
  async function review(id: string, accept: boolean) {
    const s = suggestions.find((x) => x.id === id)!;
    const taskId = crypto.randomUUID(),
      stamp = new Date().toISOString();
    await run(
      () => db!.review(id, accept),
      (d) => ({
        ...d,
        suggestions: d.suggestions.map((x) =>
          x.id === id
            ? {
                ...x,
                state: accept ? "accepted" : "dismissed",
                task_id: accept ? taskId : null,
              }
            : x,
        ),
        tasks: accept
          ? [
              ...d.tasks,
              {
                id: taskId,
                project_id: s.project_id,
                title: s.title,
                priority: s.priority,
                due: s.due,
                source: s.source,
                status: "Not Started",
                created_at: stamp,
                updated_at: stamp,
              },
            ]
          : d.tasks,
      }),
    );
  }
  const [modal, setModal] = useState<Modal>(null),
    [project, setProject] = useState(0),
    [block, setBlock] = useState(0);
  const [filter, setFilter] = useState("All"),
    [day, setDay] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    document.documentElement.lang = zh ? "zh-Hans" : "en";
  }, [zh]);
  const l = (en: string, cn: string) => (zh ? cn : en);
  const go = (p: Page) => {
    setPage(p);
    setMobile(false);
    setModal(null);
  };
  const label = (p: Page) => (zh ? zhPages[pages.indexOf(p)] : p);
  const done = tasks.filter((t) => t.done).length;
  const pending = tasks.filter((t) => !t.done).sort(comparePriority);
  const dated = pending
    .filter((t) => t.due)
    .sort((a, b) => a.due.localeCompare(b.due));
  const remaining = suggestions.filter((s) => s.state === "pending");
  const dateText = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(zh ? "zh-CN" : "en-GB", {
      timeZone: "Asia/Hong_Kong",
      ...options,
    }).format(new Date(date));
  const openProject = (i: number) => {
    setProject(i);
    setModal("project");
  };
  function row(t: ViewTask) {
    return (
      <div className="taskrow" key={t.id}>
        <button
          className={"check " + (t.done ? "checked" : "")}
          aria-label={l("Toggle completion for ", "切换完成状态 ") + t.title}
          aria-pressed={t.done}
          disabled={busy}
          onClick={() => toggle(t)}
        >
          {t.done && <Check size={14} />}
        </button>
        <div className="grow">
          <strong className={t.done ? "strike" : ""}>{t.title}</strong>
          <small>{t.project}</small>
        </div>
        <span className={"priority " + t.priority}>{t.priority}</span>
      </div>
    );
  }
  function heading(title: string, icon: React.ReactNode, action?: Page) {
    return (
      <header className="cardhead">
        <h2>
          {icon}
          {title}
        </h2>
        {action && (
          <button
            className="iconbtn"
            aria-label={label(action)}
            onClick={() => go(action)}
          >
            <ArrowUpRight size={18} />
          </button>
        )}
      </header>
    );
  }
  const selectedDate = offsetDay(today, page === "Calendar" ? day : 0);
  const start = Date.parse(selectedDate + "T00:00:00+08:00"),
    end = start + 86400000;
  const clock = (ms: number) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Hong_Kong",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(ms);
  const blocks = data.blocks
    .filter(
      (b) => Date.parse(b.starts_at) < end && Date.parse(b.ends_at) > start,
    )
    .map((b) => {
      const from = Math.max(start, Date.parse(b.starts_at)),
        to = Math.min(end, Date.parse(b.ends_at));
      return {
        ...b,
        start: b.all_day ? "All day" : clock(from),
        end: b.all_day ? "" : to === end ? "24:00" : clock(to),
        minutes: (to - from) / 60000,
        color:
          b.category === "Writing"
            ? "sage"
            : b.category === "Meeting"
              ? "blue"
              : "violet",
      };
    });
  const agenda = (
    <div className="agenda">
      {blocks.map((b, i) => (
        <button
          className="event"
          key={b.id}
          onClick={() => {
            setBlock(i);
            setModal("block");
          }}
        >
          <span className="times">
            {b.start}
            <small>{b.end}</small>
          </span>
          <span className={"eventbody " + b.color}>
            <span className="eventtitle">{b.title}</span>
            <small>
              <MapPin size={12} />
              {b.location}
            </small>
            <em>{b.category}</em>
          </span>
        </button>
      ))}
    </div>
  );
  function dueLabel(d: string) {
    const n = dayOffset(d);
    return n === 0
      ? l("Due today", "今天截止")
      : n < 0
        ? l("Overdue", "已逾期")
        : l("In " + n + " days", n + " 天后");
  }
  function deadline(t: ViewTask) {
    return (
      <div className="deadline" key={t.id}>
        <div className="datebox">
          <b>{t.due.slice(8)}</b>
          <small>{dateText(t.due, { month: "short" })}</small>
        </div>
        <div className="grow">
          <strong>{t.title}</strong>
          <small>{t.project}</small>
        </div>
        <span className="due">
          {t.done ? l("Completed", "已完成") : dueLabel(t.due)}
        </span>
      </div>
    );
  }
  return (
    <div className={"shell " + (dark ? "dark" : "")}>
      {mobile && (
        <button
          className="scrim"
          aria-label="Close menu"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={mobile ? "open" : ""}>
        <div className="brand">
          <span className="logo">
            <Activity size={26} />
          </span>
          Fieldwork
        </div>
        <div className="workspace">
          <span className="workicon">
            <FlaskConical size={17} />
          </span>
          <div>
            <b>{l("Research workspace", "个人研究空间")}</b>
            <small>{l("Personal workspace", "个人工作区")}</small>
          </div>
        </div>
        <div className="navlabel">{l("WORKSPACE", "工作区")}</div>
        <nav>
          {pages.slice(0, 6).map((p, i) => {
            const I = icons[i];
            return (
              <button
                key={p}
                className={p === page ? "active" : ""}
                onClick={() => go(p)}
              >
                <I />
                {label(p)}
                {p === "AI Inbox" && <i>{remaining.length}</i>}
              </button>
            );
          })}
        </nav>
        <div className="navlabel second">{l("PREFERENCES", "偏好设置")}</div>
        <nav>
          <button
            className={page === "Settings" ? "active" : ""}
            onClick={() => go("Settings")}
          >
            <Settings />
            {label("Settings")}
          </button>
        </nav>
        <div className="profile">
          <span>FW</span>
          <div>
            <b>{l("Researcher", "研究人员")}</b>
            <small>
              {client
                ? l("Private workspace", "私人工作区")
                : l("HKU · Robotics", "香港大学 · 机器人学")}
            </small>
          </div>
        </div>
      </aside>
      <main>
        <header className="top">
          <button
            className="mobilebtn"
            aria-label="Open navigation"
            onClick={() => setMobile(true)}
          >
            <Menu size={20} />
          </button>
          <PanelLeft size={17} className="desktopicon" />
          <span>{l("Workspace", "工作区")}</span>
          <ChevronRight size={13} />
          <b>{label(page)}</b>
          <mark>
            <i />
            {client
              ? l("Private workspace", "私人工作区")
              : l("Demo data", "示例数据")}
          </mark>
        </header>
        <div className="content" aria-busy={busy}>
          {busy && <small role="status">{l("Saving…", "正在保存…")}</small>}
          <div className="titlebar">
            <div>
              <div className="dateline">
                <CalendarDays size={14} />
                {dateText(today, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </div>
              <h1>
                {page === "Today"
                  ? l("Today’s overview", "今日概览")
                  : label(page)}
              </h1>
            </div>
            <button className="primary" onClick={() => setModal("new")}>
              <Plus size={17} />
              {l("New task", "新建任务")}
            </button>
          </div>
          {page === "Today" && (
            <>
              {projects.length > 0 && (
                <section className="hero">
                  <div className="herotext">
                    <div className="focuslabel">
                      <Target size={14} />
                      {l("RESEARCH FOCUS", "重点研究")}
                    </div>
                    <h2>{projectNames[0]}</h2>
                    <p>{projects[0].objective}</p>
                    <button onClick={() => openProject(0)}>
                      {l("View project", "查看项目")}
                      <ChevronRight size={14} />
                    </button>
                  </div>
                  <img src="/arm.svg" alt="" />
                </section>
              )}
              <div className="metrics">
                {[
                  [
                    ListChecks,
                    done + "/" + tasks.length,
                    l("Tasks complete", "已完成任务"),
                    "violet",
                  ],
                  [
                    Clock3,
                    (
                      blocks
                        .filter((b) =>
                          ["Research", "Writing"].includes(b.category),
                        )
                        .reduce((sum, b) => sum + b.minutes, 0) / 60
                    ).toFixed(1) + " h",
                    l("Research & writing", "研究与写作"),
                    "sage",
                  ],
                  [
                    Layers3,
                    String(projects.length),
                    l("Active projects", "进行中的项目"),
                    "blue",
                  ],
                  [
                    Flag,
                    String(
                      dated.filter(
                        (t) => dayOffset(t.due) >= 0 && dayOffset(t.due) < 7,
                      ).length,
                    ),
                    l("Due within a week", "一周内截止"),
                    "sand",
                  ],
                ].map(([I, v, title, color]) => {
                  const Icon = I as typeof Flag;
                  return (
                    <div className="metric" key={String(title)}>
                      <div className={"metricicon " + color}>
                        <Icon size={20} />
                      </div>
                      <div>
                        <b>{String(v)}</b>
                        <small>{String(title)}</small>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="columns">
                <section className="card">
                  {heading(
                    l("Today’s schedule", "今日安排"),
                    <CalendarDays />,
                    "Calendar",
                  )}
                  <div className="cardmeta">
                    {blocks.length + " " + l("time blocks", "个时间块")}{" "}
                    <span>UTC+8</span>
                  </div>
                  {agenda}
                </section>
                <div className="stack">
                  <section className="card">
                    {heading(
                      l("Top priorities", "优先任务"),
                      <Target />,
                      "Tasks",
                    )}
                    {pending.slice(0, 3).map(row)}
                    {pending.length === 0 && (
                      <p>{l("All tasks complete.", "任务已全部完成。")}</p>
                    )}
                  </section>
                  <section className="card">
                    {heading(
                      l("Upcoming deadlines", "临近截止"),
                      <Flag />,
                      "Deadlines",
                    )}
                    {dated
                      .filter(
                        (t) => dayOffset(t.due) >= 0 && dayOffset(t.due) < 7,
                      )
                      .map(deadline)}
                    {!dated.some(
                      (t) => dayOffset(t.due) >= 0 && dayOffset(t.due) < 7,
                    ) && (
                      <p>
                        {l("No pending deadlines.", "暂无待处理截止日期。")}
                      </p>
                    )}
                  </section>
                  {dated.some((t) => dayOffset(t.due) < 0) && (
                    <section className="card">
                      {heading(l("Overdue", "已逾期"), <Flag />)}
                      {dated.filter((t) => dayOffset(t.due) < 0).map(deadline)}
                    </section>
                  )}
                </div>
              </div>
            </>
          )}
          {page === "Tasks" && (
            <section className="card">
              {heading(l("Task list", "任务列表"), <ListChecks />)}
              <div className="tabs">
                {["All", "Pending", "Completed"].map((s, i) => (
                  <button
                    key={s}
                    className={s === filter ? "selected" : ""}
                    onClick={() => setFilter(s)}
                  >
                    {zh ? ["全部", "待办", "已完成"][i] : s}
                  </button>
                ))}
              </div>
              {tasks
                .filter(
                  (t) =>
                    filter === "All" || (filter === "Completed") === t.done,
                )
                .map(row)}
            </section>
          )}
          {page === "Research" && (
            <>
              <form
                className="projectform"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const title = String(new FormData(form).get("title")).trim();
                  if (!title) return;
                  const p = {
                    id: crypto.randomUUID(),
                    title,
                    objective: "",
                    created_at: new Date().toISOString(),
                  };
                  const saved = await run(
                    () => db!.createProject(p),
                    (d) => ({ ...d, projects: [...d.projects, p] }),
                  );
                  if (saved) form.reset();
                }}
              >
                <input
                  aria-label="Project name"
                  name="title"
                  placeholder={l("Project name", "项目名称")}
                  required
                  maxLength={160}
                />
                <button className="secondary" disabled={busy}>
                  {l("Create project", "新建项目")}
                </button>
              </form>
              <div className="projects">
                {projectNames.map((n, i) => {
                  const ts = tasks.filter((t) => t.project === n),
                    c = ts.filter((t) => t.done).length;
                  return (
                    <button
                      className="card project"
                      onClick={() => openProject(i)}
                      key={n}
                    >
                      <Folder />
                      <h2>{n}</h2>
                      <small>
                        {l("Tasks completed", "已完成任务")} · {c}/{ts.length}
                      </small>
                      <progress value={c} max={ts.length || 1} />
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {page === "Calendar" && (
            <section className="card">
              {heading(
                dateText(selectedDate, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                }),
                <CalendarDays />,
              )}
              <div className="daynav">
                <button
                  aria-label="Previous day"
                  onClick={() => setDay(day - 1)}
                >
                  <ChevronLeft />
                </button>
                <button onClick={() => setDay(0)}>{l("Today", "今日")}</button>
                <button aria-label="Next day" onClick={() => setDay(day + 1)}>
                  <ChevronRight />
                </button>
              </div>
              {blocks.length ? (
                agenda
              ) : (
                <p>{l("No time blocks scheduled.", "当天暂无安排。")}</p>
              )}
            </section>
          )}
          {page === "Deadlines" && (
            <section className="card">
              {heading(l("Deadline tracker", "截止日期追踪"), <Flag />)}
              {tasks
                .filter((t) => t.due)
                .sort(
                  (a, b) =>
                    Number(a.done) - Number(b.done) ||
                    a.due.localeCompare(b.due),
                )
                .map(deadline)}
            </section>
          )}
          {page === "AI Inbox" && (
            <section className="card">
              {heading(l("Review suggestions", "审核建议"), <Inbox />)}
              {remaining.map((s) => (
                <article className="suggestion" key={s.id}>
                  <small>
                    {s.source} · {s.sender}
                  </small>
                  <h3>{s.title}</h3>
                  <blockquote>{s.evidence}</blockquote>
                  <p>
                    {s.due} · {s.priority}
                  </p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => review(s.id, true)}
                  >
                    {l("Accept task", "接受任务")}
                  </button>{" "}
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => review(s.id, false)}
                  >
                    {l("Dismiss", "忽略")}
                  </button>
                </article>
              ))}
              {!remaining.length && (
                <p>{l("All suggestions reviewed.", "所有建议已处理。")}</p>
              )}
            </section>
          )}
          {page === "Settings" && (
            <section className="card">
              {heading(
                l("Workspace preferences", "工作区偏好"),
                <SlidersHorizontal />,
              )}
              <div className="setting">
                <span>
                  <Moon />
                  {l("Appearance", "外观")}
                </span>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => preference("theme", dark ? "light" : "dark")}
                >
                  {dark ? l("Dark", "深色") : l("Light", "浅色")}
                </button>
              </div>
              <label className="setting">
                {l("Interface language", "界面语言")}
                <select
                  value={zh ? "zh" : "en"}
                  disabled={busy}
                  onChange={(e) => preference("locale", e.target.value)}
                >
                  <option value="en">English</option>
                  <option value="zh">简体中文</option>
                </select>
              </label>
              <div className="setting">
                {l("Time zone", "时区")}
                <b>Asia/Hong_Kong</b>
              </div>
              <p>
                {client
                  ? l(
                      "Changes are saved to your account.",
                      "更改会保存到你的账户。",
                    )
                  : l(
                      "Demo changes reset when you reload.",
                      "刷新页面后将重置示例数据。",
                    )}
              </p>
              {client && (
                <div className="stack">
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      run(
                        async () => {
                          const payload = await snapshot(client);
                          const url = URL.createObjectURL(
                            new Blob([JSON.stringify(payload, null, 2)], {
                              type: "application/json",
                            }),
                          );
                          const link = document.createElement("a");
                          link.href = url;
                          link.download = "fieldwork-backup-" + today + ".json";
                          link.click();
                          setTimeout(() => URL.revokeObjectURL(url), 5000);
                        },
                        (d) => d,
                      )
                    }
                  >
                    {l("Download backup", "下载备份")}
                  </button>
                  <label>
                    {l(
                      "Restore JSON to an empty workspace",
                      "将 JSON 备份恢复到空工作区",
                    )}
                    <input
                      type="file"
                      accept=".json"
                      disabled={busy}
                      onChange={async (e) => {
                        const file = e.currentTarget.files?.[0];
                        e.currentTarget.value = "";
                        if (!file) return;
                        if (
                          !confirm(
                            l(
                              "Import this backup and its preferences?",
                              "导入此备份及其中的偏好设置？",
                            ),
                          )
                        )
                          return;
                        await run(
                          async () => {
                            const backup = JSON.parse(await file.text());
                            await db!.restore(backup);
                          },
                          (d) => d,
                        );
                      }}
                    />
                  </label>
                </div>
              )}
              <button className="secondary" disabled={busy} onClick={leave}>
                {client
                  ? l("Sign out", "退出登录")
                  : l("Leave demo", "退出演示")}
              </button>
            </section>
          )}
        </div>
      </main>
      <dialog
        ref={dialog}
        onCancel={() => setModal(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setModal(null);
        }}
      >
        <div className="dialoghead">
          <h2>
            {modal === "new"
              ? l("New task", "新建任务")
              : modal === "project"
                ? projectNames[project]
                : blocks[block]?.title}
          </h2>
          <button
            className="iconbtn"
            aria-label="Close"
            onClick={() => setModal(null)}
          >
            <X size={20} />
          </button>
        </div>
        {modal === "new" && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const title = String(f.get("title")).trim();
              if (!title) return;
              const stamp = new Date().toISOString();
              const task: TaskRecord = {
                id: crypto.randomUUID(),
                title,
                project_id: String(f.get("project") || "") || null,
                priority: String(f.get("priority")),
                due: String(f.get("due")) || null,
                status: "Not Started",
                source: "Manual",
                created_at: stamp,
                updated_at: stamp,
              };
              const saved = await run(
                () => db!.createTask(task),
                (d) => ({ ...d, tasks: [...d.tasks, task] }),
              );
              if (!saved) return;
              setFilter("All");
              go("Tasks");
            }}
          >
            <label>
              {l("Task title", "任务名称")}
              <input
                name="title"
                required
                pattern=".*\S.*"
                maxLength={160}
                autoFocus
              />
            </label>
            <label>
              {l("Project", "所属项目")}
              <select name="project">
                <option value="">{l("No project", "无项目")}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {l("Priority", "优先级")}
              <select name="priority" defaultValue="P2">
                {["P0", "P1", "P2", "P3"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              {l("Deadline (optional)", "截止日期（可选）")}
              <input name="due" type="date" />
            </label>
            <button className="primary" disabled={busy}>
              {l("Create task", "创建任务")}
            </button>
          </form>
        )}
        {modal === "project" && (
          <>
            <p>{projects[project]?.objective}</p>
            {tasks.filter((t) => t.project === projectNames[project]).map(row)}
          </>
        )}
        {modal === "block" && blocks[block] && (
          <>
            <p>
              {selectedDate} · {blocks[block].start} – {blocks[block].end}{" "}
              (UTC+8)
            </p>
            <p>
              {blocks[block].category} · {blocks[block].location}
            </p>
          </>
        )}
      </dialog>
    </div>
  );
}
