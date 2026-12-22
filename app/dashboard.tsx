"use client";
import dynamic from "next/dynamic";
import type { Occurrence } from "../lib/calendar";
import type { Draft } from "./research-editor";
import { searchWorkspace } from "../lib/search";
import { PortableExports } from "./portable-exports";
import { AssistantInbox, qaAssistant, assistantAvailable } from "./assistant-inbox";
import { GoogleIntegration, useGoogleIntegration } from "./google-integration";
import TodayPlanner from "./today-planner";
import DeadlinePlanner from "./deadline-planner";
import { useState, useEffect, useRef } from "react";
import {
  Activity,
  FlaskConical,
  Sun,
  CalendarDays,
  Layers3,
  ListChecks,
  Flag,
  Inbox,
  Settings,
  Plus,
  ChevronRight,
  PanelLeft,
  SlidersHorizontal,
  X,
  Moon,
  ArrowUpRight,
  Menu,
} from "lucide-react";
import {
  taskDefaults,
  hkDay,
  type Workspace,
  type TaskRecord,
} from "../lib/workspace";
import { snapshot, repository, type Client } from "../lib/supabase";
import ResearchManager from "./research-manager";

const CalendarWorkspace = dynamic(() => import("./calendar-workspace"), {
  ssr: false,
});
type Props = {
  data: Workspace;
  client: Client | null;
  owner: string;
  busy: boolean;
  syncStatus: string;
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
type Modal = "new" | "quick" | "idea" | "search" | null;
export default function Dashboard({
  data,
  client,
  owner,
  run,
  busy,
  leave,
  syncStatus,
}: Props) {
  const [page, setPage] = useState<Page>("Today"),
    [mobile, setMobile] = useState(false);
  const google = useGoogleIntegration(client, owner, data.blocks.map(b=>b.id+b.revision).join(","));
  const [googleCallback, setGoogleCallback] = useState<string | null>(null);
  useEffect(() => {
    if (!client) return;
    const url = new URL(window.location.href);
    if (assistantAvailable && url.pathname === "/assistant") setPage("AI Inbox");
    const outcome = url.searchParams.get("google");
    if (outcome && ["connected", "denied", "error"].includes(outcome)) {
      setGoogleCallback(outcome);
      setPage("Settings");
      url.searchParams.delete("google");
      window.history.replaceState(window.history.state, "", url);
    }
  }, [client]);
  const [now, setNow] = useState(Date.now),
    [selected, setSelected] = useState<string | null>(null);
  const today = hkDay(new Date(now)),
    day = selected ?? today;
  const [calendarTarget, setCalendarTarget] = useState<{
    day: string;
    event?: Occurrence;
    create?: boolean;
    series?: boolean;
  } | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const db = client ? repository(client, owner) : null;
  const projects = data.projects.filter((p) => !p.archived_at);
  const { suggestions } = data;
  const dark = data.preferences.theme === "dark",
    zh = data.preferences.locale === "zh";
  async function preference(field: "theme" | "locale", value: string) {
    await run(
      () => db!.preference(field, value),
      (d) => ({ ...d, preferences: { ...d.preferences, [field]: value } }),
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
                ...taskDefaults,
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
  const [targetDraft, setTargetDraft] = useState<Draft | null>(null),
    [targetKey, setTargetKey] = useState(0),
    [query, setQuery] = useState("");
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || document.querySelector("dialog[open]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuery("");
        setModal("search");
      }
      if (e.altKey && e.code === "KeyN") {
        e.preventDefault();
        setModal("quick");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const [modal, setModal] = useState<Modal>(null);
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
    setTargetDraft(null);
    setCalendarTarget(null);
    setPage(p);
    setMobile(false);
    setModal(null);
  };
  const label = (p: Page) => (zh ? zhPages[pages.indexOf(p)] : p);
  const remaining = suggestions.filter((s) => s.state === "pending");
  const [assistantPending, setAssistantPending] = useState<number | null>(null);
  useEffect(() => {
    if (!client || !assistantAvailable) return;
    let current = true;
    void client.rpc("assistant_pending_count").then(({ data: count, error }) => {
      if (current) setAssistantPending(error ? null : count);
    });
    return () => { current = false; };
  }, [client, data]);
  const dateText = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(zh ? "zh-CN" : "en-GB", {
      timeZone: "Asia/Hong_Kong",
      ...options,
    }).format(new Date(date));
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
  const hits = modal === "search" ? searchWorkspace(data, query) : [];
  const planner = { data, client, owner, run, busy, l, google: google.status };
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
                {p === "AI Inbox" && (
                  <i>{client && assistantAvailable && assistantPending === null
                    ? "…"
                    : remaining.length + (assistantPending ?? 0)}</i>
                )}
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
          <div className="globalCommands">
            <button
              className="secondary"
              title={l("Global search (Ctrl / ⌘ K)", "全局搜索 (Ctrl / ⌘ K)")}
              onClick={() => {
                setQuery("");
                setModal("search");
              }}
            >
              {l("Search", "搜索")}
            </button>
            <button
              className="secondary"
              title="Alt+N"
              onClick={() => setModal("quick")}
            >
              {l("Quick Add…", "快速添加…")}
            </button>
          </div>
          <mark>
            <i />
            {!client ? l("Demo data", "示例数据") : qaAssistant
              ? l("QA workspace", "QA 测试区")
              : l("Private workspace", "私人工作区")}
          </mark>
        </header>
        <div className="content" aria-busy={busy}>
          {(busy || syncStatus) && (
            <small role="status">
              {busy ? l("Saving…", "正在保存…") : syncStatus}
            </small>
          )}
          <div className="titlebar">
            <div>
              <div className="dateline">
                <CalendarDays size={14} />
                {dateText(page === "Today" ? day : today, {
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
            {page !== "Calendar" && (
              <button className="primary" onClick={() => setModal("new")}>
                <Plus size={17} />
                {l("New task", "新建任务")}
              </button>
            )}
          </div>
          {page === "Today" && (
            <TodayPlanner
              p={planner}
              now={now}
              day={day}
              setDay={(s) => setSelected(s === today ? null : s)}
              openCalendar={(day, event) => {
                go("Calendar");
                setCalendarTarget({ day, event });
              }}
            />
          )}
          {(page === "Tasks" || page === "Research") && (
            <ResearchManager
              key={page + targetKey}
              initial={targetDraft}
              mode={page}
              onNavigate={go}
              data={data}
              run={run}
              client={client}
              owner={owner}
              busy={busy}
              l={l}
            />
          )}
          {page === "Calendar" && (
            <CalendarWorkspace
              key={targetKey}
              google={google.status}
              target={calendarTarget}
              data={data}
              client={client}
              owner={owner}
              busy={busy}
              run={run}
              l={l}
            />
          )}
          {page === "Deadlines" && <DeadlinePlanner {...planner} now={now} />}
          {page === "AI Inbox" && client && assistantAvailable && (
            <AssistantInbox client={client} busy={busy} run={run} data={data} />
          )}
          {page === "AI Inbox" && (!client || !assistantAvailable || remaining.length > 0) && (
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
            <>
              <GoogleIntegration
                integration={google}
                callback={googleCallback}
                demo={!client}
                l={l}
              />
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
                <PortableExports data={data} client={client} l={l} />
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
                            link.download =
                              "fieldwork-backup-" + today + ".json";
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
            </>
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
            {modal === "quick"
              ? l("Quick Add", "快速添加")
              : modal === "search"
                ? l("Global search", "全局搜索")
                : modal === "idea"
                  ? l("Research idea", "研究想法")
                  : l("New task", "新建任务")}
          </h2>
          <button
            className="iconbtn"
            aria-label="Close"
            onClick={() => setModal(null)}
          >
            <X size={20} />
          </button>
        </div>
        {modal === "quick" && (
          <div className="stack">
            <button className="secondary" onClick={() => setModal("new")}>
              {l("Task", "任务")}
            </button>
            <button
              className="secondary"
              onClick={() => {
                go("Calendar");
                setCalendarTarget({ day: today, create: true });
                setTargetKey((k) => k + 1);
              }}
            >
              {l("Calendar event", "日历事件")}
            </button>
            <button className="secondary" onClick={() => setModal("idea")}>
              {l("Research idea", "研究想法")}
            </button>
          </div>
        )}
        {modal === "search" && (
          <div className="stack">
            <input
              autoFocus
              aria-label={l("Search workspace", "搜索工作区")}
              placeholder={l(
                "Title, notes or keywords…",
                "标题、笔记或关键词…",
              )}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {hits.map((hit) => (
              <button
                className="searchHit secondary"
                key={
                  hit.kind +
                  hit.row.id +
                  (hit.kind === "blocks"
                    ? hit.series
                      ? "series"
                      : hit.row.ordinal
                    : "")
                }
                onClick={() => {
                  if (hit.kind === "blocks") {
                    go("Calendar");
                    setCalendarTarget({
                      day: hkDay(new Date(hit.row.starts_at)),
                      event: hit.row,
                      series: hit.series,
                    });
                  } else {
                    go(hit.kind === "tasks" && !hit.row.project_id ? "Tasks" : "Research");
                    setTargetDraft(hit);
                  }
                  setTargetKey((k) => k + 1);
                }}
              >
                <span>{hit.row.title}</span>
                <small>
                  {
                    {
                      projects: l("Project", "项目"),
                      milestones: l("Milestone", "里程碑"),
                      tasks: l("Task", "任务"),
                      blocks: l("Calendar event", "日程"),
                    }[hit.kind]
                  }
                </small>
              </button>
            ))}
            {query.trim() && !hits.length && (
              <p>{l("No matching records.", "没有匹配记录。")}</p>
            )}
          </div>
        )}
        {(modal === "new" || modal === "idea") && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const title = String(f.get("title")).trim();
              if (!title) return;
              const stamp = new Date().toISOString();
              const task: TaskRecord = {
                ...taskDefaults,
                id: crypto.randomUUID(),
                title,
                project_id: String(f.get("project") || "") || null,
                priority: String(f.get("priority")),
                due: String(f.get("due")) || null,
                status: "Not Started",
                source: modal === "idea" ? "Research Idea" : "Manual",
                created_at: stamp,
                updated_at: stamp,
              };
              const saved = await run(
                () => db!.createTask(task),
                (d) => ({ ...d, tasks: [...d.tasks, task] }),
              );
              if (!saved) return;
              go(task.project_id ? "Research" : "Tasks");
              if (
                (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                  "value",
                ) === "details"
              ) {
                setTargetDraft({ kind: "tasks", row: task });
                setTargetKey((k) => k + 1);
              }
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
              <select name="project" aria-label={l("Project", "所属项目")}>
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
              {modal === "idea"
                ? l("Save idea", "保存想法")
                : l("Create task", "创建任务")}
            </button>
            <button className="secondary" value="details" disabled={busy}>
              {l("Save and edit details", "保存并编辑详情")}
            </button>
          </form>
        )}
      </dialog>
    </div>
  );
}
