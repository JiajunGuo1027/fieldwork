import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  GoogleCalendar,
  GoogleExternalEvent,
  GoogleStatus,
} from "../google-calendar.ts";

export type GoogleSelection = Pick<GoogleCalendar, "id" | "visible" | "busy">;

/** The caller must obtain owner from a verified Supabase identity, never a request parameter. */
export function googleStore(admin: SupabaseClient, owner: string) {
  async function call<T>(
    operation: string,
    payload: Record<string, unknown> = {},
  ): Promise<T> {
    const { data, error } = await admin.rpc("google_calendar_store", {
      expected_owner: owner,
      operation,
      payload,
    });
    // Provider / database diagnostics may contain private event or token data.
    if (error) throw new Error("calendar_storage_failed");
    return data as T;
  }
  async function status(): Promise<GoogleStatus> {
    const snapshot = await call<GoogleStatus>("status");
    const restricted = new Set(
      snapshot.calendars.filter((c) => c.availabilityOnly).map((c) => c.id),
    );
    if (restricted.size) {
      snapshot.calendars = snapshot.calendars.map((c) =>
        restricted.has(c.id) ? { ...c, visible: false, busy: false } : c,
      );
      snapshot.events = snapshot.events.filter(
        (e) => !restricted.has(e.calendarId),
      );
    }
    return snapshot;
  }
  async function select(calendars: GoogleSelection[]) {
    if (calendars.some((c) => c.visible || c.busy)) {
      const known = (await status()).calendars;
      const readable = new Set(
        known.filter((c) => !c.availabilityOnly).map((c) => c.id),
      );
      if (calendars.some((c) => (c.visible || c.busy) && !readable.has(c.id))) {
        throw new Error("calendar_selection_unavailable");
      }
    }
    await call<void>("select", { calendars });
  }
  return {
    job: async <T>(
      operation: string,
      payload: Record<string, unknown> = {},
    ): Promise<T> => {
      const { data, error } = await admin.rpc("google_calendar_job", {
        expected_owner: owner,
        operation,
        payload,
      });
      if (error) throw Error("calendar_job_unavailable");
      return data as T;
    },
    target: async <T>(
      operation: string,
      payload: Record<string, unknown> = {},
    ): Promise<T> => {
      const { data, error } = await admin.rpc("google_sync_target", {
        expected_owner: owner,
        operation,
        payload,
      });
      if (error) throw Error("sync_target_unavailable");
      return data as T;
    },
    mappings: async <T>(
      operation: string,
      payload: Record<string, unknown> = {},
    ): Promise<T> => {
      const { data, error } = await admin.rpc("google_event_mapping", {
        expected_owner: owner,
        operation,
        payload,
      });
      if (error) throw Error("sync_state_changed");
      return data as T;
    },
    begin: (
      stateHash: string,
      browserHash: string,
      verifierCipher: string,
      expiresAt: string,
    ) =>
      call<void>("begin", {
        stateHash,
        browserHash,
        verifierCipher,
        expiresAt,
      }),
    consume: (stateHash: string, browserHash: string) =>
      call<string | null>("consume", { stateHash, browserHash }),
    stage: (stateHash: string, browserHash: string, codeCipher: string) =>
      call<boolean>("stage", { stateHash, browserHash, codeCipher }),
    claimStaged: (stateHash: string, browserHash: string) =>
      call<{ verifierCipher: string; codeCipher: string } | null>(
        "claimStaged",
        { stateHash, browserHash },
      ),
    connect: (
      stateHash: string,
      tokenCipher: string,
      account: string,
      scopes: string[],
    ) => call<boolean>("connect", { stateHash, tokenCipher, account, scopes }),
    session: () =>
      call<{ generation: string; tokenCipher: string } | null>("session"),
    rotate: (generation: string, oldCipher: string, newCipher: string) =>
      call<boolean>("rotate", { generation, oldCipher, newCipher }),
    disconnect: () =>
      call<{ tokenCipher: string; claim: string } | null>("disconnect"),
    finishDisconnect: (claim: string) =>
      call<void>("finishDisconnect", { claim }),
    status,
    select,
    fail: (generation: string, code: string) =>
      call<void>("fail", { generation, code }),
    startSync: (generation: string) =>
      call<{ ticket: string; calendars: GoogleSelection[] } | null>(
        "startSync",
        { generation },
      ),
    finishSync: (
      generation: string,
      ticket: string,
      calendars: GoogleCalendar[],
      events: GoogleExternalEvent[],
      windowStart: string,
      windowEnd: string,
    ) =>
      call<boolean>("finishSync", {
        generation,
        ticket,
        calendars,
        events,
        windowStart,
        windowEnd,
      }),
    failSync: (generation: string, ticket: string, code: string) =>
      call<void>("failSync", { generation, ticket, code }),
  };
}

export type GoogleStore = ReturnType<typeof googleStore>;
