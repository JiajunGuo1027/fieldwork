"use client";
import "./assistant-inbox.css";
import { AssistantTools } from "./assistant-tools";
import { AssistantDevices } from "./assistant-devices";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Clock3,
  RefreshCw,
  ShieldCheck,
  Undo2,
  CheckCircle2,
  Inbox,
} from "lucide-react";
import type { Client } from "../lib/supabase";
import type { Workspace } from "../lib/workspace";
import { localInput } from "../lib/calendar";

export const qaAssistant =
  process.env.NEXT_PUBLIC_SUPABASE_URL ===
  "https://mfpaslmieuhdradwvynv.supabase.co";
export const assistantAvailable =
  process.env.NEXT_PUBLIC_FIELDWORK_STATIC !== "1" &&
  (qaAssistant || process.env.NEXT_PUBLIC_FIELDWORK_ASSISTANT === "production");
type Mode = "off" | "review" | "auto";
type Change = {
  kind: string;
  id: string;
  title: string;
  create: boolean;
  certain: boolean;
  fields: Record<string, unknown>;
  before: Record<string, unknown>;
  evidence: string;
  link?: string;
};
type Batch = {
  id: string;
  source: string;
  state: string;
  created_at: string;
  plan: Change[];
  reasons: string[];
};
type History = { mode: Mode; batches: Batch[] };
type Props = {
  client: Client;
  data: Workspace;
  busy: boolean;
  run: (
    remote: () => Promise<void>,
    local: (w: Workspace) => Workspace,
  ) => Promise<boolean>;
};
const texts: Record<string, [string, string]> = {
  project: ["Project", "项目"],
  milestone: ["Milestone", "里程碑"],
  task: ["Task", "任务"],
  block: ["Time block", "时间块"],
  preview: ["Preview", "预览"],
  manual: ["Manual edit", "人工修改"],
  uncertain: ["Needs clarification", "信息待核实"],
  external: ["External content", "外部来源"],
  review_mode: ["Review required", "仅预览模式"],
  review: ["Verify source", "核对来源"],
  initialize: ["Initial import", "首次初始化"],
  reschedule: ["Major schedule change", "大幅改期"],
  google: ["Google sync", "将同步至 Google"],
  overlap: ["Time conflict", "日程重叠"],
  googleOverlap: ["Google conflict", "Google 日程重叠"],
  outside: ["Outside working hours", "非工作时段"],
  blocked: ["Blocked", "受阻"],
  late: ["After deadline", "晚于截止"],
  over: ["Above estimate", "超过估时"],
  scope: ["Outside granted scope", "超出自动授权范围"],
  volume: ["Batch limit", "超出自动写入数量"],
  stale_calendar: ["Calendar freshness unknown", "日历未及时刷新"],
  past: ["Past event", "过去日程"],
  applied: ["Applied", "已写入"],
  pending: ["Needs review", "待确认"],
  dismissed: ["Dismissed", "已忽略"],
  undone: ["Undone", "已撤销"],
  title: ["Title", "标题"],
  objective: ["Objective", "目标"],
  status: ["Status", "状态"],
  priority: ["Priority", "优先级"],
  due: ["Due date", "截止日期"],
  due_at: ["Due time", "精确截止"],
  estimated_minutes: ["Estimate (min)", "预计分钟"],
  starts_at: ["Starts", "开始"],
  ends_at: ["Ends", "结束"],
  calendar_reminders: ["Alerts", "提醒"],
  google_sync: ["Sync to Google", "同步至 Google"],
  all_day: ["All day", "全天"],
  project_id: ["Project", "所属项目"],
  milestone_id: ["Milestone", "里程碑"],
  parent_id: ["Parent", "父任务"],
  task_id: ["Task", "关联任务"],
  "Not Started": ["Not started", "未开始"],
  "In Progress": ["In progress", "进行中"],
  "Waiting / Blocked": ["Waiting / Blocked", "等待或受阻"],
  Completed: ["Completed", "已完成"],
  Active: ["Active", "进行中"],
  "On hold": ["On hold", "暂停"],
};
export function AssistantInbox({ client, data, busy, run }: Props) {
  const zh = data.preferences.locale === "zh";
  const l = (en: string, cn: string) => (zh ? cn : en);
  const label = (v: string) => texts[v]?.[zh ? 1 : 0] ?? v;
  const [state, setState] = useState<History>(),
    [error, setError] = useState(""),
    [tick, reload] = useState(0);
  useEffect(() => {
    let live = true;
    void client
      .rpc("assistant_owner", { action: "list" })
      .then(({ data: result, error }) => {
        if (!live) return;
        if (error) setError("network");
        else {
          setState(result);
          setError((e) => (e === "network" ? "" : e));
        }
      });
    return () => {
      live = false;
    };
  }, [client, data, tick]);
  const modes = {
    off: l("Off", "关闭"),
    review: l("Review all", "全部预览"),
    auto: l("Auto · clear items", "明确事项自动写入"),
  };
  const names = new Map(
    [...data.projects, ...data.tasks, ...data.milestones].map((r) => [
      r.id,
      r.title,
    ]),
  );
  function show(k: string, v: unknown, b: Batch): string {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "boolean") return v ? l("Yes", "是") : l("No", "否");
    if (typeof v === "string" && k.endsWith("_at"))
      return localInput(v).replace("T", " ");
    if (typeof v === "string" && k.endsWith("_id"))
      return (
        b.plan.find((o) => o.id === v)?.title ??
        names.get(v) ??
        l("Unlinked", "已解除关联")
      );
    if (k === "calendar_reminders" && typeof v === "object") {
      const r = v as {
        useDefault: boolean;
        overrides: { minutes: number; method: string }[];
      };
      return r.useDefault
        ? l("Default", "默认")
        : r.overrides
            .map(
              (a) =>
                a.minutes +
                l(" min ", " 分钟 ") +
                (a.method === "email"
                  ? l("Email", "邮件")
                  : l("Notification", "通知")),
            )
            .join(" · ") || l("None", "无");
    }
    return label(String(v));
  }
  async function change(action: string, b?: Batch) {
    const pending = state?.batches.some((x) => x.state === "pending");
    const sync = b?.reasons.includes("google")
      ? l(
          " This may change events in the dedicated calendar.",
          " 这会影响 Google 专属日历中的相关日程。",
        )
      : "";
    const msg =
      action === "undo"
        ? l(
            "Undo only this batch? New rows will be removed. Any subsequent edit stops the entire undo.",
            "撤销本批次？本批新建的记录将被移除。如已有后续修改，整批撤销会停止。",
          ) + sync
        : action === "approve"
          ? l("Apply all displayed changes?", "应用预览中的全部变更？") + sync
          : action === "known"
            ? l(
                "Apply only confirmed rows? Questions will stay in the inbox.",
                "仅写入明确事项？待核实项将保留在收件箱。",
              )
            : action === "dismiss"
              ? ""
              : l(
                  "Changing access will invalidate paired cloud browsers. Continue?",
                  "更改访问权限会使已授权的云端浏览器失效，继续吗？",
                ) +
                (pending
                  ? l(
                      " Pending previews will be dismissed.",
                      " 所有待确认的预览将失效。",
                    )
                  : "");
    if (msg && !confirm(msg)) return;
    setError("");
    await run(
      async () => {
        const { data: result, error } =
          action === "known"
            ? await client.rpc("assistant_apply_known", { target: b?.id })
            : await client.rpc("assistant_owner", {
                action,
                target: b?.id ?? null,
              });
        if (error) {
          setError(
            error.message === "stale_preview"
              ? "stale"
              : error.message === "uncertain_reference"
                ? "reference"
                : "changed",
          );
          throw Error(
            l(
              "Action not applied. Review the batch.",
              "操作未执行，请检查批次。",
            ),
          );
        }
        setState(result);
      },
      (d) => d,
    );
    reload((x) => x + 1);
  }
  const rows = state?.batches ?? [];
  const pending = rows.filter((x) => x.state === "pending");
  const [historyCount, more] = useState(6);
  return (
    <section
      className="assistant-panel"
      aria-label={l("Fieldwork assistant", "Fieldwork 助手")}
    >
      <div className="card">
        <div className="assistant-line">
          <div className="assistant-title">
            <ShieldCheck size={20} />
            <h2>{l("ChatGPT access", "ChatGPT 访问权限")}</h2>
            <small>{qaAssistant ? "QA" : l("Personal", "个人")}</small>
          </div>
          <button
            className="secondary"
            title={l("Refresh", "刷新")}
            aria-label={l("Refresh assistant", "刷新助手记录")}
            onClick={() => {
              reload((x) => x + 1);
              window.dispatchEvent(new Event("fieldwork-assistant-refresh"));
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        <p>
          {l(
            "Imports require review. Automatic mode also allows pre-approved browsers to submit routine changes.",
            "网页导入需要整批确认。开启自动写入后，可另行授权指定浏览器处理低风险事项。",
          )}
        </p>
        <div className="assistant-access">
          {(Object.keys(modes) as Mode[]).map((k) => (
            <button
              key={k}
              className={state?.mode === k ? "primary" : "secondary"}
              disabled={busy || !state || state.mode === k}
              aria-pressed={state?.mode === k}
              onClick={() => change(k)}
            >
              {modes[k]}
            </button>
          ))}
        </div>
        {state && state.mode !== "off" && (
          <AssistantDevices
            qa={qaAssistant}
            key={state.mode}
            mode={state.mode}
            client={client}
            zh={zh}
            busy={busy}
          />
        )}
        {!state && !error && <p role="status">{l("Loading…", "正在读取…")}</p>}
        {error && (
          <p role="alert">
            {error === "network"
              ? l("Could not load. Refresh to retry.", "读取失败，请刷新重试。")
              : error === "reference"
                ? l(
                    "Resolve uncertain parent records first.",
                    "明确事项依赖待核实项，请先确认关联关系。",
                  )
                : error === "stale"
                  ? l(
                      "Workspace changed. Dismiss this preview and request a new one.",
                      "工作区已变化，请忽略此预览并让助手重新整理。",
                    )
                  : l(
                      "Nothing was changed. Check later edits or linked records.",
                      "未应用变更。请检查后续编辑、关联记录或网络。",
                    )}
          </p>
        )}
      </div>
      {state && state.mode !== "off" && (
        <AssistantTools
          zh={zh}
          client={client}
          busy={busy}
          refresh={() => {
            reload((n) => n + 1);
            window.dispatchEvent(new Event("fieldwork-assistant-refresh"));
          }}
        />
      )}
      {state &&
        [pending, rows.filter((b) => b.state !== "pending")].map((group, i) => (
          <div className="card" key={i}>
            <div className="assistant-title">
              {i ? <Clock3 size={18} /> : <Inbox size={18} />}
              <h2>
                {i
                  ? l("Recent activity", "最近操作")
                  : l("Review queue", "待确认")}
              </h2>
              <small>{group.length}</small>
            </div>
            {!group.length && (
              <p>
                {i
                  ? l(
                      "Your batch history will appear here.",
                      "批量变更记录会显示在这里。",
                    )
                  : l("No changes awaiting review.", "暂无待确认的变更。")}
              </p>
            )}
            {group.slice(0, i ? historyCount : group.length).map((b) => (
              <details key={b.id + b.state} open={!i}>
                <summary>
                  <b>{b.source}</b>
                  <span>
                    {localInput(b.created_at).replace("T", " ")} ·{" "}
                    {b.plan.length}{" "}
                    {l(b.plan.length === 1 ? "change" : "changes", "项")}
                  </span>
                  <strong>{label(b.state)}</strong>
                  <small className="batch-reference">
                    {l("Receipt", "回执")} <code>{b.id.slice(0, 8)}</code>
                  </small>
                </summary>
                <div className="batch-overview">
                  {l("New", "新增")}{" "}
                  {b.plan.filter((o) => o.create && o.certain).length}
                  {" · "}
                  {l("Updates", "更新")}{" "}
                  {b.plan.filter((o) => !o.create && o.certain).length}
                  {" · "}
                  {l("Needs clarification", "待核实")}{" "}
                  {b.plan.filter((o) => !o.certain).length}
                </div>
                <div className="assistant-tags">
                  {b.reasons.map((r) => (
                    <small key={r}>{label(r)}</small>
                  ))}
                </div>
                {b.plan.map((o) => (
                  <article key={o.id}>
                    <div className="assistant-title">
                      <small>
                        {o.create ? l("New", "新增") : l("Edit", "修改")} ·{" "}
                        {label(o.kind)}
                      </small>
                      <b>{o.title}</b>
                      {!o.certain && <small>{label("uncertain")}</small>}
                    </div>
                    <div className="assistant-values">
                      {o.create &&
                        o.kind === "task" &&
                        (!o.fields.priority || !o.fields.status) && (
                          <span>
                            <em>{l("Defaults", "默认值")}</em>
                            {[
                              !o.fields.priority ? "P2" : "",
                              !o.fields.status ? label("Not Started") : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        )}
                      {Object.entries(o.fields)
                        .filter(
                          ([k, v]) =>
                            !(o.create && k === "title") &&
                            (v != null || o.before[k] != null),
                        )
                        .map(([k, v]) => (
                          <span key={k}>
                            <em>{label(k)}</em>
                            {!o.create && (
                              <>
                                {show(k, o.before[k], b)}{" "}
                                <ArrowRight size={13} />{" "}
                              </>
                            )}
                            {show(k, v, b)}
                          </span>
                        ))}
                    </div>
                    <p>
                      {l("Source", "依据")} · {o.evidence}{" "}
                      {o.link && <span>{o.link}</span>}
                    </p>
                  </article>
                ))}
                <div className="assistant-access">
                  {b.state === "pending" && (
                    <>
                      {b.plan.some((o) => o.certain) &&
                      b.plan.some((o) => !o.certain) &&
                      !b.reasons.includes("google") ? (
                        <button
                          disabled={busy || state.mode === "off"}
                          className="primary"
                          onClick={() => change("known", b)}
                        >
                          <CheckCircle2 size={15} />
                          {l("Apply confirmed only", "仅应用明确项")} ·{" "}
                          {b.plan.filter((o) => o.certain).length}
                        </button>
                      ) : (
                        <button
                          disabled={busy || state.mode === "off"}
                          className="primary"
                          onClick={() => change("approve", b)}
                        >
                          <CheckCircle2 size={15} />
                          {b.plan.some((o) => !o.certain)
                            ? l("Confirm and apply all", "核实后全部应用")
                            : l("Apply batch", "应用本批次")}
                        </button>
                      )}
                      <button
                        disabled={busy}
                        className="secondary"
                        onClick={() => change("dismiss", b)}
                      >
                        {l("Dismiss batch", "忽略本批次")}
                      </button>
                    </>
                  )}
                  {b.state === "applied" && (
                    <button
                      disabled={busy}
                      className="secondary"
                      onClick={() => change("undo", b)}
                    >
                      <Undo2 size={15} />
                      {l("Undo batch", "撤销本批次")}
                    </button>
                  )}
                </div>
              </details>
            ))}
            {i > 0 && group.length > historyCount && (
              <button className="secondary" onClick={() => more((n) => n + 10)}>
                {l("Show more", "显示更多")}
              </button>
            )}
          </div>
        ))}
    </section>
  );
}
