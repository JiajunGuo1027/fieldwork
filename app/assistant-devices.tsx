"use client";
import { useState } from "react";
import { MonitorCheck, RefreshCw } from "lucide-react";
import type { Client } from "../lib/supabase";
import { localInput } from "../lib/calendar";
import { browserBrief } from "../lib/assistant-brief";

type Grant = "read" | "review" | "routine";
type Device = {
  id: string;
  agent: "Dot" | "Work";
  requested: string;
  expires: string;
  level: Grant | "pending";
};

export function AssistantDevices({
  client,
  zh,
  mode,
  qa,
  busy,
}: {
  client: Client;
  zh: boolean;
  mode: "review" | "auto";
  qa: boolean;
  busy: boolean;
}) {
  const l = (en: string, cn: string) => (zh ? cn : en);
  const [list, setList] = useState<Device[]>();
  const [brief, setBrief] = useState("");
  async function copyBrief(daily: boolean) {
    const value = browserBrief(qa, daily, zh);
    setFailed(false);
    try {
      await navigator.clipboard.writeText(value);
      setBrief("");
      setNote(
        l(
          "Copied. Send the instructions in the paired cloud conversation.",
          "已复制。请发到刚刚配对的云端对话。",
        ),
      );
    } catch {
      setNote(
        l(
          "Copy the instructions below into the paired conversation.",
          "请选择下方文字，复制到已配对的对话。",
        ),
      );
      setBrief(value);
    }
  }
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState(false);
  const levels = {
    pending: l("Waiting for you", "等待授权"),
    read: l("Read only", "只读"),
    review: l("Read & propose", "读取与提议"),
    routine: l("Routine changes", "低风险自动写入"),
  };
  const stamp = (time: string) => localInput(time).replace("T", " ");
  async function update(
    action: "list" | "approve" | "revoke",
    row?: Device,
    permission?: Grant,
    valid_days?: number,
  ) {
    if (working || busy) return;
    if (
      row &&
      action === "approve" &&
      permission &&
      !confirm(
        l(
          "Match the code with your other browser before approving. ",
          "请先核对云端浏览器上的编号。",
        ) +
          row.agent +
          " · " +
          row.id.slice(0, 8) +
          " · " +
          levels[permission] +
          " · " +
          valid_days +
          l(" day(s).", " 天。") +
          (permission === "routine"
            ? l(
                " Clear tasks and local work blocks may be written without another confirmation.",
                "明确任务和本地工作时间块可直接写入。",
              )
            : ""),
      )
    )
      return;
    setWorking(true);
    setBrief("");
    setNote("");
    setFailed(false);
    try {
      const r = await client.rpc("assistant_devices", {
        action,
        target: row?.id ?? null,
        permission: permission ?? null,
        valid_days: valid_days ?? null,
      });
      if (r.error || !Array.isArray(r.data)) throw Error();
      setList(r.data);
      setNote(
        action === "approve"
          ? l(
              "Paired. Return to the cloud browser and refresh.",
              "已授权。请回到云端浏览器刷新。",
            )
          : action === "revoke"
            ? l("Access revoked.", "访问已撤销。")
            : "",
      );
    } catch {
      setFailed(true);
      setList(undefined);
      setNote(
        l(
          "Could not verify access. Refresh or sign in again.",
          "未能核实授权结果，请刷新或重新登录。",
        ),
      );
    } finally {
      setWorking(false);
    }
  }
  return (
    <details
      className="device-access"
      onToggle={(e) => {
        if (e.currentTarget.open) void update("list");
      }}
    >
      <summary>
        <MonitorCheck size={17} /> {l("Cloud browser access", "云端浏览器授权")}{" "}
        <span>{l("Dot and Work", "米苏与 Work")}</span>
      </summary>
      <p>
        {l(
          "Pair only a browser you just signed in to. Check the code, not just the name. Times are in Hong Kong.",
          "仅授权你刚刚登录的浏览器，请核对两端的 8 位编号。名称由登录时选择。下方为香港时间。",
        )}
      </p>
      <p>
        {l(
          "Read access includes tasks and local schedules. Proposals go to the inbox. Routine access also allows clear task changes and short new work blocks. Initial import always needs review.",
          "只读可查询项目、任务和本地日程。提议会进入收件箱。自动写入还允许有明确依据的低风险任务变更和新建短时工作安排。首次导入仍需整批确认。",
        )}
      </p>
      <button
        className="secondary device-refresh"
        disabled={busy || working}
        onClick={() => void update("list")}
      >
        <RefreshCw size={15} />
        {l("Refresh access", "刷新授权")}
      </button>
      {note && <p role={failed ? "alert" : "status"}>{note}</p>}
      {brief && (
        <textarea
          aria-label={l("Cloud instructions", "云端指令")}
          readOnly
          value={brief}
          rows={6}
          onFocus={(e) => e.target.select()}
        />
      )}
      {!working && list?.length === 0 && (
        <p>
          {l("No pending or active browsers.", "暂无待授权或已授权的浏览器。")}
        </p>
      )}
      {list?.map((row) => (
        <form
          key={row.id + "-" + row.level}
          className="device-entry"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void update(
              "approve",
              row,
              String(f.get("permission")) as Grant,
              Number(f.get("days")),
            );
          }}
        >
          <div>
            <strong>
              {row.agent} · <code>{row.id.slice(0, 8)}</code>
            </strong>{" "}
            · {levels[row.level]}
            <p>
              {l("Requested ", "申请于 ")}
              {stamp(row.requested)}　{l("Expires ", "到期于 ")}
              {stamp(row.expires)}
            </p>
          </div>
          <div className="assistant-access">
            {row.level === "pending" && (
              <>
                <label>
                  {l("Access", "权限")}
                  <select name="permission" defaultValue="read">
                    <option value="read">{levels.read}</option>
                    <option value="review">{levels.review}</option>
                    {mode === "auto" && (
                      <option value="routine">{levels.routine}</option>
                    )}
                  </select>
                </label>
                <label>
                  {l("Maximum term", "最长时限")}
                  <select name="days" defaultValue="1">
                    {[1, 7, 30].map((n) => (
                      <option value={n} key={n}>
                        {n}
                        {l(n === 1 ? " day" : " days", " 天")}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary"
                  type="submit"
                  disabled={working || busy}
                >
                  {l("Approve browser", "核对并授权")}
                </button>
              </>
            )}
            <button
              className="secondary"
              type="button"
              disabled={busy || working}
              onClick={() => void update("revoke", row)}
            >
              {row.level === "pending"
                ? l("Decline", "拒绝")
                : l("Revoke", "撤销授权")}
            </button>
          </div>
          {(row.level === "review" || row.level === "routine") && (
            <div className="assistant-access">
              <button
                className="secondary"
                type="button"
                disabled={busy || working}
                onClick={() => void copyBrief(false)}
              >
                {l("Copy initial review request", "复制首次整理指令")}
              </button>
              {row.level === "routine" && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || working}
                  onClick={() => void copyBrief(true)}
                >
                  {l("Copy routine request", "复制日常维护指令")}
                </button>
              )}
            </div>
          )}
        </form>
      ))}
    </details>
  );
}
