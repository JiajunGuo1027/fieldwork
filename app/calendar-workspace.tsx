"use client";
import { useRef, useState, useEffect, useMemo } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGrid from "@fullcalendar/daygrid";
import timeGrid from "@fullcalendar/timegrid";
import interaction from "@fullcalendar/interaction";
import luxon from "@fullcalendar/luxon3";
import zhCN from "@fullcalendar/core/locales/zh-cn";
import type { EventInput, EventApi } from "@fullcalendar/core";
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  ListTodo,
  Plus,
  Settings2,
} from "lucide-react";
import {
  blockDefaults,
  defaultCalendar,
  type Block,
  type Workspace,
  type TaskRecord,
} from "../lib/workspace";
import { activeTasks } from "../lib/research";
import {
  applyCalendarChange,
  clockText,
  deadline,
  eventColor,
  hkInstant,
  inRange,
  localInput,
  repeatParts,
  scheduleWarnings,
  scheduledMinutes,
  type CalendarChange,
  type Occurrence,
  type Warning,
} from "../lib/calendar";
import { snapshot, type Client } from "../lib/supabase";
import CalendarOptions from "./calendar-settings";
import SchedulingPanel from "./scheduling-panel";
import { CalendarEditor, type L, type Selection } from "./calendar-editor";
import { googleAgenda, googleInRange } from "../lib/google-agenda";
import type { GoogleStatus } from "../lib/google-calendar";
import { GoogleEventDetails, GoogleCoverage } from "./google-event-details";
import { linkLabel } from "./google-sync-settings";

