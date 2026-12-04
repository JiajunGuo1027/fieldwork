"use client";
import { useEffect, useRef } from "react";
import { getBrowserClient } from "../../../../lib/supabase";

export default function ConfirmGoogleConnection() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function finish() {
      const attempt = window.location.hash.slice(1);
      window.history.replaceState(null, "", window.location.pathname);
      const client = getBrowserClient();
      if (!client || !/^[A-Za-z0-9_-]{43}$/.test(attempt)) return false;
      const { data } = await client.auth.getSession();
      if (!data.session) return false;
      const response = await fetch("/api/google/complete", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + data.session.access_token,
          "X-Fieldwork-Attempt": attempt,
        },
      });
      return response.ok;
    }
    void finish()
      .catch(() => false)
      .then((ok) =>
        window.location.replace("/?google=" + (ok ? "connected" : "error")),
      );
  }, []);
  return (
    <main className="entry">
      <p role="status">
        <span lang="en">Confirming your Google Calendar connection…</span>
        <br />
        <span lang="zh">正在确认 Google Calendar 连接…</span>
      </p>
    </main>
  );
}
