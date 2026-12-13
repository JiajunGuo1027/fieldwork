import type { GoogleStore } from "./google-store.ts";
import {
  validGoogleAccess,
  GoogleAuthError,
  type GoogleConfig,
} from "./google-auth.ts";
import { synchroniseDedicated } from "./google-bidirectional.ts";
import { CalendarSyncError } from "./google-target.ts";
import { GoogleCalendarError, refreshGoogleCalendar } from "./google-sync.ts";
import { appCreatedScope, type DedicatedCalendar } from "../google-calendar.ts";

export type JobTrigger = "edit" | "foreground" | "cron" | "manual";
type Claim = { lease: string; generation: string; audit: boolean };

export function jobFailure(e: unknown, expired = false) {
  if (expired) return "timeout";
  if (
    e instanceof GoogleAuthError &&
    ["reconnect_required", "scope_mismatch", "incomplete_grant"].includes(
      e.message,
    )
  )
    return "reconnect_required";
  if (e instanceof GoogleCalendarError || e instanceof CalendarSyncError) {
    if (
      e.status === 429 ||
      (e.status === 403 && e.message === "calendar_retry")
    )
      return "rate_limited";
    if (e.status === 401) return "reconnect_required";
    if (e.message === "sync_busy") return "sync_busy";
    if (e.message === "event_errors") return "event_errors";
    if (e.message === "target_verification_failed") return "target_changed";
    if (e.status >= 500) return "network";
  }
  if (
    e instanceof TypeError ||
    (e instanceof GoogleAuthError && e.message === "token_unavailable")
  )
    return "network";
  return "sync_failed";
}

/** Browser and timer enter the same per-owner queue; there is no discovery
 * of writable calendars here. Only the existing receipt-bound engine writes. */
export async function runCalendarJob(
  config: GoogleConfig,
  owner: string,
  store: GoogleStore,
  trigger: JobTrigger,
  deadline?: AbortSignal,
) {
  if (deadline?.aborted) throw new CalendarSyncError("timeout", 503);
  const claim = await store.job<Claim | null>("claim", { trigger });
  if (!claim) return { ran: false };
  const signal = deadline ?? AbortSignal.timeout(65_000);
  const bounded: typeof fetch = (url, init) =>
    fetch(url, {
      ...init,
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    });
  let audited = false;
  const counts = { synced: 0, conflict: 0, failed: 0, unchanged: 0 };
  try {
    signal.throwIfAborted();
    const status = await store.status();
    signal.throwIfAborted();
    let grant = await validGoogleAccess(
      config,
      owner,
      store,
      undefined,
      deadline,
    );
    if (grant.generation !== claim.generation)
      throw new GoogleAuthError("connection_changed", 409);
    const target = status.scopes.includes(appCreatedScope)
      ? await store.target<DedicatedCalendar | null>("status")
      : null;
    const synchronize = async () => {
      signal.throwIfAborted();
      if (target?.enabled) {
        const fullInventory = claim.audit || trigger === "cron";
        Object.assign(
          counts,
          await synchroniseDedicated(
            store,
            grant,
            bounded,
            fullInventory,
            true,
            deadline,
          ),
        );
        audited = fullInventory;
        if (counts.failed) throw new CalendarSyncError("event_errors");
      }
      if (
        trigger !== "edit" &&
        status.calendars.some(
          (c) => (c.visible || c.busy) && c.id !== target?.calendarId,
        )
      )
        await refreshGoogleCalendar(store, grant.access, grant.generation, {
          fetch: bounded,
          signal,
        });
    };
    try {
      await synchronize();
    } catch (e) {
      if (
        !(
          (e instanceof CalendarSyncError ||
            e instanceof GoogleCalendarError) &&
          e.status === 401
        )
      )
        throw e;
      signal.throwIfAborted();
      grant = await validGoogleAccess(
        config,
        owner,
        store,
        claim.generation,
        deadline,
      );
      await synchronize();
    }
    const recorded = await store.job<boolean>("finish", { ...claim, audited });
    return { ran: recorded, ...counts };
  } catch (e) {
    const code = jobFailure(e, signal.aborted);
    await store.job("finish", {
      ...claim,
      error: code,
      retryAfter:
        e instanceof CalendarSyncError || e instanceof GoogleCalendarError
          ? e.retryAfter
          : 0,
    });
    if (code === "reconnect_required") await store.fail(claim.generation, code);
    throw new CalendarSyncError(
      code,
      code === "rate_limited"
        ? 429
        : code === "network" || code === "timeout"
          ? 503
          : 409,
    );
  }
}
