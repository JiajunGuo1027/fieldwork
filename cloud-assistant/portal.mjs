// Standalone browser gateway. Only the server receives Auth credentials.
// Never import the admin client, owner tables, or Google credentials here.
import {
  createHash,
  createHmac,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import {
  assistant,
  AssistantError,
  deviceProposal,
  personalPlanOnly,
} from "../lib/server/assistant.ts";
import { packet } from "../lib/server/assistant-web.ts";

import {
  qaSite,
  qaMail,
  projectPreview,
  readProject,
} from "../qa-portal/project.mjs";

export { qaSite };
const targets = {
  qa: {
    url: "https://mfpaslmieuhdradwvynv.supabase.co",
    origin: "https://fieldwork-qa-assistant.netlify.app",
  },
  personal: {
    url: "https://mwqbkkzzgxjoddhlfzhc.supabase.co",
    origin: "https://fieldwork-assistant.netlify.app",
  },
};
const cookie = "__Host-fw_gateway";
const life = 30 * 86400;
const id = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const auth = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
};
const generic = new Set([
  "assistant_off",
  "device_limit",
  "device_inactive",
  "sign_in",
  "read_only",
]);
const bytes = (s) => Buffer.from(s, "hex");
const sha = (s) => createHash("sha256").update(s).digest();
const exact = (q, keys) =>
  q &&
  typeof q === "object" &&
  !Array.isArray(q) &&
  Object.keys(q).length === keys.length &&
  keys.every((k) => Object.hasOwn(q, k));
