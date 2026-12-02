# Architecture and decisions

## Phase 2B.3 daily decisions and weekly planning

Today, Deadlines and the embedded week panel read the authenticated workspace snapshot. `lib/planner.ts` contains deterministic rules parameterized by an instant or Hong Kong civil date. Outputs include task IDs, cutoff, estimated / actual / manually remaining effort, future scheduled time, capacity, prerequisite IDs and reason codes. Suggestions and risk calculations are read-only. Saving a focus list, goal, completion or effort correction requires an explicit user action.

Day and week summaries expand the same calendar occurrences and exceptions as Calendar, clip at Hong Kong midnight and union overlapping intervals for occupancy. Today opens the selected occurrence in Calendar’s existing editor. Task effort is cumulative. Completion counts use completion timestamps. Weeks begin on Monday.

Focus writes replace one owner’s ordered list for one date in an atomic invoker-rights RPC. The caller supplies the sequence it read. Concurrent changes reject a stale replacement. Weekly goal edits and task edits use revision or update timestamp checks.

## Phase 2B.2 calendar and scheduling

The Calendar route inside the existing dashboard loads FullCalendar Standard on demand. Its time grid, month grid, external drag and resize interactions use the React adapter, Luxon and Asia/Hong_Kong. Pointer gestures and the mobile editor share one save path. Calendar events and the Today agenda expand the same series and exceptions. Deadlines are rendered as read-only date markers and never enter the duration calculation.

`lib/calendar.ts` expands basic RRULEs in Hong Kong wall time, applies occurrence overrides, totals linked time and evaluates proposed changes against the loaded workspace. An event keeps a stable task ID. A stale revision blocks a conflicting edit to the same event. A single invoker-rights database RPC updates a block or its occurrence exception; the client reloads the workspace after success. Demo uses the same occurrence and accounting logic with an in-memory reducer. Reminder and external-sync fields are persisted for a later integration.

FullCalendar Standard supplies the required views under MIT. The checked-in lockfile pins the v6 React adapter and standard plugins to 6.1.22. The application does not require a platform-specific scheduling backend. [FullCalendar licensing](https://fullcalendar.io/license)

## Phase 2B.1 research management

Research and Tasks use one owner-scoped workspace snapshot. `app/research-manager.tsx` renders an expandable tree or a filterable list. Both open `app/research-editor.tsx` with the same database identity. Today and Deadlines derive their rows from the same snapshot after each successful write. `lib/research.ts` supplies effective archive visibility, active-leaf progress, task ordering and status grouping for a future board. The reusable `TaskSummary` component takes a task record, prerequisites and an open-details callback.

The database serializes graph writes per owner. A task detail save checks the previous update timestamp and replaces outgoing dependency edges within one transaction. PostgreSQL validates the final hierarchy and dependencies, including writes made directly through PostgREST. Projects and milestones use ordinary owner-scoped CRUD. Their metadata uses last-write-wins. Demo applies equivalent edits in memory. Scheduled blocks remain independent records.

## Authentication and runtime

Next prerenders the entry point. The browser SDK authenticates the existing email/password account, refreshes the session and queries PostgREST using the user JWT. PostgreSQL authorises each request through authenticated-only RLS and enforces ownership on references. No server-role credential or provider token is needed by this application. The account boundary unmounts private state at logout or user change. Demo uses its own in-memory snapshot.

The deployment build is standard Next.js; platform evaluation, current limitations and the test boundary are recorded in [Phase 2A](PHASE_2A.md). Realtime reconciliation and provider workers below are future design. The full-workspace snapshot matches a single researcher's current data scale; measure payload size before adding pagination for large archives.

## Phase 1 runtime (historical)

Next.js App Router serves a prerendered dashboard and React handles local interactions. The seven views share one client-side state so accepting a suggestion or completing a priority updates other views immediately. The project uses TypeScript, Tailwind CSS and Lucide. Native dialog, input and select elements provide the initial controls. The shadcn/ui component layer is deferred until shared production editing forms are built. There are no external font, image or runtime API dependencies. A fixed fixture date keeps acceptance tests reproducible.

## Target services

| Boundary | Responsibility |
|---|---|
| Browser | Render the planner, collect explicit edits, use the authenticated session, display pending writes and conflicts. Core actions require no model. |
| Next server | Validate inputs and session, enforce action permissions, process OAuth callbacks, call provider adapters and expose export endpoints. |
| Supabase Auth/PostgreSQL | Own projects, milestones, task records, preferences, evidence and review decisions. Owner-scoped queries and RLS protect every user-facing table. |
| Google Calendar adapter | Own the scheduled event through Google. Maintain a local read model and task-to-event mapping. Users can add the same Google calendar to Apple Calendar. |
| Server workers | Persist jobs before dispatch, retry transient failures with backoff, surface permanent failures. Use provider-specific cursors. |
| Optional email/AI adapters | Consume approved read-only inputs and produce proposed records for review. The core task service accepts validated user decisions. |

Start with a private GitHub repository, Supabase and Vercel free tiers after owner approval. Standard Node build/start scripts, PostgreSQL migrations and provider interfaces keep the hosting choice replaceable. Measure access from the owner's Hong Kong and mainland networks before selecting the production region.

## Calendar write and reconciliation design

A user schedule edit creates a pending operation with a stable idempotency key. Commit the task edit and its outbox operation together. The worker writes to Google, then records event ID, ETag and confirmed state. Retry a creation with the same provider-compatible event ID. Compare ETags for updates. Surface a stale version for review and keep both versions. Preserve the last confirmed schedule while offline or on provider failure.

Consume change notifications as prompts to fetch incremental updates. Renew channels and periodically reconcile missed notifications. Commit page changes before advancing the cursor. An expired sync token triggers a full reconciliation. Store tombstones, series IDs, original instance start and overridden events. Treat all-day ends as exclusive dates and preserve the timezone of recurring local times. Remote calendar edits set manual protection. AI proposals require an explicit review to move a protected block. An externally organised meeting stays read-only until the user approves the specific change. Removing a calendar event unlinks the task and leaves its deadline intact.

## Integration options for review

1. **Manual handoff.** The owner can use an available ChatGPT mail connector to inspect a selected conversation, review the proposed fields, then enter them in New task. Phase 5 adds validated structured paste with preview and duplicate detection. This route needs user effort and incurs no dashboard API usage. Connector availability depends on account, region and institutional policy. [Apps in ChatGPT](https://help.openai.com/en/articles/11487775)
2. **User-invoked app integration.** A future authenticated MCP endpoint could expose a narrow create-suggestion action if the workspace permits it. This requires account eligibility, server hosting, consent and endpoint maintenance. Existing chat permissions or scheduled prompts alone do not grant this dashboard database access. Confirm availability against the actual account before implementation. [Custom MCP connections](https://help.openai.com/en/articles/12584461)
3. **Independent server pipeline.** Start with structured manual import or deterministic parsing. For background extraction, obtain Gmail/Microsoft delegated read permission, validate reply fields and present evidence for review. Optional model calls are separately metered by model, input and output. Estimate monthly message volume × tokens per message at the chosen rates, agree a spending cap, then request approval before activating billing. Hosting quotas and job execution costs must also be checked. [Billing separation](https://help.openai.com/en/articles/9039756) · [API pricing](https://openai.com/api/pricing/)

Provider content never becomes tool instructions. Render evidence as text, validate allowed fields, limit size, and require a user decision before creating tasks. Exclude raw message bodies, attachments and credentials from logs. Refresh tokens live in an encrypted, server-only store with a rotation and revocation path. Public client configuration may contain only intended publishable values. A service-role key must never reach the browser.
