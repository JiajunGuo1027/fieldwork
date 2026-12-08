"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarReminderEditor } from "./calendar-reminders";
import { X } from "lucide-react";
import type { Block, Workspace } from "../lib/workspace";
import { activeTasks } from "../lib/research";
import type { GoogleLink } from "../lib/google-calendar";
import { linkLabel } from "./google-sync-settings";
import {
  eventColor,
  hkInstant,
  localInput,
  repeatParts,
  scheduledMinutes,
  standardCategories,
  type CalendarChange,
} from "../lib/calendar";
export type L = (english: string, chinese: string) => string;
export type Selection = {
  base: Block;
  initial: Block;
  seriesDraft?: Block;
  existing: boolean;
  ordinal: number | null;
};
export const categoryName = (name: string, l: L) =>
  l(
    name,
    (
      {
        Research: "科研",
        Academic: "学术",
        Meetings: "会议",
        Administration: "行政",
        Personal: "个人",
        Other: "其他",
      } as Record<string, string>
    )[name] ?? name,
  );
export function CalendarDialog({
  name,
  close,
  children,
}: {
  name: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="calendarDialog"
      ref={ref}
      aria-label={name}
      onCancel={close}
    >
      <div className="dialoghead">
        <h2>{name}</h2>
        <button className="iconbtn" aria-label="Close / 关闭" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function CalendarEditor({
  selection: s,
  data: w,
  l,
  busy,
  dedicated,
  link,
  commit,
  close,
}: {
  selection: Selection;
  data: Workspace;
  l: L;
  busy: boolean;
  dedicated?: boolean;
  link?: GoogleLink;
  commit: (c: CalendarChange) => Promise<boolean>;
  close: () => void;
}) {
  const [scope, setScope] = useState<"one" | "all">(
      s.ordinal === null ? "all" : "one",
    ),
    [b, setBlock] = useState(s.initial),
    [problem, setProblem] = useState("");
  const [start, setStart] = useState(localInput(b.starts_at)),
    [end, setEnd] = useState(localInput(b.ends_at));
  const recurrence = repeatParts(b.recurrence_rule);
  const single = scope === "one",
    task = w.tasks.find((t) => t.id === b.task_id);
  const patch = (p: Partial<Block>) => setBlock({ ...b, ...p });
  function changeScope(value: "one" | "all") {
    setScope(value);
    const next = value === "all" ? (s.seriesDraft ?? s.base) : s.initial;
    setBlock(next);
    setStart(localInput(next.starts_at));
    setEnd(localInput(next.ends_at));
    setProblem("");
  }
  const visibleTaskIds = new Set(activeTasks(w).map((t) => t.id));
  const label = (en: string, zh: string, control: ReactNode) => (
    <label>
      {l(en, zh)}
      {control}
    </label>
  );
  async function submit(remove: boolean) {
    setProblem("");
    if (
      remove &&
      !confirm(
        single
          ? l("Delete this occurrence?", "删除这一次日程？")
          : l(
              "Delete this event and all its occurrences?",
              "删除此日程及其全部重复实例？",
            ),
      )
    )
      return;
    const from = b.all_day ? start.slice(0, 10) : start,
      to = b.all_day ? end.slice(0, 10) : end;
    if (!remove && (!from || !to || from >= to || !b.title.trim())) {
      setProblem(
        l(
          "Enter a title and an end after the start.",
          "请填写标题，结束时间须晚于开始时间。",
        ),
      );
      return;
    }
    if (
      !remove &&
      !single &&
      w.exceptions.some(
        (e) =>
          e.block_id === b.id &&
          (!recurrence?.freq || e.ordinal >= recurrence.count),
      )
    ) {
      setProblem(
        l(
          "This change would discard an existing occurrence exception. Keep a series long enough to include it.",
          "更改会移除已有的单次例外，请保留足够的重复次数。",
        ),
      );
      return;
    }
    const item = remove
      ? b
      : {
          ...b,
          title: b.title.trim(),
          starts_at: hkInstant(from),
          ends_at: hkInstant(to),
        };
    if (
      await commit({
        block: item,
        previous: s.existing ? s.base.revision : null,
        ordinal: single ? s.ordinal : null,
        remove,
      })
    )
      close();
    else
      setProblem(
        l(
          "Changes were not saved. Review the schedule or reopen the event to retry.",
          "更改尚未保存。请核对排程，或重新打开此日程后重试。",
        ),
      );
  }
  return (
    <CalendarDialog
      name={l(
        s.existing ? "Edit event" : "Create event",
        s.existing ? "编辑日程" : "创建日程",
      )}
      close={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        {s.ordinal !== null &&
          label(
            "Apply changes to",
            "修改范围",
            <select
              aria-label={l("Apply changes to", "修改范围")}
              value={scope}
              onChange={(e) => changeScope(e.target.value as "one" | "all")}
            >
              <option value="one">{l("This occurrence", "仅此次")}</option>
              <option value="all">{l("Entire series", "整个系列")}</option>
            </select>,
          )}
        {label(
          "Title",
          "标题",
          <input
            required
            maxLength={160}
            autoFocus
            value={b.title}
            onChange={(e) => patch({ title: e.target.value })}
          />,
        )}
        {label(
          "Linked task",
          "关联任务",
          <select
            aria-label={l("Linked task", "关联任务")}
            disabled={single}
            value={b.task_id ?? ""}
            onChange={(e) => {
              const task = w.tasks.find((t) => t.id === e.target.value);
              patch({
                task_id: task?.id ?? null,
                title: b.title || task?.title || "",
              });
            }}
          >
            <option value="">{l("Independent event", "独立日程")}</option>
            {w.tasks
              .filter((t) => t.id === b.task_id || visibleTaskIds.has(t.id))
              .map((t) => (
                <option value={t.id} key={t.id}>
                  {t.title}
                </option>
              ))}
          </select>,
        )}
        {task && (
          <small>
            {l(
              "Estimated / scheduled / actual (min)",
              "预计 / 已排 / 实际（分钟）",
            )}{" "}
            · {task.estimated_minutes ?? "—"} / {scheduledMinutes(w, task.id)} /{" "}
            {task.actual_minutes ?? "—"}
          </small>
        )}
        <label className="calCheck">
          <input
            type="checkbox"
            checked={b.all_day}
            onChange={(e) => {
              const all = e.target.checked;
              patch({ all_day: all });
              if (all && end.slice(0, 10) <= start.slice(0, 10))
                setEnd(
                  localInput(
                    Date.parse(hkInstant(start.slice(0, 10))) + 86400000,
                  ),
                );
            }}
          />
          {l("All day", "全天")}
        </label>
        <div className="calPair">
          {label(
            "Start · Hong Kong",
            "开始 · 香港",
            <input
              required
              type={b.all_day ? "date" : "datetime-local"}
              value={b.all_day ? start.slice(0, 10) : start}
              onChange={(e) =>
                setStart(e.target.value + (b.all_day ? "T00:00" : ""))
              }
            />,
          )}
          {label(
            b.all_day ? "End · exclusive" : "End · Hong Kong",
            b.all_day ? "结束日期（不含）" : "结束 · 香港",
            <input
              required
              type={b.all_day ? "date" : "datetime-local"}
              value={b.all_day ? end.slice(0, 10) : end}
              onChange={(e) =>
                setEnd(e.target.value + (b.all_day ? "T00:00" : ""))
              }
            />,
          )}
        </div>
        {!single && (
          <div className="calPair">
            {label(
              "Repeat",
              "重复",
              <select
                aria-label={l("Repeat", "重复")}
                value={recurrence?.freq ?? "legacy"}
                onChange={(e) =>
                  patch({
                    recurrence_rule: e.target.value
                      ? "FREQ=" + e.target.value + ";COUNT=4"
                      : null,
                  })
                }
              >
                <option value="">{l("Does not repeat", "不重复")}</option>
                {[
                  ["DAILY", l("Daily", "每天")],
                  ["WEEKLY", l("Weekly", "每周")],
                  ["MONTHLY", l("Monthly", "每月")],
                ].map(([v, s]) => (
                  <option key={v} value={v}>
                    {s}
                  </option>
                ))}
                {!recurrence && (
                  <option value="legacy">{b.recurrence_rule}</option>
                )}
              </select>,
            )}
            {recurrence?.freq &&
              label(
                "Occurrences",
                "重复次数",
                <input
                  type="number"
                  min={1}
                  max={366}
                  key={scope + recurrence.freq}
                  defaultValue={
                    isFinite(recurrence.count) ? recurrence.count : ""
                  }
                  required={isFinite(recurrence.count)}
                  placeholder="∞"
                  onChange={(e) => {
                    const n = e.target.valueAsNumber;
                    if (n >= 1 && n <= 366)
                      patch({
                        recurrence_rule:
                          "FREQ=" + recurrence.freq + ";COUNT=" + n,
                      });
                  }}
                />,
              )}
          </div>
        )}
        <div className="calPair">
          {label(
            "Category",
            "分类",
            <select
              aria-label={l("Category", "分类")}
              value={b.category_id ?? b.category}
              onChange={(e) => {
                const c = w.categories.find((c) => c.id === e.target.value);
                patch({
                  category_id: c?.id ?? null,
                  category: c?.name ?? e.target.value,
                });
              }}
            >
              {[
                ...new Set([
                  ...Object.keys(standardCategories),
                  ...(!b.category_id ? [b.category] : []),
                ]),
              ].map((n) => (
                <option value={n} key={n}>
                  {categoryName(n, l)}
                </option>
              ))}
              {w.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>,
          )}
          <CalendarReminderEditor
            value={b.calendar_reminders}
            legacy={b.reminder_minutes}
            l={l}
            onChange={(v) =>
              patch({
                calendar_reminders: v,
                reminder_minutes:
                  v.overrides.length === 1 && v.overrides[0].method === "popup"
                    ? v.overrides[0].minutes
                    : null,
              })
            }
          />
        </div>
        <div className="calColor">
          {label(
            "Event color",
            "日程颜色",
            <input
              type="color"
              value={eventColor(w, b)}
              onChange={(e) => patch({ color: e.target.value })}
            />,
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => patch({ color: null })}
          >
            {l("Use inherited color", "使用继承颜色")}
          </button>
        </div>
        {label(
          "Location",
          "地点",
          <input
            value={b.location}
            onChange={(e) => patch({ location: e.target.value })}
          />,
        )}
        {label(
          "Description",
          "描述",
          <textarea
            value={b.description}
            onChange={(e) => patch({ description: e.target.value })}
          />,
        )}
        {label(
          "Notes",
          "备注",
          <textarea
            value={b.notes}
            onChange={(e) => patch({ notes: e.target.value })}
          />,
        )}
        {problem && <p role="alert">{problem}</p>}
        {dedicated && (
          <fieldset className="google-choices">
            <legend>
              Google Calendar ·{" "}
              {linkLabel(
                link?.state ?? (b.google_sync ? "pending" : undefined),
                l,
              )}
            </legend>
            <label>
              <input
                type="checkbox"
                disabled={single}
                checked={b.google_sync ?? (!s.existing && !!b.task_id)}
                onChange={(e) =>
                  patch({ google_sync: e.currentTarget.checked })
                }
              />
              {l(
                "Sync this event with the dedicated calendar",
                "将此日程同步到专属日历",
              )}
            </label>
            {single && (
              <small>
                {l(
                  "Change sync eligibility on the whole series.",
                  "可在整个系列上更改同步设置。",
                )}
              </small>
            )}
          </fieldset>
        )}
        <div className="calActions">
          {s.existing && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => submit(true)}
            >
              {l("Delete event", "删除日程")}
            </button>
          )}
          <button className="primary" disabled={busy}>
            {l("Save event", "保存日程")}
          </button>
        </div>
      </form>
    </CalendarDialog>
  );
}
