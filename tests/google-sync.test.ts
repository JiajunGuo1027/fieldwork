import { it } from "node:test";
import assert from "node:assert/strict";
import {
  GoogleCalendarError,
  readGoogleCalendars,
  refreshGoogleCalendar,
} from "../lib/server/google-sync.ts";
import type {
  GoogleSelection,
  GoogleStore,
} from "../lib/server/google-store.ts";
import { googleStore } from "../lib/server/google-store.ts";
import type { SupabaseClient } from "@supabase/supabase-js";

const calendar = {
  id: "QA+synthetic@example.test",
  summary: "合成日历",
  timeZone: "America/New_York",
  primary: true,
};
const choice = { id: calendar.id, visible: false, busy: true };
function fixture(calendars: GoogleSelection[] = [choice]) {
  const commits: Parameters<GoogleStore["finishSync"]>[] = [];
  const errors: string[] = [];
  const store = {
    startSync: async () => ({ ticket: "ticket", calendars }),
    finishSync: async (...args: Parameters<GoogleStore["finishSync"]>) => {
      commits.push(args);
      return true;
    },
    failSync: async (_g: string, _t: string, code: string) => {
      errors.push(code);
    },
  };
  return { commits, errors, store };
}
const now = new Date("2026-12-03T16:02:00Z");
const response = (body: unknown, status = 200) =>
  Response.json(body, { status });

it("paginates read-only scopes and selected calendars, retaining moved instances, free and zoned times", async () => {
  const { commits, store } = fixture();
  const calls: URL[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input.toString());
    calls.push(url);
    assert.equal(url.origin, "https://www.googleapis.com");
    assert.equal(init?.method, "GET");
    assert.equal(init?.cache, "no-store");
    if (url.pathname.endsWith("calendarList"))
      return url.searchParams.has("pageToken")
        ? response({ items: [calendar] })
        : response({ items: [{ id: "hidden" }], nextPageToken: "page2" });
    assert.equal(
      url.pathname,
      "/calendar/v3/calendars/QA%2Bsynthetic%40example.test/events",
    );
    assert.equal(url.searchParams.get("singleEvents"), "true");
    assert.equal(url.searchParams.get("showDeleted"), "true");
    const allDay = {
      id: "day",
      start: { date: "2026-12-04" },
      end: { date: "2026-12-07" },
      transparency: "transparent",
    };
    if (url.searchParams.has("pageToken"))
      return response({
        items: [
          { id: "gone", status: "cancelled" },
          allDay,
          {
            id: "dst",
            start: {
              dateTime: "2026-03-08T01:30:00",
              timeZone: "America/New_York",
            },
            end: {
              dateTime: "2026-03-08T03:30:00",
              timeZone: "America/New_York",
            },
            originalStartTime: { dateTime: "2026-03-08T01:00:00-05:00" },
            recurringEventId: "series",
            iCalUID: "series@example.test",
            etag: "r2",
          },
        ],
      });
    return response({
      items: [allDay, { ...allDay, id: "gone" }],
      nextPageToken: "events2",
    });
  };
  await refreshGoogleCalendar(store, "synthetic", "generation", { fetch, now });
  assert.equal(calls.length, 4);
  assert.equal(commits.length, 1);
  const [, , calendars, events, start, end] = commits[0];
  assert.equal(calendars.length, 2);
  assert.equal(start, "2026-11-03T16:00:00.000Z");
  assert.equal(end, "2027-06-02T16:00:00.000Z");
  assert.equal(events.length, 2);
  assert.deepEqual(
    [events[0].start, events[0].end, events[0].allDay, events[0].transparent],
    ["2026-12-04", "2026-12-07", true, true],
  );
  assert.deepEqual(
    [
      events[1].start,
      events[1].end,
      events[1].originalStart,
      events[1].revision,
    ],
    [
      "2026-03-08T06:30:00.000Z",
      "2026-03-08T07:30:00.000Z",
      "2026-03-08T06:00:00.000Z",
      "r2",
    ],
  );
});

it("commits the busy calendar snapshot without a global Buffer and enforces the UTF-8 byte limit", async () => {
  const { commits, errors, store } = fixture();
  const snapshot = (summary: string) =>
    refreshGoogleCalendar(store, "synthetic", "g", {
      now,
      fetch: async (url) => {
        const items = url.toString().includes("calendarList")
          ? [{ ...calendar, summary }]
          : [];
        // Keep Node's own Buffer-dependent response parser out of this test.
        return { ok: true, json: async () => ({ items }) } as Response;
      },
    });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Buffer");
  try {
    Reflect.deleteProperty(globalThis, "Buffer");
    await snapshot("合成日历");
    await assert.rejects(snapshot("日".repeat(1_200_000)), /calendar_limit/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "Buffer", descriptor);
  }
  assert.equal(commits.length, 1);
  assert.equal(commits[0][2][0].name, "合成日历");
  assert.deepEqual(errors, ["calendar_limit"]);
});

it("retries transient quota or network failures and leaves selection opt-in", async () => {
  const { commits, store } = fixture([]);
  let tries = 0;
  const fetch: typeof globalThis.fetch = async (input) => {
    assert.ok(input.toString().includes("calendarList"));
    if (++tries === 1) throw new TypeError("network secret must stay private");
    if (tries === 2)
      return response(
        { error: { errors: [{ reason: "rateLimitExceeded" }] } },
        403,
      );
    return response({ items: [calendar] });
  };
  await refreshGoogleCalendar(store, "synthetic", "g", {
    fetch,
    sleep: async () => {},
  });
  assert.equal(tries, 3);
  assert.equal(commits[0][3].length, 0);
});

it("keeps the previous complete snapshot on late failures and returns only safe errors", async () => {
  const { commits, errors, store } = fixture();
  const fetch: typeof globalThis.fetch = async (input) =>
    input.toString().includes("calendarList")
      ? response({ items: [calendar] })
      : response({ error: "confidential diagnostics" }, 401);
  await assert.rejects(
    refreshGoogleCalendar(store, "synthetic", "g", { fetch }),
    (e: unknown) =>
      e instanceof GoogleCalendarError &&
      e.status === 401 &&
      e.message === "calendar_unauthorized",
  );
  assert.equal(commits.length, 0);
  assert.deepEqual(errors, ["calendar_unauthorized"]);
  await assert.rejects(
    readGoogleCalendars("t", {
      fetch: async () => response({ nextPageToken: "same" }),
    }),
    /calendar_format/,
  );
});

it("lists availability-only calendars but refuses forged selection and never requests their events", async () => {
  const { commits, store } = fixture();
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(input.toString());
    assert.ok(url.pathname.endsWith("calendarList"));
    assert.equal(url.searchParams.has("minAccessRole"), false);
    return response({ items: [{ ...calendar, accessRole: "freeBusyReader" }] });
  };
  await refreshGoogleCalendar(store, "synthetic", "g", { fetch });
  const snapshot = { calendars: commits[0][2], events: commits[0][3] };
  assert.equal(snapshot.calendars[0].availabilityOnly, true);
  assert.deepEqual(snapshot.events, []);
  const fake = {
    rpc: async (_method: string, params: { operation: string }) => {
      assert.equal(params.operation, "status"); // no selection write was attempted
      return { data: structuredClone(snapshot), error: null };
    },
  };
  const guarded = googleStore(fake as unknown as SupabaseClient, "QA");
  await assert.rejects(
    guarded.select([choice]),
    /calendar_selection_unavailable/,
  );
});
