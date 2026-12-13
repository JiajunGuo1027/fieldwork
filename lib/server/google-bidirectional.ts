import type { Block, CalendarException } from "../workspace.ts";
import type { GoogleStore } from "./google-store.ts";
import {
  equal,
  googleBody,
  inherited,
  localExceptions,
  localFields,
  localSeries,
  reconcile,
  remoteRow,
  remoteSeries,
  type GoogleResource,
  type RemoteRow,
  type Series,
} from "./google-merge.ts";
import {
  CalendarSyncError,
  googleRequest,
  verifyTarget,
  type GoogleFetch,
  type SyncAuth,
  type SyncLease,
} from "./google-target.ts";

type Conflict = {
  local: Series | null;
  google: Series | null;
  fields: string[];
  revisions: (string | null)[][];
};
type Mapping = {
  block_id: string;
  remote_id: string;
  version: string;
  binding: string;
  baseline: Series | null;
  source: "local" | "google";
  etag: string | null;
  synced_revision: string | null;
  state: string;
  conflict: Conflict | null;
  decision: "local" | "google" | null;
};
type Item = {
  map: Mapping;
  block: Block | null;
  exceptions: CalendarException[];
};
type Work = { items: Item[]; resources: RemoteRow[] };
type Store = Pick<GoogleStore, "target" | "mappings">;
type Context = {
  store: Store;
  auth: SyncAuth;
  lease: SyncLease;
  path: string;
  request?: GoogleFetch;
  jobRun?: boolean;
};
const fields =
  "id,etag,iCalUID,status,summary,start,end,recurrence,recurringEventId,originalStartTime,location,description,transparency,reminders,attendees(self),attendeesOmitted,organizer(self),eventType,locked,extendedProperties/private";
const controls = (c: Context) => ({
  generation: c.auth.generation,
  lease: c.lease.lease,
});
const safeCode = (e: unknown) =>
  e instanceof CalendarSyncError ? e.message : "sync_state_changed";
const resourcePath = (c: Context, id: string) =>
  c.path + "/" + encodeURIComponent(id);

async function pull(c: Context, cursor: string | null) {
  const items: RemoteRow[] = [],
    pages = new Set<string>();
  let page = "";
  do {
    await c.store.target("guard", controls(c));
    const result = await googleRequest<{
      items?: GoogleResource[];
      nextPageToken?: string;
      nextSyncToken?: string;
      timeZone?: string;
    }>(
      c.auth.access,
      c.path,
      {
        fields: "items(" + fields + "),timeZone,nextPageToken,nextSyncToken",
        maxResults: "250",
        singleEvents: "false",
        showDeleted: "true",
        ...(cursor ? { syncToken: cursor } : {}),
        ...(page ? { pageToken: page } : {}),
      },
      { fetch: c.request },
    );
    items.push(
      ...(result.items ?? []).map((e) => remoteRow(e, result.timeZone)),
    );
    if (
      items.length > 10000 ||
      (result.nextPageToken && pages.has(result.nextPageToken))
    )
      throw new CalendarSyncError("calendar_limit");
    page = result.nextPageToken ?? "";
    if (page) pages.add(page);
    else {
      if (!result.nextSyncToken) throw new CalendarSyncError("missing_cursor");
      await c.store.mappings("stage", { ...controls(c), items, full: !cursor });
      return result.nextSyncToken;
    }
  } while (page);
  throw new CalendarSyncError("missing_cursor");
}

async function instance(c: Context, parent: string, key: string, zone: string) {
  const originalStart = key.length === 10 ? key + "T00:00:00+08:00" : key;
  const data = await googleRequest<{ items?: GoogleResource[] }>(
    c.auth.access,
    resourcePath(c, parent) + "/instances",
    {
      originalStart,
      showDeleted: "true",
      maxResults: "25",
      fields: "items(" + fields + ")",
    },
    { fetch: c.request },
  );
  const matches = (data.items ?? [])
    .map((e) => remoteRow(e, zone))
    .filter((e) => e.parent === parent && e.original === key);
  if (matches.length !== 1) throw new CalendarSyncError("instance_changed");
  return matches[0];
}

