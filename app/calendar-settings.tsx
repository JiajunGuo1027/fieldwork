"use client";
import { useState } from "react";
import type { CalendarSettings, Category, Workspace } from "../lib/workspace";
import { clockText, minutesOf, standardCategories } from "../lib/calendar";
import { CalendarDialog, type L } from "./calendar-editor";
export default function CalendarOptions({
  data,
  l,
  close,
  save,
  category,
  busy,
}: {
  data: Workspace;
  l: L;
  close: () => void;
  save: (s: CalendarSettings, original: CalendarSettings) => Promise<boolean>;
  category: (c: Category, original: Category | null) => Promise<boolean>;
  busy: boolean;
}) {
  const [original] = useState(data.calendar),
    [originalCategory, setOriginalCategory] = useState<Category | null>(null);
  const [s, set] = useState(data.calendar),
    [id, select] = useState(""),
    [name, setName] = useState(""),
    [color, setColor] = useState("#756196"),
    [error, setError] = useState("");
  return (
    <CalendarDialog name={l("Calendar settings", "日历设置")} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (s.work_end <= s.work_start) {
            setError(
              l("Work must end after it starts.", "结束时间须晚于开始时间。"),
            );
            return;
          }
          if (await save(s, original)) close();
          else
            setError(
              l(
                "Could not save settings. Reopen to check the latest version.",
                "保存失败，请重新打开设置核对最新版本。",
              ),
            );
        }}
      >
        <div className="calPair">
          <label>
            {l("Work starts", "工作开始")}
            <input
              required
              type="time"
              value={clockText(s.work_start)}
              onChange={(e) =>
                set({ ...s, work_start: minutesOf(e.target.value) })
              }
            />
          </label>
          <label>
            {l("Work ends", "工作结束")}
            <input
              required
              type="time"
              value={s.work_end === 1440 ? "00:00" : clockText(s.work_end)}
              onChange={(e) =>
                set({ ...s, work_end: minutesOf(e.target.value) || 1440 })
              }
            />
          </label>
        </div>
        <label className="calCheck">
          <input
            type="checkbox"
            checked={s.show_weekends}
            onChange={(e) => set({ ...s, show_weekends: e.target.checked })}
          />
          {l("Show weekends", "显示周末")}
        </label>
        <button disabled={busy} className="primary">
          {l("Save settings", "保存设置")}
        </button>
      </form>
      <form
        className="categoryForm"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = name.trim();
          if (
            !n ||
            Object.keys(standardCategories).some(
              (k) => k.toLowerCase() === n.toLowerCase(),
            ) ||
            data.categories.some(
              (c) => c.id !== id && c.name.toLowerCase() === n.toLowerCase(),
            )
          ) {
            setError(
              l("Choose a unique category name.", "请使用不同的分类名称。"),
            );
            return;
          }
          if (
            await category(
              { id: id || crypto.randomUUID(), name: n, color },
              originalCategory,
            )
          ) {
            setOriginalCategory(null);
            setName("");
            select("");
            setError("");
          } else
            setError(
              l(
                "Could not save category. Reopen to check the latest version.",
                "分类保存失败，请重新打开核对最新版本。",
              ),
            );
        }}
      >
        <h3>{l("Custom categories", "自定义分类")}</h3>
        <select
          aria-label={l("Choose category", "选择分类")}
          value={id}
          onChange={(e) => {
            const c = data.categories.find((c) => c.id === e.target.value);
            setOriginalCategory(c ?? null);
            select(c?.id ?? "");
            setName(c?.name ?? "");
            setColor(c?.color ?? "#756196");
          }}
        >
          <option value="">{l("New category", "新建分类")}</option>
          {data.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="calPair">
          <label>
            {l("Category name", "分类名称")}
            <input
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            {l("Category color", "分类颜色")}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
        </div>
        <button disabled={busy} className="secondary">
          {l("Save category", "保存分类")}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </CalendarDialog>
  );
}
