import { createClient } from "@supabase/supabase-js";
import {
  assistant,
  AssistantError,
  personalPlanOnly,
  webProposal,
} from "./assistant.ts";

const limit = 48 * 1024;
const prod = "https://fieldwork-personal-beta.netlify.app";
const qa = "https://mfpaslmieuhdradwvynv.supabase.co";
type Configuration = {
  url?: string;
  key?: string;
  enabled?: string;
  origin?: string;
  deployment?: string;
};
export function allowsAssistant(req: Request, cfg: Configuration) {
  const origin = req.headers.get("origin");
  const endpoint = new URL(req.url);
  // NextURL normalizes the loopback address to localhost. Still require
  // the browser's exact 127.0.0.1 Host, protocol and port in local QA.
  if (cfg.url === qa && !cfg.origin && endpoint.hostname === "localhost")
    endpoint.hostname = "127.0.0.1";
  if (
    !origin ||
    !cfg.key?.match(/^sb_publishable_[\w-]+$/) ||
    req.headers.get("host") !== endpoint.host ||
    origin !== endpoint.origin ||
    (req.headers.has("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin")
  )
    return false;
  if (cfg.url === qa)
    return (
      (!cfg.origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) ||
      (origin === cfg.origin &&
        /^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(origin) &&
        origin !== prod)
    );
  return (
    cfg.url === "https://mwqbkkzzgxjoddhlfzhc.supabase.co" &&
    cfg.enabled === "production" &&
    cfg.deployment === "production" &&
    origin === prod &&
    cfg.origin === prod
  );
}
function reply(status: number, body: unknown) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin, Authorization",
    },
  });
}
export async function packet(req: Request) {
  const stream = req.body?.getReader();
  if (!stream) throw new AssistantError("invalid_json");
  const bytes = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const { value, done } = await stream.read();
    if (done) break;
    if (size + value.length > limit) {
      await stream.cancel();
      throw new AssistantError("too_large");
    }
    bytes.set(value, size);
    size += value.length;
  }
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)),
    ) as unknown;
  } catch {
    throw new AssistantError("invalid_json");
  }
}

export async function handleAssistant(req: Request, cfg: Configuration) {
  if (req.method !== "POST" || !allowsAssistant(req, cfg))
    return reply(403, { error: "unavailable" });
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return reply(415, { error: "invalid_json" });
  if (Number(req.headers.get("content-length")) > limit)
    return reply(413, { error: "too_large" });
  const token = req.headers
    .get("authorization")
    ?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1];
  if (!token || token.length > 8192) return reply(401, { error: "sign_in" });
  try {
    const data = webProposal(await packet(req));
    if (cfg.url !== qa && data.action !== "read") personalPlanOnly(data);
    const db = createClient(cfg.url!, cfg.key!, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: auth, error } = await db.auth.getUser(token);
    if (error || !auth.user || auth.user.is_anonymous)
      return reply(401, { error: "sign_in" });
    return reply(200, await assistant(db, data, true));
  } catch (error) {
    if (error instanceof AssistantError)
      return reply(error.message === "too_large" ? 413 : 400, {
        error: error.message,
      });
    return reply(503, { error: "unavailable" });
  }
}
