export const appCreatedScope = "https://www.googleapis.com/auth/calendar.app.created";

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
