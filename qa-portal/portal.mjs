// Only built for the standalone QA site. The main app and the portal share
// Fieldwork's validator, conflict checks and authenticated database functions.
import {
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
import { qaMail as email, qaSite, readProject, projectPreview } from "./project.mjs";

export const site = qaSite;
export const origin = "https://fieldwork-qa-assistant.netlify.app";
const url = "https://mfpaslmieuhdradwvynv.supabase.co";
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
    return reply(200, await readProject(db, cfg.project, input.day));
  }
  // No owner RPC, global search, application of plans, edits, or calendar actions.
  if (
    input.action === "preview" &&
    shape(input, ["action", "titles"]) &&
    Array.isArray(input.titles) &&
    input.titles.length >= 1 &&
    input.titles.length <= 5
  ) {
    const plan = await projectPreview(db, cfg.project, input.titles);
    const r = await assistant(
      db,
      webProposal(plan),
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
    if (e instanceof AssistantError && e.message === "invalid") return invalid();
    if (
      e instanceof AssistantError &&
      [
        "assistant_off",
        "workspace",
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
