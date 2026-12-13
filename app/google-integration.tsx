"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import {
  appCreatedScope,
  type GoogleCalendar,
  type JobCommand,
  type GoogleStatus,
  type SyncCommand,
} from "../lib/google-calendar";
import { DedicatedSettings } from "./google-sync-settings";
import type { Client } from "../lib/supabase";

type Status = GoogleStatus & { configured: boolean };
type Action =
  | "status"
  | "connect"
  | "connect-sync"
  | "refresh"
  | "selection"
  | "disconnect"
  | "job"
  | "bidirectional";
type Label = (en: string, zh: string) => string;
type Selection = Pick<GoogleCalendar, "id" | "visible" | "busy">[];

export function useGoogleIntegration(
  client: Client | null,
  owner: string,
  blockRevisions: string,
) {
  const [status, setStatus] = useState<Status | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const [revocationPending, setRevocationPending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const queuedAutomatic = useRef<"edit" | "foreground" | null>(null);
  const execute = useCallback(
    async (
      action: Action,
      selection?: Selection | SyncCommand | JobCommand,
    ) => {
      if (!client) return;
      if (controller.current) {
        if (
          action === "job" &&
          selection &&
          "operation" in selection &&
          (selection.operation === "edit" ||
            selection.operation === "foreground")
        )
          queuedAutomatic.current =
            queuedAutomatic.current === "foreground"
              ? "foreground"
              : selection.operation;
        return;
      }
      if (process.env.NEXT_PUBLIC_FIELDWORK_STATIC === "1") {
        setStatus({
          configured: false,
          connected: false,
          account: null,
          scopes: [],
          lastSync: null,
          error: null,
          calendars: [],
          events: [],
          windowStart: null,
          windowEnd: null,
        });
        return;
      }
      const request = new AbortController();
      controller.current = request;
      setPending(action);
      setError("");
      try {
        const {
          data: { session },
        } = await client.auth.getSession();
        if (!session || session.user.id !== owner) throw Error("session");
        const call = async (path: Action) => {
          const response = await fetch("/api/google/" + path, {
            method: path === "status" ? "GET" : "POST",
            headers: {
              Authorization: "Bearer " + session.access_token,
              "Content-Type": "application/json",
            },
            body:
              path === "selection"
                ? JSON.stringify({ calendars: selection })
                : path === "bidirectional" || path === "job"
                  ? JSON.stringify(selection)
                  : undefined,
            cache: "no-store",
            signal: request.signal,
          });
          const result = await response.json();
          if (!response.ok)
            throw Error(
              response.status === 401
                ? "session"
                : result.error || "request_failed",
            );
          return result;
        };
        const result = await call(action);
        if (action === "disconnect")
          setRevocationPending(result.revoked === false);
        if (action === "connect" || action === "connect-sync") {
          const destination = new URL(result.url);
          if (
            destination.origin !== "https://accounts.google.com" ||
            destination.pathname !== "/o/oauth2/v2/auth"
          )
            throw Error("request_failed");
          window.location.assign(destination.href);
        } else {
          const next = action === "status" ? result : await call("status");
          if (!request.signal.aborted) {
            setStatus(next);
            if (action === "bidirectional" || (action === "job" && result.ran))
              window.dispatchEvent(new Event("fieldwork-calendar-synced"));
          }
        }
      } catch (e) {
        if (!request.signal.aborted) {
          setError(e instanceof Error ? e.message : "request_failed");
          if (action !== "status" && action !== "connect") {
            // A write may have completed even if its response did not arrive.
            // Never keep showing external data after an uncertain disconnect.
            if (action === "disconnect" || action === "selection")
              setStatus(null);
          }
        }
      } finally {
        if (controller.current === request) {
          controller.current = null;
          setPending(null);
        }
      }
    },
    [client, owner],
  );
  useEffect(() => {
    const operation = queuedAutomatic.current;
    if (pending || !operation) return;
    queuedAutomatic.current = null;
    if (status?.job?.enabled && status.job.state !== "reconnect")
      void execute("job", { operation });
  }, [pending, status?.job?.enabled, status?.job?.state, execute]);
  const autoRef = useRef(false);
  autoRef.current = !!status?.job?.enabled;
  useEffect(() => {
    void execute("status");
    const reload = () => {
      if (document.visibilityState === "visible" && !autoRef.current)
        void execute("status");
    };
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    return () => {
      queuedAutomatic.current = null;
      controller.current?.abort();
      controller.current = null;
      window.removeEventListener("focus", reload);
      window.removeEventListener("online", reload);
    };
  }, [execute]);
  const auto = status?.job?.enabled && status.job.state !== "reconnect";
  useEffect(() => {
    if (!auto) return;
    const check = () => {
      if (document.visibilityState === "visible" && navigator.onLine)
        void execute("job", { operation: "foreground" });
    };
    const initial = setTimeout(check, 500);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [auto, execute]);
  const previous = useRef(blockRevisions);
  useEffect(() => {
    const changed = previous.current !== blockRevisions;
    previous.current = blockRevisions;
    if (!status?.dedicated?.calendarId || !changed) return;
    const timer = setTimeout(() => {
      if (auto) void execute("job", { operation: "edit" });
      else void execute("status");
    }, 450);
    return () => clearTimeout(timer);
  }, [execute, auto, status?.dedicated?.calendarId, blockRevisions]);
  return { status, pending, error, revocationPending, execute };
}

function CalendarChoices({
  calendars,
  disabled,
  save,
  l,
}: {
  calendars: GoogleCalendar[];
  disabled: boolean;
  save: (choices: Selection) => void;
  l: Label;
}) {
  const [choices, setChoices] = useState<Selection>(() =>
    calendars.map(({ id, visible, busy }) => ({ id, visible, busy })),
  );
  const changed = choices.filter(
    (item, index) =>
      item.visible !== calendars[index].visible ||
      item.busy !== calendars[index].busy,
  );
  return (
    <fieldset className="google-choices" disabled={disabled}>
      <legend>{l("Calendar selection", "选择日历")}</legend>
      <p>
        {l(
          "Choose which calendars to show and which busy events reduce available time.",
          "可分别选择展示日历，以及哪些日历的忙碌事件会占用可安排时间。",
        )}
      </p>
      {calendars.map((calendar, index) => (
        <div className="google-choice" key={calendar.id}>
          <strong>{calendar.name}</strong>
          {calendar.availabilityOnly ? (
            <small>
              {l(
                "This calendar shares availability only. Event reads require reader access.",
                "此日历只共享忙闲摘要；读取日程需要日历的阅读权限。",
              )}
            </small>
          ) : (
            <>
              {(["visible", "busy"] as const).map((field) => (
                <label key={field}>
                  <input
                    type="checkbox"
                    checked={choices[index][field]}
                    aria-label={
                      calendar.name +
                      " · " +
                      (field === "visible"
                        ? l("Show", "显示")
                        : l("Use for planning", "参与规划"))
                    }
                    onChange={(e) => {
                      const checked = e.currentTarget.checked;
                      setChoices((old) =>
                        old.map((item) =>
                          item.id === calendar.id
                            ? { ...item, [field]: checked }
                            : item,
                        ),
                      );
                    }}
                  />
                  {field === "visible"
                    ? l("Show", "显示")
                    : l("Use for planning", "参与规划")}
                </label>
              ))}
            </>
          )}
        </div>
      ))}
      {calendars.length > 0 && (
        <button
          className="secondary"
          disabled={changed.length === 0}
          onClick={() => save(changed)}
        >
          {l("Save selection", "保存选择")}
        </button>
      )}
    </fieldset>
  );
}

export function GoogleIntegration({
  integration,
  demo,
  callback,
  l,
}: {
  integration: ReturnType<typeof useGoogleIntegration>;
  demo: boolean;
  callback: string | null;
  l: Label;
}) {
  const { status, pending, error, revocationPending, execute } = integration;
  const disabled = !!pending;
  const date = (s: string) =>
    new Intl.DateTimeFormat(l("en-GB", "zh-CN"), {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Hong_Kong",
    }).format(new Date(s));
  const notices: Record<string, string> = {
    connected: l("Google account connected.", "Google 账户已连接。"),
    denied: l("Google authorization was cancelled.", "已取消 Google 授权。"),
    error: l(
      "Google could not complete authorization. Start a new connection.",
      "Google 授权未完成，请重新连接。",
    ),
  };
  const errors: Record<string, string> = {
    review_changed: l(
      "The calendar or connection changed. Reload and review the first sync again.",
      "日程或连接已更改。请刷新页面，重新核对首次同步范围。",
    ),
    session: l(
      "Your Fieldwork session expired. Sign in again.",
      "Fieldwork 会话已过期，请重新登录。",
    ),
    reconnect_required: l(
      "Google access expired or was revoked. Disconnect and connect again.",
      "Google 授权已过期或撤销。请重新授权同一账户。",
    ),
    connection_changed: l(
      "This connection changed elsewhere. Reload its status before retrying.",
      "连接已在其他位置更改。请重新读取状态再重试。",
    ),
    scope_mismatch: l(
      "Grant the calendar permissions for the connection mode you selected.",
      "请授予所选连接方式需要的日历权限。",
    ),
    not_configured: l(
      "The QA server still needs Google credentials.",
      "QA 服务端仍需配置 Google 凭据。",
    ),
  };
  return (
    <section
      className="card google-integration"
      aria-labelledby="integration-title"
    >
      <header className="cardhead">
        <h2 id="integration-title">
          <CalendarDays />
          {l("Integrations", "集成")}
        </h2>
      </header>
      <div className="google-heading">
        <h3>Google Calendar</h3>
        <small>
          {status?.scopes.includes(appCreatedScope)
            ? l("Dedicated calendar access", "已获专属日历权限")
            : l("Read-only", "只读")}
        </small>
      </div>
      {demo ? (
        <p>
          {l(
            "Sign in to a QA workspace to connect a Google test account.",
            "登录 QA 工作区后即可连接 Google 测试账户。",
          )}
        </p>
      ) : (
        <>
          {callback && notices[callback] && (
            <p role="status">{notices[callback]}</p>
          )}
          {pending && (
            <p role="status">
              {l("Contacting the calendar service…", "正在联系日历服务…")}
            </p>
          )}
          {revocationPending && (
            <p role="alert">
              {l(
                "Disconnected locally. Remove Fieldwork under Connections in your Google Account to confirm remote revocation.",
                "本地连接已清除。请在 Google 账户的「第三方连接」中移除 Fieldwork，确认远端授权也已撤销。",
              )}
            </p>
          )}
          {error && (
            <p role="alert">
              {errors[error] ??
                l(
                  "The request did not finish. Check the connection and reload the status.",
                  "请求未完成，请检查网络并重新读取连接状态。",
                )}{" "}
              <button
                className="secondary"
                disabled={disabled}
                onClick={() => execute("status")}
              >
                {l("Reload status", "重新读取状态")}
              </button>
            </p>
          )}
          {status && (
            <>
              <div className="setting">
                <span>{l("Connection", "连接状态")}</span>
                <strong>
                  {status.connected
                    ? l("Connected", "已连接")
                    : l("Disconnected", "未连接")}
                </strong>
              </div>
              {!status.configured && (
                <p>
                  {l(
                    "Google Calendar setup is pending on this QA server.",
                    "此 QA 服务端尚待配置 Google Calendar。",
                  )}
                </p>
              )}
              {status.connected ? (
                <>
                  <dl className="google-metadata">
                    <dt>{l("Connected account", "已连接账户")}</dt>
                    <dd dir="auto">{status.account}</dd>
                    <dt>{l("Granted permissions", "已授权权限")}</dt>
                    <dd>
                      {status.scopes.map((scope) => (
                        <div key={scope}>
                          {scope.replace(
                            "https://www.googleapis.com/auth/",
                            "",
                          )}
                        </div>
                      ))}
                    </dd>
                    <dt>{l("Last successful sync", "上次成功同步")}</dt>
                    <dd>
                      {status.lastSync
                        ? date(status.lastSync)
                        : l("Awaiting refresh", "等待刷新")}
                    </dd>
                    {status.windowStart && status.windowEnd && (
                      <>
                        <dt>
                          {l("Cached period (Hong Kong)", "缓存区间（香港）")}
                        </dt>
                        <dd>
                          {date(status.windowStart)} – {date(status.windowEnd)}
                        </dd>
                      </>
                    )}
                  </dl>
                  {status.job && (
                    <section
                      className="sync-settings"
                      aria-label={l("Automatic calendar sync", "自动日历同步")}
                    >
                      <h3>{l("Automatic calendar sync", "自动日历同步")}</h3>
                      <label>
                        <input
                          type="checkbox"
                          checked={status.job.enabled}
                          disabled={
                            (!!status.dedicated?.initialReview &&
                              !status.job.enabled) ||
                            disabled ||
                            (status.job.state === "reconnect" &&
                              !status.job.enabled)
                          }
                          onChange={(e) =>
                            execute("job", {
                              operation: "configure",
                              enabled: e.target.checked,
                            })
                          }
                        />{" "}
                        {l(
                          "Sync in the background every 15 minutes",
                          "每 15 分钟在后台同步",
                        )}
                      </label>
                      <dl className="google-metadata">
                        <dt>{l("Authorization", "授权状态")}</dt>
                        <dd>
                          {status.job.state === "reconnect"
                            ? l("Reconnect required", "需要重新授权")
                            : status.grant?.refreshExpiresAt
                              ? l(
                                  "Google reports expiry on ",
                                  "Google 提供的到期时间为 ",
                                ) + date(status.grant.refreshExpiresAt)
                              : l(
                                  "Connected · expiry not reported by Google",
                                  "已连接 · Google 未提供到期时间",
                                )}
                        </dd>
                        <dt>{l("Job status", "作业状态")}</dt>
                        <dd>
                          {
                            {
                              running: l("Running", "运行中"),
                              ready: l("Ready", "就绪"),
                              off: l("Off", "已关闭"),
                              retry: l("Retry scheduled", "等待重试"),
                              reconnect: l(
                                "Paused for authorization",
                                "等待授权",
                              ),
                            }[status.job.state]
                          }
                        </dd>
                        <dt>{l("Last successful job", "上次作业成功")}</dt>
                        <dd>
                          {status.job.lastSuccess
                            ? date(status.job.lastSuccess)
                            : "—"}
                        </dd>
                        <dt>{l("Local changes waiting", "本地更改待同步")}</dt>
                        <dd>
                          {status.job.pending
                            ? l("Yes", "有")
                            : l("None", "无")}
                        </dd>
                        <dt>{l("Last background run", "上次后台运行")}</dt>
                        <dd>
                          {status.job.lastBackground
                            ? date(status.job.lastBackground)
                            : "—"}
                        </dd>
                        <dt>{l("Last background success", "上次后台成功")}</dt>
                        <dd>
                          {status.job.lastBackgroundSuccess
                            ? date(status.job.lastBackgroundSuccess)
                            : "—"}
                        </dd>
                        {status.job.retryAt && (
                          <>
                            <dt>{l("Retry after", "下次可重试时间")}</dt>
                            <dd>{date(status.job.retryAt)}</dd>
                          </>
                        )}
                      </dl>
                      {status.job.error && (
                        <p role="alert">
                          {l("Sync error", "同步错误")} · {status.job.error}
                        </p>
                      )}
                      <div className="google-actions">
                        <button
                          className="secondary"
                          disabled={
                            disabled || status.job.state === "reconnect"
                          }
                          onClick={() =>
                            execute("job", { operation: "manual" })
                          }
                        >
                          {l("Sync / retry now", "立即同步或重试")}
                        </button>
                        <button
                          className="secondary"
                          disabled={disabled}
                          onClick={() =>
                            execute(
                              status.scopes.includes(appCreatedScope)
                                ? "connect-sync"
                                : "connect",
                            )
                          }
                        >
                          {l(
                            "Reconnect Google account",
                            "重新授权 Google 账户",
                          )}
                        </button>
                      </div>
                    </section>
                  )}
                  {status.scopes.includes(appCreatedScope) ? (
                    <DedicatedSettings
                      target={status.dedicated}
                      busy={disabled}
                      l={l}
                      send={(command) => execute("bidirectional", command)}
                      formatDate={date}
                    />
                  ) : (
                    <button
                      className="secondary"
                      disabled={disabled}
                      onClick={() => execute("connect-sync")}
                    >
                      {l(
                        "Authorize dedicated calendar sync",
                        "授权专属日历同步",
                      )}
                    </button>
                  )}
                  {status.error && (
                    <p role="alert">
                      {l(
                        "Sync error. Retry a manual refresh. If access has expired, reconnect the account.",
                        "同步失败。请手动刷新；若授权已失效，请断开后重新连接。",
                      )}
                    </p>
                  )}
                  <CalendarChoices
                    key={JSON.stringify(
                      status.calendars.map(({ id, visible, busy }) => [
                        id,
                        visible,
                        busy,
                      ]),
                    )}
                    calendars={status.calendars}
                    disabled={disabled}
                    l={l}
                    save={(list) => execute("selection", list)}
                  />
                  <div className="google-actions">
                    <button
                      className="primary"
                      disabled={disabled}
                      onClick={() => execute("refresh")}
                    >
                      {l("Refresh calendars", "手动刷新日历")}
                    </button>
                    <button
                      className="secondary"
                      disabled={disabled}
                      onClick={() => {
                        if (
                          confirm(
                            l(
                              "Revoke Google access and clear the read-only cache? Local events and the dedicated Google calendar will be kept. Reconnect the same account to resume.",
                              "撤销 Google 授权并清除只读缓存？本地日程和 Google 专属日历会保留。重新连接同一账户后可恢复同步。",
                            ),
                          )
                        )
                          void execute("disconnect");
                      }}
                    >
                      {l("Disconnect account", "断开账户")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    {l(
                      "Dedicated sync can create a secondary Google calendar and manage its events. You will confirm the target separately.",
                      "专属日历同步可创建 Google 辅助日历并管理其中的活动。授权后还需单独确认目标日历。",
                    )}
                  </p>
                  <div className="google-actions">
                    <button
                      className="primary"
                      disabled={disabled || !status.configured}
                      onClick={() => execute("connect")}
                    >
                      {l("Connect Google account", "连接 Google 账户")}
                    </button>
                    <button
                      className="secondary"
                      disabled={disabled || !status.configured}
                      onClick={() => execute("connect-sync")}
                    >
                      {l(
                        "Authorize dedicated calendar sync",
                        "授权专属日历同步",
                      )}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
