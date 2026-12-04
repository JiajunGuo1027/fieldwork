"use client";
import type { GoogleAgendaItem } from "../lib/google-agenda";
import type { GoogleStatus } from "../lib/google-calendar";
import { localInput } from "../lib/calendar";
import { offsetDay } from "../lib/planning";
import { CalendarDialog, type L } from "./calendar-editor";

export function GoogleEventDetails({
  item,
  close,
  l,
}: {
  item: GoogleAgendaItem;
  close: () => void;
  l: L;
}) {
  const { calendar, event } = item;
  const start = event.allDay
    ? event.start
    : localInput(item.starts_at).replace("T", " ");
  const end = event.allDay
    ? offsetDay(event.end, -1)
    : localInput(item.ends_at).replace("T", " ");
  return (
    <CalendarDialog
      name={event.title || l("Untitled event", "未命名日程")}
      close={close}
    >
      <p>Google Calendar · {l("Read only", "只读")}</p>
      <dl>
        <dt>{l("Calendar", "日历")}</dt>
        <dd>{calendar.name}</dd>
        <dt>
          {event.allDay
            ? l("All day", "全天")
            : l("Hong Kong time", "香港时间")}
        </dt>
        <dd>
          {start}
          {end !== start && " — " + end}
        </dd>
        <dt>{l("Source time zone", "来源时区")}</dt>
        <dd>{event.timeZone}</dd>
        <dt>{l("Availability", "空闲分析")}</dt>
        <dd>
          {item.busy
            ? l("Blocks time", "计入忙碌时段")
            : l("Leaves time available", "保留空闲时间")}
        </dd>
      </dl>
    </CalendarDialog>
  );
}

export function GoogleCoverage({
  google,
  lo,
  hi,
  l,
}: {
  google?: GoogleStatus | null;
  lo: number;
  hi: number;
  l: L;
}) {
  if (!google?.connected || !google.calendars.some((c) => c.visible || c.busy))
    return null;
  if (
    google.windowStart &&
    google.windowEnd &&
    lo >= Date.parse(google.windowStart) &&
    hi <= Date.parse(google.windowEnd)
  )
    return null;
  return (
    <p role="status">
      {l(
        "Google Calendar coverage is incomplete for these dates. Availability uses the events available from the last refresh.",
        "所选时段超出 Google 日历已同步范围。空闲时间仅根据上次刷新可用的日程计算。",
      )}
    </p>
  );
}
