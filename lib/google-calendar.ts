export const appCreatedScope =
  "https://www.googleapis.com/auth/calendar.app.created";
export type GoogleConflictValue = {
  master: {
    title: string;
    location: string;
    description: string;
    free: boolean;
    reminders?: import("./reminders.ts").CalendarReminders;
    when: {
      start: string;
      end: string;
      zone: string;
      rule: string | null;
      allDay: boolean;
    };
  };
  exceptions: Record<string, unknown>;
};
export type GoogleLink = {
  blockId: string;
  uid?: string;
  state: "synced" | "pending" | "conflict" | "failed" | "held";
  version?: string;
  error?: string;
  lastSynced?: string;
  conflict?: {
    fields: string[];
    local: GoogleConflictValue | null;
    google: GoogleConflictValue | null;
  };
};
export type FirstSyncReview = {
  total: number;
  digest: string;
  items: {
    id: string;
    title: string;
    start: string;
    end: string;
    zone: string;
    allDay: boolean;
    series: boolean;
    task: boolean;
  }[];
};
export const maxFirstSync = 5000;
export interface DedicatedCalendar {
  initialReview?: FirstSyncReview;
  calendarId?: string;
  name?: string;
  enabled?: boolean;
  accountMismatch?: boolean;
  provisioning?: boolean;
  lastSuccess?: string | null;
  error?: string | null;
  mappings: GoogleLink[];
}
export type CalendarJobStatus = {
  enabled: boolean;
  intervalMinutes: number;
  state: "ready" | "off" | "retry" | "running" | "reconnect";
  pending: boolean;
  lastRun: string | null;
  lastSuccess: string | null;
  lastBackground: string | null;
  lastBackgroundSuccess: string | null;
  retryAt: string | null;
  error: string | null;
  trigger: string | null;
};
export type JobCommand =
  | { operation: "configure"; enabled: boolean }
  | { operation: "foreground" | "edit" | "manual" };
export type SyncCommand =
  | { operation: "create"; confirmed: true }
  | { operation: "approve"; confirmed: true; digest: string; ids: string[] }
  | { operation: "enable" | "pause" | "sync" }
  | {
      operation: "resolve";
      blockId: string;
      version: string;
      choice: "local" | "google" | "later";
    };

/** Calendar-only data the signed-in owner may receive from the integration. */
export interface GoogleCalendar {
  id: string;
  name: string;
  timeZone: string;
  primary: boolean;
  visible: boolean;
  busy: boolean;
  color?: string;
  /** Google permits free/busy queries only. This integration requests event-read permissions. */
  availabilityOnly?: boolean;
}

export interface GoogleExternalEvent {
  id: string;
  calendarId: string;
  title: string;
  /** UTC instants for timed events, local dates with an exclusive end for all-day events. */
  start: string;
  end: string;
  allDay: boolean;
  timeZone: string;
  transparent: boolean;
  iCalUID?: string;
  originalStart?: string;
  recurringEventId?: string;
  revision?: string;
}

export interface GoogleStatus {
  job?: CalendarJobStatus | null;
  grant?: { grantedAt: string | null; refreshExpiresAt: string | null } | null;
  dedicated?: DedicatedCalendar | null;
  connected: boolean;
  account: string | null;
  scopes: string[];
  lastSync: string | null;
  error: string | null;
  calendars: GoogleCalendar[];
  events: GoogleExternalEvent[];
  windowStart: string | null;
  windowEnd: string | null;
}