async function writeRemote(
  c: Context,
  item: Item,
  root: RemoteRow | undefined,
  children: RemoteRow[],
  remote: Series | null,
  next: Series | null,
  guard: Record<string, unknown>,
) {
  const map = item.map,
    url = resourcePath(c, map.remote_id);
  const before = async (row?: RemoteRow) => {
    if (row && (!row.etag || row.protected || row.unsupported))
      throw new CalendarSyncError("protected_event");
    if ((await c.store.mappings("check", guard)) !== map.remote_id)
      throw new CalendarSyncError("sync_state_changed");
  };
  const stage = async (r: RemoteRow) => {
    await c.store.mappings("stage", { ...controls(c), items: [r] });
    return r;
  };
  const request = { fetch: c.request };
  if (!next) {
    if (!root?.value) return root;
    if (children.some((r) => r.protected))
      throw new CalendarSyncError("protected_event");
    await before(root);
    await googleRequest(
      c.auth.access,
      url,
      { sendUpdates: "none" },
      { ...request, method: "DELETE", etag: root.etag! },
    );
    return stage({ ...root, value: null });
  }
  if (!root?.value) {
    await before();
    if (root || map.baseline) {
      // Google may remember a deleted ID indefinitely. Persist a new incarnation once.
      await c.store.mappings("rekey", guard);
      throw new CalendarSyncError("mapping_rekeyed");
    }
    let created: GoogleResource;
    try {
      created = await googleRequest(
        c.auth.access,
        c.path,
        { fields, sendUpdates: "none" },
        {
          ...request,
          method: "POST",
          body: {
            ...googleBody(next.master),
            id: map.remote_id,
            extendedProperties: { private: { fieldworkBinding: map.binding } },
          },
        },
      );
    } catch (e) {
      if (!(e instanceof CalendarSyncError && e.status === 409)) throw e;
      created = await googleRequest(c.auth.access, url, { fields }, request);
    }
    root = remoteRow(created, next.master.when.zone);
    if (root.id !== map.remote_id || root.marker !== map.binding || !root.value)
      throw new CalendarSyncError("identity_collision");
    await stage(root);
    if (!equal(root.value, next.master))
      throw new CalendarSyncError("provider_changed_fields");
  } else if (!equal(root.value, next.master)) {
    if (children.some((r) => r.protected))
      throw new CalendarSyncError("protected_event");
    await before(root);
    const saved = await googleRequest<GoogleResource>(
      c.auth.access,
      url,
      { fields, sendUpdates: "none" },
      {
        ...request,
        method: "PATCH",
        etag: root.etag!,
        body: googleBody(next.master),
      },
    );
    root = await stage(remoteRow(saved, next.master.when.zone));
    if (!equal(root.value, next.master))
      throw new CalendarSyncError("provider_changed_fields");
  }
  const old = remote?.exceptions ?? {};
  const keys = new Set([...Object.keys(old), ...Object.keys(next.exceptions)]);
  for (const key of keys) {
    if (equal(old[key], next.exceptions[key])) continue;
    const row =
      children.find((e) => e.original === key) ??
      (await instance(c, map.remote_id, key, next.master.when.zone));
    if (row.parent !== map.remote_id || row.original !== key || root?.protected)
      throw new CalendarSyncError("protected_event");
    await before(row);
    const path = resourcePath(c, row.id);
    const desired = next.exceptions[key];
    if (desired === null) {
      if (row.value !== null)
        await googleRequest(
          c.auth.access,
          path,
          { sendUpdates: "none" },
          { ...request, method: "DELETE", etag: row.etag! },
        );
      await stage({ ...row, value: null });
    } else {
      const body = googleBody(desired ?? inherited(next.master, key));
      const { recurrence: _, ...fieldsToSend } = body;
      const saved = await googleRequest<GoogleResource>(
        c.auth.access,
        path,
        { fields, sendUpdates: "none" },
        {
          ...request,
          method: "PATCH",
          etag: row.etag!,
          body: { ...fieldsToSend, status: "confirmed" },
        },
      );
      const updated = await stage(remoteRow(saved, next.master.when.zone));
      if (!equal(updated.value, desired ?? inherited(next.master, key)))
        throw new CalendarSyncError("provider_changed_fields");
    }
  }
  return root;
}

