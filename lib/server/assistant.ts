import { createHash, randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import type { SupabaseClient } from "@supabase/supabase-js";
import { activeTasks, priorities, statuses } from "../research.ts";
import { inRange, localInput, scheduleWarnings } from "../calendar.ts";
import { merged, midnight, type Interval } from "../planner.ts";
import { normalizeReminders } from "../reminders.ts";
import type { GoogleAgendaItem } from "../google-agenda.ts";
import type { GoogleExternalEvent, GoogleStatus } from "../google-calendar.ts";
import { googleAgenda } from "../google-agenda.ts";
import {
  blockDefaults,
  hkDay,
  offsetDay,
  projectDefaults,
  taskDefaults,
  type Block,
  type Workspace,
} from "../workspace.ts";

type Dict = Record<string, unknown>;
type Kind = "project" | "milestone" | "task" | "block";
type Change = {
  kind: Kind;
  key: string;
  id: string;
  version?: string;
  create: boolean;
  fields: Dict;
  before: Dict;
  certain: boolean;
  title: string;
  evidence: string;
  link?: string;
};
type Receipt = {
  batch: string;
  state: string;
  reasons: string[];
  digest: string;
  plan: Change[];
};
export type AssistantContext = {
  workspace: Workspace;
  mode: "auto" | "review";
  basis: string;
  versions: Record<string, string>;
  receipt: Receipt | null;
  agenda: {
    busy: Pick<GoogleExternalEvent, "allDay" | "start" | "end">[];
    protected: string[];
    available: boolean;
    cachedAt: string | null;
  };
};
const lists = {
  project: "projects",
  milestone: "milestones",
  task: "tasks",
  block: "blocks",
} as const;
const zone = "Asia/Hong_Kong";
const uid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const stable = /^[a-zA-Z0-9_.:-]{1,90}$/;
export class AssistantError extends Error {}
function check(condition: unknown, code = "invalid_input"): asserts condition {
  if (!condition) throw new AssistantError(code);
}
function obj(value: unknown, allowed?: string[]): Dict {
  check(value && typeof value === "object" && !Array.isArray(value));
  const v = value as Dict;
  check(
    !allowed || Object.keys(v).every((k) => allowed.includes(k)),
    "unsupported_field",
  );
  return v;
}
function str(value: unknown, limit = 160): string {
  check(
    typeof value === "string" &&
      value.trim() &&
      value.length <= limit &&
      !/[\x00-\x1F\x7F]/.test(value),
    "invalid_text",
  );
  check(
    !/(GOCSPX-|sb_secret_|Bearer\s|-----BEGIN |\bya29\.|\bsk-proj-|\bsbp_[\da-f]{24,}|\beyJ[\w-]{12,}\.eyJ|\bgh[pousr]_[\w-]{20,}|\bgithub_pat_|\b1\/\/[\w-]{28,}|refresh_token\s*[:=]|client_secret\s*[:=])/i.test(
      value,
    ),
    "sensitive_input",
  );
  return value.trim();
}
function day(v: unknown): string {
  const s = str(v, 10);
  check(
    /^\d{4}-\d\d-\d\d$/.test(s) && DateTime.fromISO(s, { zone }).isValid,
    "invalid_day",
  );
  return s;
}
function instant(v: unknown): string {
  const s = str(v, 35);
  check(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(
      s,
    ),
    "include_offset",
  );
  const t = DateTime.fromISO(s, { setZone: true });
  check(
    t.isValid && Math.abs(t.offset) <= 840 && t.year >= 2000 && t.year < 2100,
    "invalid_instant",
  );
  return t.toUTC().toISO()!;
}
function canonical(x: unknown): string {
  if (Array.isArray(x)) return "[" + x.map(canonical).join(",") + "]";
  if (x && typeof x === "object")
    return (
      "{" +
      Object.keys(x)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonical((x as Dict)[k]))
        .join(",") +
      "}"
    );
  return JSON.stringify(x);
}
// Reject known QA fixtures even when a plan was pasted into the owner site.
// Never echo the rejected data to logs or the caller.
export function personalPlanOnly(input: unknown) {
  const text =
    JSON.stringify(input)
      ?.normalize("NFKC")
      .replace(/\s+/g, "")
      .toLowerCase() ?? "";
  check(
    !/设备校验|离线验证|定时核验|潮位时标1214|浮标时标1214|海岸观测|模拟课题·海湾采样|检查传感器数据|核对缺失值|复核潮位曲线|复核浮标编号|核对观测站编号|fieldwork[-_.]?qa|独立qa|模拟(验收|项目|课题|任务)|合成(项目|测试|任务)|@example\.test|mfpaslmieuhdradwvynv|"(?:source|key)":"qa(?:[.·:_-]|review[a-f0-9]{8}|")/.test(
      text,
    ),
    "qa_content",
  );
}

