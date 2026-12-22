# Database schema

The Research and Tasks views share the existing task table. A null `project_id` identifies independent tasks. The parent constraint keeps each subtree under the same project and milestone. Separating the views requires no migration, record transfer or backup format change.

## Migration 26 · Assistant task order

`20261222000200_assistant_task_order.sql` replaces two invoker functions without changing grants. For inserts only, `fieldwork_ai.edit` appends to the maximum `sort_order` within the same owner, project, milestone and parent, comparing nullable IDs with null-safe equality. Archived siblings count as in `reorder_research`. An exhausted integer range aborts the batch. Edits retain their position. The device check in `public.assistant_context` still precedes access. The returned sibling order uses position, creation time and ID. No existing row is rewritten.

## Migration 25 · Dot renewal

[20261222000100_dot_renewal.sql](../supabase/migrations/20261222000100_dot_renewal.sql) adds two nullable timestamps on private `fieldwork_ai.devices`. Only an approved Dot routine grant may have `rolling_since`. The existing `assistant_device` RPC accepts an activity action for that enrolled session and records `last_renewed_at` and the new expiry together. The eight-character code is a consistency check in addition to the authenticated session binding. Existing grants stay fixed until explicitly enrolled. No new API grants, credentials or changes to workspace export v4.

## Phase 5A.3 · Migrations 21–24 in QA and production

On 2026-12-22 the production history matched all 24 local versions. All four private assistant tables have owner policies and RLS. All seven public assistant RPCs restrict execution to authenticated callers among the API roles. PostgREST rejected the private schema. New recovery archives must also cover `fieldwork_ai`. The workspace export stays at v4.

[20261214000100_assistant_devices.sql](../supabase/migrations/20261214000100_assistant_devices.sql) is additive to 21–23. Private `fieldwork_ai.devices` stores owner, id, agent label, hashed Supabase session ID, access epoch, requested/approved/expiry/revocation timestamps and a pending/read/review/routine state. No password, bearer token or OAuth material enters these rows or ordinary workspace backups. RLS is enabled with no direct table grants. Narrow functions check `auth.uid()` and `auth.sessions` with a fixed search path. Rejected and expired sessions remain identifiable as delegates.

`assistant_device` requests a ten-minute handoff, checks status or revokes itself. `assistant_devices` permits only a separate, live owner session to list, authorize once (1, 7 or 30 days), or revoke. Changing access mode rotates the epoch. Public assistant RPC signatures are retained. Version 24 moves their old implementations to the non-exposed schema, wraps them with session and scope checks, and preserves the per-owner advisory lock. A browser grant cannot authorize a batch or undo history. The private schema must never be exposed via PostgREST.

A single owner's review queue is limited to 20 pending device batches. More than 10 changes per request or 30 applied device items over 24 hours force review. Source keys, timestamps, evidence, before state and after fingerprints use existing batch and entry records. Deployment checks and restoration rules are in [the release checklist](ASSISTANT_RELEASE.md).

## Phase 5A.2 · QA migration 23

The [standalone QA login](ASSISTANT_QA_PORTAL.md) adds no migrations or grants. It reuses authenticated `assistant_context` and `assistant_submit` for a single synthetic owner and project. Each proposed task has a stable key derived from the project ID and normalized title. The server creates an external preview and projects only its short receipt, status, count and replay flag. Rejection preserves the original audit row. Approval and undo remain in the original owner UI.

[assistant_review](../supabase/migrations/20261213000400_assistant_review.sql) adds one security invoker function, `public.assistant_apply_known(target uuid)`. Only the authenticated owner can act on the corresponding pending batch. The function takes the same owner lock as the original submit and decision paths. It checks the basis, disallows Google changes and refuses a known change that references a deferred record. A single transaction dismisses the original preview, writes and approves the confirmed subset, then stages the uncertain subset against the new basis. Stable child request identifiers contain the original batch ID. A failure rolls back both outcomes. An older undo remains blocked if a later write changed the row version, even after restoring the same estimate.

No additional tables, client credential grants, agenda imports or v4 backup format changes. The previous 20 production migrations remain in place. Apply 21–23 only under the [separate release procedure](ASSISTANT_RELEASE.md).

## Phase 5A · QA only

Migrations [21](../supabase/migrations/20261213000200_assistant.sql) and [22](../supabase/migrations/20261213000300_assistant_queue.sql) follow the production baseline of 20. They were applied only to fieldwork-qa. Keep `fieldwork_ai` outside exposed PostgREST schemas. All three tables have owner policies and use `auth.uid()`. Client RPCs are security invoker. The narrowly projected busy-calendar helper uses a fixed search path and explicit owner filters.

