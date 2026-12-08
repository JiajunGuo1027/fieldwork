import type { GoogleStore } from "./google-store.ts";

const root = "https://www.googleapis.com/calendar/v3/";
export const dedicatedName = "Fieldwork QA 4B";
const marker = (receipt: string) => "Fieldwork dedicated calendar / " + receipt;
export const safeCalendarId = (id: string) =>
  /^[A-Za-z0-9._+-]+@group\.calendar\.google\.com$/.test(id) &&
  id.length <= 1024;

export class CalendarSyncError extends Error {
  readonly status: number;
  readonly retryAfter: number;
  constructor(code: string, status = 409, retryAfter = 0) {
    super(code);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
export type GoogleFetch = typeof fetch;

export async function googleRequest<T>(
  access: string,
  path: string,
  query: Record<string, string> = {},
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    etag?: string;
    fetch?: GoogleFetch;
  } = {},
): Promise<T> {
  const url = new URL(root + path);
  if (
    url.origin !== "https://www.googleapis.com" ||
    !url.pathname.startsWith("/calendar/v3/")
  )
    throw new CalendarSyncError("invalid_target");
  url.search = new URLSearchParams(query).toString();
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(url, {
      method: options.method ?? "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: "Bearer " + access,
        ...(options.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
        ...(options.etag ? { "If-Match": options.etag } : {}),
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new CalendarSyncError("provider_network", 503);
  }
  if (!response.ok) {
    const delay = response.headers.get("retry-after");
    const retryAfter =
      delay && /^\d+$/.test(delay)
        ? Number(delay)
        : delay
          ? Math.ceil((Date.parse(delay) - Date.now()) / 1000)
          : 0;
    const detail =
      response.status === 403 ? await response.json().catch(() => null) : null;
    const limited =
      response.status === 429 ||
      detail?.error?.errors?.some((x: { reason?: string }) =>
        [
          "rateLimitExceeded",
          "userRateLimitExceeded",
          "quotaExceeded",
        ].includes(x.reason ?? ""),
      );
    if (!response.bodyUsed) await response.body?.cancel();
    throw new CalendarSyncError(
      limited ? "rate_limited" : "provider_" + response.status,
      limited ? 429 : response.status,
      Number.isFinite(retryAfter) ? Math.max(0, retryAfter) : 0,
    );
  }
  return response.status === 204
    ? (undefined as T)
    : ((await response.json()) as T);
}

type CalendarMeta = {
  id: string;
  description?: string;
  primary?: boolean;
  accessRole?: string;
};
export type SyncLease = {
  calendarId: string;
  receipt: string;
  lease: string;
  cursor: string | null;
};
export type SyncAuth = { access: string; generation: string };

// calendars.get is authorized by app.created for this exact grant. The two
// read-only event/list scopes do not authorize access to calendar metadata here.
export async function verifyTarget(
  access: string,
  id: string,
  receipt: string,
  request?: GoogleFetch,
) {
  if (!safeCalendarId(id)) throw new CalendarSyncError("invalid_target");
  const safe = encodeURIComponent(id);
  const [meta, entry] = await Promise.all([
    googleRequest<CalendarMeta>(
      access,
      "calendars/" + safe,
      { fields: "id,description" },
      { fetch: request },
    ),
    googleRequest<CalendarMeta>(
      access,
      "users/me/calendarList/" + safe,
      { fields: "id,primary,accessRole" },
      { fetch: request },
    ),
  ]);
  if (
    meta.id !== id ||
    meta.description !== marker(receipt) ||
    entry.id !== id ||
    entry.primary ||
    entry.accessRole !== "owner"
  )
    throw new CalendarSyncError("target_verification_failed");
}

export async function createDedicatedCalendar(
  store: Pick<GoogleStore, "target">,
  auth: SyncAuth,
  request?: GoogleFetch,
  name = dedicatedName,
) {
  const { generation, access } = auth;
  const reservation = await store.target<{
    reserved: boolean;
    provisioned?: boolean;
    receipt: string;
  }>("reserve", { generation });
  if (reservation.provisioned) return;
  const receipt = reservation.receipt;
  let id: string;
  if (reservation.reserved) {
    const calendar = await googleRequest<CalendarMeta>(
      access,
      "calendars",
      { fields: "id,description" },
      {
        method: "POST",
        body: {
          summary: name,
          description: marker(receipt),
          timeZone: "Asia/Hong_Kong",
        },
        fetch: request,
      },
    );
    if (
      !safeCalendarId(calendar.id) ||
      calendar.description !== marker(receipt)
    )
      throw new CalendarSyncError("target_verification_failed");
    id = calendar.id;
  } else {
    // A response can be lost after Google created the calendar. Recover its
    // receipt using GETs only. Never retry a calendar insert blindly.
    const matches: string[] = [],
      seen = new Set<string>();
    let page: string | undefined;
    do {
      const result: { items?: CalendarMeta[]; nextPageToken?: string } =
        await googleRequest(
          access,
          "users/me/calendarList",
          {
            fields: "nextPageToken,items(id,description,primary,accessRole)",
            showHidden: "true",
            maxResults: "250",
            ...(page ? { pageToken: page } : {}),
          },
          { fetch: request },
        );
      for (const c of result.items ?? [])
        if (
          !c.primary &&
          c.accessRole === "owner" &&
          c.description === marker(receipt) &&
          safeCalendarId(c.id)
        )
          matches.push(c.id);
      page = result.nextPageToken;
      if (page && (seen.has(page) || seen.size > 40))
        throw new CalendarSyncError("calendar_limit");
      if (page) seen.add(page);
    } while (page);
    if (matches.length !== 1)
      throw new CalendarSyncError("creation_unconfirmed");
    id = matches[0];
  }
  await verifyTarget(access, id, receipt, request);
  await store.target("bind", { generation, receipt, calendarId: id, name });
}
