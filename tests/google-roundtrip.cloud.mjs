// Explicit opt-in against the bound QA calendar. Run only with the owner's permission for individual fixture writes.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseEnv } from "node:util";
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { loadQA } from "./cloud/profile.ts";
import {
  googleConfig,
  googleScopes,
  validGoogleAccess,
} from "../lib/server/google-auth.ts";
import { appCreatedScope } from "../lib/google-calendar.ts";
import { googleStore } from "../lib/server/google-store.ts";
import { googleRequest, verifyTarget } from "../lib/server/google-target.ts";
import { hkDay } from "../lib/planning.ts";

const qa = loadQA(),
  origin = "http://127.0.0.1:3000",
  prefix = "FW4B QA · ";
const mode = process.argv[2];
if (
  ["roundtrip", "race", "occurrences", "review", "reconnect"].includes(mode) &&
  process.env.FIELDWORK_GOOGLE_LIVE_QA !== "1"
)
  throw Error(
    "Set FIELDWORK_GOOGLE_LIVE_QA=1 for an authorized synthetic calendar test",
  );
const options = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};
const adminEnv = parseEnv(await readFile(".env.local", "utf8"));
assert.ok(
  googleConfig(adminEnv) && qa.url === adminEnv.NEXT_PUBLIC_SUPABASE_URL,
);
const client = () => createClient(qa.url, qa.key, options);
async function signed(who) {
  const api = client(),
    { data, error } = await api.auth.signInWithPassword(qa.credentials(who));
  assert.ok(!error && data.user, "QA sign-in failed");
  return { api, owner: data.user.id, token: data.session.access_token };
}
const A = await signed("A"),
  B = await signed("B");
const store = googleStore(
  createClient(qa.url, adminEnv.SUPABASE_SECRET_KEY, options),
  A.owner,
);
async function http(account, path, command, expected = 200) {
  const res = await fetch(origin + "/api/google/" + path, {
    method: command ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + account.token,
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: command ? JSON.stringify(command) : undefined,
  });
  const data = await res.json();
  if (res.status !== expected)
    throw Error(path + " returned " + res.status + " " + (data.error ?? ""));
  return data;
}
const snapshot = async (account = A) =>
  (await account.api.rpc("workspace_snapshot").throwOnError()).data;
const status = async () => await http(A, "status");
const command = async (cmd) => await http(A, "bidirectional", cmd);
const sync = async () => {
  const result = await command({ operation: "sync" });
  if (result.failed) {
    const errors = (await status()).dedicated.mappings
      .filter((m) => m.state === "failed")
      .map((m) => m.error);
    throw Error("Mapping failed: " + errors.join(", "));
  }
  return result;
};
const link = async (id) =>
  (await status()).dedicated.mappings.find((m) => m.blockId === id);
const getBlock = async (id) =>
  (await snapshot()).blocks.find((b) => b.id === id);
async function change(
  item,
  previous = null,
  occurrence = null,
  remove = false,
) {
  assert.ok(item.title.startsWith(prefix));
  const { error } = await A.api.rpc("change_calendar_event", {
    expected_owner: A.owner,
    item,
    previous_revision: previous,
    occurrence,
    remove_event: remove,
  });
  if (error) throw Error("QA local event write failed: " + error.code);
}
const before = await status(),
  target = before.dedicated;
assert.ok(target?.calendarId && target.name === "Fieldwork QA 4B");
assert.deepEqual(
  [...before.scopes].sort(),
  [...googleScopes, appCreatedScope].sort(),
);
const other = await http(B, "status");
assert.ok(!other.connected && !other.dedicated);
const auth = await validGoogleAccess(googleConfig(adminEnv), A.owner, store);
const { receipt, provisioned } = await store.target("reserve", {
  generation: auth.generation,
});
assert.equal(provisioned, true);
await verifyTarget(auth.access, target.calendarId, receipt);
const path = "calendars/" + encodeURIComponent(target.calendarId) + "/events";
const endpoint = (id) => path + "/" + encodeURIComponent(id);
const read = (id) => googleRequest(auth.access, endpoint(id));
const list = async () =>
  await googleRequest(auth.access, path, {
    singleEvents: "false",
    maxResults: "250",
    fields: "items(id,summary,status,attendees,recurringEventId),nextPageToken",
  });
