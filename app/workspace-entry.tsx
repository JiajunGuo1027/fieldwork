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
  const lock = useRef(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    if (client) {
      setError("");
      snapshot(client)
        .then((d) => {
          if (current) setData(d);
        })
        .catch((e) => {
          if (current) setError(String(e));
        });
    }
    return () => {
      current = false;
    };
  }, [client, attempt]);
  async function run(
    change: () => Promise<void>,
    local: (d: Workspace) => Workspace,
  ) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (client) {
        await change();
        try {
          setData(await snapshot(client));
        } catch (e) {
          setData(null);
          throw e;
        }
      } else setData((d) => local(d!));
      return true;
    } catch (e) {
      setError(
        typeof e === "object" && e !== null && "message" in e
          ? String(e.message)
          : "保存失败，请重新读取以核对状态。",
      );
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
          <p role="status">{error || "正在读取数据…"}</p>
          {error && (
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
        leave={leave}
      />
      {error && (
        <div role="alert" className="saveerror">
          {error}{" "}
          <button
            onClick={() => {
              setData(null);
              setAttempt(attempt + 1);
            }}
          >
            重新读取
          </button>
        </div>
      )}
    </>
  );
}