- `access` stores an opt-in mode (missing means off) and consent epoch. `batches` stores source, digest, request identity, workspace fingerprint, per-item evidence, changed fields, review reasons and decision times. States are pending, applied, dismissed and undone.
- `entries` stores source keys, record identity, the previous values of touched fields and a hash of the full row after each change. The journal is account-local and sensitive. No raw OAuth grants. Operational history persists in QA, not in portable JSON v4. A restored workspace does not restore consent or audit data from that file. Review existing permissions and avoid replaying old batches after restoration.
- `assistant_context` requires opt-in. `assistant_submit` validates an owner-scoped batch and rechecks versions inside the transaction under the existing advisory lock. A repeated request with the same digest returns the same receipt. The same ID with different content fails. Old create keys are retained even after undo.
- `assistant_owner` is for the signed-in web owner only. It shows at most 60 batches, pending first. Approval rechecks the snapshot. Undo runs in reverse order and fails atomically when later edits or relationships prevent a safe inverse. `assistant_pending_count` exposes only the current owner's queue size. No model endpoint for consent or approval.
- Stop by switching off access and closing the host. For rollback serve the previous app and leave the extra QA tables in place. Do not drop history or restore a full database to reverse one batch. Never automatically push these migrations to production.

## v0.3.0 · Production

The original seven migrations and thirteen additions through `20261213000100` are present. [Production scheduler](../scripts/calendar-worker-prod.sql) is a separate one-time operation. It installs the production dispatcher and a named Cron job, without enrolling any account. Never run the QA installer in production. The production owner confirmed an empty first upload and enabled automatic synchronization. Check the per-account `last_background_success` separately from the Cron dispatch status. See the [stop and recovery procedure](CONNECTED_CALENDAR_RELEASE.md).

## Phase 4D · First calendar review

`20261213000100_first_calendar_review.sql` extends `fieldwork_google.sync_targets` with `review_required`. It is false for previously established targets. A new `bind` sets it and pauses the target and job atomically. No new grants to browser roles. The previous RPC is revoked from service callers. Only the authenticated server path can use the new service RPC.

For pending targets, `status` includes counts, eligible local IDs, titles, times and flags, plus a SHA-256 digest of owner, generation, calendar and ordered block revisions. It omits notes and credentials. `approve` requires the same owner and grant, current digest, explicit confirmation and at most 5,000 distinct eligible IDs. Workspace and connection advisory locks follow the existing 0 → 41 order. Unselected true flags are cleared, untouched legacy nulls stay null. A normal begin or resume is denied until approval. No provider call or job is scheduled by this migration.

The workspace backup stays at v4. Portable restore resets provider identities and eligibility. OAuth secrets, account bindings, review state, leases and external maps stay outside the export. [7-to-20 upgrade rehearsal](PHASE_4D.md) · [rolled-back QA test](../tests/first-sync.qa.sql)

## Phase 4C · Reminders, jobs and offline consent

| Entity | Stored data and access |
|---|---|
| `scheduled_blocks.calendar_reminders`, `calendar_exceptions.calendar_reminders` | Optional validated JSON with `useDefault` and up to five ordered method/minute overrides. Existing scalar and v4 backups remain readable. Restored local revisions survive the initial insert. |
| `fieldwork_google.calendar_jobs` | One row per connected owner. Stores opt-in, pending/claimed/handled counters, lease, next run, retry deadline, terminal status, inventory and last background success. Deleting the connection cascades to the job. |
| `fieldwork_google.worker_tickets` | One-time digest and expiry. Only privileged scheduling can issue a ticket. The service-only RPC consumes it atomically. |
| `fieldwork_google.attempts.prior_generation` | Binds a consent attempt to the initiating connection generation. Same-account renewal preserves the target and pauses writes. |

Migrations `20261208000400` through `20261208001000` are additive. After a successful interactive job the next scheduled inventory stays on the next quarter-hour. Installing database migrations does not activate platform schedules. Jobs, capability tickets, OAuth credentials and event bindings are outside portable JSON. [Migration and rollback procedure](CONNECTED_CALENDAR_RELEASE.md)

## Phase 4B · dedicated QA calendar

