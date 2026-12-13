// Only built for the standalone QA site. The main app and the portal share
// Fieldwork's validator, conflict checks and authenticated database functions.
import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import {
  assistant,
  AssistantError,
  webProposal,
} from "../lib/server/assistant.ts";
import { localInput } from "../lib/calendar.ts";

export const site = "c2622738-0408-4dfd-b394-d2c6c5afbfd3";
export const origin = "https://fieldwork-qa-assistant.netlify.app";
const url = "https://mfpaslmieuhdradwvynv.supabase.co";
const email = "fieldwork-qa-regression-b@example.test";
const cookie = "__Host-fw_qa";
const age = 30 * 60;
const aad = Buffer.from(origin + "|" + site + "|v1");
const auth = {
  persistSession: false,
  detectSessionInUrl: false,
  autoRefreshToken: false,
};
const id = /^[0-9a-f-]{36}$/i;
function seal(key, token, expires) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify({ token, expires })),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
}
function unseal(key, req) {
  try {
    const raw = req.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((pair) => pair.startsWith(cookie + "="))
      ?.slice(cookie.length + 1);
    if (!raw || raw.length > 3900) return;
    const b = Buffer.from(raw, "base64url");
    const cipher = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    cipher.setAAD(aad);
    cipher.setAuthTag(b.subarray(-16));
    const v = JSON.parse(
      Buffer.concat([
        cipher.update(b.subarray(12, -16)),
        cipher.final(),
      ]).toString(),
    );
    if (v.expires > Date.now()) return v.token;
  } catch {
    return;
  }
}
function reply(status, body, value) {
  const headers = {
    "Cache-Control": "private, no-store",
    "Netlify-CDN-Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  };
  if (value !== undefined)
    headers["Set-Cookie"] =
      cookie +
      "=" +
      value +
      "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" +
      (value ? age : 0);
  return Response.json(body, { status, headers });
}
const denied = () => reply(401, { error: "sign_in" }, "");
const invalid = () => reply(400, { error: "invalid" });
function shape(v, keys) {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k))
  );
}
function requireSettings(encoded) {
  const cfg = JSON.parse(Buffer.from(encoded, "base64url").toString());
  if (
    !/^sb_publishable_[\w-]+$/.test(cfg.key) ||
    !id.test(cfg.user) ||
    !id.test(cfg.project) ||
    !/^[0-9a-f]{64}$/.test(cfg.seal)
  )
    throw Error();
  return { ...cfg, seal: Buffer.from(cfg.seal, "hex") };
}