const plugins = [dayGrid, timeGrid, interaction, luxon];
const views = [
  ["timeGridDay", "Day", "日"],
  ["timeGridWeek", "Week", "周"],
  ["dayGridMonth", "Month", "月"],
] as const;
const alerts: Record<Warning, [string, string]> = {
  overlap: ["Overlaps another time block.", "与其他时间块重叠。"],
  googleOverlap: [
    "Overlaps busy time in Google Calendar.",
    "与 Google 日历的忙碌时段重叠。",
  ],
  outside: ["Outside working hours.", "超出工作时间。"],
  blocked: [
    "Task is blocked or has unfinished prerequisites.",
    "任务受阻或前置任务尚未完成。",
  ],
  late: ["Work ends after the task deadline.", "安排晚于任务截止时间。"],
  over: [
    "Planned time exceeds the task estimate.",
    "已排耗时超过任务预计耗时。",
  ],
  legacy: [
    "Open-ended series checked for conflicts for the next 366 days.",
    "无结束日期的系列仅检查接下来 366 天的冲突。",
  ],
};
export default function CalendarWorkspace({
  target,
  data: w,
  google,
  client,
  owner,
  busy,
  run,
  l,
}: {
  target?: {
    day: string;
    event?: Occurrence;
    series?: boolean;
    create?: boolean;
  } | null;
  data: Workspace;
  google?: GoogleStatus | null;
  client: Client | null;
  owner: string;
  busy: boolean;
  l: L;
  run: (
    remote: () => Promise<void>,
    local: (w: Workspace) => Workspace,
  ) => Promise<boolean>;
}) {
  const ref = useRef<FullCalendar>(null);
  const [initialView] = useState(() =>
    target || window.matchMedia("(max-width: 760px)").matches
      ? "timeGridDay"
      : "timeGridWeek",
  );
  const [view, setView] = useState(initialView),
    [title, setTitle] = useState(""),
    [range, setRange] = useState({
      lo: Date.now() - 86400000 * 40,
      hi: Date.now() + 86400000 * 40,
    });
  const [panel, setPanel] = useState(
      () => !window.matchMedia("(max-width: 760px)").matches,
    ),
    [settings, setSettings] = useState(false),
    [sel, select] = useState<Selection | null>(() => {
      const occ = target?.event,
        base = occ && w.blocks.find((b) => b.id === occ.id);
      return occ && base
        ? {
            base,
            initial: occ,
            existing: true,
            ordinal:
              !target?.series && repeatParts(base.recurrence_rule)?.freq
                ? occ.ordinal
                : null,
          }
        : null;
    }),
    [deadlines, showDeadlines] = useState(true);
  const [info, setInfo] = useState("");
  const agenda = useMemo(
    () => googleAgenda(google, w.blocks),
    [google, w.blocks],
  );
  const [externalKey, setExternalKey] = useState<string | null>(null);
  const selectedGoogle = agenda.find((e) => e.key === externalKey && e.visible);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const zh = w.preferences.locale === "zh";
  const instances = inRange(w, range.lo, range.hi);
  const events: EventInput[] = instances.map((b) => {
    const color = eventColor(w, b);
    const [r, g, blue] = [1, 3, 5].map((i) => {
      const v = parseInt(color.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return {
      id: b.id + ":" + b.ordinal,
      title: google?.dedicated?.calendarId
        ? b.title +
          " · " +
          linkLabel(
            google.dedicated.mappings.find((m) => m.blockId === b.id)?.state ??
              (b.google_sync ? "pending" : undefined),
            l,
          )
        : b.title,
      start: b.starts_at,
      end: b.ends_at,
      allDay: b.all_day,
      backgroundColor: color,
      borderColor: color,
      textColor:
        0.2126 * r + 0.7152 * g + 0.0722 * blue > 0.179 ? "#14131a" : "#ffffff",
      extendedProps: { occ: b },
    };
  });
  for (const item of googleInRange(agenda, range.lo, range.hi, "visible")) {
    events.push({
      id: "google:" + item.key,
      title:
        "Google · " + (item.event.title || l("Untitled event", "未命名日程")),
      start: item.event.start,
      end: item.event.end,
      allDay: item.event.allDay,
      editable: false,
      startEditable: false,
      durationEditable: false,
      backgroundColor: "#38588a",
      borderColor: "#38588a",
      textColor: "#ffffff",
      extendedProps: { googleKey: item.key },
    });
  }
  if (deadlines)
    for (const t of activeTasks(w)) {
      if (t.status === "Completed" || !isFinite(deadline(t))) continue;
      const when = t.due_at ? localInput(t.due_at) : t.due!;
      const overdue = now > deadline(t);
      events.push({
        id: "due:" + t.id,
        title:
          (overdue ? l("Overdue", "逾期") : l("Due", "截止")) +
          " · " +
          (t.due_at ? when.slice(11) + " " : "") +
          t.title,
        start: when.slice(0, 10),
        allDay: true,
        editable: false,
        classNames: ["calendarDeadline", overdue ? "pastDue" : "upcomingDue"],
        extendedProps: { deadline: t.id },
      });
    }
  function openNew(
    start: string,
    allDay: boolean,
    task?: TaskRecord,
    end?: string,
  ) {
    const planned = task ? scheduledMinutes(w, task.id) : 0;
    const remaining =
      task?.estimated_minutes != null ? task.estimated_minutes - planned : 60;
    const span = allDay
      ? 1440
      : remaining > 0
        ? Math.max(15, Math.min(remaining, 60))
        : 60;
    const b: Block = {
      ...blockDefaults,
      id: crypto.randomUUID(),
      revision: crypto.randomUUID(),
      task_id: task?.id ?? null,
      title: task?.title ?? "",
      starts_at: start,
      ends_at: end ?? new Date(Date.parse(start) + span * 60000).toISOString(),
      category: task ? "Research" : "Other",
      location: "",
      timezone: "Asia/Hong_Kong",
      all_day: allDay,
      recurrence_rule: null,
      calendar_reminders: {useDefault:false, overrides:[]},
      reminder_minutes: null,
    };
    select({ base: b, initial: b, ordinal: null, existing: false });
  }
  const focus = () =>
    localInput((ref.current?.getApi().getDate() ?? new Date()).getTime()).slice(
      0,
      10,
    );
  const defaultStart = () =>
    hkInstant(focus() + "T" + clockText(w.calendar.work_start));
  useEffect(() => {
    if (target?.create)
      openNew(
        hkInstant(target.day + "T" + clockText(w.calendar.work_start)),
        false,
      );
  }, []);
  async function commit(c: CalendarChange) {
    const known = new Set<string>();
    let concurrent = false,
      verificationPending = false;
    let latest = w;
    if (client) {
      try {
        latest = await snapshot(client);
      } catch {
        setInfo(
          l(
            "Could not verify the latest schedule. Reconnect and retry.",
            "未能读取最新日程，请联网后重试。",
          ),
        );
        return false;
      }
    }
    if (
      c.previous &&
      latest.blocks.find((b) => b.id === c.block.id)?.revision !== c.previous
    ) {
      setInfo(
        l(
          "Event changed. Close and reopen its details.",
          "日程已更改，请关闭并重新打开详情。",
        ),
      );
      return false;
    }
    if (!c.remove) {
      const warn = scheduleWarnings(latest, c, known, agenda);
      if (
        warn.length &&
        !confirm(
          warn.map((k) => l(...alerts[k])).join("\n") +
            "\n\n" +
            l("Keep this schedule?", "仍然保留这项安排？"),
        )
      )
        return false;
    }
    const ok = await run(
      async () => {
        await client!
          .rpc("change_calendar_event", {
            expected_owner: owner,
            item: c.block,
            previous_revision: c.previous,
            occurrence: c.ordinal,
            remove_event: c.remove,
          })
          .throwOnError();
        if (!c.remove) {
          const after = await snapshot(client!).catch(() => null);
          if (!after) {
            verificationPending = true;
            return;
          }
          const fresh = after.blocks.find((b) => b.id === c.block.id);
          if (fresh) {
            const clashes = new Set<string>();
            scheduleWarnings(
              after,
              { ...c, previous: fresh.revision },
              clashes,
              agenda,
            );
            concurrent = [...clashes].some((key) => !known.has(key));
          }
        }
      },
      (d) => applyCalendarChange(d, c),
    );
    if (ok)
      setInfo(
        verificationPending
          ? l(
              "Saved. Reconnect to verify overlaps.",
              "已保存，联网后请核对重叠日程。",
            )
          : concurrent
            ? l(
                "Saved. Another booking now overlaps. Review both events in Calendar.",
                "已保存。发现同时写入的重叠日程，请在日历中核对两项安排。",
              )
            : c.remove
              ? l("Event deleted.", "日程已删除。")
              : l("Schedule saved.", "排程已保存。"),
      );
    return ok;
  }
  function openEvent(occ: Occurrence) {
    const base = w.blocks.find((b) => b.id === occ.id)!;
    select({
      base,
      initial: occ,
      existing: true,
      ordinal: repeatParts(base.recurrence_rule)?.freq ? occ.ordinal : null,
    });
  }
  function move(event: EventApi, revert: () => void) {
    const occ = event.extendedProps.occ as Occurrence,
      base = w.blocks.find((b) => b.id === occ.id)!;
    const b = {
      ...occ,
      starts_at: event.start!.toISOString(),
      ends_at: (
        event.end ??
        new Date(event.start!.getTime() + (event.allDay ? 86400000 : 3600000))
      ).toISOString(),
      all_day: event.allDay,
    };
    revert();
    if (repeatParts(base.recurrence_rule)?.freq) {
      const shifted = (series: string, after: string, before: string) =>
        new Date(
          Date.parse(series) + Date.parse(after) - Date.parse(before),
        ).toISOString();
      const seriesDraft = {
        ...base,
        starts_at: shifted(base.starts_at, b.starts_at, occ.starts_at),
        ends_at: shifted(base.ends_at, b.ends_at, occ.ends_at),
        all_day: b.all_day,
      };
      select({
        base,
        initial: b,
        seriesDraft,
        existing: true,
        ordinal: occ.ordinal,
      });
    } else
      void commit({
        block: b,
        previous: base.revision,
        ordinal: null,
        remove: false,
      });
  }
  return (
    <div className="calendarSpace">
      <div className="calendarTools">
        <div className="calNav">
          <button
            className="secondary"
            onClick={() => ref.current?.getApi().today()}
          >
            {l("Today", "今天")}
          </button>
          <button
            aria-label={l("Previous period", "上一时段")}
            onClick={() => ref.current?.getApi().prev()}
          >
            <ChevronLeft />
          </button>
          <button
            aria-label={l("Next period", "下一时段")}
            onClick={() => ref.current?.getApi().next()}
          >
            <ChevronRight />
          </button>
          <h2>{title}</h2>
        </div>
        <div className="calSwitch">
          {views.map(([v, en, cn]) => (
            <button
              key={v}
              aria-pressed={view === v}
              onClick={() => ref.current?.getApi().changeView(v)}
            >
              {l(en, cn)}
            </button>
          ))}
        </div>
      </div>
      <div className="calendarCommands">
        <button
          className="primary"
          onClick={() => openNew(defaultStart(), false)}
        >
          <Plus size={16} />
          {l("New event", "新建日程")}
        </button>
        <button aria-pressed={panel} onClick={() => setPanel(!panel)}>
          <ListTodo size={16} />
          {l("Unscheduled tasks", "待排程任务")}
        </button>
        <button
          aria-pressed={deadlines}
          onClick={() => showDeadlines(!deadlines)}
        >
          <Flag size={15} />
          {l("Deadlines", "截止事项")}
        </button>
        <button
          aria-label={l("Calendar settings", "日历设置")}
          onClick={() => setSettings(true)}
        >
          <Settings2 size={17} />
        </button>
        <small>{l("Hong Kong", "香港")} · UTC+8</small>
      </div>
      {w.blocks.some((b) => !repeatParts(b.recurrence_rule)) && (
        <p role="status">
          {l(
            "An imported recurrence rule is outside the supported daily, weekly and monthly patterns. Only its first date is shown. Edit the series to choose a supported rule.",
            "导入的重复规则超出当前支持的每日、每周和每月模式。仅展示首日，可编辑系列选择支持的规则。",
          )}
        </p>
      )}
      <div className={"calendarLayout " + (panel ? "withPanel" : "")}>
        <section
          className="calendarGrid"
          aria-label={l("Calendar grid", "日历网格")}
        >
          <GoogleCoverage google={google} lo={range.lo} hi={range.hi} l={l} />
          <FullCalendar
            ref={ref}
            plugins={plugins}
            initialView={initialView}
            initialDate={target?.day}
            timeZone="Asia/Hong_Kong"
            locale={zh ? zhCN : "en"}
            headerToolbar={false}
            firstDay={1}
            weekends={w.calendar.show_weekends}
            nowIndicator
            allDaySlot
            dayMaxEvents={3}
            height={view === "dayGridMonth" ? "auto" : 650}
            scrollTime={clockText(Math.max(0, w.calendar.work_start - 60))}
            scrollTimeReset={false}
            businessHours={{
              daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
              startTime: clockText(w.calendar.work_start),
              endTime: clockText(w.calendar.work_end),
            }}
            slotDuration="00:30"
            snapDuration="00:15"
            slotLabelFormat={{
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            }}
            eventTimeFormat={{
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            }}
            datesSet={(arg) => {
              setView(arg.view.type);
              setTitle(arg.view.title);
              setRange({ lo: arg.start.getTime(), hi: arg.end.getTime() });
            }}
            events={events}
            eventInteractive
            eventDidMount={(arg) => {
              arg.el.title = arg.event.title;
            }}
            editable={!busy}
            droppable={!busy}
            eventResizableFromStart
            forceEventDuration
            dateClick={(arg) => openNew(arg.date.toISOString(), arg.allDay)}
            eventClick={(arg) => {
              if (arg.event.extendedProps.occ)
                openEvent(arg.event.extendedProps.occ);
              else if (arg.event.extendedProps.googleKey)
                setExternalKey(arg.event.extendedProps.googleKey);
              else setInfo(arg.event.title);
            }}
            eventDrop={(arg) => move(arg.event, arg.revert)}
            eventResize={(arg) => move(arg.event, arg.revert)}
            drop={(arg) => {
              const t = w.tasks.find(
                (t) => t.id === arg.draggedEl.dataset.task,
              );
              if (t) openNew(arg.date.toISOString(), arg.allDay, t);
            }}
          />
        </section>
        {panel && (
          <SchedulingPanel
            now={now}
            w={w}
            l={l}
            schedule={(t) => openNew(defaultStart(), false, t)}
          />
        )}
      </div>
      <small className="calStatus" role="status">
        {info}
      </small>
      {selectedGoogle && (
        <GoogleEventDetails
          item={selectedGoogle}
          close={() => setExternalKey(null)}
          l={l}
        />
      )}
      {sel && (
        <CalendarEditor
          dedicated={!!google?.dedicated?.calendarId}
          link={google?.dedicated?.mappings.find(
            (m) => m.blockId === sel.base.id,
          )}
          selection={sel}
          data={w}
          l={l}
          busy={busy}
          commit={commit}
          close={() => select(null)}
        />
      )}
      {settings && (
        <CalendarOptions
          data={w}
          l={l}
          busy={busy}
          close={() => setSettings(false)}
          save={(s, original) =>
            run(
              async () => {
                const table = client!.from("calendar_settings");
                await table
                  .upsert(
                    { ...defaultCalendar, owner_id: owner },
                    { onConflict: "owner_id", ignoreDuplicates: true },
                  )
                  .throwOnError();
                await table
                  .update(s)
                  .match({ ...original, owner_id: owner })
                  .select("owner_id")
                  .single()
                  .throwOnError();
              },
              (d) => ({ ...d, calendar: s }),
            )
          }
          category={(c, original) =>
            run(
              async () => {
                const table = client!.from("calendar_categories");
                const req = original
                  ? table.update(c).match({ ...original, owner_id: owner })
                  : table.insert({ ...c, owner_id: owner });
                await req.select("id").single().throwOnError();
              },
              (d) => ({
                ...d,
                categories: [...d.categories.filter((x) => x.id !== c.id), c],
              }),
            )
          }
        />
      )}
    </div>
  );
}
