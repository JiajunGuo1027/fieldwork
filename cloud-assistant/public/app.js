"use strict";
const el = (id) => document.getElementById(id);
const levels = {
  pending: "待授权",
  read: "只读",
  review: "读取与提议",
  routine: "低风险自动写入",
};
const names = {
  project: "项目",
  milestone: "里程碑",
  task: "任务",
  block: "时间块",
};
const states = {
  pending: "待本人确认",
  applied: "已写入",
  undone: "已撤销",
  dismissed: "已忽略",
};
const reasons = {
  scope: "超出自动范围",
  manual: "本人改动",
  uncertain: "待核实",
  external: "外部来源",
  volume: "数量上限",
  review: "需核实来源",
  initialize: "首次初始化",
  preview: "预览",
  stale_calendar: "日历缓存过期",
  overlap: "时间重叠",
  googleOverlap: "日历冲突",
  outside: "非工作时间",
  past: "过去日程",
  late: "超期",
  over: "超出预计耗时",
  blocked: "受阻",
  review_mode: "全部预览",
};
const errors = {
  query_first: "请先查询 QA 项目，核对最新结果后再提交。标题已保留。",
  preview_only: "独立 QA 站只能提交单项待审预览。",
  invalid: "请输入一条不超过 80 个字符的模拟任务标题。",
  workspace: "指定的 QA 项目暂不可用。",
  sign_in: "请由本人接管并登录。请检查账号、密码和会话有效期。",
  assistant_off: "助手访问已关闭。请由本人在主站启用。",
  device_limit: "待授权请求过多，请先在主站核对并关闭不使用的请求。",
  device_inactive: "授权已结束，请本人重新登录并授权。",
  approval_required: "该浏览器尚未得到本人授权。",
  read_only: "本次登录只有查询权限。",
  invalid_input: "请核对字段、时间及数据格式。",
  invalid_json: "请填入一个完整 JSON 对象。",
  unsupported_field: "含有不支持的字段，请仅使用列出的字段。",
  stale_record: "条目已更新，请查询新版本后再整理。",
  stale_preview: "工作区已变化，请刷新查询后重新核实。",
  qa_content: "检测到测试内容，已停止导入。",
  sensitive_input: "请移除敏感信息。",
  pending_source: "已有同来源的待确认项，请在主站检查。",
  source_already_imported: "此前已使用此来源，请查找原记录。",
  inbox_full: "待确认批次已达上限，请先在主站处理。",
  protected_event: "仅可提议修改未同步的本地时间块。",
  historical_item: "请排除过去事项和已完成的历史记录。",
  check_revoke: "请在主站核实授权是否已撤销。",
  too_large: "请将内容拆成小于 48 KiB 的批次。",
  limited: "访问过于频繁，请稍后重试。",
  already_signed_in: "浏览器已登录，请刷新页面核对账号授权。",
  session_changed: "浏览器已切换授权，请刷新并核对编号。",
  unavailable:
    "暂时无法核实结果。请检查连接，使用同一份内容重试，避免重复提交。",
};
const time = (v) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Hong_Kong",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(v));
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hong_Kong" }).format(
    new Date(),
  );
const qa = location.origin === "https://fieldwork-qa-assistant.netlify.app";
const trustedHost =
  qa || location.origin === "https://fieldwork-assistant.netlify.app";
el("environment").textContent = qa ? "QA 测试" : "云端助手";
if (qa) {
  document.title = "Fieldwork QA · 云端助手";
  el("email").labels[0].textContent = "QA 邮箱";
  el("login").querySelector("p").textContent =
    "仅供指定合成账号使用。请由本人接管登录，再到 QA 工作区的 AI 收件箱核对编号。请勿输入个人资料或正式账号。";
  el("pair").querySelector("p").textContent =
    "在已登录的 QA 工作区打开「AI 收件箱 → 云端浏览器授权」。请本人核对 8 位编号，选择所需权限后授权。";
}
let waiting = false,
  timer,
  next,
  query,
  code,
  projectPreview = false;
