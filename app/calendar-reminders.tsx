"use client";
import { useState } from "react";
import {
  defaultReminders,
  noReminders,
  normalizeReminders,
  reminderPresets,
  type CalendarReminders,
} from "../lib/reminders";

export function CalendarReminderEditor({
  value,
  legacy,
  onChange,
  l,
}: {
  value?: CalendarReminders | null;
  legacy: number | null;
  onChange: (v: CalendarReminders) => void;
  l: (en: string, zh: string) => string;
}) {
  const [minutes, setMinutes] = useState("15");
  const legacyInvalid = !value && legacy != null && legacy > 40320;
  const current =
    value ??
    (legacy != null && !legacyInvalid
      ? {
          useDefault: false,
          overrides: [{ method: "popup" as const, minutes: legacy }],
        }
      : noReminders);
  const mode = legacyInvalid
    ? "legacy"
    : current.useDefault
      ? "default"
      : current.overrides.length
        ? "custom"
        : "none";
  const n = Number(minutes);
  const canAdd =
    minutes.trim() !== "" &&
    Number.isInteger(n) &&
    n >= 0 &&
    n <= 40320 &&
    current.overrides.length < 5 &&
    !current.overrides.some((r) => r.method === "popup" && r.minutes === n);
  const add = () =>
    onChange(
      normalizeReminders({
        useDefault: false,
        overrides: [...current.overrides, { method: "popup", minutes: n }],
      }),
    );
  return (
    <fieldset className="event-reminders">
      <legend>{l("Event reminders", "日程提醒")}</legend>
      {legacyInvalid && (
        <p role="status">
          {l(
            "Saved local reminder exceeds Google's four-week limit. Choose a supported reminder to sync it.",
            "已保存的本地提醒超过 Google 四周上限。选择支持的时间后可同步。",
          )}{" "}
          ({legacy} min)
        </p>
      )}
      <label>
        {l("Reminder policy", "提醒方式")}
        <select
          value={mode}
          onChange={(e) =>
            onChange(
              e.target.value === "default"
                ? defaultReminders
                : e.target.value === "none"
                  ? noReminders
                  : {
                      useDefault: false,
                      overrides: [{ method: "popup", minutes: 15 }],
                    },
            )
          }
        >
          {legacyInvalid && (
            <option value="legacy" disabled>
              {l("Existing local reminder", "已有本地提醒")}
            </option>
          )}
          <option value="none">{l("No reminder", "无提醒")}</option>
          <option value="default">
            {l("Calendar default", "跟随日历默认设置")}
          </option>
          <option value="custom">{l("Custom reminders", "自定义提醒")}</option>
        </select>
      </label>
      {mode === "custom" && (
        <>
          <ul>
            {current.overrides.map((r, i) => (
              <li key={r.method + r.minutes}>
                {r.method === "email"
                  ? l("Email", "邮件")
                  : l("Notification", "通知")}{" "}
                · {r.minutes} {l("minutes before", "分钟前")}
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    onChange({
                      ...current,
                      overrides: current.overrides.filter((_, j) => j !== i),
                    })
                  }
                >
                  {l("Remove", "移除")}
                </button>
              </li>
            ))}
          </ul>
          <label>
            {l("Minutes before start", "开始前分钟数")}
            <input
              type="number"
              min="0"
              max="40320"
              list="fieldwork-reminder-minutes"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
          <datalist id="fieldwork-reminder-minutes">
            {reminderPresets.map((v) => (
              <option value={v} key={v} />
            ))}
          </datalist>
          <button
            type="button"
            className="secondary"
            disabled={!canAdd}
            onClick={add}
          >
            {l("Add notification", "添加通知")}
          </button>
          <small>
            {l(
              "Up to five reminders, from event start to four weeks before.",
              "最多五项，可设为开始时至提前四周。",
            )}
          </small>
        </>
      )}
    </fieldset>
  );
}
