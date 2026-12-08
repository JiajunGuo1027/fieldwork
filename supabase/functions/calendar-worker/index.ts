import { createClient } from "@supabase/supabase-js";
import {
  googleConfig,
  localCallback,
  qaUrl,
  productionCallback,
  productionDb,
} from "../../../lib/server/google-auth.ts";
import { googleStore } from "../../../lib/server/google-store.ts";
import { runCalendarJob } from "../../../lib/server/google-job.ts";

// Kept explicit so the same portable engine is typechecked in the Next build.
declare const Deno: {
  env: { get: (name: string) => string | undefined };
  serve: (handler: (req: Request) => Promise<Response>) => void;
};
const reply = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });
Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405);
  const ticket = /^Bearer ([0-9a-f]{64})$/.exec(
    req.headers.get("authorization") ?? "",
  )?.[1];
  if (!ticket) return reply(401);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const production = Deno.env.get("FIELDWORK_WORKER_ENV") === "production";
  if (url !== (production ? productionDb : qaUrl) || !key) return reply(503);
  const deadline = AbortSignal.timeout(85_000);
  const admin = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: init?.signal
            ? AbortSignal.any([deadline, init.signal])
            : deadline,
        }),
    },
  });
  try {
    const claimed = await admin.rpc("claim_calendar_tick", { ticket });
    if (claimed.error) return reply(503);
    if (claimed.data !== true) return reply(401);
    const config = googleConfig({
      FIELDWORK_GOOGLE_ENV: production ? "production" : "qa",
      NEXT_PUBLIC_SUPABASE_URL: url,
      GOOGLE_REDIRECT_URI: production ? productionCallback : localCallback,
      GOOGLE_CLIENT_ID: Deno.env.get("GOOGLE_CLIENT_ID"),
      GOOGLE_CLIENT_SECRET: Deno.env.get("GOOGLE_CLIENT_SECRET"),
      GOOGLE_TOKEN_ENCRYPTION_KEY: Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY"),
    });
    if (!config) return reply(503);
    const due = await admin.rpc("google_due_calendar_jobs");
    if (due.error) return reply(503);
    const owner = due.data?.[0];
    if (owner)
      await runCalendarJob(config, owner, googleStore(admin, owner), "cron");
    return reply(204);
  } catch {
    return reply(503);
  }
});