async function handle(req, siteId, settings) {
  const address = new URL(req.url);
  if (
    siteId !== site ||
    address.origin !== origin ||
    address.search ||
    req.method !== "POST" ||
    req.headers.get("origin") !== origin ||
    req.headers.get("sec-fetch-site") !== "same-origin" ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return reply(403, { error: "denied" });
  if (Number(req.headers.get("content-length")) > 4096) return invalid();
  const raw = await req.text();
  if (Buffer.byteLength(raw) > 4096) return invalid();
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return invalid();
  }
  if (!input || typeof input.action !== "string") return invalid();
  const cfg = requireSettings(settings);
  const account = (user) =>
    user?.id === cfg.user &&
    user.email === email &&
    !user.is_anonymous &&
    !!user.email_confirmed_at;
  if (
    input.action === "login" &&
    shape(input, ["action", "email", "password"])
  ) {
    if (
      typeof input.email !== "string" ||
      input.email.trim().toLowerCase() !== email ||
      typeof input.password !== "string" ||
      !input.password ||
      input.password.length > 256
    )
      return denied();
    const db = createClient(url, cfg.key, { auth });
    const { data, error } = await db.auth.signInWithPassword({
      email,
      password: input.password,
    });
    if (error || !data.session || !account(data.user)) return denied();
    const session = seal(
      cfg.seal,
      data.session.access_token,
      Math.min(Date.now() + age * 1000, data.session.expires_at * 1000),
    );
    if (session.length > 3900) throw Error();
    return reply(200, { ok: true }, session);
  }
  const token = unseal(cfg.seal, req);
  if (input.action === "logout" && shape(input, ["action"])) {
    if (token)
      await fetch(url + "/auth/v1/logout?scope=local", {
        method: "POST",
        headers: { apikey: cfg.key, authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    return reply(200, { ok: true }, "");
  }
  if (!token) return denied();
  const db = createClient(url, cfg.key, {
    auth,
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const check = await db.auth.getUser(token);
  if (check.error || !account(check.data.user)) return denied();
  if (
    input.action === "read" &&
    shape(input, ["action", "day"]) &&
    typeof input.day === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(input.day)
  ) {
    const { records } = await assistant(db, { action: "read", day: input.day });
    const project = records.find(
      (r) => r.kind === "project" && r.id === cfg.project,
    );
    if (!project || project.title !== "海岸观测")
      return reply(409, { error: "workspace" });
    const items = records.filter(
      (r) =>
        ["task", "milestone"].includes(r.kind) && r.project_id === project.id,
    );
    const tasks = items.filter((r) => r.kind === "task");
    const label = (k) => items.find((r) => r.id === k)?.title;
    const blocks = records.filter(
      (r) =>
        r.kind === "block" &&
        !r.google_sync &&
        tasks.some((t) => t.id === r.task_id),
    );
    return reply(200, {
      project: project.title,
      tasks: tasks.map((t) => ({
        title: t.title,
        parent: label(t.parent_id),
        milestone: label(t.milestone_id),
        priority: t.priority,
        due: t.due_at ? localInput(t.due_at).replace("T", " ") : t.due,
        minutes: t.estimated_minutes,
        status: t.status,
      })),
      blocks: blocks.map((b) => ({
        title: b.title,
        start: localInput(b.starts_at),
        end: localInput(b.ends_at),
      })),
    });
  }
  // No owner RPC, global search, application of plans, edits, or calendar actions.
  if (
    input.action === "preview" &&
    shape(input, ["action", "titles"]) &&
    Array.isArray(input.titles) &&
    input.titles.length >= 1 &&
    input.titles.length <= 5
  ) {
    if (
      input.titles.some(
        (t) =>
          typeof t !== "string" ||
          !t.trim() ||
          t.length > 80 ||
          /[\x00-\x1f\x7f<>]/.test(t),
      )
    )
      return invalid();
    const titles = input.titles.map((t) => t.trim().normalize("NFKC"));
    if (new Set(titles).size !== titles.length) return invalid();
    const { records } = await assistant(db, {
      action: "read",
      kind: "project",
    });
    if (!records.some((r) => r.id === cfg.project && r.title === "海岸观测"))
      return reply(409, { error: "workspace" });
    const changes = titles.map((title) => ({
      kind: "task",
      key:
        "portal." +
        createHash("sha256")
          .update(cfg.project + "|" + title)
          .digest("hex"),
      fields: { title, project_id: cfg.project },
      certain: true,
      evidence: "独立 QA 网页提交的模拟任务，仅供本人审核。",
    }));
    const r = await assistant(
      db,
      webProposal({ action: "preview", source: "独立 QA · 海岸观测", changes }),
      true,
    );
    return reply(200, {
      receipt: r.batch.slice(0, 8),
      state: r.state,
      replayed: r.replayed,
      count: r.items.length,
    });
  }
  return invalid();
}
export async function portal(req, siteId, settings) {
  try {
    return await handle(req, siteId, settings);
  } catch (e) {
    if (
      e instanceof AssistantError &&
      [
        "assistant_off",
        "duplicate_task",
        "pending_source",
        "stale_preview",
        "sensitive_input",
        "source_already_imported",
      ].includes(e.message)
    )
      return reply(409, { error: e.message });
    return reply(503, { error: "unavailable" });
  }
}