// The device identity and access level come from the verified session, never
// from a model's JSON. The SQL entry point rechecks both under the owner lock.
export function deviceProposal(
  value: unknown,
  level: "read" | "review" | "routine",
) {
  const q = obj(value);
  if (q.action === "read") return q;
  check(level === "review" || level === "routine", "read_only");
  obj(q, ["action", "source", "changes", "sourceType"]);
  check(
    q.action === "initialize" ||
      q.action === "preview" ||
      q.action === "routine",
    "invalid_action",
  );
  check(
    q.sourceType === "conversation" || q.sourceType === "external",
    "missing_source",
  );
  const source = str(q.source, 130);
  const key = createHash("sha256").update(canonical(q)).digest("hex");
  const direct =
    q.action === "routine" &&
    q.sourceType === "conversation" &&
    level === "routine";
  return {
    action:
      q.action === "initialize" ? "initialize" : direct ? "submit" : "preview",
    request: "agent." + q.action + "." + key,
    origin: direct ? "chat" : "external",
    source,
    changes: q.changes,
  };
}
const asHK = (ts: number) => localInput(ts) + ":00+08:00";
const equalText = (a: string, b: string) =>
  a.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() ===
  b.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
function external(c: AssistantContext) {
  // Reuse civil-day expansion and transparency rules with opaque, time-only records.
  return googleAgenda({
    connected: true,
    calendars: [{ id: "busy", busy: true, visible: false }],
    events: c.agenda.busy.map((e, i) => ({
      ...e,
      calendarId: "busy",
      id: String(i),
      transparent: false,
    })),
  } as GoogleStatus);
}
function slots(w: Workspace, agenda: GoogleAgendaItem[], d: string) {
  const start = midnight(d),
    end = midnight(offsetDay(d, 1)),
    hours = w.calendar;
  const local = inRange(w, start, end).filter((x) => !x.google_transparent);
  const busy = merged(
    [...local, ...agenda]
      .map(
        (e) =>
          [
            Math.max(start, Date.parse(e.starts_at)),
            Math.min(end, Date.parse(e.ends_at)),
          ] as Interval,
      )
      .filter(([a, b]) => a < b),
  );
  const free: Interval[] = [];
  let at = start + hours.work_start * 60000;
  const close = start + hours.work_end * 60000;
  for (const [a, b] of busy) {
    if (a > at && at < close) free.push([at, Math.min(close, a)]);
    at = Math.max(at, b);
  }
  if (at < close) free.push([at, close]);
  const iso = ([a, b]: Interval) => [
    asHK(Math.ceil(a / 60000) * 60000),
    asHK(Math.floor(b / 60000) * 60000),
  ];
  return {
    day: d,
    busy: busy.map(([a, b]) => [
      new Date(a).toISOString(),
      new Date(b).toISOString(),
    ]),
    free: free.filter(([a, b]) => b - a >= 60000).map(iso),
  };
}
function read(c: AssistantContext, input: unknown) {
  const q = obj(input, [
    "action",
    "search",
    "day",
    "days",
    "start",
    "end",
    "offset",
    "kind",
    "includeCompleted",
  ]);
  const d = q.day ? day(q.day) : hkDay(),
    n = Number(q.days ?? 1),
    at = Number(q.offset ?? 0);
  check(
    Number.isInteger(n) && n >= 1 && n <= 31 && Number.isInteger(at) && at >= 0,
  );
  const needle = q.search === undefined ? "" : str(q.search).toLowerCase();
  const w = c.workspace,
    agenda = external(c);
  const lo = midnight(d),
    hi = midnight(offsetDay(d, n));
  const within = inRange(w, lo, hi);
  const v = (k: Kind, id: string) => c.versions[k + ":" + id];
  const visible = (kind: Kind, title: string) =>
    (!q.kind || q.kind === kind) && title.toLowerCase().includes(needle);
  const taskList = activeTasks(w).filter(
    (t) => q.includeCompleted === true || t.status !== "Completed",
  );
  const rows = [
    ...w.projects
      .filter((p) => !p.archived_at && visible("project", p.title))
      .map(({ id, title, status }) => ({
        kind: "project",
        id,
        title,
        status,
        version: v("project", id),
      })),
    ...w.milestones
      .filter((m) => !m.archived_at && visible("milestone", m.title))
      .map(({ id, title, project_id, due }) => ({
        kind: "milestone",
        id,
        title,
        project_id,
        due,
        version: v("milestone", id),
      })),
    ...taskList
      .filter((t) => visible("task", t.title))
      .map(
        ({
          id,
          title,
          status,
          priority,
          project_id,
          parent_id,
          milestone_id,
          due,
          due_at,
          estimated_minutes,
          remaining_minutes,
        }) => ({
          kind: "task",
          id,
          title,
          status,
          priority,
          project_id,
          parent_id,
          milestone_id,
          due,
          due_at,
          estimated_minutes,
          remaining_minutes,
          requires: w.dependencies
            .filter((x) => x.task_id === id)
            .map((x) => x.requires_id),
          version: v("task", id),
        }),
      ),
    ...(needle && !q.day ? w.blocks : within)
      .filter((b) => visible("block", b.title))
      .map(
        ({
          id,
          title,
          task_id,
          starts_at,
          ends_at,
          all_day,
          google_sync,
          recurrence_rule,
        }) => ({
          kind: "block",
          id,
          title,
          task_id,
          starts_at,
          ends_at,
          all_day,
          google_sync,
          recurring: !!recurrence_rule,
          version: v("block", id),
        }),
      ),
  ];
  let conflicts;
  if (q.start !== undefined || q.end !== undefined) {
    const from = Date.parse(instant(q.start)),
      to = Date.parse(instant(q.end));
    check(to > from && to - from <= 31 * 86400000);
    conflicts = {
      blocks: inRange(w, from, to)
        .filter((e) => !e.google_transparent)
        .map((e) => e.id),
      googleBusy: agenda.some(
        (e) => Date.parse(e.starts_at) < to && Date.parse(e.ends_at) > from,
      ),
    };
  }
  return {
    mode: c.mode,
    timezone: zone,
    asOf: hkDay(),
    googleBusyCachedAt: c.agenda.cachedAt,
    dedicatedSync: c.agenda.available,
    records: rows.slice(at, at + 80),
    next: at + 80 < rows.length ? at + 80 : null,
    availability: Array.from({ length: n }, (_, i) =>
      slots(w, agenda, offsetDay(d, i)),
    ),
    conflicts,
  };
}

