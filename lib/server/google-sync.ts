import { Buffer } from "node:buffer";
import { DateTime } from "luxon";
import type {
  GoogleCalendar,
  GoogleExternalEvent,
} from "../google-calendar.ts";
import type { GoogleStore } from "./google-store.ts";

export class GoogleCalendarError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number;
  constructor(status: number, code: string, retryAfter = 0) {
    super(code);
    this.status = status;
    this.retryAfter = retryAfter;
    this.code = code;
  }
}

interface ReadOptions {
  fetch?: typeof fetch;
  now?: Date;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}

type ProviderDate = { date?: string; dateTime?: string; timeZone?: string };
interface ProviderEvent {
  id: string;
  status?: string;
  summary?: string;
  start?: ProviderDate;
  end?: ProviderDate;
  originalStartTime?: ProviderDate;
  recurringEventId?: string;
  transparency?: string;
  iCalUID?: string;
  etag?: string;
}
interface ProviderCalendar {
  id: string;
  summary?: string;
  summaryOverride?: string;
  primary?: boolean;
  timeZone?: string;
  backgroundColor?: string;
  accessRole?: string;
}
const resourceLimit = () => new GoogleCalendarError(413, "calendar_limit");
const invalidResponse = () => new GoogleCalendarError(502, "calendar_format");
const baseUrl = "https://www.googleapis.com/calendar/v3/";

async function getPage(
  url: URL,
  token: string,
  options: ReadOptions,
): Promise<Response> {
  const request = options.fetch ?? fetch;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response | undefined;
    try {
      response = await request(url, {
        method: "GET",
        cache: "no-store",
        redirect: "error",
        headers: { Authorization: "Bearer " + token },
        signal: options.signal,
      });
    } catch {
      if (options.signal?.aborted || attempt === 2)
        throw new GoogleCalendarError(503, "calendar_network");
    }
    if (response?.ok) return response;
    const status = response?.status ?? 503;
    let transient = status === 429 || status >= 500;
    if (status === 403 && response) {
      const data = await response.json().catch(() => null);
      transient =
        Array.isArray(data?.error?.errors) &&
        data.error.errors.some(
          (e: { reason?: string }) =>
            e.reason === "rateLimitExceeded" ||
            e.reason === "userRateLimitExceeded",
        );
    }
    const retryHeader = response?.headers.get("Retry-After");
    const retryMs = retryHeader
      ? /^\d+$/.test(retryHeader)
        ? Number(retryHeader) * 1000
        : Date.parse(retryHeader) - Date.now()
      : 0;
    if (!transient || attempt === 2) {
      const code =
        status === 401
          ? "calendar_unauthorized"
          : transient
            ? "calendar_retry"
            : "calendar_access";
      throw new GoogleCalendarError(
        status,
        code,
        Number.isFinite(retryMs) ? Math.max(0, Math.ceil(retryMs / 1000)) : 0,
      );
    }
    // Long quota cooldowns are handled by a later manual refresh, outside this request.
    if (retryMs > 2000)
      throw new GoogleCalendarError(
        status,
        "calendar_retry",
        Math.ceil(retryMs / 1000),
      );
    const backoff = 2 ** attempt * 250 + Math.random() * 250;
    await sleep(Math.max(backoff, Number.isFinite(retryMs) ? retryMs : 0));
  }
  throw new GoogleCalendarError(503, "calendar_retry");
}

async function* pages<T>(
  path: string,
  params: Record<string, string>,
  token: string,
  options: ReadOptions,
) {
  const url = new URL(baseUrl + path);
  url.search = new URLSearchParams(params).toString();
  const seen = new Set<string>();
  for (;;) {
    const response = await getPage(url, token, options);
    const body: { items?: T[]; nextPageToken?: string } = await response
      .json()
      .catch(() => {
        throw invalidResponse();
      });
    if (!body || (body.items !== undefined && !Array.isArray(body.items)))
      throw invalidResponse();
    for (const item of body.items ?? []) yield item;
    if (!body.nextPageToken) break;
    if (typeof body.nextPageToken !== "string" || seen.has(body.nextPageToken))
      throw invalidResponse();
    if (seen.size >= 100) throw resourceLimit();
    seen.add(body.nextPageToken);
    url.searchParams.set("pageToken", body.nextPageToken);
  }
}

