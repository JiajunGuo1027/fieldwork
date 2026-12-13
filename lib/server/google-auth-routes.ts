import { createClient } from "@supabase/supabase-js";
import { googleStore, type GoogleStore } from "./google-store.ts";
import {
  appCreatedScope,
  type DedicatedCalendar,
  type GoogleLink,
  type SyncCommand,
  maxFirstSync,
} from "../google-calendar.ts";
import { CalendarSyncError, createDedicatedCalendar } from "./google-target.ts";
import { runCalendarJob } from "./google-job.ts";
import { grantMetadata } from "./google-auth.ts";
import {
  refreshGoogleCalendar,
  readGoogleCalendars,
  GoogleCalendarError,
} from "./google-sync.ts";
import {
  GoogleAuthError,
  checkGoogleOrigin,
  claimGoogleAttempt,
  claimGoogleGrant,
  disconnectGoogle,
  finishGoogle,
  googleConfig,
  matchesGoogleHost,
  googleEnvironment,
  productionCallback,
  readGoogleState,
  seal,
  startGoogle,
  stageGoogleGrant,
  unseal,
  validGoogleAccess,
  type GoogleConfig,
  type Store,
} from "./google-auth.ts";

// A late callback must not clear a newer tab's in-flight browser binding.
const secureCookie = () =>
  googleEnvironment(process.env)?.redirect === productionCallback
    ? "; Secure"
    : "";
const cookieName = (stateHash: string) => "fieldwork_google_" + stateHash;
const receiptCookie = (hash: string, value: string, seconds: number) =>
  `fieldwork_finish_${hash}=${value}; HttpOnly; SameSite=Strict; Max-Age=${seconds}; Path=/api/google/complete${secureCookie()}`;
