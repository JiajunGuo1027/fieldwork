import { useState } from "react";
import { tasksCSV, calendarICS, researchJSON } from "../lib/portability";
import { snapshot, type Client } from "../lib/supabase";
import type { Workspace } from "../lib/workspace";
import type { Translate } from "./research-editor";
export function PortableExports({
  data,
  client,
  l,
}: {
  data: Workspace;
  client: Client | null;
  l: Translate;
}) {
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  async function download(kind: "csv" | "ics" | "json") {
    setError("");
    setLoading(true);
    try {
      const w = client ? await snapshot(client) : data;
      const [name, type, content] =
        kind === "csv"
          ? ["tasks.csv", "text/csv", tasksCSV(w)]
          : kind === "ics"
            ? ["calendar.ics", "text/calendar", calendarICS(w)]
            : ["research.json", "application/json", researchJSON(w)];
      const url = URL.createObjectURL(
        new Blob([content], { type: type + ";charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "fieldwork-" + name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      setError(
        l(
          "Export failed. Reconnect and try again.",
          "导出失败，请联网后重试。",
        ),
      );
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="exportTools">
      <h3>{l("Data exports", "数据导出")}</h3>
      <p>
        {l(
          "Use CSV for a task spreadsheet, ICS for a calendar, and research JSON for projects and their linked tasks. Use the workspace backup for restoration.",
          "CSV 用于任务表格，ICS 用于日历，科研 JSON 包含项目与任务关联。恢复完整工作区请使用下方的版本化备份。",
        )}
      </p>
      <div className="recordActions">
        {(["csv", "ics", "json"] as const).map((k) => (
          <button disabled={loading} key={k} onClick={() => download(k)}>
            {k === "csv"
              ? l("Tasks CSV", "任务 CSV")
              : k === "ics"
                ? l("Calendar ICS", "日历 ICS")
                : l("Research JSON", "科研 JSON")}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