function settings(encoded, siteId, context) {
  const limited = siteId === qaSite;
  if (!encoded || context !== (limited ? "qa-preview" : "production")) return;
  let o = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  let project;
  if (limited) {
    // Preserve the original QA-only account and project binding. A separate
    // key and cookie format prevent interchange with the legacy deployment.
    if (
      !exact(o, ["project", "key", "user", "seal"]) ||
      !id.test(o.project) || !/^[a-f0-9]{64}$/.test(o.seal)
    ) return;
    project = o.project;
    o = {
      site: qaSite, environment: "qa", key: o.key, user: o.user,
      emailHash: sha(qaMail).toString("hex"),
      seal: createHmac("sha256", bytes(o.seal))
        .update("fieldwork.qa.paired-preview.v1").digest("hex"),
    };
  }
  if (
    !exact(o, ["environment", "site", "key", "user", "emailHash", "seal"]) ||
    !Object.hasOwn(targets, o.environment) ||
    !id.test(o.site) ||
    o.site !== siteId ||
    !id.test(o.user) ||
    !/^sb_publishable_[\w-]+$/.test(o.key) ||
    !/^[a-f0-9]{64}$/.test(o.seal) ||
    !/^[a-f0-9]{64}$/.test(o.emailHash)
  )
    return;
  const t = targets[o.environment];
  return {
    ...o,
    ...t,
    project,
    seal: bytes(o.seal),
    aad: Buffer.from([cookie, t.origin, o.site, o.user, "v1"].join("|")),
  };
}
function encode(cfg, session) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cfg.seal, iv);
  cipher.setAAD(cfg.aad);
  const s = Buffer.concat([
    iv,
    cipher.update(JSON.stringify(session)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
  if (s.length > 3840) throw Error();
  return s;
}
function decode(cfg, req) {
  const raw = req.headers
    .get("cookie")
    ?.split(/;\s*/)
    .filter((x) => x.startsWith(cookie + "="));
  if (raw?.length !== 1) return;
  const text = raw[0].slice(cookie.length + 1);
  if (!text || text.length > 3840 || !/^[\w-]+$/.test(text)) return;
  try {
    const b = Buffer.from(text, "base64url");
    if (b.toString("base64url") !== text) return;
    const d = createDecipheriv("aes-256-gcm", cfg.seal, b.subarray(0, 12));
    d.setAAD(cfg.aad);
    d.setAuthTag(b.subarray(-16));
    const s = JSON.parse(
      Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString(
        "utf8",
      ),
    );
    if (s.until > Date.now() && s.access && s.refresh && s.ttl) return s;
  } catch {
    return;
  }
}
function reply(code, data, value, seconds = 0) {
  const h = {
    "Cache-Control": "private, no-store",
    "Netlify-CDN-Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    Vary: "Origin, Cookie",
  };
  if (value !== undefined)
    h["Set-Cookie"] =
      cookie +
      "=" +
      value +
      "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" +
      Math.max(0, Math.min(life, Math.floor(seconds)));
  return Response.json(data, { status: code, headers: h });
}
const denied = (error = "sign_in") => reply(401, { error }, "");
const closed = () => reply(403, { error: "unavailable" });
const bad = () => reply(400, { error: "invalid_input" });
const down = () => reply(503, { error: "unavailable" });
function credentials(session, until = Date.now() + life * 1000) {
  if (
    !session?.access_token ||
    !session.refresh_token ||
    !Number.isInteger(session.expires_at)
  )
    throw Error();
  return {
    access: session.access_token,
    refresh: session.refresh_token,
    ttl: session.expires_at * 1000,
    until,
  };
}
async function handle(req, cfg) {
  const u = new URL(req.url);
  if (
    !cfg ||
    u.origin !== cfg.origin ||
    u.pathname !== "/.netlify/functions/assistant" ||
    u.search ||
    req.method !== "POST" ||
    (req.headers.has("host") && req.headers.get("host") !== u.host) ||
    req.headers.get("origin") !== cfg.origin ||
    req.headers.get("sec-fetch-site") !== "same-origin" ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    req.headers.has("authorization")
  )
    return closed();
  if (Number(req.headers.get("content-length")) > 49152)
    return reply(413, { error: "too_large" });
  const input = await packet(req);
  if (!input || typeof input.action !== "string") return bad();
  const account = (user) =>
    user?.id === cfg.user &&
    user.email_confirmed_at &&
    !user.is_anonymous &&
    !user.factors?.some((f) => f.status === "verified") &&
    timingSafeEqual(sha(user.email.trim().toLowerCase()), bytes(cfg.emailHash));
  const client = (token) =>
    createClient(cfg.url, cfg.key, {
      auth,
      ...(token
        ? { global: { headers: { Authorization: "Bearer " + token } } }
        : {}),
    });
  const login = input.action === "login",
    logout = input.action === "logout";
  if (
    !login &&
    !(
      ["status", "logout"].includes(input.action) && exact(input, ["action"])
    ) &&
    !(
      input.action === "assistant" &&
      exact(input, ["action", "request", "device"])
    )
  )
    return bad();
  let s = decode(cfg, req),
    rotated = false;
  if (login) {
    if (s) return reply(409, { error: "already_signed_in" });
    if (
      !exact(input, ["action", "agent", "email", "password"]) ||
      !["Dot", "Work"].includes(input.agent) ||
      typeof input.email !== "string" ||
      typeof input.password !== "string" ||
      !input.password ||
      input.password.length > 256 ||
      !timingSafeEqual(
        sha(input.email.trim().toLowerCase()),
        bytes(cfg.emailHash),
      )
    )
      return denied();
    const loginClient = client();
    const { data, error } = await loginClient.auth.signInWithPassword({
      email: input.email.trim().toLowerCase(),
      password: input.password,
    });
    if (error || !data.session || !account(data.user)) {
      if (data.session) await loginClient.auth.signOut({ scope: "local" });
      return error?.status === 429
        ? reply(429, { error: "limited" })
        : denied();
    }
    s = credentials(data.session, cfg.project ? Date.now() + 86_400_000 : undefined);
  } else {
    if (!s) return logout ? reply(200, { state: "logged_out" }, "") : denied();
    if (s.ttl - Date.now() <= 90000) {
      const { data, error } = await client().auth.refreshSession({
        refresh_token: s.refresh,
      });
      if (error || !data.session || !account(data.user))
        return error?.status >= 500 ||
          error?.status === 429 ||
          error?.status === 0
          ? down()
          : denied();
      s = { ...credentials(data.session, s.until), grantEnd: s.grantEnd, queried: s.queried };
      rotated = true;
    }
  }
  // If the provider rotated the refresh token before a transient failure,
  // preserve that replacement without granting data or extending access.
  const transient = () =>
    rotated && !logout
      ? reply(
          503,
          { error: "unavailable" },
          encode(cfg, s),
          (Math.min(s.until, s.grantEnd ?? s.until) - Date.now()) / 1000,
        )
      : down();
  const db = client(s.access);
  const { data, error } = await db.auth.getUser(s.access);
  if (error || !account(data.user))
    return error?.status >= 500 || error?.status === 429 || error?.status === 0
      ? transient()
      : denied();
  const endAuth = () =>
    fetch(cfg.url + "/auth/v1/logout?scope=local", {
      method: "POST",
      headers: { apikey: cfg.key, Authorization: "Bearer " + s.access },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
  const r = await db.rpc(
    "assistant_device",
    login
      ? { action: "request", agent_name: input.agent }
      : { action: logout ? "revoke" : "status" },
  );
  if (logout) {
    const ended = await endAuth();
    return r.error && !ended?.ok
      ? reply(503, { error: "check_revoke" }, "")
      : reply(200, { state: "logged_out" }, "");
  }
  if (r.error) {
    if (login || generic.has(r.error.message)) await endAuth();
    return generic.has(r.error.message) ? denied(r.error.message) : transient();
  }
  const device = r.data;
  if (
    !device ||
    !["pending", "read", "review", "routine"].includes(device.state) ||
    !(Date.parse(device.expires) > Date.now())
  )
    return denied();
  s.grantEnd = Math.min(s.until, Date.parse(device.expires));
  const send = (status, body) =>
    reply(status, body, encode(cfg, s), (s.grantEnd - Date.now()) / 1000);
  const status = {
    ...device,
    // Even an owner who chooses a broader grant cannot enable unattended
    // changes through the public QA site.
    ...(cfg.project ? {
      projectPreview: true,
      state: device.state === "routine" ? "review" : device.state,
    } : {}),
    environment: cfg.environment,
    expires: new Date(
      Math.min(s.until, Date.parse(device.expires)),
    ).toISOString(),
  };
  if (login || input.action === "status") return send(200, status);
  if (input.device !== device.code)
    return send(409, { error: "session_changed" });
  if (device.state === "pending")
    return send(403, { error: "approval_required" });
  try {
    if (cfg.project) {
      const req = input.request;
      if (req?.action === "read" && exact(req, ["action", "day"]) &&
        typeof req.day === "string" && /^\d{4}-\d\d-\d\d$/.test(req.day)) {
        const result = await readProject(db, cfg.project, req.day);
        // A QA receipt must follow an actual authenticated query in this
        // session. Old transcript values alone cannot pass the power-off test.
        s.queried = Date.now();
        return send(200, {device: status, result: {
          ...result, queriedAt: new Date(s.queried).toISOString(),
        }});
      }
      if (status.state === "read") return send(403, {error: "read_only"});
      if (req?.action !== "preview" || !exact(req, ["action", "title"]))
        return send(403, {error: "preview_only"});
      if (!s.queried || s.queried > Date.now() || Date.now() - s.queried > 600_000)
        return send(409, {error: "query_first"});
      const plan = await projectPreview(db, cfg.project, [req.title]);
      const q = deviceProposal({...plan, sourceType: "external"}, "review");
      const result = await assistant(db, q, true);
      return send(200, {device: status, result: {
        state: result.state,
        receipt: result.batch.slice(0, 8),
        replayed: result.replayed,
      }});
    }
    const q = deviceProposal(input.request, device.state);
    if (q.action !== "read" && cfg.environment === "personal")
      personalPlanOnly(q);
    const result = await assistant(db, q, true);
    // Only a successful workspace read counts as activity. No background
    // keepalive, extension on token rotation, or retry of a committed write.
    if (
      q.action === "read" && device.rolling === true &&
      device.agent === "Dot" && device.state === "routine"
    ) {
      const renewed = await db.rpc("assistant_device", {
        action: "activity",
        agent_name: device.code,
      });
      if (renewed.error)
        return generic.has(renewed.error.message)
          ? denied(renewed.error.message)
          : transient();
      const next = renewed.data;
      const now = Date.now();
      if (
        !next?.rolling || next.agent !== device.agent ||
        next.code !== device.code || next.state !== device.state ||
        !(Date.parse(next.expires) > now)
      )
        return denied();
      s.until = s.grantEnd = Math.min(Date.parse(next.expires), now + life * 1000);
      status.expires = new Date(s.grantEnd).toISOString();
    }
    return send(200, { device: status, result });
  } catch (e) {
    if (e instanceof AssistantError) {
      if (["device_inactive", "sign_in", "assistant_off"].includes(e.message))
        return denied(e.message);
      return send(e.message === "read_only" ? 403 : 400, { error: e.message });
    }
    return rotated ? send(503, { error: "unavailable" }) : down();
  }
}

export async function portal(request, siteId, encoded, context) {
  try {
    return await handle(request, settings(encoded, siteId, context));
  } catch (err) {
    if (err instanceof AssistantError)
      return reply(err.message === "too_large" ? 413 : 400, {
        error: err.message,
      });
    return down();
  }
}
