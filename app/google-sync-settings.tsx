"use client";
import type {
  DedicatedCalendar,
  GoogleConflictValue,
  GoogleLink,
  SyncCommand,
} from "../lib/google-calendar";
type Label = (en: string, zh: string) => string;
export function linkLabel(state: GoogleLink["state"] | undefined, l: Label) {
  switch (state) {
    case "synced":
      return l("Synced", "已同步");
    case "pending":
      return l("Pending", "待同步");
    case "conflict":
      return l("Conflict", "有冲突");
    case "failed":
      return l("Failed", "失败");
    default:
      return l("Local only", "仅本地");
  }
}
function Version({ v, l }: { v: GoogleConflictValue | null; l: Label }) {
  if (!v) return <p>{l("Deleted", "已删除")}</p>;
  const m = v.master;
  const format = (value: string) =>
    m.when.allDay
      ? value
      : new Intl.DateTimeFormat(l("en-GB", "zh-CN"), {
          timeZone: m.when.zone,
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(value));
  return (
    <div>
      <strong>{m.title}</strong>
      <div>
        {format(m.when.start)} – {format(m.when.end)} ·{" "}
        {m.when.allDay
          ? l("All day, end exclusive", "全天，结束日期不含当天")
          : m.when.zone}
      </div>
      {m.location && <div>{m.location}</div>}
      {m.description && <div>{m.description}</div>}
      {m.reminders && (
        <div>
          {m.reminders.useDefault
            ? l("Calendar default reminders", "日历默认提醒")
            : m.reminders.overrides
                .map((r) => r.method + " " + r.minutes + " min")
                .join(", ") || l("No reminder", "无提醒")}
        </div>
      )}
      {m.when.rule && <div>{m.when.rule}</div>}
      {Object.entries(v.exceptions).map(([key, ex]) => (
        <details key={key}>
          <summary>{key}</summary>
          <pre>{JSON.stringify(ex, null, 2)}</pre>
        </details>
      ))}
    </div>
  );
}
function conflictField(path: string, l: Label) {
  const labels: Record<string, string> = {
    title: l("Title", "标题"),
    description: l("Description", "描述"),
    location: l("Location", "地点"),
    reminders: l("Event reminders", "日程提醒"),
    free: l("Availability", "忙闲状态"),
    when: l("Time or recurrence", "时间或重复规则"),
    event: l("Edit / deletion", "修改与删除"),
    "series / exceptions": l("Series and occurrence", "系列与单次例外"),
  };
  if (path.startsWith("event.")) return labels[path.slice(6)] ?? path;
  return labels[path] ?? path;
}
export function DedicatedSettings({
  target,
  busy,
  l,
  send,
  formatDate,
}: {
  target?: DedicatedCalendar | null;
  busy: boolean;
  l: Label;
  send: (cmd: SyncCommand) => void;
  formatDate: (s: string) => string;
}) {
  const links = target?.mappings ?? [],
    failed = links.filter((m) => m.state === "failed"),
    conflicts = links.filter((m) => m.state === "conflict");
  return (
    <section
      className="sync-settings"
      aria-label={l("Dedicated calendar", "专属日历")}
    >
      <h3>{l("Two-way sync", "双向同步")}</h3>
      {target?.accountMismatch ? (
        <p role="alert">
          {l(
            "Reconnect the Google account that owns the dedicated calendar.",
            "请重新连接拥有专属日历的 Google 账户。",
          )}
        </p>
      ) : !target?.calendarId ? (
        <>
          <p>
            {l(
              "Use a separate calendar for Fieldwork time blocks and selected events.",
              "专属日历用于科研时间块及你勾选的普通日程。",
            )}
          </p>
          <button
            disabled={busy}
            className="secondary"
            onClick={() => {
              if (
                confirm(
                  l(
                    "Create a dedicated Fieldwork calendar in the connected Google account?",
                    "在已连接的 Google 账户中新建 Fieldwork 专属辅助日历？",
                  ),
                )
              )
                send({ operation: "create", confirmed: true });
            }}
          >
            {target?.provisioning
              ? l("Recover calendar binding", "恢复日历绑定")
              : l("Create dedicated calendar", "创建专属日历")}
          </button>
        </>
      ) : (
        <>
          <strong>{target.name}</strong> ·{" "}
          {target.enabled ? l("Enabled", "已启用") : l("Paused", "已暂停")}
          <p>
            {l("Last successful sync", "上次成功同步")} ·{" "}
            {target.lastSuccess
              ? formatDate(target.lastSuccess)
              : l("Awaiting first sync", "等待首次同步")}
          </p>
          <p>
            {l("Pending", "待同步")}{" "}
            {links.filter((m) => m.state === "pending").length} ·{" "}
            {l("Conflicts", "冲突")} {conflicts.length} · {l("Failed", "失败")}{" "}
            {failed.length}
          </p>
          <div className="google-actions">
            <button
              className="primary"
              disabled={busy || !target.enabled}
              onClick={() => send({ operation: "sync" })}
            >
              {l("Sync now", "立即同步")}
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                send({ operation: target.enabled ? "pause" : "enable" })
              }
            >
              {target.enabled
                ? l("Pause sync", "暂停同步")
                : l("Resume sync", "恢复同步")}
            </button>
            {failed.length > 0 && (
              <button
                className="secondary"
                disabled={busy || !target.enabled}
                onClick={() => send({ operation: "sync" })}
              >
                {l("Retry failed changes", "重试失败的更改")}
              </button>
            )}
          </div>
          {target.error && (
            <p role="alert">
              {l("Last sync error", "上次同步错误")} · {target.error}
            </p>
          )}
          {failed.map((m) => (
            <p key={m.blockId} role="alert">
              {l("Event", "日程")} {m.blockId.slice(0, 8)} · {m.error}
            </p>
          ))}
          {conflicts.map(
            (m) =>
              m.conflict &&
              m.version && (
                <article className="sync-conflict" key={m.blockId}>
                  <h4>
                    {l("Resolve conflict", "处理冲突")} ·{" "}
                    {m.conflict.fields
                      .map((f) => conflictField(f, l))
                      .join(", ")}
                  </h4>
                  <div className="sync-versions">
                    <div>
                      <small>Fieldwork</small>
                      <Version v={m.conflict.local} l={l} />
                    </div>
                    <div>
                      <small>Google Calendar</small>
                      <Version v={m.conflict.google} l={l} />
                    </div>
                  </div>
                  <div className="google-actions">
                    {(["local", "google", "later"] as const).map((choice) => (
                      <button
                        className="secondary"
                        key={choice}
                        disabled={busy || !target.enabled}
                        onClick={() =>
                          send({
                            operation: "resolve",
                            blockId: m.blockId,
                            version: m.version!,
                            choice,
                          })
                        }
                      >
                        {choice === "local"
                          ? l("Keep Fieldwork version", "保留 Fieldwork 版本")
                          : choice === "google"
                            ? l(
                                "Keep Google Calendar version",
                                "保留 Google 日历版本",
                              )
                            : l("Resolve later", "稍后处理")}
                      </button>
                    ))}
                  </div>
                </article>
              ),
          )}
        </>
      )}
    </section>
  );
}
