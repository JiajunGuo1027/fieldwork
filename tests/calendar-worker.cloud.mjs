import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
import { loadQA } from "./cloud/profile.ts";
import { googleConfig, validGoogleAccess } from "../lib/server/google-auth.ts";
import { googleStore } from "../lib/server/google-store.ts";
import { googleRequest, verifyTarget } from "../lib/server/google-target.ts";
import { normalizeReminders, noReminders } from "../lib/reminders.ts";
import { hkDay, offsetDay } from "../lib/planning.ts";

const mode = process.argv[2],
  qa = loadQA(),
  env = parseEnv(await readFile(".env.local", "utf8"));
const config = googleConfig(env),
  origin = "http://127.0.0.1:3000";
assert.ok(
  config &&
    env.NEXT_PUBLIC_SUPABASE_URL === qa.url &&
    qa.url === "https://mfpaslmieuhdradwvynv.supabase.co",
);
assert.equal(process.env.FIELDWORK_QA_PAIR, undefined);
const options = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};
const client = createClient(qa.url, qa.key, options),
  other = createClient(qa.url, qa.key, options);
const active = (await client.auth.signInWithPassword(qa.credentials("A"))).data;
const second = (await other.auth.signInWithPassword(qa.credentials("B"))).data;
assert.ok(
  active.session && second.session && active.user.id !== second.user.id,
);
const store = googleStore(
  createClient(qa.url, env.SUPABASE_SECRET_KEY, options),
  active.user.id,
);
async function app(path, command, session = active.session) {
  const r = await fetch(origin + "/api/google/" + path, {
    method: command ? "POST" : "GET",
    headers: {
      Origin: origin,
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: command ? JSON.stringify(command) : undefined,
  });
  const result = await r.json();
  if (!r.ok)
    throw Error(
      "QA API " + path + " " + r.status + " " + (result.error ?? "unknown"),
    );
  return result;
}
const status = () => app("status"),
  job = (operation, params = {}) => app("job", { operation, ...params });
const initial = await status(),
  target = initial.dedicated;
assert.ok(
  initial.connected &&
    target?.name === "Fieldwork QA 4B" &&
    target.calendarId &&
    !target.accountMismatch,
);
assert.ok(!(await app("status", null, second.session)).connected);
const grant = await validGoogleAccess(
  config,
  active.user.id,
  store,
  mode === "refresh" ? (await store.session()).generation : undefined,
);
const { receipt } = await store.target("reserve", {
  generation: grant.generation,
});
await verifyTarget(grant.access, target.calendarId, receipt);
const base = "calendars/" + encodeURIComponent(target.calendarId) + "/events";
const get = (id) =>
  googleRequest(grant.access, base + "/" + encodeURIComponent(id));
const snapshot = async () =>
  (await client.rpc("workspace_snapshot").throwOnError()).data;
const owned = (title) =>
  typeof title === "string" && title.startsWith("FW4B QA · ");
const all = await googleRequest(grant.access, base, {
  fields: "items(summary,attendees,status),nextPageToken",
  maxResults: "250",
});
assert.ok(
  !all.nextPageToken &&
    (all.items ?? []).every(
      (e) =>
        e.status === "cancelled" || (owned(e.summary) && !e.attendees?.length),
    ),
);
assert.ok(
  (await snapshot()).blocks.every((b) => !b.google_sync || owned(b.title)),
);
const prefix = "FW4B QA · 4C ",
  proof = "private/phase-4c-worker.json";
const remotePatch = async (id, body) => {
  await verifyTarget(grant.access, target.calendarId, receipt);
  const old = await get(id);
  assert.ok(
    old.summary.startsWith(prefix) && !old.attendees?.length && old.etag,
  );
  return googleRequest(
    grant.access,
    base + "/" + encodeURIComponent(id),
    { sendUpdates: "none" },
    { method: "PATCH", etag: old.etag, body },
  );
};
const change = async (row, rev = null, ordinal = null, remove = false) => {
  assert.ok(row.title.startsWith(prefix));
  await client
    .rpc("change_calendar_event", {
      expected_owner: active.user.id,
      item: row,
      previous_revision: rev,
      occurrence: ordinal,
      remove_event: remove,
    })
    .throwOnError();
};
const presets = (...minutes) =>
  normalizeReminders({
    useDefault: false,
    overrides: minutes.map((n) => ({ method: "popup", minutes: n })),
  });
const local = async (id) => (await snapshot()).blocks.find((b) => b.id === id);
const mapping = async (id) =>
  (await status()).dedicated.mappings.find((m) => m.blockId === id);
const row = (name, day) => ({
  id: crypto.randomUUID(),
  title: prefix + name,
  starts_at: day + "T10:00:00+08:00",
  ends_at: day + "T11:00:00+08:00",
  all_day: false,
  timezone: "Asia/Hong_Kong",
  category: "Other",
  notes: "",
  description: "",
  location: "",
  google_sync: true,
  reminder_minutes: null,
  calendar_reminders: presets(5, 30),
});
if (mode === "status" || mode === "refresh") {
  console.log(
    JSON.stringify({
      connected: true,
      scopes: initial.scopes.length,
      targetEnabled: target.enabled,
      autoEnabled: initial.job.enabled,
      grantMetadataRecorded: !!initial.grant?.grantedAt,
      providerReportedRefreshExpiry: !!initial.grant?.refreshExpiresAt,
      grantIssuedAt: initial.grant?.grantedAt ?? null,
      refreshExpiresAt: initial.grant?.refreshExpiresAt ?? null,
      refreshed: mode === "refresh",
      secondAccountDisconnected: true,
    }),
  );
} else if (mode === "roundtrip") {
  assert.ok(target.enabled);
  const seed = row(
    "Reminder QA " + crypto.randomUUID().slice(0, 8),
    offsetDay(hkDay(), 35),
  );
  await job("configure", { enabled: true });
  try {
    await change(seed);
    const results = await Promise.all([job("edit"), job("manual")]);
    assert.equal(results.filter((r) => r.ran).length, 1);
    const remoteId = (await mapping(seed.id)).remoteId;
    assert.deepEqual(
      normalizeReminders((await get(remoteId)).reminders),
      presets(5, 30),
    );
    const snap = await snapshot();
    assert.ok(!Object.hasOwn(snap, "job"));
    assert.deepEqual((await local(seed.id)).calendar_reminders, presets(5, 30));
    await remotePatch(remoteId, {
      reminders: { useDefault: true, overrides: [] },
    });
    await job("manual");
    assert.ok((await local(seed.id)).calendar_reminders.useDefault);
    const block = await local(seed.id);
    await change({ ...block, calendar_reminders: noReminders }, block.revision);
    await job("edit");
    assert.deepEqual(
      normalizeReminders((await get(remoteId)).reminders),
      noReminders,
    );
    const day = offsetDay(hkDay(), 36);
    const series = {
      ...row("All-day series " + crypto.randomUUID().slice(0, 8), day),
      all_day: true,
      starts_at: day + "T00:00:00+08:00",
      ends_at: offsetDay(day, 1) + "T00:00:00+08:00",
      recurrence_rule: "FREQ=DAILY;COUNT=3",
    };
    await change(series);
    await job("edit");
    const rid = (await mapping(series.id)).remoteId;
    assert.deepEqual(
      normalizeReminders((await get(rid)).reminders),
      presets(5, 30),
    );
    const sr = await local(series.id);
    await change(
      {
        ...sr,
        starts_at: offsetDay(day, 1) + "T00:00:00+08:00",
        ends_at: offsetDay(day, 2) + "T00:00:00+08:00",
        calendar_reminders: presets(60),
      },
      sr.revision,
      1,
    );
    await job("edit");
    const instances = await googleRequest(
      grant.access,
      base + "/" + rid + "/instances",
      { maxResults: "10" },
    );
    const instance = instances.items.find(
      (e) => e.originalStartTime.date === offsetDay(day, 1),
    );
    assert.deepEqual(normalizeReminders(instance.reminders), presets(60));
    await remotePatch(instance.id, {
      reminders: {
        useDefault: false,
        overrides: [{ method: "popup", minutes: 1440 }],
      },
    });
    await job("manual");
    assert.deepEqual(
      (await snapshot()).exceptions.find(
        (e) => e.block_id === series.id && e.ordinal === 1,
      ).calendar_reminders,
      presets(1440),
    );
    for (const id of [seed.id, series.id]) {
      const current = await local(id);
      await change(current, current.revision, null, true);
      await job("edit");
      assert.equal(await local(id), undefined);
    }
    console.log(
      "PASS real Google timed and all-day series, exception reminders, two directions, competing triggers, deletion and QA isolation",
    );
  } finally {
    await job("configure", { enabled: initial.job.enabled });
  }
} else if (mode === "arm-offline") {
  assert.ok(target.enabled);
  const seed = row(
    "Closed-browser witness " + crypto.randomUUID().slice(0, 8),
    offsetDay(hkDay(), 35),
  );
  await change(seed);
  await job("manual");
  const remoteId = (await mapping(seed.id)).remoteId;
  const expected = offsetDay(hkDay(), 35) + "T13:00:00+08:00";
  await remotePatch(remoteId, {
    start: { dateTime: expected, timeZone: "Asia/Hong_Kong" },
    end: {
      dateTime: offsetDay(hkDay(), 35) + "T14:00:00+08:00",
      timeZone: "Asia/Hong_Kong",
    },
    reminders: presets(15, 60),
  });
  assert.notEqual(
    Date.parse((await local(seed.id)).starts_at),
    Date.parse(expected),
  );
  const changedAt = Date.now();
  await mkdir("private", { recursive: true });
  await writeFile(
    proof,
    JSON.stringify({ id: seed.id, remoteId, expected, changedAt }),
    { mode: 0o600 },
  );
  await job("configure", { enabled: true });
  console.log(
    "ARMED real Google change, awaiting independent cron; no browser session in this test",
  );
} else if (mode === "verify-offline") {
  const saved = JSON.parse(await readFile(proof, "utf8")),
    block = await local(saved.id);
  assert.ok(
    block?.title.startsWith(prefix) &&
      Date.parse(initial.job.lastBackgroundSuccess) > saved.changedAt,
  );
  assert.equal(Date.parse(block.starts_at), Date.parse(saved.expected));
  assert.deepEqual(block.calendar_reminders, presets(15, 60));
  assert.equal((await mapping(saved.id)).remoteId, saved.remoteId);
  console.log(
    "PASS server cron applied remote time and reminders; last success " +
      initial.job.lastBackgroundSuccess,
  );
} else if (mode === "browser-auto") {
  assert.ok(
    initial.job.enabled && target.enabled,
    "Enable QA automatic synchronization first",
  );
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1400, height: 1050 },
    timezoneId: "Asia/Hong_Kong",
  });
  const page = await context.newPage(),
    title = prefix + "Browser " + crypto.randomUUID().slice(0, 8),
    day = hkDay();
  const slots = (await snapshot()).blocks.filter((b) => !b.all_day);
  const clock = (minutes) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  // Choose an empty visible interval so neighboring fixtures cannot cover the click target.
  const minute = Array.from({ length: 22 }, (_, i) => 8 * 60 + i * 30).find(
    (m) => {
      const from = Date.parse(`${day}T${clock(m)}:00+08:00`);
      return slots.every(
        (b) =>
          Date.parse(b.ends_at) <= from ||
          Date.parse(b.starts_at) >= from + 25 * 60000,
      );
    },
  );
  assert.notEqual(minute, undefined, "No free QA browser interval today");
  try {
    await page.goto(origin);
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    const nav = page.getByRole("navigation");
    page.on("dialog", async (d) => {
      if (
        d.type() === "confirm" &&
        /仍然保留这项安排|Keep this schedule|删除此日程及其全部重复实例|Delete this event and all its occurrences/.test(
          d.message(),
        )
      )
        await d.accept();
      else await d.dismiss();
    });
    await nav.getByRole("button", { name: /^(设置|Settings)$/ }).click();
    const toggle = page.getByRole("checkbox", {
      name: /15 分钟在后台|every 15 minutes/,
    });
    await toggle.waitFor();
    assert.ok(await toggle.isChecked());
    await nav.getByRole("button", { name: /^(日历|Calendar)$/ }).click();
    const dialog = page.getByRole("dialog"),
      name = dialog.getByLabel(/^(标题|Title)$/);
    const saved = async (action) => {
      const wait = page.waitForResponse(
        async (r) => {
          if (
            !r.url().endsWith("/api/google/job") ||
            r.request().method() !== "POST" ||
            r.request().postDataJSON()?.operation !== "edit"
          )
            return false;
          return (await r.json()).ran === true;
        },
        { timeout: 50000 },
      );
      await Promise.all([wait, action()]);
    };
    await page.getByRole("button", { name: /^(新建日程|New event)$/ }).click();
    await name.fill(title);
    await dialog
      .getByLabel(/^(开始 · 香港|Start · Hong Kong)$/)
      .fill(day + "T" + clock(minute));
    await dialog
      .getByLabel(/^(结束 · 香港|End · Hong Kong)$/)
      .fill(day + "T" + clock(minute + 25));
    await dialog
      .getByRole("checkbox", { name: /专属日历|dedicated calendar/ })
      .check();
    await saved(() =>
      dialog.getByRole("button", { name: /^(保存日程|Save event)$/ }).click(),
    );
    const block = (await snapshot()).blocks.find((b) => b.title === title);
    assert.ok(block?.google_sync);
    const rid = (await mapping(block.id)).remoteId;
    assert.equal((await get(rid)).summary, title);
    const item = () =>
      page.locator(".fc-event").filter({ hasText: title }).first();
    await item().click();
    await name.fill(title + " update");
    await saved(() =>
      dialog.getByRole("button", { name: /^(保存日程|Save event)$/ }).click(),
    );
    assert.equal((await get(rid)).summary, title + " update");
    await remotePatch(rid, {
      summary: title + " network restored",
      location: "QA network restoration",
    });
    // Server coalesces foreground checks for one minute after an edit.
    const earliest = Date.parse((await status()).job.lastRun) + 61000;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, earliest - Date.now())),
    );
    await context.setOffline(true);
    const foreground = page.waitForResponse(
      async (r) =>
        r.url().endsWith("/api/google/job") &&
        r.request().postDataJSON()?.operation === "foreground" &&
        (await r.json()).ran === true,
      { timeout: 50000 },
    );
    await Promise.all([foreground, context.setOffline(false)]);
    assert.equal((await local(block.id)).location, "QA network restoration");
    // The HTTP response arrives before React receives the refreshed workspace.
    await page
      .locator(".fc-event")
      .filter({ hasText: title + " network restored" })
      .first()
      .click();
    assert.equal(await name.inputValue(), title + " network restored");
    await saved(() =>
      dialog.getByRole("button", { name: /^(删除日程|Delete event)$/ }).click(),
    );
    assert.equal(await local(block.id), undefined);
    let gone = false;
    try {
      gone = (await get(rid)).status === "cancelled";
    } catch (e) {
      gone = [404, 410].includes(e.status);
    }
    assert.ok(gone);
    console.log(
      "PASS real Chrome create/edit/delete automatically synchronized; restored browser network fetched Google change",
    );
  } finally {
    await browser.close();
  }
} else if (mode === "screenshots") {
  const browser = await chromium.launch({ channel: "chrome" }),
    dir = "docs/screenshots/phase-4c";
  try {
    const page = await browser.newPage({
      viewport: { width: 1350, height: 990 },
      timezoneId: "Asia/Hong_Kong",
    });
    await page.goto(origin);
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    const nav = page.getByRole("navigation");
    await nav.getByRole("button", { name: /^(设置|Settings)$/ }).click();
    await mkdir(dir, { recursive: true });
    const monitor = page.getByRole("region", {
      name: /自动日历同步|Automatic calendar sync/,
    });
    await monitor.screenshot({ path: dir + "/integrations.png" });
    await nav.getByRole("button", { name: /^(日历|Calendar)$/ }).click();
    await page
      .locator(".fc-event")
      .filter({ hasText: "Reconnect witness" })
      .first()
      .click();
    const editor = page.getByRole("dialog");
    const mode = editor.getByLabel(/提醒方式|Reminder policy/);
    await mode.selectOption("custom");
    await editor.getByLabel(/开始前分钟数|Minutes before start/).fill("60");
    await editor
      .getByRole("button", { name: /添加通知|Add notification/ })
      .click();
    await editor
      .locator(".event-reminders")
      .screenshot({ path: dir + "/reminders.png" });
    console.log(
      "PASS real QA Chrome editor and Integrations screenshots; editor closed without saving witness changes",
    );
  } finally {
    await browser.close();
  }
} else {
  throw Error("Unknown QA test mode");
}
