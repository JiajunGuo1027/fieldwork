"use strict";
const el = (id) => document.getElementById(id);
const errorMessages = {
  sign_in: "请使用指定的 QA 测试账号登录。若会话已过期，请重新登录。",
  invalid: "请检查输入，每行一个模拟任务，限 1 至 5 条，每条最多 80 个字符。",
  sensitive_input: "请移除可能的敏感信息。",
  assistant_off: "QA 账号已关闭助手访问。",
  workspace: "指定的测试项目暂不可用。",
  duplicate_task: "已有相同任务，请先查询。",
  pending_source: "已经有相同来源的待审事项。",
  source_already_imported: "该事项已有处理记录。",
  stale_preview: "工作区已变化，请重新查询。",
  rate: "访问过于频繁，请稍后再试。",
  unavailable: "测试服务暂时不可用，请稍后重试。",
};
let expiry;
function exit() {
  clearTimeout(expiry);
  sessionStorage.removeItem("qa_login");
  el("workspace").hidden = true;
  el("logout").hidden = true;
  el("login").hidden = false;
  el("login").reset();
  el("proposal").reset();
  el("tasks").replaceChildren();
  el("blocks").replaceChildren();
  el("project").textContent = "测试工作区";
  el("result").textContent = "";
  el("result").hidden = true;
}
function armExpiry() {
  clearTimeout(expiry);
  const ms = Number(sessionStorage.getItem("qa_login")) - Date.now();
  if (!(ms > 0)) {
    exit();
    return false;
  }
  expiry = setTimeout(exit, ms);
  return true;
}
async function send(data) {
  const r = await fetch("/.netlify/functions/assistant", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (r.status === 429) throw Error("rate");
  if (r.status === 401) {
    exit();
    throw Error("sign_in");
  }
  const json = await r.json();
  if (!r.ok) throw Error(json.error);
  return json;
}
let busy = false;
async function run(op) {
  if (busy) return;
  busy = true;
  el("notice").hidden = true;
  const buttons = document.querySelectorAll("button");
  buttons.forEach((b) => (b.disabled = true));
  try {
    await op();
  } catch (e) {
    el("notice").textContent =
      errorMessages[e.message] || errorMessages.unavailable;
    el("notice").hidden = false;
    el("notice").scrollIntoView({ block: "nearest" });
  } finally {
    busy = false;
    buttons.forEach((b) => (b.disabled = false));
  }
}
function row(target, title, detail) {
  const li = document.createElement("li"),
    b = document.createElement("b"),
    div = document.createElement("div");
  b.textContent = title;
  div.textContent = detail;
  li.append(b, div);
  el(target).append(li);
}
async function read() {
  const result = await send({ action: "read", day: el("day").value });
  el("project").textContent = result.project;
  el("count").textContent = String(result.tasks.length);
  el("tasks").replaceChildren();
  el("blocks").replaceChildren();
  for (const t of result.tasks) {
    const status = {
      "Not Started": "未开始",
      "In Progress": "进行中",
      "Waiting / Blocked": "等待或受阻",
    }[t.status];
    row(
      "tasks",
      t.title,
      [
        t.priority,
        status,
        t.minutes != null && t.minutes + " 分钟",
        t.due && "截止 " + t.due,
        t.parent
          ? "父任务 " + t.parent
          : t.milestone && "里程碑 " + t.milestone,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (!result.tasks.length) row("tasks", "没有未完成任务", "");
  for (const b of result.blocks)
    row(
      "blocks",
      b.title,
      b.start.replace("T", " ") +
        " – " +
        (b.start.slice(0, 10) === b.end.slice(0, 10)
          ? b.end.slice(11)
          : b.end.replace("T", " ")),
    );
  if (!result.blocks.length) row("blocks", "当天没有关联时间块", "");
  el("login").hidden = true;
  el("workspace").hidden = false;
  el("logout").hidden = false;
}
el("enter").disabled = false;
el("login").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const login = send({
      action: "login",
      email: el("email").value,
      password: el("password").value,
    });
    el("password").value = "";
    await login;
    el("email").value = "";
    sessionStorage.setItem("qa_login", String(Date.now() + 30 * 60 * 1000));
    armExpiry();
    await read();
  });
};
el("query").onsubmit = (e) => {
  e.preventDefault();
  run(read);
};
el("day").onchange = () => el("blocks").replaceChildren();
el("logout").onclick = () =>
  run(async () => {
    await send({ action: "logout" });
    exit();
  });
el("proposal").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    el("result").hidden = true;
    const titles = el("titles")
      .value.split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      !titles.length ||
      titles.length > 5 ||
      titles.some((s) => s.length > 80)
    )
      throw Error("invalid");
    const r = await send({ action: "preview", titles });
    const state = {
      pending: "待本人确认",
      applied: "已应用",
      dismissed: "已忽略",
      undone: "已撤销",
    }[r.state];
    el("result").textContent =
      (r.replayed ? "已有相同批次，未重复提交" : "已提交预览") +
      " · " +
      r.count +
      " 项\n" +
      state +
      " · 回执 " +
      r.receipt +
      "\n" +
      titles.join("\n");
    el("result").hidden = false;
    el("titles").value = "";
  });
};
window.addEventListener("pageshow", (e) => {
  if (e.persisted) exit();
});
if (sessionStorage.getItem("qa_login") && armExpiry())
  run(async () => {
    try {
      await read();
    } catch (e) {
      if (e.message !== "sign_in") throw e;
    }
  });