export async function readGoogleCalendars(
  token: string,
  options: ReadOptions = {},
): Promise<GoogleCalendar[]> {
  const result = new Map<string, GoogleCalendar>();
  for await (const row of pages<ProviderCalendar>(
    "users/me/calendarList",
    {
      showHidden: "true",
      maxResults: "250",
      fields:
        "nextPageToken,items(id,summary,summaryOverride,primary,timeZone,backgroundColor,accessRole)",
    },
    token,
    { ...options, signal: options.signal ?? AbortSignal.timeout(25000) },
  )) {
    if (!row.id) throw invalidResponse();
    result.set(row.id, {
      id: row.id,
      name: row.summaryOverride || row.summary || row.id,
      primary: row.primary === true,
      timeZone: row.timeZone || "UTC",
      color: row.backgroundColor,
      visible: false,
      busy: false,
      availabilityOnly: row.accessRole === "freeBusyReader",
    });
    if (result.size > 2000) throw resourceLimit();
  }
  return [...result.values()];
}

function providerDate(
  value: ProviderDate | undefined,
  calendarZone: string,
): string {
  if (
    value?.date &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
    DateTime.fromISO(value.date, { zone: "UTC" }).isValid
  )
    return value.date;
  if (value?.dateTime) {
    const instant = DateTime.fromISO(value.dateTime, {
      zone: value.timeZone || calendarZone,
      setZone: true,
    })
      .toUTC()
      .toISO();
    if (instant) return instant;
  }
  throw invalidResponse();
}

function externalEvent(
  row: ProviderEvent,
  calendar: GoogleCalendar,
): GoogleExternalEvent {
  const start = providerDate(row.start, calendar.timeZone);
  const end = providerDate(row.end, calendar.timeZone);
  if (!!row.start?.date !== !!row.end?.date || end < start)
    throw invalidResponse();
  return {
    id: row.id,
    calendarId: calendar.id,
    title: row.summary || "",
    start,
    end,
    allDay: !!row.start?.date,
    timeZone: row.start?.timeZone || calendar.timeZone,
    transparent: row.transparency === "transparent",
    iCalUID: row.iCalUID,
    recurringEventId: row.recurringEventId,
    originalStart: row.originalStartTime
      ? providerDate(row.originalStartTime, calendar.timeZone)
      : undefined,
    revision: row.etag,
  };
}

/** Replace exactly one complete rolling snapshot. Never issue provider write requests. */
export async function refreshGoogleCalendar(
  store: Pick<GoogleStore, "startSync" | "finishSync" | "failSync">,
  accessToken: string,
  generation: string,
  options: ReadOptions = {},
): Promise<void> {
  const context = await store.startSync(generation);
  if (!context) throw new GoogleCalendarError(409, "calendar_changed");
  const readOptions = {
    ...options,
    signal: options.signal ?? AbortSignal.timeout(25000),
  };
  try {
    const day = DateTime.fromJSDate(options.now ?? new Date(), {
      zone: "Asia/Hong_Kong",
    }).startOf("day");
    const start = day.minus({ days: 30 }).toUTC().toISO()!;
    const end = day.plus({ days: 181 }).toUTC().toISO()!;
    const selections = new Map(context.calendars.map((c) => [c.id, c]));
    const calendars = await readGoogleCalendars(accessToken, readOptions);
    const events: GoogleExternalEvent[] = [];
    for (const calendar of calendars) {
      const choice = selections.get(calendar.id);
      if (calendar.availabilityOnly || (!choice?.visible && !choice?.busy))
        continue;
      const ids = new Map<string, GoogleExternalEvent>();
      const cancelled = new Set<string>();
      const path = "calendars/" + encodeURIComponent(calendar.id) + "/events";
      for await (const row of pages<ProviderEvent>(
        path,
        {
          timeMin: start,
          timeMax: end,
          singleEvents: "true",
          showDeleted: "true",
          maxResults: "1000",
          fields:
            "nextPageToken,items(id,status,summary,start,end,originalStartTime,recurringEventId,transparency,iCalUID,etag)",
        },
        accessToken,
        readOptions,
      )) {
        if (!row.id) throw invalidResponse();
        if (row.status === "cancelled") {
          cancelled.add(row.id);
          ids.delete(row.id);
        } else if (!cancelled.has(row.id)) {
          ids.set(row.id, externalEvent(row, calendar));
        }
        if (events.length + ids.size + cancelled.size > 10000)
          throw resourceLimit();
      }
      events.push(...ids.values());
    }
    // Keep provider, PostgREST and hosting response bodies inside the supported envelope.
    if (Buffer.byteLength(JSON.stringify({ calendars, events })) > 3_500_000)
      throw resourceLimit();
    if (
      !(await store.finishSync(
        generation,
        context.ticket,
        calendars,
        events,
        start,
        end,
      ))
    )
      throw new GoogleCalendarError(409, "calendar_changed");
  } catch (error) {
    const safe =
      error instanceof GoogleCalendarError
        ? error
        : new GoogleCalendarError(503, "calendar_sync_failed");
    await store.failSync(generation, context.ticket, safe.code);
    throw safe;
  }
}