const checked = await list();
assert.ok(
  !checked.nextPageToken &&
    (checked.items ?? []).every(
      (e) =>
        !e.attendees?.length &&
        (e.summary?.startsWith(prefix) || e.status === "cancelled"),
    ),
  "The dedicated calendar contains events outside this synthetic suite",
);
assert.ok(
  (await snapshot()).blocks.every(
    (e) => !e.google_sync || e.title.startsWith(prefix),
  ),
  "Unexpected local sync candidates",
);
async function googleEdit(id, body) {
  await verifyTarget(auth.access, target.calendarId, receipt);
  const old = await read(id);
  assert.ok(
    old.summary?.startsWith(prefix) && !old.attendees?.length && old.etag,
  );
  assert.ok(!body?.summary || body.summary.startsWith(prefix));
  return googleRequest(
    auth.access,
    endpoint(id),
    { sendUpdates: "none" },
    { method: body ? "PATCH" : "DELETE", body, etag: old.etag },
  );
}
const day = hkDay(),
  nextDay = new Date(Date.parse(day) + 2 * 86400000).toISOString().slice(0, 10);
const mark = (name) => console.log("PASS " + name);
async function screenshots(kind, expected) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1420, height: 980 },
      timezoneId: "Asia/Hong_Kong",
    });
    await page.goto(origin);
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: /^(设置|Settings)$/ }).click();
    await page
      .locator(".sync-settings")
      .getByText("Fieldwork QA 4B", { exact: true })
      .waitFor();
    const folder =
      process.env.FIELDWORK_REGRESSION_ARTIFACTS === "1"
        ? "test-results/phase-4b"
        : "docs/screenshots/phase-4b";
    await mkdir(folder, { recursive: true });
    if (kind === "conflict" || kind === "deletion-conflict") {
      await page
        .locator(".sync-conflict")
        .filter({ hasText: expected })
        .waitFor();
      await page
        .locator(".sync-settings")
        .filter({
          has: page.getByRole("heading", { name: /Two-way sync|双向同步/ }),
        })
        .screenshot({ path: folder + "/" + kind + ".png" });
      return;
    }
    const [reply] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url() === origin + "/api/google/bidirectional" &&
          r.request().method() === "POST",
      ),
      page
        .locator(".sync-settings")
        .getByRole("button", { name: /^(立即同步|Sync now)$/ })
        .click(),
    ]);
    assert.equal(reply.status(), 200);
    assert.equal((await reply.json()).failed, 0);
    await page.locator(".sync-settings button.primary:enabled").waitFor();
    await page.locator(".google-integration").screenshot({
      path: folder + "/integrations.png",
      mask: [
        page.locator(".google-metadata dd").first(),
        page.locator(".google-choices .google-choice strong"),
      ],
      maskColor: "#545664",
    });
    await nav.getByRole("button", { name: /^(日历|Calendar)$/ }).click();
    await page
      .locator(".calSwitch")
      .getByRole("button", { name: /^(日|Day)$/ })
      .click();
    await page
      .locator(".fc-event")
      .filter({ hasText: expected })
      .first()
      .waitFor();
    await page
      .locator(".calendarSpace")
      .screenshot({ path: folder + "/calendar.png" });
    await page
      .locator(".fc-event")
      .filter({ hasText: expected })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    assert.ok(
      await dialog
        .getByRole("checkbox", { name: /专属日历|dedicated calendar/ })
        .isChecked(),
    );
    await dialog.screenshot({ path: folder + "/event-editor.png" });
  } finally {
    await browser.close();
  }
}