| Storage | Purpose |
|---|---|
| `scheduled_blocks.google_sync` | Nullable per-event eligibility. New task time blocks default to eligible. Normal events require a selection. A restored block requires a fresh opt-in. |
| `scheduled_blocks.google_transparent`, `calendar_exceptions.google_transparent` | Preserve Google free/busy semantics for timed and all-day events, including after portability restore. |
| `fieldwork_google.sync_targets` | One target per Fieldwork owner with a Google-account hash, creation receipt, Google secondary calendar ID, enable flag, lease, incremental cursor and last result. |
| `fieldwork_google.event_maps` | Maps a block UUID to a provider event ID within that target. Contains binding, base calendar fields, local revision, ETag, iCalUID, pending/conflict state, decision version and retired identities. A local deletion retains enough private context to recover the task link if the owner keeps Google's edit. |
| `fieldwork_google.sync_resources` | Per-owner, sanitized provider state, including cancelled resources and original instance keys. Disconnect clears this cache. |

The three additive QA migrations have versions `20261208000100`, `20261208000200` and `20261208000300`. Private tables have RLS and no browser grants. Only the server role can call the target and mapping RPCs. Workspace restore accepts the existing v1–v4 formats. It pauses sync, holds old mappings and strips outgoing eligibility and external identity. It restores busy/free information as calendar content. Mappings, cursors, OAuth credentials and conflict decisions live outside portable JSON. [Phase report](PHASE_4B.md)

## Phase 4A · QA integration store

Two additive QA migrations (`20261204000100`, `20261204000200`) introduce the private `fieldwork_google` schema. The five tables below have RLS enabled. Browser roles have no direct access to the schema or its RPC. The Node server binds each private operation to the verified Supabase user ID. The service key stays on the server.

| Table | Identity and lifecycle |
|---|---|
| attempts | One active OAuth attempt per owner. State/browser hashes, expiry, encrypted verifier and a staged encrypted authorization code protect a one-time claim. |
| connections | Owner, primary calendar account, granted scopes, encrypted token envelope, connection generation, refresh ticket, error code and last complete window. Primary Google account is unique across owners within this environment. |
| calendars | Owner and Google calendar ID. Provider metadata, display selection and busy-analysis selection are independent. |
| events | Owner, calendar ID and provider event ID. Stores the read-only projected occurrence, dates or instants, time zone, transparency, iCalUID, original recurrence start and provider revision when supplied. |
| revocations | Short-lived, hashed account reservation for remote revocation. Serializes reconnection while a disconnect is in flight. |

Only `service_role` can invoke `public.google_calendar_store`. A restricted function with an explicit search path implements the store. Foreign keys include ownership when associating events with calendars. A compare-and-set refresh ticket prevents superseded fetches from restoring removed events. Losing both selections removes the calendar's event cache. Disconnect clears tokens, calendar choices and events; it also invalidates active OAuth attempts.

The live QA disconnect removed the owner's stored token envelope and six cached occurrences. The owner's Fieldwork v4 snapshot matched its pre-disconnect value, and the other QA account continued to see zero Google calendars and events. [Verification](PHASE_4A.md)

Workspace JSON v4, task CSV, ICS and research JSON keep their Fieldwork scope. Restoring a workspace cannot grant Google access; reconnect in Settings and refresh the source. A backup of the underlying database may contain encrypted integration records. Protect infrastructure backups and store the encryption key separately. Losing the key requires disconnecting and authorizing again.

The Personal Beta uses all seven accepted migrations in the independent `fieldwork-prod` project. The Netlify runtime change required no database migration. Migration verification and owner-isolation checks are recorded in the [production report](PHASE_3.md).

## Phase 2B.3 planning schema and JSON v4

Migration `20261201000300_daily_weekly_planning.sql` leaves the four accepted migrations intact.

| Record | Identity, isolation and lifecycle |
|---|---|
| daily_focus | Each owner and Hong Kong civil day has an ordered set of task IDs. Unique positions and unique task membership prevent duplicates. Deleting a task removes its pins. Archiving preserves the saved reference. |
| weekly_goals | Owner, UUID, Monday date, title, revision and at most one project, milestone or task reference. Composite foreign keys enforce same-owner targets. Deleting a linked target preserves the goal text and clears its link. |
| tasks.remaining_minutes | Nullable nonnegative manual override. Null resumes the estimate-based rule. Zero is a deliberate effort estimate and does not complete a task. The existing task-save RPC accepts the new field transactionally. |

Both new tables have authenticated owner RLS. JSON v4 restores task references, ordered pins, goal text/links/revisions and manual effort in one transaction. Restore checks the planning tables as well as earlier collections for an empty destination. V1–v3 imports continue through their existing converters, allowing null remaining effort and empty planning collections. See [rules and acceptance evidence](PHASE_2B_3.md).

## Phase 2B.2 calendar schema and JSON v3

`20261201000200_calendar.sql` extends the three earlier migrations. All new tables enforce authenticated owner RLS.