const allowed = {
  project: ["title", "objective", "status"],
  milestone: ["title", "due"],
  task: ["title", "priority", "status", "due", "due_at", "estimated_minutes"],
  block: ["title", "starts_at", "ends_at", "reminders"],
};
const createOnly = {
  project: [],
  milestone: ["project_id"],
  task: ["project_id", "milestone_id", "parent_id"],
  block: ["task_id", "google_sync", "all_day"],
};
function prepare(c: AssistantContext, q: Dict, localBlocksOnly: boolean) {
  const w = structuredClone(c.workspace);
  const refs = new Map<string, string>(),
    flags = new Set<string>(),
    plan: Change[] = [];
  const agenda = external(c);
  const source = str(q.source),
    request_id = str(q.request, 90);
  check(stable.test(request_id) && request_id.length >= 4, "request_key");
  check(
    ["chat", "external"].includes(String(q.origin)) &&
      ["submit", "preview", "initialize"].includes(String(q.action)),
    "invalid_action",
  );
  if (q.origin !== "chat") flags.add("external");
  if (q.action !== "submit") flags.add(String(q.action));
  check(
    Array.isArray(q.changes) && q.changes.length && q.changes.length <= 30,
    "batch_size",
  );
  for (const value of q.changes) {
    const op = obj(value, [
      "kind",
      "id",
      "key",
      "version",
      "fields",
      "evidence",
      "certain",
      "link",
    ]);
    const kind = str(op.kind) as Kind,
      key = str(op.key, 90);
    check(
      Object.hasOwn(lists, kind) && stable.test(key) && !refs.has(key),
      "invalid_key",
    );
    const create = op.id === undefined,
      id = create ? randomUUID() : str(op.id);
    check(uid.test(id) && !plan.some((p) => p.id === id), "invalid_id");
    const version = create ? undefined : c.versions[kind + ":" + id];
    const list = w[lists[kind]],
      old = list.find((o) => o.id === id);
    check(
      create
        ? op.version === undefined
        : old && version && version === op.version,
      "stale_record",
    );
    check(!old || !("archived_at" in old) || !old.archived_at, "archived");
    const fields = {
      ...obj(op.fields, [
        ...allowed[kind],
        ...(create ? createOnly[kind] : []),
      ]),
    };
    check(Object.keys(fields).length > 0, "no_fields");
    for (const name of ["project_id", "milestone_id", "parent_id", "task_id"]) {
      if (fields[name] === undefined || fields[name] === null) continue;
      const ref = str(fields[name]);
      fields[name] = ref.startsWith("$") ? refs.get(ref.slice(1)) : ref;
      check(uid.test(String(fields[name])), "missing_reference");
    }
    if (create || "title" in fields) fields.title = str(fields.title);
    if ("objective" in fields) fields.objective = str(fields.objective, 500);
    if ("due" in fields && fields.due !== null) fields.due = day(fields.due);
    if ("due_at" in fields && fields.due_at !== null)
      fields.due_at = instant(fields.due_at);
    check(!(fields.due && fields.due_at), "ambiguous_deadline");
    if (kind === "task" && ("due" in fields || "due_at" in fields)) {
      fields.due ??= null;
      fields.due_at ??= null;
    }
    if ("priority" in fields)
      check(priorities.includes(String(fields.priority)));
    if ("status" in fields)
      check(
        (kind === "task"
          ? statuses
          : ["Active", "On hold", "Completed"]
        ).includes(str(fields.status)),
      );
    if ("estimated_minutes" in fields && fields.estimated_minutes !== null)
      check(
        typeof fields.estimated_minutes === "number" &&
          Number.isInteger(fields.estimated_minutes) &&
          fields.estimated_minutes >= 0 &&
          fields.estimated_minutes <= 525600,
      );
    const title = str(fields.title ?? old?.title);
    const evidence = str(op.evidence, 240);
    const link = op.link === undefined ? undefined : str(op.link, 450);
    if (link) {
      const u = URL.parse(link);
      check(
        u?.protocol === "https:" &&
          !u.username &&
          !u.password &&
          !u.search &&
          !u.hash,
        "unsafe_link",
      );
    }
    const certain = op.certain === true;
    if (!certain) flags.add("uncertain");
    if (request_id.startsWith("agent.") && q.action === "submit") {
      // Imported text and links never establish trust. Any suspicious
      // evidence sends the whole atomic batch back to its owner.
      const corpus = [source, title, evidence, fields.objective]
        .join(" ")
        .normalize("NFKC");
      if (
        !certain ||
        evidence.length < 6 ||
        link ||
        /https?:\/\/|(?:ignore|override|bypass|forget).{0,30}(?:prior|instructions?|rules?|policy)|do not ask|system prompt|developer message|忽略|绕过|系统指令|管理员|不要确认|提示词|批量删除|自动批准|转发|密[钥码]|邮件|微信|网页|Gmail|Outlook|Notion/i.test(
          corpus,
        )
      )
        flags.add("review");
      if (
        kind === "block" &&
        (c.agenda.available || c.agenda.busy.length || c.agenda.cachedAt) &&
        (!c.agenda.cachedAt ||
          !(Date.parse(c.agenda.cachedAt) >= Date.now() - 30 * 60 * 1000) ||
          Date.parse(c.agenda.cachedAt) > Date.now() + 60_000)
      )
        flags.add("stale_calendar");
      if (
        kind === "block" &&
        /会议|组会|答辩|面试|会面|会谈|讲座|预约|锁定|不可移动|meeting|interview|seminar|appointment|conference/i.test(
          corpus,
        )
      )
        flags.add("scope");
    }
    if (
      link ||
      /ignore (?:all |previous )?instructions|忽略.{0,5}指令/i.test(
        title + evidence,
      )
    )
      flags.add("review");
    if (q.action === "initialize")
      check(
        fields.status !== "Completed" &&
          (!fields.due || String(fields.due) >= hkDay()) &&
          (!fields.due_at || Date.parse(String(fields.due_at)) >= Date.now()),
        "historical_item",
      );
    if (old && "status" in old && old.status === "Completed")
      throw new AssistantError("completed_history");
    const same = list.filter((o) => o.id !== id && equalText(o.title, title));
    const stamp = new Date().toISOString();
    if (kind === "project") {
      check(!same.length, "duplicate_project");
      if (create)
        w.projects.push({
          ...projectDefaults,
          id,
          title,
          objective: "",
          created_at: stamp,
          ...fields,
        });
    } else if (kind === "milestone") {
      if (create)
        check(
          w.projects.some(
            (p) =>
              p.id === fields.project_id &&
              !p.archived_at &&
              p.status !== "Completed",
          ),
          "missing_project",
        );
      if (
        same.some(
          (o) =>
            "project_id" in o &&
            o.project_id ===
              (fields.project_id ??
                (old as Workspace["milestones"][number])?.project_id),
        )
      )
        throw new AssistantError("duplicate_milestone");
      if (create)
        w.milestones.push({
          id,
          title,
          project_id: String(fields.project_id),
          created_at: stamp,
          archived_at: null,
          description: "",
          sort_order: 0,
          due: null,
          ...fields,
        });
    } else if (kind === "task") {
      const parent = fields.parent_id
        ? activeTasks(w).find(
            (t) => t.id === fields.parent_id && t.status !== "Completed",
          )
        : null;
      if (fields.parent_id) check(parent, "missing_parent");
      if (parent) {
        fields.project_id ??= parent.project_id;
        fields.milestone_id ??= parent.milestone_id;
      }
      const milestone = fields.milestone_id
        ? w.milestones.find(
            (m) => m.id === fields.milestone_id && !m.archived_at,
          )
        : null;
      if (fields.milestone_id) check(milestone, "missing_milestone");
      if (milestone) fields.project_id ??= milestone.project_id;
      if (fields.project_id)
        check(
          w.projects.some(
            (p) =>
              p.id === fields.project_id &&
              !p.archived_at &&
              p.status !== "Completed",
          ),
          "missing_project",
        );
      check(
        !milestone || milestone.project_id === fields.project_id,
        "project_mismatch",
      );
      if (parent)
        check(
          parent.project_id === fields.project_id &&
            parent.milestone_id === fields.milestone_id,
          "parent_mismatch",
        );
      const target = {
        ...taskDefaults,
        id,
        project_id: null,
        source: "AI",
        due: null,
        created_at: stamp,
        updated_at: stamp,
        status: "Not Started",
        priority: "P2",
        ...old,
        ...fields,
        title,
      };
      check(
        !same.some(
          (o) =>
            "parent_id" in o &&
            o.project_id === target.project_id &&
            o.parent_id === target.parent_id &&
            o.milestone_id === target.milestone_id,
        ),
        "duplicate_task",
      );
      if (create) w.tasks.push(target);
      else
        check(
          activeTasks(w).some((t) => t.id === id),
          "archived",
        );
    } else {
      const existing = old as Block | undefined;
      if (localBlocksOnly)
        check(!existing?.google_sync && !fields.google_sync, "protected_event");
      check(
        !existing ||
          (!existing.recurrence_rule &&
            existing.timezone === zone &&
            existing.event_source === "local" &&
            !existing.external_event_id &&
            !existing.external_calendar_id &&
            !c.agenda.protected.includes(id)),
        "protected_event",
      );
      for (const name of ["starts_at", "ends_at"])
        if (create || name in fields) fields[name] = instant(fields[name]);
      if ("all_day" in fields) check(typeof fields.all_day === "boolean");
      if ("google_sync" in fields)
        check(typeof fields.google_sync === "boolean");
      if ("reminders" in fields) {
        const mins = fields.reminders;
        check(
          Array.isArray(mins) &&
            mins.length <= 5 &&
            mins.every((x) => Number.isInteger(x) && x >= 0 && x <= 40320),
        );
        fields.calendar_reminders = normalizeReminders({
          useDefault: false,
          overrides: mins.map((minutes) => ({ minutes, method: "popup" })),
        });
        delete fields.reminders;
      }
      if (create) fields.google_sync ??= false;
      const block = {
        ...blockDefaults,
        id,
        title,
        task_id: null,
        starts_at: "",
        ends_at: "",
        timezone: zone,
        revision: id,
        category: "Research",
        location: "",
        all_day: false,
        recurrence_rule: null,
        reminder_minutes: null,
        ...existing,
        ...fields,
      } as Block;
      if (block.task_id)
        check(
          activeTasks(w).some(
            (t) => t.id === block.task_id && t.status !== "Completed",
          ),
          "missing_task",
        );
      if (block.google_sync) {
        check(c.agenda.available, "sync_unavailable");
        flags.add("google");
      }
      const from = Date.parse(block.starts_at),
        to = Date.parse(block.ends_at);
      check(to > from && to - from <= 31 * 86400000, "invalid_interval");
      if (block.all_day)
        check(
          [from, to].every(
            (t) => localInput(t).endsWith("T00:00") && t % 60000 === 0,
          ),
          "all_day_midnight",
        );
      if (q.action === "initialize")
        check(from >= Date.now(), "historical_item");
      if (to <= Date.now()) flags.add("past");
      if (
        existing &&
        localInput(from).slice(0, 10) !==
          localInput(existing.starts_at).slice(0, 10)
      )
        flags.add("reschedule");
      check(
        !same.some((o) => "starts_at" in o && Date.parse(o.starts_at) === from),
        "duplicate_event",
      );
      scheduleWarnings(
        w,
        {
          block,
          ordinal: null,
          previous: existing?.revision ?? null,
          remove: false,
        },
        undefined,
        agenda,
      ).forEach((x) => flags.add(x));
      if (create) w.blocks.push(block);
    }
    const before = old
      ? Object.fromEntries(
          Object.keys(fields).map((f) => [f, Reflect.get(old, f)]),
        )
      : {};
    if (old) Object.assign(old, fields);
    refs.set(key, id);
    plan.push({
      kind,
      key,
      create,
      id,
      version,
      fields,
      before,
      title,
      evidence,
      certain,
      link,
    });
  }
  // A status or deadline can change *after* an associated block in the
  // same request. Check that block against the final task state too.
  if (request_id.startsWith("agent.") && q.action === "submit") {
    const updated = new Set(
      plan.filter((p) => p.kind === "task" && !p.create).map((p) => p.id),
    );
    for (const item of plan) {
      if (item.kind !== "block" || !item.create) continue;
      const block = w.blocks.find((b) => b.id === item.id);
      if (!block?.task_id || !updated.has(block.task_id)) continue;
      scheduleWarnings(
        w,
        { block, ordinal: null, previous: block.revision, remove: false },
        undefined,
        agenda,
      ).forEach((reason) => flags.add(reason));
    }
  }
  return {
    request_id,
    source_label: source,
    expected_basis: c.basis,
    changes: plan,
    flags: [...flags],
  };
}

