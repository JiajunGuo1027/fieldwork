# Proposed PostgreSQL schema

Logical design for review. SQL migrations and isolation tests belong to Phase 3. All user-facing rows have an owner UUID referencing auth.users, creation and modification timestamps (timestamptz), and a UUID primary key unless stated otherwise. Mutable rows have a revision counter for optimistic updates. All foreign keys between owned rows include owner_id. Add unique (owner_id, id) keys to support these constraints.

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