| Relation | Identity and behavior |
|---|---|
| scheduled_blocks | Original (owner_id, id) key and optional same-owner task FK. Adds description, notes, custom category FK, optional color, revision UUID and external-sync metadata. UTC instants define a half-open interval, displayed in Hong Kong. All-day form writes use consecutive local midnight boundaries. |
| calendar_exceptions | (owner_id, block_id, ordinal) identifies one occurrence, starting at zero. A cancellation suppresses it. An override stores its edited fields, local category FK and absolute interval. Task and external identity come from the series. Deleting the series cascades only to its own exceptions. |
| calendar_categories | Owner-scoped ID, unique name per owner and hex color. Defaults are built into the UI. Custom categories retain the same ID on rename. |
| calendar_settings | One row per owner, working start/end in minutes since midnight and weekend visibility. Defaults 09:00–18:00, weekends visible. |

The new event RPC compares the client revision, locks the owner/series and changes the series or exception in one transaction. Each successful edit changes the series revision. Scheduled duration is computed from linked time intervals after applying exceptions. Changing a schedule leaves actual duration and task status intact. Archiving a task preserves its time blocks; a foreign key prevents deleting a task with linked blocks.

JSON v3 includes categories, exceptions, preferences, calendar settings and all event metadata. V2 imports populate new block fields with defaults and assign revision IDs. V1 imports retain the original conversion path. All versions restore atomically into an empty business workspace, with row ownership taken from the session. See [calendar acceptance](PHASE_2B_2.md).

## Phase 2B.1 schema history

Apply all migrations in timestamp order. The two Phase 2A migrations are unchanged. The third, `20261201000100_research.sql`, extends existing rows in place. Authenticated RLS and composite owner/record references cover both new tables.

| Entity | Durable fields and rules |
|---|---|
| projects | Title, objective, description, hex color, Active / On hold / Completed, creation time, display order and archive timestamp. |
| milestones | Owner-scoped project, title, description, optional civil due date, order, creation and archive timestamps. |
| tasks | Optional project, milestone, parent; status, P0–P3, source, description, notes, reference URL array, estimate and actual minutes, order, created/updated/completed/archived timestamps. Subtasks use this same table. |
| task_dependencies | Each unique directed edge links a task to its prerequisite. Both ends belong to the owner. Removing a task removes its incident edges. |
| scheduled_blocks | Multiple blocks may reference one task. Their start/end instants, recurrence and reminder fields remain independent of the deadline. |
| suggestions / preferences | Existing suggestion review and per-owner locale/theme are preserved. |

A task uses either nullable `due date` or `due_at timestamptz`. A civil date sorts at the end of its Hong Kong day. Parent and child must share project and milestone, and the milestone must belong to that project. Deferred checks reject parent and dependency cycles. Archive visibility is inherited and does not overwrite child archive timestamps. Progress is computed on visible leaves, with an empty scope reported as 0/0.

JSON export v2 includes milestones and edges. Restore accepts v1 through its original importer and fills new columns from database defaults. V2 restores unordered tasks and all relationships in one transaction. Ownership comes from the authenticated session. Restore requires an empty business workspace. See [acceptance and limitations](PHASE_2B_1.md).

## Longer-term design targets

The table below is a planning reference. The applied migrations above define the running schema.

| Table | Principal columns and relationships |
|---|---|
| profiles | owner_id PK, display_name, locale, theme, timezone default Asia/Hong_Kong |
| categories | label, colour, sort_order. Unique owner/label. |
| projects | title, description, objective, notes, category_id, target_date, sort_order, archived_at |
| milestones | project_id FK, title, objective, due_date, sort_order, archived_at |
| tasks | optional project_id, milestone_id and parent_task_id, title, description, priority, status, deadline_date, deadline_at, deadline_tz, estimate_minutes, reminder_minutes, notes, source, sort_order, archived_at, completed_at |
| task_dependencies | task_id, prerequisite_id. Unique owner/task/prerequisite. Reject self-dependency. |
| resource_links | project_id or task_id, label, URL, kind (file/literature/reference). Exactly one parent. Validate allowed URL schemes. |
| scheduled_blocks | optional task_id, category_id, summary, location, start_at/end_at or start_date/end_date_exclusive, timezone, recurrence rule, reminder mode and minutes, manually_locked, origin, sync_status. One task can have multiple work sessions. |
| calendar_event_map | block_id, connection_id, calendar_id, google_event_id, etag, recurring_event_id, original_start, deleted_at, last_confirmed_snapshot. Unique connection/calendar/event. |
| email_sources | connection_id, provider, message_id, thread_id, sender_display, deep_link, selected_evidence. Unique connection/message_id. |
| suggestions | source_id, thread_action_key, title, suggested_deadline, suggested_priority, suggested_action, review_state, linked_task_id. Unique owner/connection/thread/action key with connection derived or constrained to source. |
| integrations (private schema) | owner_id, provider, provider_account_id, credential_store_ref, approved_scopes, revoked_at. Credentials live in an encrypted vault accessible only to server workers. |
| sync_state (private schema) | connection_id, calendar_id or mailbox stream, cursor, channel_id, channel_expiry, last_success, last_error_code. Unique connection/stream. |
| sync_outbox (private schema) | owner_id, operation_key unique, target_id, base_etag, operation, payload, state, retry_at, attempt_count. Limit payload lifetime. |