function message(text = "") {
  el("notice").textContent = text;
  el("notice").hidden = !text;
}
function clear() {
  clearTimeout(timer);
  code = undefined;
  query = undefined;
  next = undefined;
  for (const id of [
    "workspace",
    "logout",
    "pair",
    "read",
    "changes",
    "free",
    "result",
    "more",
    "loading",
  ])
    el(id).hidden = true;
  for (const id of [
    "records",
    "avail",
    "code",
    "access",
    "expiry",
    "found",
    "result",
    "deadline",
    "pair-name",
  ])
    el(id).replaceChildren();
  for (const id of ["auth", "search", "proposal"]) el(id).reset();
  el("kind").querySelector("option[value=routine]")?.remove();
  el("login").hidden = !trustedHost;
  el("day").value = today();
  displayAction();
}
async function request(data) {
  if (!trustedHost) throw Error("unavailable");
  if (data.action === "assistant") data.device = code;
  const res = await fetch("/.netlify/functions/assistant", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (res.status === 401) clear();
  if (res.status === 429) throw Error("limited");
  const json = await res.json();
  if (json.error === "session_changed") clear();
  if (!res.ok) throw Error(json.error || "unavailable");
  return json;
}
async function run(op, quiet = false) {
  if (waiting) return;
  waiting = true;
  message();
  const controls = document.querySelectorAll("input,button,select,textarea");
  controls.forEach((c) => (c.disabled = true));
  try {
    await op();
  } catch (e) {
    if (!code) clear();
    if (!quiet || e.message !== "sign_in")
      message(
        Object.hasOwn(errors, e.message)
          ? errors[e.message]
          : errors.unavailable +
              " " +
              (/^[a-z_]+$/.test(e.message) ? e.message : ""),
      );
  } finally {
    waiting = false;
    controls.forEach((c) => (c.disabled = false));
    el("loading").hidden = true;
  }
}
function displayAction() {
  if (projectPreview) {
    el("submit").textContent = "提交至 QA 待确认";
    return;
  }
  el("submit").textContent =
    el("kind").value === "routine" && el("sourceType").value === "conversation"
      ? "按预授权范围执行"
      : "提交整批预览";
}
function status(d) {
  if (
    !Object.hasOwn(levels, d.state) ||
    d.environment !== (qa ? "qa" : "personal")
  ) {
    clear();
    throw Error("unavailable");
  }
  if (code !== d.code) clear();
  code = d.code;
  if (qa && d.projectPreview && !projectPreview) {
    projectPreview = true;
    el("changes").querySelector("h2").textContent = "模拟任务预览";
    el("changes").querySelector("p").textContent =
      "仅限本测试项目，最多 1 天。先查询，10 分钟内可提交一条待审，不写入任务或日历。禁止真实资料。";
    for (const id of ["kind", "sourceType", "term", "days"]) {
      el(id).hidden = true;
      el(id).labels[0].hidden = true;
    }
    el("kind").value = "preview";
    el("payload").labels[0].textContent = "模拟任务标题";
    el("payload").rows = 3;
    el("payload").maxLength = 80;
    el("payload").placeholder = "一条测试任务，最多 80 个字符";
    el("proposal").querySelector("details").hidden = true;
    el("search").parentElement.querySelector("h2").textContent = "查询 QA 项目";
    el("search").querySelector("button").textContent = "查询项目和任务";
    displayAction();
  }
  el("login").hidden = true;
  el("logout").hidden = false;
  el("pair").hidden = d.state !== "pending";
  el("workspace").hidden = d.state === "pending";
  clearTimeout(timer);
  // A month is longer than one browser timer's maximum delay.
  const until = Date.parse(d.expires);
  function expire() {
    const left = until - Date.now();
    if (left > 0) {
      timer = setTimeout(expire, Math.min(left, 2147483646));
      return;
    }
    clear();
    message(errors.device_inactive);
  }
  expire();
  if (d.state === "pending") {
    el("pair-name").textContent = d.agent;
    el("code").textContent = d.code;
    el("deadline").textContent =
      "请在 " + time(d.expires) + " 前完成核对并点击下方按钮。";
    return;
  }
  el("access").textContent = d.agent + " · " + levels[d.state] + " · " + code;
  el("expiry").textContent =
    (d.rolling && !d.projectPreview
      ? "长期授权 · 成功查询后自动续期 30 天。若不再查询，有效至 "
      : "授权最晚到 ") + time(d.expires) + "，可随时在主站撤销。";
  el("changes").hidden = d.state === "read";
  el("read").hidden = d.state !== "read";
  if (
    d.state === "routine" &&
    !el("kind").querySelector("option[value=routine]")
  )
    el("kind").add(new Option("日常维护 · 按授权执行", "routine"));
}
function entry(parent, title, info, raw) {
  const li = document.createElement("li"),
    b = document.createElement("strong"),
    detail = document.createElement("div");
  b.textContent = title;
  detail.textContent = info;
  li.append(b, detail);
  if (raw) {
    const box = document.createElement("details"),
      summary = document.createElement("summary"),
      pre = document.createElement("pre");
    summary.textContent = "引用 ID 与版本";
    pre.textContent = JSON.stringify(raw, null, 2);
    box.append(summary, pre);
    li.append(box);
  }
  el(parent).append(li);
}
async function lookup(offset = 0) {
  if (projectPreview) {
    const data = await request({
      action: "assistant",
      request: {action: "read", day: el("day").value},
    });
    status(data.device);
    const r = data.result;
    el("records").replaceChildren();
    el("found").textContent = r.project + " · " + r.tasks.length + " 个任务 · 查询于 " + time(r.queriedAt);
    for (const t of r.tasks) {
      entry("records", t.title, [
        t.priority, t.status, t.due && "截止 " + t.due,
        t.minutes != null ? t.minutes + " 分钟" : "",
        t.parent ? "父任务 " + t.parent : t.milestone && "里程碑 " + t.milestone,
      ].filter(Boolean).join(" · "));
    }
    for (const b of r.blocks) entry("records", b.title, b.start + " – " + b.end);
    return;
  }
  if (!offset)
    query = {
      action: "read",
      day: el("day").value,
      days: Number(el("days").value),
      ...(el("term").value.trim() ? { search: el("term").value.trim() } : {}),
    };
  const data = await request({
    action: "assistant",
    request: { ...query, offset },
  });
  status(data.device);
  const r = data.result;
  el("records").replaceChildren();
  el("avail").replaceChildren();
  el("found").textContent =
    "本页 " +
    r.records.length +
    " 条" +
    (r.googleBusyCachedAt
      ? " · 外部忙闲更新于 " + time(r.googleBusyCachedAt)
      : " · 无外部忙闲缓存");
  for (const x of r.records) {
    entry(
      "records",
      names[x.kind] + " · " + x.title,
      [
        x.priority,
        x.status,
        x.due && "截止 " + x.due,
        x.due_at && "截止 " + time(x.due_at),
        x.estimated_minutes != null ? x.estimated_minutes + " 分钟" : null,
        x.starts_at && time(x.starts_at) + " – " + time(x.ends_at),
        x.google_sync && "已连接日历",
      ]
        .filter(Boolean)
        .join(" · "),
      x,
    );
  }
  for (const x of r.availability)
    entry(
      "avail",
      x.day,
      x.free
        .map(([s, e]) => s.slice(11, 16) + "–" + e.slice(11, 16))
        .join(" · ") || "无",
    );
  el("free").hidden = false;
  next = r.next;
  el("more").hidden = next === null;
}
el("auth").onsubmit = (e) => {
  e.preventDefault();
  void run(async () => {
    const call = request({
      action: "login",
      agent: el("agent").value,
      email: el("email").value,
      password: el("password").value,
    });
    el("password").value = "";
    el("email").value = "";
    status(await call);
  });
};
el("resume").onclick = () =>
  run(async () => status(await request({ action: "status" })));
el("logout").onclick = () =>
  run(async () => {
    try {
      await request({ action: "logout" });
    } catch {
      throw Error("check_revoke");
    } finally {
      clear();
    }
  });
el("search").onsubmit = (e) => {
  e.preventDefault();
  void run(() => lookup());
};
el("more").onclick = () => run(() => lookup(next));
el("kind").onchange = el("sourceType").onchange = displayAction;
el("proposal").onsubmit = (e) => {
  e.preventDefault();
  void run(async () => {
    el("result").hidden = true;
    if (projectPreview) {
      const data = await request({
        action: "assistant",
        request: { action: "preview", title: el("payload").value },
      });
      status(data.device);
      const r = data.result;
      el("result").textContent =
        states[r.state] + " · 回执 " + r.receipt +
        (r.replayed ? " · 已有回执" : "");
      el("result").hidden = false;
      el("payload").value = "";
      return;
    }
    let doc;
    try {
      doc = JSON.parse(el("payload").value);
    } catch {
      throw Error("invalid_json");
    }
    if (
      !doc ||
      typeof doc.source !== "string" ||
      !Array.isArray(doc.changes) ||
      Object.keys(doc).length !== 2
    )
      throw Error("invalid_input");
    const data = await request({
      action: "assistant",
      request: {
        source: doc.source,
        changes: doc.changes,
        action: el("kind").value,
        sourceType: el("sourceType").value,
      },
    });
    status(data.device);
    const r = data.result;
    el("result").textContent =
      states[r.state] +
      " · " +
      r.items.length +
      " 项 · 回执 " +
      r.batch.slice(0, 8) +
      (r.replayed ? " · 已有回执" : "") +
      (r.reasons?.length
        ? "\n" +
          r.reasons
            .map((k) => (Object.hasOwn(reasons, k) ? reasons[k] : k))
            .join(" · ")
        : "");
    el("result").hidden = false;
    el("payload").value = "";
  });
};
function resume() {
  void run(async () => status(await request({ action: "status" })), true);
}
window.addEventListener("pagehide", clear);
window.addEventListener("pageshow", (e) => {
  if (e.persisted) resume();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && code) resume();
});
resume();