async function reconcileItem(c: Context, item: Item, resources: RemoteRow[]) {
  const { block, map } = item,
    root = resources.find((e) => e.id === map.remote_id),
    children = resources.filter((e) => e.parent === map.remote_id);
  const guard = {
    ...controls(c),
    blockId: map.block_id,
    revision: block?.revision ?? null,
    version: map.version,
  };
  try {
    const local = localSeries(block, item.exceptions),
      remote = remoteSeries(root, children);
    // A new opt-in created by an older client has no explicit policy. Choose
    // no notifications; an existing mapping instead adopts its remote policy.
    if (local && !local.master.reminders && map.baseline?.master.reminders)
      local.master.reminders = map.baseline.master.reminders;
    if (
      local &&
      !map.baseline &&
      map.source === "local" &&
      !local.master.reminders
    ) {
      local.master.reminders = { useDefault: false, overrides: [] };
      for (const value of Object.values(local.exceptions))
        if (value && !value.reminders) value.reminders = local.master.reminders;
    }
    if (map.source === "local" && root?.value && root.marker !== map.binding)
      throw new CalendarSyncError("identity_collision");
    if (!local && !remote && map.state === "deleted") return "unchanged";
    const merged = reconcile(map.baseline, local, remote);
    let next = merged.value;
    if (merged.conflicts.length) {
      const conflict: Conflict = {
        local,
        google: remote,
        fields: merged.conflicts,
        revisions: [...(root ? [root] : []), ...children]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((r) => [r.id, r.etag]),
      };
      if (!map.decision || !equal(map.conflict, conflict)) {
        await c.store.mappings("issue", { ...guard, conflict });
        return "conflict";
      }
      next = map.decision === "local" ? local : remote;
    }
    if (
      map.state === "synced" &&
      equal(next, map.baseline) &&
      equal(local, next) &&
      equal(remote, next) &&
      map.synced_revision === block?.revision &&
      map.etag === root?.etag
    )
      return "unchanged";
    // Validate that the complete merged series can be represented before either side is written.
    const exceptions = next ? localExceptions(next) : [],
      writeLocal = !equal(local, next);
    const saved = equal(remote, next)
      ? root
      : await writeRemote(c, item, root, children, remote, next, guard);
    await c.store.mappings("settle", {
      ...guard,
      basis: next,
      local: next ? localFields(next.master) : null,
      exceptions,
      writeLocal,
      etag: saved?.etag ?? null,
      uid: saved?.uid ?? null,
    });
    return "synced";
  } catch (e) {
    if (safeCode(e) === "mapping_rekeyed") return "rekeyed";
    await c.store.mappings("issue", { ...guard, error: safeCode(e) });
    if (
      c.jobRun &&
      e instanceof CalendarSyncError &&
      (e.status === 401 || e.status === 429 || e.status >= 500)
    )
      throw e;
    return "failed";
  }
}

export async function synchroniseDedicated(
  store: Store,
  auth: SyncAuth,
  request?: GoogleFetch,
  fullInventory = false,
  jobRun = false,
  deadline?: AbortSignal,
) {
  const lease = await store.target<SyncLease | null>("begin", {
    generation: auth.generation,
  });
  if (!lease) throw new CalendarSyncError("sync_busy");
  const c: Context = {
    store,
    auth,
    lease,
    request,
    jobRun,
    path: "calendars/" + encodeURIComponent(lease.calendarId) + "/events",
  };
  try {
    await verifyTarget(auth.access, lease.calendarId, lease.receipt, request);
    let cursor: string;
    try {
      cursor = await pull(c, fullInventory ? null : lease.cursor);
    } catch (e) {
      if (
        !lease.cursor ||
        !(e instanceof CalendarSyncError && e.status === 410)
      )
        throw e;
      cursor = await pull(c, null);
    }
    const counts = { synced: 0, conflict: 0, failed: 0, unchanged: 0 };
    let retry: Set<string> | undefined;
    for (let pass = 0; pass < 2; pass++) {
      const work = await store.mappings<Work>("work", controls(c));
      const rekeyed = new Set<string>();
      for (const item of work.items) {
        // Finish any in-flight write and its acknowledgement together. Never
        // advance the cursor after abandoning the remainder of an inventory.
        deadline?.throwIfAborted();
        if (retry && !retry.has(item.map.block_id)) continue;
        const result = await reconcileItem(c, item, work.resources);
        if (result === "rekeyed") rekeyed.add(item.map.block_id);
        else counts[result]++;
      }
      if (!rekeyed.size) break;
      retry = rekeyed;
    }
    await store.target("finish", {
      ...controls(c),
      cursor,
      error: counts.failed ? "event_errors" : null,
    });
    return counts;
  } catch (e) {
    await store
      .target("finish", { ...controls(c), error: safeCode(e) })
      .catch(() => {});
    throw e;
  }
}