const witnessFile = "private/phase-4b-reconnect.json";
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function witness() {
  const w = await snapshot();
  const local = w.blocks.filter(
    (b) => b.title === prefix + "Reconnect witness",
  );
  const remote = (await list()).items.filter(
    (e) => e.summary === prefix + "Reconnect witness",
  );
  assert.ok(
    local.length === 1 &&
      remote.length === 1 &&
      (await link(local[0].id)).remoteId === remote[0].id,
  );
  return {
    identity: hash([target.calendarId, local[0].id, remote[0].id]),
    workspace: hash([w.tasks, w.blocks, w.exceptions]),
    grant: hash(auth.generation),
  };
}
if (mode === "review") {
  await screenshots("calendar", prefix + "Reconnect witness");
  mark(
    "authenticated browser manual sync, actual calendar editor and checked event eligibility",
  );
} else if (mode === "checkpoint") {
  await validGoogleAccess(
    googleConfig(adminEnv),
    A.owner,
    store,
    auth.generation,
  );
  await mkdir("private", { recursive: true });
  await writeFile(witnessFile, JSON.stringify(await witness()));
  mark(
    "real refresh grant and pre-disconnect fingerprint recorded without storing account identifiers or credentials",
  );
} else if (mode === "disconnect" && process.env.FIELDWORK_QA_REVOKE === "1") {
  const checkpoint = JSON.parse(await readFile(witnessFile, "utf8"));
  assert.deepEqual(await witness(), checkpoint);
  const e = checked.items.find(
    (e) => e.summary === prefix + "Reconnect witness",
  );
  await read(e.id);
  const result = await http(A, "disconnect", {});
  assert.ok(result.revoked && result.disconnected);
  const disconnected = await status();
  assert.ok(
    !disconnected.connected &&
      !disconnected.events.length &&
      !(await store.session()),
  );
  const w = await snapshot();
  assert.equal(hash([w.tasks, w.blocks, w.exceptions]), checkpoint.workspace);
  let denied = false;
  for (let i = 0; i < 8 && !denied; i++) {
    try {
      await read(e.id);
    } catch (error) {
      if (error.status !== 401) throw error;
      denied = true;
    }
    if (!denied) await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  assert.ok(denied, "Provider revocation not yet observable");
  mark(
    "online revocation, old access denied, credential removal and byte-equivalent local task/event snapshot",
  );
} else if (
  mode === "occurrences" &&
  process.env.FIELDWORK_GOOGLE_LIVE_QA === "1"
) {
  const roots = (await snapshot()).blocks.filter(
    (b) => b.title.startsWith(prefix) && b.title.endsWith(" Daily sessions"),
  );
  assert.equal(roots.length, 1);
  const b = roots[0],
    remote = (await link(b.id)).remoteId;
  const { items } = await googleRequest(
    auth.access,
    endpoint(remote) + "/instances",
    { showDeleted: "true" },
  );
  const ordered = items.sort(
    (a, b) =>
      Date.parse(a.originalStartTime.dateTime) -
      Date.parse(b.originalStartTime.dateTime),
  );
  assert.equal(ordered.length, 4);
  const title = prefix + "Joint occurrence";
  await change(
    {
      ...b,
      title,
      starts_at: ordered[0].start.dateTime,
      ends_at: ordered[0].end.dateTime,
    },
    b.revision,
    0,
  );
  await googleEdit(ordered[0].id, { location: "QA joint edits room" });
  await sync();
  const joint = await read(ordered[0].id);
  assert.ok(
    joint.summary === title && joint.location === "QA joint edits room",
  );
  const before = await getBlock(b.id);
  await change(
    {
      ...before,
      ends_at: new Date(Date.parse(before.ends_at) + 15 * 60000).toISOString(),
    },
    before.revision,
  );
  await googleEdit(ordered[3].id, {
    summary: prefix + "Independent exception",
  });
  await sync();
  const conflicting = await link(b.id);
  assert.ok(
    conflicting.state === "conflict" &&
      conflicting.conflict.fields.includes("series / exceptions"),
  );
  await command({
    operation: "resolve",
    choice: "google",
    blockId: b.id,
    version: conflicting.version,
  });
  assert.equal(
    Date.parse((await getBlock(b.id)).ends_at),
    Date.parse(before.ends_at),
  );
  assert.ok(
    (await snapshot()).exceptions.some(
      (e) =>
        e.block_id === b.id &&
        e.ordinal === 3 &&
        e.title === prefix + "Independent exception",
    ),
  );
  const aid = crypto.randomUUID();
  const ad = {
    id: aid,
    task_id: null,
    title: prefix + "All-day recurrence",
    all_day: true,
    starts_at: day + "T00:00:00+08:00",
    ends_at: new Date(
      Date.parse(day + "T00:00:00+08:00") + 86400000,
    ).toISOString(),
    timezone: "Asia/Hong_Kong",
    description: "",
    location: "",
    notes: "",
    category: "Other",
    google_sync: true,
    recurrence_rule: "FREQ=DAILY;COUNT=2",
  };
  await change(ad);
  await sync();
  const master = await getBlock(aid),
    allRemote = (await link(aid)).remoteId;
  const secondStart = master.ends_at,
    secondEnd = new Date(Date.parse(secondStart) + 86400000).toISOString();
  await change(
    { ...master, starts_at: secondStart, ends_at: secondEnd },
    master.revision,
    1,
    true,
  );
  await sync();
  const alldays = await googleRequest(
    auth.access,
    endpoint(allRemote) + "/instances",
    { showDeleted: "true" },
  );
  assert.equal(alldays.items.filter((e) => e.status === "cancelled").length, 1);
  const current = await getBlock(aid);
  await change(current, current.revision, null, true);
  await sync();
  mark(
    "same-occurrence merge, series/instance conflict resolution and cancelled all-day recurrence",
  );
} else if (mode === "race" && process.env.FIELDWORK_GOOGLE_LIVE_QA === "1") {
  const id = crypto.randomUUID(),
    title = prefix + "Revisions " + id.slice(0, 5);
  const local = {
    id,
    title,
    task_id: null,
    starts_at: day + "T13:00:00+08:00",
    ends_at: day + "T13:30:00+08:00",
    timezone: "Asia/Hong_Kong",
    category: "Other",
    description: "Test",
    notes: "",
    location: "",
    all_day: false,
  };
  await change(local);
  await sync();
  assert.ok(!(await link(id)));
  let block = await getBlock(id);
  await change({ ...block, google_sync: true }, block.revision);
  await sync();
  const oldId = (await link(id)).remoteId,
    old = await read(oldId);
  await googleEdit(oldId, { location: "Newer Google location" });
  await assert.rejects(
    googleRequest(
      auth.access,
      endpoint(oldId),
      { sendUpdates: "none" },
      { method: "PATCH", etag: old.etag, body: { location: "Stale QA draft" } },
    ),
    (e) => e.status === 412,
  );
  await sync();
  block = await getBlock(id);
  assert.equal(block.location, "Newer Google location");
  await change({ ...block, title: title + " · keep local" }, block.revision);
  await googleEdit(oldId);
  await sync();
  const issue = await link(id);
  assert.equal(issue.state, "conflict");
  await screenshots("deletion-conflict", title);
  await command({
    operation: "resolve",
    blockId: id,
    version: issue.version,
    choice: "local",
  });
  const updated = await link(id);
  assert.ok(
    updated.state === "synced" &&
      updated.remoteId !== oldId &&
      (await read(updated.remoteId)).summary === title + " · keep local",
  );
  await sync();
  assert.equal((await link(id)).remoteId, updated.remoteId);
  await googleEdit(updated.remoteId, {
    start: {
      dateTime: "2027-03-13T22:30:00-05:00",
      timeZone: "America/New_York",
    },
    end: {
      dateTime: "2027-03-14T03:30:00-04:00",
      timeZone: "America/New_York",
    },
    recurrence: ["RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=SA"],
  });
  await sync();
  block = await getBlock(id);
  assert.ok(
    block.timezone === "America/New_York" &&
      Date.parse(block.ends_at) - Date.parse(block.starts_at) === 4 * 3600000,
  );
  await googleEdit(updated.remoteId);
  await sync();
  assert.ok(!(await getBlock(id)));
  await screenshots("calendar", prefix + "Reconnect witness");
  mark(
    "local-only opt-in, real stale ETag 412, explicit resurrection with one replacement ID, New York DST and cross-midnight series",
  );
} else if (mode === "reconnect") {
  assert.ok(
    (checked.items ?? []).some(
      (e) => e.summary === prefix + "Reconnect witness",
    ),
  );
  const beforeIds = (checked.items ?? [])
    .filter((e) => e.summary === prefix + "Reconnect witness")
    .map((e) => e.id);
  assert.equal(beforeIds.length, 1);
  if (!target.enabled) await command({ operation: "enable" });
  await sync();
  await sync();
  const after = (await list()).items.filter(
    (e) => e.summary === prefix + "Reconnect witness",
  );
  assert.ok(after.length === 1 && after[0].id === beforeIds[0]);
  const blocks = (await snapshot()).blocks.filter(
    (e) => e.title === prefix + "Reconnect witness",
  );
  assert.equal(blocks.length, 1);
  assert.equal((await link(blocks[0].id)).remoteId, after[0].id);
  const checkpoint = JSON.parse(await readFile(witnessFile, "utf8")),
    current = await witness();
  assert.ok(
    checkpoint.identity === current.identity &&
      checkpoint.workspace === current.workspace &&
      checkpoint.grant !== current.grant,
  );
  mark(
    "same-account reauthorization, same Google and Fieldwork identities, two retries without duplication",
  );
} else if (
  mode === "roundtrip" &&
  process.env.FIELDWORK_GOOGLE_LIVE_QA === "1"
) {
  if (!target.enabled) await command({ operation: "enable" });
  assert.equal(
    (await command({ operation: "create", confirmed: true })).ok,
    true,
  );
  assert.equal((await status()).dedicated.calendarId, target.calendarId);
  await http(B, "bidirectional", { operation: "sync" }, 403);
  await http(
    A,
    "bidirectional",
    { operation: "sync", calendarId: "primary" },
    400,
  );
  mark(
    "consent, stable target binding, target override rejection and second-owner isolation",
  );
  const previousSeries =
    process.env.FIELDWORK_RESUME_SERIES === "1"
      ? (await snapshot()).blocks.find(
          (b) =>
            b.title.startsWith(prefix) &&
            b.title.endsWith(" Daily sessions") &&
            b.recurrence_rule,
        )
      : null;
  if (process.env.FIELDWORK_RESUME_SERIES === "1")
    assert.ok(previousSeries, "No matching QA series to resume");
  const taskId = crypto.randomUUID(),
    id = crypto.randomUUID(),
    pre = previousSeries
      ? previousSeries.title.slice(0, -"Daily sessions".length)
      : prefix + id.slice(0, 5) + " ";
  const task = {
    id: taskId,
    title: pre + "Research task",
    actual_minutes: 13,
    due: nextDay,
  };
  const fields = {
    id,
    task_id: taskId,
    title: pre + "Time block",
    starts_at: day + "T10:00:00+08:00",
    ends_at: day + "T11:00:00+08:00",
    timezone: "Asia/Hong_Kong",
    category: "Research",
    notes: "Private QA note",
    all_day: false,
    location: "Lab",
    description: "Synthetic session",
    reminder_minutes: null,
  };
  let b;
  if (!previousSeries) {
    await A.api.from("tasks").insert(task).throwOnError();
    await change(fields);
    await sync();
    const mapping = await link(id),
      ext = mapping?.remoteId;
    assert.equal(mapping?.state, "synced");
    const remote = await read(ext);
    assert.equal(remote.summary, fields.title);
    assert.ok(
      !JSON.stringify(remote).includes(fields.notes) &&
        !JSON.stringify(remote).includes(taskId),
    );
    await sync();
    assert.equal((await read(ext)).etag, remote.etag);
    mark(
      "eligible task block created once, retry preserved Google ETag, private task context excluded",
    );
    b = await getBlock(id);
    await change({ ...b, title: pre + "Fieldwork edit" }, b.revision);
    await googleEdit(ext, { location: "QA room B" });
    await sync();
    b = await getBlock(id);
    assert.equal(b.location, "QA room B");
    assert.equal((await read(ext)).summary, b.title);
    assert.ok(b.task_id === taskId && b.notes === fields.notes);
    await change({ ...b, title: pre + "Fieldwork proposal" }, b.revision);
    await googleEdit(ext, { summary: pre + "Google proposal" });
    assert.ok((await sync()).conflict >= 1);
    let conflict = await link(id);
    assert.ok(conflict.conflict.fields.includes("event.title"));
    await command({
      operation: "resolve",
      blockId: id,
      version: conflict.version,
      choice: "later",
    });
    assert.equal((await link(id)).state, "conflict");
    await screenshots("conflict", pre + "Google proposal");
    await command({
      operation: "resolve",
      blockId: id,
      version: conflict.version,
      choice: "local",
    });
    assert.equal((await read(ext)).summary, pre + "Fieldwork proposal");
    mark(
      "independent-field merge, same-field conflict, defer and Keep Fieldwork",
    );
    b = await getBlock(id);
    await change(b, b.revision, null, true);
    await googleEdit(ext, { summary: pre + "Google retained" });
    assert.ok((await sync()).conflict >= 1);
    conflict = await link(id);
    await command({
      operation: "resolve",
      blockId: id,
      version: conflict.version,
      choice: "google",
    });
    b = await getBlock(id);
    assert.ok(b?.task_id === taskId && b.notes === fields.notes);
    await change(b, b.revision, null, true);
    await sync();
    const removed = await read(ext).catch((e) =>
      e.status === 410 || e.status === 404 ? null : Promise.reject(e),
    );
    assert.ok(!removed || removed.status === "cancelled");
    const taskAfter = (await snapshot()).tasks.find((t) => t.id === taskId);
    assert.ok(
      taskAfter?.actual_minutes === 13 &&
        taskAfter.due === nextDay &&
        taskAfter.status === "Not Started",
    );
    mark(
      "delete/edit conflict, Keep Google restored local task association and notes, single deletion retained task",
    );
    const eid = crypto.randomUUID().replaceAll("-", ""),
      allTitle = pre + "All-day study";
    await googleRequest(
      auth.access,
      path,
      { sendUpdates: "none" },
      {
        method: "POST",
        body: {
          id: eid,
          summary: allTitle,
          start: { date: day },
          end: { date: nextDay },
          transparency: "transparent",
        },
      },
    );
    await sync();
    const all = (await snapshot()).blocks.find((b) => b.title === allTitle);
    assert.ok(all?.all_day && all.google_transparent && !all.task_id);
    assert.equal(
      new Date(all.starts_at).toISOString(),
      new Date(day + "T00:00:00+08:00").toISOString(),
    );
    assert.equal(
      new Date(all.ends_at).toISOString(),
      new Date(nextDay + "T00:00:00+08:00").toISOString(),
    );
    await googleEdit(eid, { description: "All-day updated" });
    await sync();
    assert.equal((await getBlock(all.id)).description, "All-day updated");
    await googleEdit(eid);
    await sync();
    assert.ok(!(await getBlock(all.id)));
    mark(
      "Google-originated create/edit/cancel, multi-day exclusive end, transparent busy handling and no task creation",
    );
  }
  const seriesId = previousSeries?.id ?? crypto.randomUUID(),
    series = {
      ...fields,
      id: seriesId,
      task_id: null,
      title: pre + "Daily sessions",
      recurrence_rule: "FREQ=DAILY;COUNT=4",
      google_sync: true,
    };
  if (!previousSeries) await change(series);
  await sync();
  const remoteSeries = (await link(seriesId)).remoteId;
  const instances = async () => {
    const { items } = await googleRequest(
      auth.access,
      endpoint(remoteSeries) + "/instances",
      { showDeleted: "true" },
    );
    return items.sort(
      (a, b) =>
        Date.parse(a.originalStartTime.dateTime) -
        Date.parse(b.originalStartTime.dateTime),
    );
  };
  let days = await instances();
  assert.equal(days.length, 4);
  b = await getBlock(seriesId);
  await change(
    {
      ...b,
      title: pre + "Edited instance",
      starts_at: days[1].start.dateTime,
      ends_at: days[1].end.dateTime,
    },
    b.revision,
    1,
  );
  await sync();
  days = await instances();
  assert.equal(days[1].summary, pre + "Edited instance");
  await googleEdit(days[2].id, { summary: pre + "Google instance" });
  await sync();
  assert.ok(
    (await snapshot()).exceptions.some(
      (e) =>
        e.block_id === seriesId &&
        e.ordinal === 2 &&
        e.title === pre + "Google instance",
    ),
  );
  await googleEdit(days[2].id);
  await sync();
  assert.ok(
    (await snapshot()).exceptions.some(
      (e) => e.block_id === seriesId && e.ordinal === 2 && e.cancelled,
    ),
  );
  b = await getBlock(seriesId);
  await change({ ...b, location: "Series room" }, b.revision);
  await sync();
  assert.equal((await read(remoteSeries)).location, "Series room");
  mark(
    "recurring series, local and remote occurrence edits, Google single-occurrence cancellation",
  );
  const saved = await snapshot();
  assert.ok(
    !/token_cipher|cursor_token|fieldworkBinding|refresh_token|event_maps/.test(
      JSON.stringify(saved),
    ),
  );
  assert.ok(!(await snapshot(B)).blocks.some((b) => b.id === seriesId));
  const witness = prefix + "Reconnect witness";
  if (!(await snapshot()).blocks.some((b) => b.title === witness)) {
    await change({
      ...fields,
      id: crypto.randomUUID(),
      task_id: null,
      title: witness,
      google_sync: true,
    });
    await sync();
  }
  await screenshots("calendar", witness);
  mark(
    "real Integrations and Calendar in Chrome, portable snapshot and owner isolation",
  );
} else throw Error("Select an explicitly authorized live QA mode");
