// Explicit, QA-only. No event writes. Never interpret an External grant as a Personal grant.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { loadQA } from "./cloud/profile.ts";
import {
  googleConfig,
  googleScopes,
  grantMetadata,
  validGoogleAccess,
} from "../lib/server/google-auth.ts";
import { appCreatedScope } from "../lib/google-calendar.ts";
import { googleStore } from "../lib/server/google-store.ts";
import { googleRequest, verifyTarget } from "../lib/server/google-target.ts";

const file = "private/phase4d-external-1212.json";
const fingerprint = (...values) =>
  createHash("sha256").update(JSON.stringify(values)).digest("hex");
const mode = process.argv[2];
let step = "profile";
function check(ok, reason) {
  if (!ok) {
    step = reason;
    throw Error("guard");
  }
}
try {
  const qa = loadQA(),
    env = parseEnv(readFileSync(".env.local", "utf8"));
  const config = googleConfig(env);
  check(
    ["--baseline", "--inspect", "--after-week"].includes(mode) &&
      !process.env.FIELDWORK_QA_PAIR &&
      config &&
      config.redirect === "http://127.0.0.1:3000/api/google/callback" &&
      env.NEXT_PUBLIC_SUPABASE_URL === qa.url &&
      qa.url === "https://mfpaslmieuhdradwvynv.supabase.co",
    "wrong-profile",
  );
  const options = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  };
  const db = createClient(qa.url, qa.key, options);
  const {
    data: { user },
  } = await db.auth.signInWithPassword(qa.credentials("A"));
  check(user?.email === qa.credentials("A").email, "qa-a");
  const store = googleStore(
    createClient(qa.url, env.SUPABASE_SECRET_KEY, options),
    user.id,
  );
  step = "grant";
  const session = await store.session();
  const meta = await grantMetadata(config, user.id, store);
  const s = await store.status(),
    t = await store.target("status");
  check(
    s.connected &&
      session &&
      t?.name === "Fieldwork QA 4B" &&
      t.calendarId &&
      !t.accountMismatch &&
      [...s.scopes].sort().join() ===
        [...googleScopes, appCreatedScope].sort().join(),
    "wrong-account-or-scope",
  );
  const issued = Date.parse(meta?.grantedAt),
    boundary = issued + 7 * 86400000;
  check(
    Math.floor(issued / 1000) ===
      Date.parse("2026-12-12T17:38:46+08:00") / 1000,
    "different-grant",
  );
  const later = mode === "--after-week";
  check(
    !later ||
      (Date.now() > boundary &&
        Date.now() >= Date.parse("2026-12-20T00:00:00+08:00")),
    "too-early",
  );
  const { data: row } = await db
    .from("scheduled_blocks")
    .select("id,starts_at,ends_at,task_id")
    .eq("owner_id", user.id)
    .eq("title", "FW4B QA · 4D Single 1213")
    .eq("google_sync", true)
    .single();
  const links = await store.mappings("status");
  const link = links.find((m) => m.blockId === row?.id);
  check(
    row &&
      !row.task_id &&
      link?.state === "synced" &&
      link.remoteId &&
      links.filter((m) => m.remoteId === link.remoteId).length === 1,
    "mapping",
  );
  const identity = fingerprint(
    config.clientId,
    user.id,
    session.generation,
    t.calendarId,
    issued,
  );
  const mapping = fingerprint(row.id, link.remoteId);
  if (mode !== "--baseline") {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    check(
      identity === saved.identity &&
        mapping === saved.mapping &&
        saved.captured < boundary,
      "baseline-mismatch",
    );
  } else check(Date.now() < boundary, "late-baseline");
  const job = await store.job("status");
  const background = !!(
    job.enabled &&
    t.enabled &&
    job.state === "ready" &&
    !job.pending &&
    !job.error &&
    Date.parse(job.lastBackgroundSuccess) > boundary &&
    Date.now() - Date.parse(job.lastBackgroundSuccess) < 35 * 60000
  );
  console.log({
    mode: "External In production (owner attested)",
    issued: meta.grantedAt,
    providerExpiry: meta.refreshExpiresAt,
    observed: new Date().toISOString(),
    lastBackgroundSuccess: job.lastBackgroundSuccess,
    backgroundAfterWeek: background,
    state: job.state,
    pending: job.pending,
  });
  if (later) {
    check(job.state !== "reconnect", "reauthorization-required");
    step = "forced-refresh";
    const grant = await validGoogleAccess(
      config,
      user.id,
      store,
      session.generation,
    );
    const reservation = await store.target("reserve", {
      generation: grant.generation,
    });
    check(reservation.provisioned, "unbound");
    step = "dedicated-verification";
    await verifyTarget(grant.access, t.calendarId, reservation.receipt);
    const event = await googleRequest(
      grant.access,
      "calendars/" +
        encodeURIComponent(t.calendarId) +
        "/events/" +
        encodeURIComponent(link.remoteId),
      { fields: "id,status,start,end,reminders" },
    );
    check(
      event.id === link.remoteId &&
        event.status === "confirmed" &&
        Date.parse(event.start.dateTime) === Date.parse(row.starts_at) &&
        Date.parse(event.end.dateTime) === Date.parse(row.ends_at) &&
        event.reminders?.useDefault === false &&
        event.reminders.overrides?.length === 1 &&
        event.reminders.overrides[0].method === "popup" &&
        event.reminders.overrides[0].minutes === 5 &&
        (await store.session())?.generation === session.generation,
      "remote-diff",
    );
    console.log({
      refreshAccepted: true,
      mappingStillMatches: true,
      personalTested: false,
    });
    check(background, "background-not-proven");
  } else if (mode === "--baseline") {
    step = "new-baseline-only";
    mkdirSync("private", { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ identity, mapping, captured: Date.now() }),
      { flag: "wx", mode: 0o600 },
    );
    console.log("Saved local QA fingerprints. Not a long-term result.");
  } else
    console.log("Original grant and local mapping match. No forced refresh.");
} catch (err) {
  console.error({
    step,
    reconnectRequired: err?.message === "reconnect_required",
  });
  process.exitCode = 1;
}
