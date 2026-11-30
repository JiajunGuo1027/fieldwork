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
  tasksSeed,
  projectNames,
  demoDate,
  blocks,
  suggestions,
  dayOffset,
  type Task,
} from "../lib/demo";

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
export default function Hub() {
  const [page, setPage] = useState<Page>("Today"),
    [tasks, setTasks] = useState(tasksSeed);
  const [dark, setDark] = useState(false),
    [zh, setZh] = useState(false),
    [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState<Modal>(null),
    [project, setProject] = useState(0),
    [block, setBlock] = useState(0);
  const [handled, setHandled] = useState<string[]>([]),
    [filter, setFilter] = useState("All"),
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
  const pending = tasks
    .filter((t) => !t.done)
    .sort(
      (a, b) =>
        a.priority.localeCompare(b.priority) || a.due.localeCompare(b.due),
    );
  const dated = pending
    .filter((t) => t.due)
    .sort((a, b) => a.due.localeCompare(b.due));
  const remaining = suggestions.filter((s) => !handled.includes(s.id));
  const dateText = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(zh ? "zh-CN" : "en-GB", {
      timeZone: "Asia/Hong_Kong",
      ...options,
    }).format(new Date(date));
  const openProject = (i: number) => {
    setProject(i);
    setModal("project");
  };
  function row(t: Task) {
    return (
      <div className="taskrow" key={t.id}>
        <button
          className={"check " + (t.done ? "checked" : "")}
          aria-label={l("Toggle completion for ", "切换完成状态 ") + t.title}
          aria-pressed={t.done}
          onClick={() =>
            setTasks(
              tasks.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)),
            )
          }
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
  const agenda = (
    <div className="agenda">
      {blocks.map((b, i) => (
        <button
          className="event"
          key={b.start}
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
  function deadline(t: Task) {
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
  const selectedDate = new Date(Date.parse(demoDate) + day * 86400000)
    .toISOString()
    .slice(0, 10);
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
            <small>{l("HKU · Robotics", "香港大学 · 机器人学")}</small>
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
            {l("Demo data", "示例数据")}
          </mark>
        </header>
        <div className="content">
          <div className="titlebar">
            <div>
              <div className="dateline">
                <CalendarDays size={14} />
                {dateText(demoDate, {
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
              <section className="hero">
                <div className="herotext">
                  <div className="focuslabel">
                    <Target size={14} />
                    {l("RESEARCH FOCUS", "重点研究")}
                  </div>
                  <h2>{projectNames[0]}</h2>
                  <p>
                    {l(
                      "Milestone 02 · Experimental validation",
                      "里程碑 02 · 实验验证",
                    )}
                  </p>
                  <button onClick={() => openProject(0)}>
                    {l("View project", "查看项目")}
                    <ChevronRight size={14} />
                  </button>
                </div>
                <img src="/arm.svg" alt="" />
              </section>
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
                    "3.5 h",
                    l("Research & writing", "研究与写作"),
                    "sage",
                  ],
                  [Layers3, "3", l("Active projects", "进行中的项目"), "blue"],
                  [
                    Flag,
                    String(
                      dated.filter(
                        (t) => dayOffset(t.due) >= 0 && dayOffset(t.due) <= 7,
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
                    {l("4 time blocks", "4 个时间块")} <span>UTC+8</span>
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
                    {dated.slice(0, 2).map(deadline)}
                    {!dated.length && (
                      <p>
                        {l("No pending deadlines.", "暂无待处理截止日期。")}
                      </p>
                    )}
                  </section>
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
                <button onClick={() => setDay(0)}>
                  {l("Demo today", "示例今日")}
                </button>
                <button aria-label="Next day" onClick={() => setDay(day + 1)}>
                  <ChevronRight />
                </button>
              </div>
              {day === 0 ? (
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
                  <p>{s.due} · P2</p>
                  <button
                    className="primary"
                    onClick={() => {
                      setTasks([
                        ...tasks,
                        { ...s, priority: "P2", done: false },
                      ]);
                      setHandled([...handled, s.id]);
                    }}
                  >
                    {l("Accept task", "接受任务")}
                  </button>{" "}
                  <button
                    className="secondary"
                    onClick={() => setHandled([...handled, s.id])}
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
                <button className="secondary" onClick={() => setDark(!dark)}>
                  {dark ? l("Dark", "深色") : l("Light", "浅色")}
                </button>
              </div>
              <label className="setting">
                {l("Interface language", "界面语言")}
                <select
                  value={zh ? "zh" : "en"}
                  onChange={(e) => setZh(e.target.value === "zh")}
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
                {l(
                  "Demo changes reset when you reload.",
                  "刷新页面后将重置示例数据。",
                )}
              </p>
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
              ? l("New demo task", "新建示例任务")
              : modal === "project"
                ? projectNames[project]
                : blocks[block].title}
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
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const title = String(f.get("title")).trim();
              if (!title) return;
              setTasks([
                ...tasks,
                {
                  id: crypto.randomUUID(),
                  title,
                  project: String(f.get("project")),
                  priority: String(f.get("priority")),
                  due: String(f.get("due")),
                  done: false,
                },
              ]);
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
                {projectNames.map((n) => (
                  <option key={n}>{n}</option>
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
            <button className="primary">{l("Create task", "创建任务")}</button>
          </form>
        )}
        {modal === "project" && (
          <>
            <p>
              {
                [
                  "Estimate joint offsets and validate end-effector accuracy.",
                  "Evaluate controller robustness on uneven ground.",
                  "Prepare the methods and results for submission.",
                ][project]
              }
            </p>
            <h3>
              {l("Milestone", "里程碑")} ·{" "}
              {
                ["Experimental validation", "Simulation study", "First draft"][
                  project
                ]
              }
            </h3>
            {tasks.filter((t) => t.project === projectNames[project]).map(row)}
          </>
        )}
        {modal === "block" && (
          <>
            <p>
              {demoDate} · {blocks[block].start} – {blocks[block].end} (UTC+8)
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
