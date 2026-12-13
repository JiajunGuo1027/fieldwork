"use client";
import { useEffect, useState, useRef } from "react";
import type { Session } from "@supabase/supabase-js";
import { Activity } from "lucide-react";
import {
  getBrowserClient,
  configured,
  snapshot,
  type Client,
} from "../lib/supabase";
import { demoWorkspace, type Workspace } from "../lib/workspace";
import Dashboard from "./dashboard";

export function Entry() {
  const [client] = useState(getBrowserClient);
  const [session, setSession] = useState<Session | null>(null),
    [ready, setReady] = useState(false),
    [demo, setDemo] = useState(false);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!client) {
      setReady(true);
      return;
    }
    const { data } = client.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setReady(true);
      if (s) setDemo(false);
    });
    return () => data.subscription.unsubscribe();
  }, [client]);
  async function signOut() {
    if (!client) return;
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw Error(error.message);
  }
  if (demo || (ready && session && client))
    return (
      <Loader
        key={demo ? "demo" : session!.user.id}
        client={demo ? null : client}
        owner={demo ? "" : session!.user.id}
        exit={async () => {
          if (demo) setDemo(false);
          else await signOut();
        }}
      />
    );
  return (
    <main className="entry">
      <section className="card entrycard">
        <div className="brand">
          <span className="logo">
            <Activity />
          </span>
          Fieldwork
        </div>
        <h1>个人研究工作区</h1>
        {!ready ? (
          <p>正在检查会话…</p>
        ) : configured ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!client || busy) return;
              const f = new FormData(e.currentTarget);
              setBusy(true);
              setError("");
              try {
                const result = await client.auth.signInWithPassword({
                  email: String(f.get("email")).trim(),
                  password: String(f.get("password")),
                });
                if (result.error) throw result.error;
              } catch {
                setError("登录失败，请检查账号、密码和网络连接。");
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              邮箱
              <input
                name="email"
                type="email"
                required
                autoComplete="username"
              />
            </label>
            <label>
              密码
              <input
                type="password"
                name="password"
                required
                autoComplete="current-password"
              />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? "登录中…" : "登录"}
            </button>
          </form>
        ) : (
          <p>连接 Supabase 后即可登录并保存研究记录。配置步骤见项目 README。</p>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="secondary" onClick={() => setDemo(true)}>
          体验 Demo
        </button>
        <small>演示数据仅在当前页面有效。</small>
      </section>
    </main>
  );
}
function Loader({
  client,
  owner,
  exit,
}: {
  client: Client | null;
  owner: string;
  exit: () => Promise<void>;
}) {
  const [data, setData] = useState<Workspace | null>(() =>
      client ? null : demoWorkspace(),
    ),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const epoch = useRef(0),
    [online, setOnline] = useState(true),
    [saved, setSaved] = useState(false),
    [syncWarning, setSyncWarning] = useState(false),
    [readError, setReadError] = useState("");
  const lock = useRef(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    if (!client) return;
    let reading = false;
    const refresh = async () => {
      setOnline(navigator.onLine);
      if (reading || lock.current || !navigator.onLine || document.hidden)
        return;
      reading = true;
      const seq = epoch.current;
      try {
        const next = await snapshot(client);
        if (current && seq === epoch.current) {
          setData(next);
          setReadError("");
          setSyncWarning(false);
        }
      } catch (e) {
        if (current && seq === epoch.current) {
          setSyncWarning(true);
          setReadError(String(e));
        }
      } finally {
        reading = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("fieldwork-calendar-synced", refresh);
    window.addEventListener("fieldwork-assistant-refresh", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("fieldwork-calendar-synced", refresh);
      window.removeEventListener("fieldwork-assistant-refresh", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [client, attempt]);
  async function run(
    change: () => Promise<void>,
    local: (d: Workspace) => Workspace,
  ) {
    if (lock.current) return false;
    if (client && !navigator.onLine) {
      setOnline(false);
      setError(
        data?.preferences.locale === "zh"
          ? "已离线。请联网后重试。"
          : "Offline. Reconnect before saving.",
      );
      return false;
    }
    epoch.current++;
    lock.current = true;
    setSaved(false);
    setBusy(true);
    setError("");
    try {
      if (client) {
        await change();
        try {
          setData(await snapshot(client));
        } catch (e) {
          setSyncWarning(true);
          setError(
            data?.preferences.locale === "zh"
              ? "写入已返回成功，但刷新失败。请重新读取后核对。"
              : "Write acknowledged, but refresh failed. Reload to verify.",
          );
          setAttempt((n) => n + 1);
          return true;
        }
      } else setData((d) => local(d!));
      setSaved(true);
      setSyncWarning(false);
      return true;
    } catch (e) {
      setError(
        typeof e === "object" && e !== null && "message" in e
          ? String(e.message)
          : "保存失败，请重新读取以核对状态。",
      );
      setAttempt((n) => n + 1);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function leave() {
    try {
      await exit();
    } catch (e) {
      setError(String(e));
    }
  }
  if (!data)
    return (
      <section className="entry">
        <div className="card">
          <h1>个人研究工作区</h1>
          <p role="status">
            {error ||
              readError ||
              (!online ? "离线，联网后会自动读取。" : "正在读取数据…")}
          </p>
          {(error || readError) && (
            <button
              className="secondary"
              onClick={() => setAttempt(attempt + 1)}
            >
              重新读取
            </button>
          )}
          <button className="secondary" onClick={leave}>
            退出
          </button>
        </div>
      </section>
    );
  return (
    <>
      <Dashboard
        data={data}
        client={client}
        owner={owner}
        run={run}
        busy={busy}
        syncStatus={
          !client
            ? ""
            : !online
              ? data.preferences.locale === "zh"
                ? "离线 · 显示最近读取的数据"
                : "Offline · showing last snapshot"
              : syncWarning
                ? data.preferences.locale === "zh"
                  ? "等待刷新"
                  : "Refresh pending"
                : saved
                  ? data.preferences.locale === "zh"
                    ? "已保存"
                    : "Saved"
                  : ""
        }
        leave={leave}
      />
      {(error || readError) && (
        <div role="alert" className="saveerror">
          {error || readError}{" "}
          <button
            onClick={() => {
              setError("");
              setAttempt(attempt + 1);
            }}
          >
            {data.preferences.locale === "zh" ? "重新读取" : "Reload"}
          </button>
        </div>
      )}
    </>
  );
}