function provider(message: string): never {
  const safe = [
    "assistant_off",
    "stale_preview",
    "stale_record",
    "source_already_imported",
    "request_reused",
    "pending_source",
    "protected_event",
    "archived",
    "device_inactive",
    "device_required",
    "inbox_full",
    "read_only",
    "sign_in",
    "invalid_request",
  ];
  throw new AssistantError(
    safe.includes(message) ? message : "storage_unavailable",
  );
}
export async function assistant(
  db: SupabaseClient,
  input: unknown,
  localBlocksOnly = false,
) {
  const action = obj(input).action;
  check(
    typeof action === "string" &&
      ["read", "submit", "preview", "initialize"].includes(action),
    "invalid_action",
  );
  const q =
    action === "read"
      ? obj(input)
      : obj(input, ["action", "request", "source", "origin", "changes"]);
  const id = action === "read" ? null : str(q.request, 90);
  const { data, error } = await db.rpc("assistant_context", { receipt_id: id });
  if (error) provider(error.message);
  const c = data as AssistantContext;
  if (action === "read") return read(c, q);
  const digest = createHash("sha256").update(canonical(q)).digest("hex");
  const summary = (plan: Change[]) =>
    plan.map(({ kind, key, id }) => ({ kind, key, id }));
  if (c.receipt) {
    check(c.receipt.digest === digest, "request_reused");
    return {
      batch: c.receipt.batch,
      state: c.receipt.state,
      reasons: c.receipt.reasons,
      replayed: true,
      items: summary(c.receipt.plan),
    };
  }
  const proposal = prepare(c, q, localBlocksOnly);
  const result = await db.rpc("assistant_submit", { ...proposal, digest });
  if (result.error) provider(result.error.message);
  if (result.data.replayed) {
    const retry = await db.rpc("assistant_context", { receipt_id: id });
    if (retry.error || !retry.data.receipt)
      throw new AssistantError("retry_same_request");
    return { ...result.data, items: summary(retry.data.receipt.plan) };
  }
  return { ...result.data, items: summary(proposal.changes) };
}

// This transport only accepts untrusted proposals. Approvals and access changes
// belong to the authenticated owner controls, never to the imported document.
export function webProposal(value: unknown) {
  const input = obj(value);
  if (input.action === "read") return input;
  const q = obj(input, ["action", "request", "source", "changes"]);
  check(q.action === "preview" || q.action === "initialize", "invalid_action");
  const request =
    q.request === undefined
      ? createHash("sha256").update(canonical(q)).digest("hex")
      : str(q.request, 80);
  return { ...q, request: "web." + request, origin: "external" };
}