function readCookie(request: Request, name: string) {
  const values = (request.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .filter((p) => p.startsWith(name + "="));
  return values.length === 1 ? values[0].slice(name.length + 1) : "";
}
const baseHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const json = (body: unknown, status = 200, headers?: Record<string, string>) =>
  Response.json(body, { status, headers: { ...baseHeaders, ...headers } });
const cookie = (name: string, value: string, seconds: number) =>
  `${name}=${value}; HttpOnly; SameSite=Lax; Max-Age=${seconds}; Path=/api/google/callback${secureCookie()}`;
const redirect = (result: "connected" | "error" | "denied", clear?: string) =>
  new Response(null, {
    status: 303,
    headers: {
      ...baseHeaders,
      Location: "/?google=" + result,
      ...(clear ? { "Set-Cookie": cookie(clear, "", 0) } : {}),
    },
  });
const empty = {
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
};
const clientOptions = {
  global: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(input, {
        ...init,
        signal: init?.signal
          ? AbortSignal.any([AbortSignal.timeout(15000), init.signal])
          : AbortSignal.timeout(15000),
      }),
  },
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

function adminStore(owner: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  const target = googleEnvironment(process.env);
  if (!secret || !target) throw new GoogleAuthError("not_configured", 503);
  return googleStore(createClient(target.url, secret, clientOptions), owner);
}
async function getOwner(request: Request) {
  const token = /^Bearer ([^\s,]+)$/i.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!token || token.length > 16384)
    throw new GoogleAuthError("sign_in_required", 401);
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!key) throw new GoogleAuthError("not_configured", 503);
  const target = googleEnvironment(process.env);
  if (!target) throw new GoogleAuthError("not_configured", 503);
  const auth = createClient(target.url, key, clientOptions);
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous)
    throw new GoogleAuthError("sign_in_required", 401);
  return data.user.id;
}
async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new GoogleAuthError("invalid_selection");
  const reader = request.body?.getReader();
  if (!reader) throw new GoogleAuthError("invalid_selection");
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 256 * 1024) {
      await reader.cancel();
      throw new GoogleAuthError("invalid_selection", 413);
    }
    chunks.push(value);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || Array.isArray(body) || typeof body !== "object") throw Error();
    return body;
  } catch {
    throw new GoogleAuthError("invalid_selection");
  }
}
async function getSelection(request: Request) {
  const { calendars } = await readBody(request);
  if (!Array.isArray(calendars) || calendars.length > 1000)
    throw new GoogleAuthError("invalid_selection");
  const ids = new Set<string>();
  return calendars.map((row) => {
    if (
      typeof row?.id !== "string" ||
      !row.id ||
      row.id.length > 1024 ||
      ids.has(row.id) ||
      typeof row.visible !== "boolean" ||
      typeof row.busy !== "boolean"
    )
      throw new GoogleAuthError("invalid_selection");
    ids.add(row.id);
    return {
      id: row.id as string,
      visible: row.visible as boolean,
      busy: row.busy as boolean,
    };
  });
}
async function dedicatedStatus(store: GoogleStore) {
  const status = await store.status();
  if (!status.connected || !status.scopes.includes(appCreatedScope))
    return status;
  const target = await store.target<DedicatedCalendar | null>("status");
  if (!target) return { ...status, dedicated: null };
  const mappings = target.calendarId
    ? await store.mappings<GoogleLink[]>("status")
    : [];
  return {
    ...status,
    dedicated: { ...target, mappings },
    calendars: status.calendars.filter((c) => c.id !== target.calendarId),
    events: status.events.filter((e) => e.calendarId !== target.calendarId),
  };
}
export function syncCommand(v: Record<string, unknown>): SyncCommand {
  const invalid = () => new CalendarSyncError("invalid_operation", 400);
  const exact = (keys: string[]) =>
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  if (
    v.operation === "create" &&
    v.confirmed === true &&
    exact(["operation", "confirmed"])
  )
    return { operation: "create", confirmed: true };
  if (
    (v.operation === "enable" ||
      v.operation === "pause" ||
      v.operation === "sync") &&
    exact(["operation"])
  )
    return { operation: v.operation };
  const uuid = (s: unknown): s is string =>
    typeof s === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s);
  if (
    v.operation === "approve" &&
    exact(["operation", "confirmed", "digest", "ids"]) &&
    v.confirmed === true &&
    typeof v.digest === "string" &&
    /^[a-f0-9]{64}$/.test(v.digest) &&
    Array.isArray(v.ids) &&
    v.ids.length <= maxFirstSync &&
    v.ids.every(uuid) &&
    new Set(v.ids).size === v.ids.length
  )
    return {
      operation: "approve",
      confirmed: true,
      digest: v.digest,
      ids: v.ids,
    };
  if (
    v.operation === "resolve" &&
    exact(["operation", "blockId", "version", "choice"]) &&
    uuid(v.blockId) &&
    uuid(v.version) &&
    (v.choice === "local" || v.choice === "google" || v.choice === "later")
  )
    return {
      operation: "resolve",
      blockId: v.blockId,
      version: v.version,
      choice: v.choice,
    };
  throw invalid();
}
async function sync(config: GoogleConfig, store: Store, owner: string) {
  const current = await store.session();
  if (!current) throw new GoogleAuthError("connection_changed", 409);
  async function access(forceGeneration?: string) {
    try {
      return await validGoogleAccess(config, owner, store, forceGeneration);
    } catch (error) {
      if (
        !(
          error instanceof GoogleAuthError &&
          error.message === "connection_changed"
        )
      )
        await store.fail(
          current!.generation,
          error instanceof GoogleAuthError
            ? error.message
            : "token_unavailable",
        );
      throw error;
    }
  }
  const grant = await access();
  try {
    await refreshGoogleCalendar(store, grant.access, grant.generation);
  } catch (error) {
    if (!(error instanceof GoogleCalendarError && error.status === 401))
      throw error;
    const next = await access(grant.generation);
    await refreshGoogleCalendar(store, next.access, next.generation);
  }
}
export async function googleAction(
  request: Request,
  action:
    | "status"
    | "connect"
    | "connect-sync"
    | "selection"
    | "refresh"
    | "disconnect"
    | "job"
    | "bidirectional",
) {
  try {
    const environment = googleEnvironment(process.env);
    if (!environment || !matchesGoogleHost(request, environment.redirect)) {
      if (action === "status") return json(empty);
      throw new GoogleAuthError("not_configured", 503);
    }
    checkGoogleOrigin(request, environment.redirect);
    // Start the foreground clock before authentication. Leave room for
    // conditional acknowledgements and lease release on a 60 s function.
    const deadline =
      environment.redirect === productionCallback &&
      (action === "job" || action === "bidirectional")
        ? AbortSignal.timeout(40_000)
        : undefined;
    const owner = await getOwner(request);
    const config = googleConfig(process.env);
    if (!config || !process.env.SUPABASE_SECRET_KEY) {
      if (action === "status") return json(empty);
      throw new GoogleAuthError("not_configured", 503);
    }
    const store = adminStore(owner);
    if (action === "status") {
      const state = await dedicatedStatus(store);
      if (!state.connected) return json({ ...state, configured: true });
      const [job, grant] = await Promise.all([
        store.job("status"),
        grantMetadata(config, owner, store),
      ]);
      return json({ ...state, job, grant, configured: true });
    }
    if (action === "job") {
      const v = await readBody(request);
      if (
        v.operation === "configure" &&
        typeof v.enabled === "boolean" &&
        Object.keys(v).length === 2
      ) {
        if (
          v.enabled &&
          (await dedicatedStatus(store)).dedicated?.initialReview
        )
          throw new CalendarSyncError("review_changed", 409);
        return json({
          ok: await store.job("configure", { enabled: v.enabled }),
        });
      }
      if (
        (v.operation === "foreground" ||
          v.operation === "edit" ||
          v.operation === "manual") &&
        Object.keys(v).length === 1
      )
        return json(
          await runCalendarJob(config, owner, store, v.operation, deadline),
        );
      throw new CalendarSyncError("invalid_operation", 400);
    }
    if (action === "connect" || action === "connect-sync") {
      const attempt = await startGoogle(
        config,
        owner,
        store,
        Date.now(),
        action === "connect-sync" ? "sync" : "read",
      );
      return json({ url: attempt.url }, 200, {
        "Set-Cookie": cookie(
          cookieName(attempt.stateHash),
          attempt.binding,
          600,
        ),
      });
    }
    if (action === "disconnect") {
      const revoked = await disconnectGoogle(config, owner, store);
      return json({ disconnected: true, revoked });
    }
    if (action === "bidirectional") {
      const command = syncCommand(await readBody(request));
      const status = await store.status();
      if (!status.connected || !status.scopes.includes(appCreatedScope))
        throw new CalendarSyncError("dedicated_consent_required", 403);
      if (deadline?.aborted) throw new CalendarSyncError("timeout", 503);
      const grant = await validGoogleAccess(
        config,
        owner,
        store,
        undefined,
        deadline,
      );
      if (command.operation === "create")
        await createDedicatedCalendar(
          store,
          grant,
          undefined,
          config.redirect === productionCallback
            ? "Fieldwork"
            : "Fieldwork QA 4B",
        );
      else if (command.operation === "approve") {
        const ok = await store.target<boolean>("approve", {
          generation: grant.generation,
          digest: command.digest,
          confirmed: command.confirmed,
          ids: command.ids,
        });
        if (!ok) throw new CalendarSyncError("review_changed", 409);
      } else if (
        command.operation === "pause" ||
        command.operation === "enable"
      )
        await store.target(command.operation, { generation: grant.generation });
      else {
        if (command.operation === "resolve") {
          await store.mappings("resolve", {
            blockId: command.blockId,
            version: command.version,
            choice: command.choice,
          });
          if (command.choice === "later") return json({ deferred: true });
        }
        return json(
          await runCalendarJob(config, owner, store, "manual", deadline),
        );
      }
      return json({ ok: true });
    }
    if (action === "selection") {
      const rows = await getSelection(request);
      const status = await dedicatedStatus(store);
      if (
        rows.some(
          (r) => r.id === status.dedicated?.calendarId && (r.busy || r.visible),
        )
      )
        throw new GoogleAuthError("invalid_selection");
      await store.select(rows);
    }
    await sync(config, store, owner);
    return json({ ...(await store.status()), configured: true });
  } catch (error) {
    if (error instanceof GoogleAuthError)
      return json({ error: error.message }, error.status);
    if (error instanceof CalendarSyncError)
      return json(
        { error: error.message },
        error.status >= 500 ? 502 : error.status,
      );
    if (error instanceof GoogleCalendarError)
      return json({ error: error.code }, error.status >= 500 ? 502 : 409);
    return json({ error: "integration_unavailable" }, 503);
  }
}
// Google's top-level GET returns without a Fieldwork Authorization header. Only the
// authenticated initiator's encrypted state and matching browser cookie can claim it.
export async function googleCallback(request: Request) {
  let claimed: string | undefined;
  try {
    const config = googleConfig(process.env),
      url = new URL(request.url);
    if (
      !config ||
      !matchesGoogleHost(request, config.redirect) ||
      url.pathname !== new URL(config.redirect).pathname ||
      url.searchParams.getAll("state").length !== 1
    )
      return redirect("error");
    const { owner, stateHash } = readGoogleState(
      url.searchParams.get("state")!,
      config,
    );
    const store = adminStore(owner);
    const name = cookieName(stateHash);
    const binding = readCookie(request, name);
    if (!/^[a-zA-Z0-9_-]{43}$/.test(binding)) return redirect("error");
    if (url.searchParams.has("error")) {
      await claimGoogleAttempt(store, owner, stateHash, binding, config);
      return redirect(
        url.searchParams.get("error") === "access_denied" ? "denied" : "error",
        name,
      );
    }
    const codes = url.searchParams.getAll("code");
    if (codes.length !== 1 || !codes[0] || codes[0].length > 1024)
      return redirect("error", name);
    // Code and PKCE verifier remain in the database until the current Fieldwork
    // identity is rechecked. The HttpOnly receipt holds only browser binding data.
    await stageGoogleGrant(
      store,
      owner,
      stateHash,
      binding,
      codes[0],
      config.key,
    );
    claimed = name;
    const receipt = seal(
      JSON.stringify({ state: url.searchParams.get("state"), binding }),
      owner + ":receipt:" + stateHash,
      config.key,
    );
    const headers = new Headers({
      ...baseHeaders,
      Location: "/api/google/confirm#" + stateHash,
    });
    headers.append("Set-Cookie", cookie(name, "", 0));
    headers.append("Set-Cookie", receiptCookie(stateHash, receipt, 600));
    return new Response(null, { status: 303, headers });
  } catch {
    return redirect("error", claimed);
  }
}
export async function googleComplete(request: Request) {
  const hash = request.headers.get("x-fieldwork-attempt") || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(hash))
    return json({ error: "invalid_state" }, 400);
  const clear = { "Set-Cookie": receiptCookie(hash, "", 0) };
  try {
    const environment = googleEnvironment(process.env);
    if (!environment) throw new GoogleAuthError("not_configured", 503);
    checkGoogleOrigin(request, environment.redirect);
    const config = googleConfig(process.env);
    if (!config) throw new GoogleAuthError("not_configured", 503);
    const owner = await getOwner(request);
    const encrypted = readCookie(request, "fieldwork_finish_" + hash);
    if (!encrypted || encrypted.length > 4096)
      throw new GoogleAuthError("invalid_state");
    const { state, binding } = JSON.parse(
      unseal(encrypted, owner + ":receipt:" + hash, config.key),
    );
    const data = readGoogleState(state, config);
    if (data.owner !== owner || data.stateHash !== hash)
      throw new GoogleAuthError("invalid_state");
    const store = adminStore(owner);
    const { verifier, code } = await claimGoogleGrant(
      store,
      owner,
      hash,
      binding,
      config.key,
    );
    await finishGoogle(
      config,
      owner,
      store,
      hash,
      verifier,
      code,
      async (access) =>
        (await readGoogleCalendars(access)).find((item) => item.primary)?.id ??
        "",
      data.consent,
    );
    // Keep a successful connection even if the initial list/snapshot is temporarily unavailable.
    try {
      await sync(config, store, owner);
    } catch {
      /* Stored sync status is shown in Settings. */
    }
    return json({ connected: true }, 200, clear);
  } catch (error) {
    if (error instanceof GoogleAuthError)
      return json({ error: error.message }, error.status, clear);
    return json({ error: "integration_unavailable" }, 503, clear);
  }
}