## Integrity and query rules

- Restrict task priority to P0–P3, status to Not Started/In Progress/Waiting/Completed, source to Manual/Gmail/Outlook/AI. Positive estimates and nonnegative reminder offsets. Null reminder means none and zero means at start.
- A task deadline can be a local date or an exact instant. Enforce at most one representation. Compare date-only deadlines to the local civil day. A scheduled block lives in its own table. Timed starts precede ends. Both all-day dates are present together. Enforce exactly one time representation.
- Milestones must belong to the selected project. Child tasks inherit project/milestone context. Reject cycles in the parent tree and dependency graph using recursive checks inside a transaction with an owner-scoped graph edit lock. Reparenting updates descendants atomically.
- Derive completion from completed leaf tasks and define empty-project progress as zero. Archiving a project hides its descendants in normal views. An archive action never deletes Google events.
- Index tasks by (owner_id, status, deadline_date), exact deadline, project/milestone/order and parent. Index scheduled blocks by owner/start and outbox jobs by state/retry_at. Use a partial index for pending suggestions.
- Accepting a suggestion locks its row and creates or links one task in the same transaction. Retain the review decision on reimport. Use provider IDs for message identity and a stable action key for repeated thread requests. Ambiguous semantic matches enter manual merge review.

## Access and validation plan

Enable RLS before granting browser access. For authenticated rows, use owner_id = (select auth.uid()) in both USING and WITH CHECK policies. Composite foreign keys prevent referencing another owner even if a UUID is guessed. Deny anonymous access. Revoke browser roles from worker tables, credentials and cursor data. Derive ownership server-side for imports and background work.

Run migrations against a disposable database before connecting real accounts. Test anonymous reads, two distinct users, cross-owner insert/update/link attempts, cyclic moves, concurrent acceptance, stale revisions, deleted remote events, overdue local dates near midnight, recurring exceptions and all-day ranges. Export only the authenticated owner's records. Use versioned JSON for backups, escaped CSV for task lists and ICS with stable UIDs for calendar interchange. Verify a restore into an empty database before enabling backup in production.

## Phase 2B.4 迁移与并发契约

第六条迁移 20261202000100_workspace_interactions.sql 扩展 tasks.source，允许 Research Idea。备份仍为 v4，结构与既有 v1–v4 恢复链兼容。历史版本数据库如需接收含新来源的备份，先应用第六条迁移。

| RPC | 事务契约 |
|---|---|
| move_task_tree | 在当前用户的事务锁下递归读取根和全部后代，比较调用方打开表单时保存的 ID 与 updated_at 映射，校验活动目标项目和里程碑，统一调整范围并解除根的原父关联。后代内部边保留。 |
| reorder_research | 读取指定实体、同一范围内的有序兄弟列表。要求原列表匹配且新列表为全排列，按位置更新显示顺序。排序包含同级归档记录，跨分组拖放不会写入。 |

第七条迁移 20261202000200_guard_research_headers.sql 增加 change_research_header，通过 POST 请求体传递项目或里程碑原值。在锁内比较完整记录后执行编辑、归档或删除，避免长描述出现在 URL 过滤器中。

三项 RPC 均为 SECURITY INVOKER，仅允许 authenticated 调用。数据库按 auth.uid()、owner_id 与复合外键约束关联；图锁、延迟层级约束及依赖循环检查继续生效。子树移动保留任务标识，因此时间块、依赖、每日 Focus、周目标的既有关联持续有效。

工作区 JSON 用于完整应用恢复。科研 JSON 导出包含项目、里程碑、任务和依赖；CSV 包含任务关联 ID、耗时、状态及来源；ICS 使用固定 UID、香港本地时间或全天 DATE 的排他结束日期、RRULE 和例外 RECURRENCE-ID。后三类用于交换。
