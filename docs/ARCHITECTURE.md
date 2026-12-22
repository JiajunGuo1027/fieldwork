# Architecture and decisions

## Assistant task order

The assistant submits an ordered list. Applying or approving a plan holds the owner's transaction lock. Each new task gets its sibling position before the database records the undo hash. Assistant reads sort the returned task projection after computing the workspace fingerprint. This keeps open previews valid across the function upgrade and preserves the original workspace snapshot and backup format.

## Project and independent task views

ResearchManager partitions task rows by project membership after applying archive visibility. Research renders the project and milestone trees. Tasks renders only independent roots and their children, sorting siblings by priority or display order. Search, filters and archive results in Tasks use a flat list so a matching child remains accessible when its parent is hidden. Global search, creation and moves route to the matching view. Planning, prerequisites, the assistant and the calendar continue to use the full workspace.

## Phase 5A.3 · Delegated browser sessions

The separately approved Dot pairing uses a 720-hour inactivity window. After a successful workspace read the gateway requests renewal under the existing owner lock. The database checks the same authenticated session, approved grant, epoch, access mode, device code, revocation and expiry again. The encrypted cookie follows the returned deadline, capped at 30 days. Status checks, token rotation and writes alone do not renew access. Enrollment is a separate owner-authorized operational change for one identified session. The browser cannot enroll itself. Replacement devices start with a fixed deadline.

The Calendar worker explicitly imports Buffer from node:buffer for the UTF-8 snapshot size check, including Deno runtimes without a global Buffer. Calendar selection, write targets and the 15-minute trigger are unchanged.

Deployed 2026-12-22. The owner uses `fieldwork-personal-beta.netlify.app/assistant` behind the team gate. Only the sign-in shell on `fieldwork-assistant.netlify.app` is public. Its function checks both the actual site and exact canonical origin. The deployment permalink can serve a static sign-in shell, but the function rejects that origin. The QA host uses a different sealing key, a fixed synthetic identity and a single project. No mail connector credentials are passed into these applications.

Two origins keep approval commands away from the delegated browser. The private Next site owns review, undo, access mode and explicit pairing. A separately bundled, initially disabled Netlify Function accepts a fixed set of same-origin POSTs. The browser uses Supabase password authentication through a human takeover, followed by a different owner's session approving an eight-character pairing reference. The reference conveys no authority. A name like Dot is a user-selected label, not verified agent identity. No Google server configuration, administrator key or plaintext password is needed for this gateway.

The server checks the pinned account, request origin, deployment/site, active Auth session and device grant. An AES-GCM authenticated HttpOnly cookie contains an encrypted Supabase session, bound to its site and user. The function decrypts it for the duration of a request, rotates expiring access credentials through Auth and rechecks the grant. This relies on the gateway and sealing key remaining private. A decrypted Supabase login has broader owner privileges than the intentionally narrow browser interface. Revocation, account sign-out, key rotation and site isolation are complementary. No RPC proxy or arbitrary target URL is offered. MFA accounts fail closed pending an interactive second-factor flow.

The gateway calls the existing assistant validator, query projection, planner, record versions, change batches and manual-edit checks. Only explicitly delegated conversation changes are eligible for routine writes. The database serializes decisions per owner. Initial setup, untrusted sources, calendar risks and ambiguity always go through owner review. The owner remains responsible for verifying what a browser assistant calls direct conversation. See [controls and operational limits](ASSISTANT_RUNBOOK.md).

## Phase 5A.2 · Authenticated proposals

The [isolated QA portal](ASSISTANT_QA_PORTAL.md) is a separate static site and one [Netlify Function](../qa-portal/portal.mjs). It checks the exact site ID, HTTPS origin, same-origin browser metadata, JSON schema and a 4 KiB limit. Its only login is the confirmed synthetic regression B account. The server binds the account and the synthetic project by ID. It authenticates with the QA publishable key, seals the short-lived access JWT using AES-256-GCM with a per-deploy key and discards the refresh token. A Secure, HttpOnly, SameSite=Strict host cookie lasts at most 30 minutes. Each business request verifies the QA identity again. The client stores an expiry timestamp only. The function declares a 24 request per minute limit per IP and domain.

The portal projects active tasks and their local blocks, checks the original project's title and accepts up to five titles for a pending proposal. It has no routes to approve, change access mode, edit existing records, change calendars or run background work. An owner reviews the receipt in the original app. The browser cannot supply a workspace, a source ID or an action to execute through the owner interface. This test adapter is excluded from the main site's deploy inputs and must never receive personal credentials.

The [assistant page](../app/assistant/page.tsx) opens the existing signed-in dashboard and owner inbox. The [browser tools](../app/assistant-tools.tsx) copy a schema prompt, query the workspace and submit a document for review. The [POST handler](../lib/server/assistant-web.ts) validates the pinned project and origin, limits the body to 48 KiB, verifies the access token with Auth and uses the same user JWT for PostgREST. It returns a filtered projection or receipt with no-store caching. No service key or new model connection. The QA launcher serves only its allowed assets, the page and this POST on a random loopback port.

The shared [5A service](../lib/server/assistant.ts) enforces field checks, availability, evidence, stable source keys and existing revision protections. Browser proposals always carry external origin and preview or initialization intent. They cannot set Google sync or edit synced time blocks. The original owner interface rechecks the workspace before applying changes and can [split out questions](DATABASE_SCHEMA.md). A browser logged in as the owner still controls the account. Agent-specific permission boundaries need a separate limited identity before delegating personal work.

The web path removes the Windows dependency once deployed. Signed-in Work and Dot access remains unproven. The [recommended background design](PHASE_5A_2_FEASIBILITY.md) uses separate queues, a scheduler, a restricted worker, incremental source cursors and a bounded model budget. No mailbox access or scheduled AI runs are enabled. [Release controls](ASSISTANT_RELEASE.md).

## Phase 5A · Local assistant on QA

The desktop model converts the user's request into a typed operation and passes it over stdin to a [small Node client](../plugins/fieldwork-qa/scripts/fieldwork.mjs). The [local HTTP host](../scripts/assistant-qa-host.mjs) listens only on 127.0.0.1:3158. The fixed POST endpoint is `/v1/assistant`. Requests and replies use AES-256-GCM, a fresh IV, separate associated data and response binding to a nonce. Reject browser-originated requests, wrong host, stale time, reuse, oversized bodies and excessive concurrency. A random session key is sealed by Windows DPAPI for the local user. Each host start replaces it. The host lasts at most eight hours. The Windows account is a trust boundary. Other processes running as this user can also invoke the tool. Do not repurpose this pairing for production.

The host signs in with Supabase Auth as regression B. The assistant protocol has no way to supply an endpoint, database token, owner, arbitrary RPC or SQL. Only `read`, `submit`, `preview` and `initialize` enter the [domain adapter](../lib/server/assistant.ts). Reads project titles, task relationships and selected scheduling metadata from an owner snapshot. The model receives a reduced projection, with external calendars represented as busy intervals. No note bodies, OAuth data or participant lists. Existing Hong Kong day boundaries, recurrence expansion, merged availability, schedule warnings, calendar revisions and research mutations remain authoritative.

Report external sources as untrusted. The model must distinguish quoted content from user intent. Source labels and certainty are model assertions, not attestations. All declared external inputs, initialization, overlaps, uncertain items and protected edits need owner review. No automatic deletion. The [QA inbox](../app/assistant-inbox.tsx) uses an independent owner session for decisions, with a second database check. Decision operations are absent from the model protocol. Revoking access invalidates pending previews. The [QA launcher](../scripts/open-assistant-qa.mjs) uses an isolated browser and blocks provider routes. The web app gets updates on focus, refresh or its existing 30-second interval. [Results and release gates](PHASE_5A.md).

## v0.3.0 · Personal deployment

Netlify runs Next.js from the stable `production` source. The first live v0.3.0 deployment used the owner’s CLI with a clean export of `e1f4d89` after Git contributor recognition failed. Verify the published deployment ID when releasing. See the [release record](RELEASE_0_3_0.md). Calendar credentials are confined to its production context and the production worker. The Free plan also exposes the production context to the trusted build. No provider secrets belong in client code. The production tick runs every quarter hour and makes no HTTP request without an eligible owner. The SQL installer is outside migrations. Each invocation needs a short-lived, single-use ticket. QA has a distinct schedule, project, OAuth client and encryption key.

## Phase 4D · First connection and release boundaries

A new receipt-bound calendar starts paused in the same transaction that records its provider ID. Settings lists owner-scoped local events, including pre-integration records. Existing opt-outs and external identities are excluded. Checkboxes start empty. A server-side snapshot covers the signed-in owner, connection generation, target and ordered block revisions. The validated subset controls eligibility. A stale or replayed review is refused. Selecting an event covers the entire series with exceptions. A successful approval only changes local eligibility and unlocks manual sync. Existing bindings, worker opt-in and the reconciliation algorithm retain their 4C semantics.

The production foreground job receives a 40-second provider deadline starting before authentication. It stops before the next item on expiry and leaves uncompleted inventory for retry. The independent Supabase worker keeps its 65-second provider budget. Database acknowledgements and lease cleanup can still take time. Build checks reject mismatched release settings or backend calendar variables visible to hosted preview builds. The deploy context cannot replace runtime identity and destination checks. See [release gates](CONNECTED_CALENDAR_RELEASE.md). Email and model processing remain [proposals](PHASE_5_PROPOSAL.md).

## Phase 4C · Server-side calendar jobs

Browser CRUD, foreground checks and a Supabase Cron tick enter the same per-owner calendar job. PostgreSQL claims a lease before a provider request. The existing dedicated-calendar reconciliation engine verifies the target and conditional revisions for every write; the read-only engine refreshes the owner's selected sources. An Edge Function processes one due account per invocation and accepts a short-lived, single-use database ticket. Cron skips function invocations while idle. An event change during a run advances the owner's pending generation. Errors update the retry deadline; a revoked grant suspends the job.

Reminders are a canonical event field on a series and its exceptions. Manual and clock-triggered reconciliation inventory the dedicated calendar to pick up reminder-only changes. The frontend requests jobs with its signed-in identity; it cannot choose a backend owner or provider target. Production support is gated on the exact approved DB, hostname, redirect and explicit environment settings. Production enablement is a separate release step. [Design and QA evidence](PHASE_4C.md) · [Release gates](CONNECTED_CALENDAR_RELEASE.md)

## Phase 4B · dedicated calendar synchronization

The QA server offers distinct read-only and dedicated-sync consent routes. The encrypted one-time OAuth state carries the selected mode through the signed-in callback completion. The server verifies the exact scope set for the chosen mode and enforces that set again when refreshing the grant. Dedicated sync adds only `calendar.app.created`. Calendar provisioning and event writes require separate checks on the server. [Phase 4B record](PHASE_4B.md)

The Settings and Calendar UI send a small command to the same-origin Next.js Node route. The route authenticates the Fieldwork session, derives the owner, retrieves the encrypted Google grant and acquires that owner's database lease. The provider calendar ID comes from a persisted creation receipt. The server rechecks Google calendar metadata, ownership and secondary status before reconciliation. A lost creation acknowledgment can be recovered by locating that receipt.

The synchronizer stages complete paginated changes in a private database cache. It compares the last synchronized values, the current local time block and Google's current event, including original occurrence times for recurring exceptions. Disjoint field changes merge automatically. Conflicting edits retain both versions for a decision in Settings. Conditional provider writes and local revisions guard both sides. Retried creates use a persisted event ID and private binding. The planning views use the mapped local block once and respect transparent availability. Manual sync is the only trigger for provider event writes. [API conditional operations](https://developers.google.com/workspace/calendar/api/guides/version-resources) · [Incremental synchronization](https://developers.google.com/workspace/calendar/api/guides/sync)

## Phase 4A · read-only calendar adapter

Standard Next.js Node Route Handlers serve the browser and OAuth callback on the same origin. Fieldwork authenticates a Supabase bearer with GoTrue before deriving its owner. Google consent independently grants access to calendar metadata and event reads. Google tokens travel between the server, Google and an owner-bound encrypted store. The browser receives a projection with connection status, selection, a cache interval and occurrence data. Local task IDs and Google event IDs occupy separate namespaces.

The Netlify Git release at `59bb69d` already runs the official Next.js adapter. A server function handles App Router requests. Using normal Next.js routes keeps the same QA entry point, Node crypto and test harness on other Node hosts. Handwritten Netlify Functions would add a second routing/configuration convention on the same runtime. Supabase Edge Functions would introduce a separate Deno deployment, cross-origin requests and another secrets lifecycle. The current integration has no scheduled job. A local static export continues to serve the core workspace with integrations disabled. [Netlify Next.js](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/) · [Supabase Edge limits](https://supabase.com/docs/guides/functions/limits)

During manual refresh the provider adapter pages through the calendar list and selected calendars' expanded events. The store installs the completed window atomically. Local scheduling and planning consume a separate read-only projection. See the [phase report](PHASE_4A.md) and [data model](DATABASE_SCHEMA.md).

Today and weekly planning clip visible events to the Hong Kong reporting period for the displayed duration sum. For occupancy and capacity they merge the intervals of local blocks and selected opaque Google events. A transparent multi-day event can appear on consecutive dates without reserving working time. The scheduling conflict check uses the same busy projection and allows a new block to start exactly when a busy event ends. [Live QA comparison](PHASE_4A.md#真实事件与规划统计)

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

Next prerenders the entry point. The browser SDK authenticates the existing email/password account, refreshes the session and queries PostgREST using the user JWT. PostgreSQL authorises each request through authenticated-only RLS and enforces ownership on references. The v0.2.0 workspace uses the publishable key and the user's session. Phase 4A additionally uses a private QA server credential for Google integration storage. The account boundary unmounts private state at logout or user change. Demo uses its own in-memory snapshot.

The production build uses standard Next.js. Netlify runs the site's official Next.js Runtime to package the build and serve application routes. The deployment report records the runtime version and the tested entry point. [Phase 3 deployment](PHASE_3.md)

Realtime reconciliation and provider workers below are future design. The full-workspace snapshot matches a single researcher's current data scale; measure payload size before adding pagination for large archives.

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

Netlify Free builds the private GitHub repository's `production` branch. The production hostname requires Netlify team access. Fieldwork then authenticates the owner against the separate production Supabase project. Preview builds use the QA project. Standard Node build/start scripts, PostgreSQL migrations and provider interfaces keep the hosting choice replaceable.

## Proposed Phase 4B calendar write and reconciliation design

A user schedule edit creates a pending operation with a stable idempotency key. Commit the task edit and its outbox operation together. The worker writes to Google, then records event ID, ETag and confirmed state. Retry a creation with the same provider-compatible event ID. Compare ETags for updates. Surface a stale version for review and keep both versions. Preserve the last confirmed schedule while offline or on provider failure.

Consume change notifications as prompts to fetch incremental updates. Renew channels and periodically reconcile missed notifications. Commit page changes before advancing the cursor. An expired sync token triggers a full reconciliation. Store tombstones, series IDs, original instance start and overridden events. Treat all-day ends as exclusive dates and preserve the timezone of recurring local times. Remote calendar edits set manual protection. AI proposals require an explicit review to move a protected block. An externally organised meeting stays read-only until the user approves the specific change. Removing a calendar event unlinks the task and leaves its deadline intact.

## Integration options for review

1. **Manual handoff.** The owner can use an available ChatGPT mail connector to inspect a selected conversation, review the proposed fields, then enter them in New task. Phase 5 adds validated structured paste with preview and duplicate detection. This route needs user effort and incurs no dashboard API usage. Connector availability depends on account, region and institutional policy. [Apps in ChatGPT](https://help.openai.com/en/articles/11487775)
2. **User-invoked app integration.** A future authenticated MCP endpoint could expose a narrow create-suggestion action if the workspace permits it. This requires account eligibility, server hosting, consent and endpoint maintenance. Existing chat permissions or scheduled prompts alone do not grant this dashboard database access. Confirm availability against the actual account before implementation. [Custom MCP connections](https://help.openai.com/en/articles/12584461)
3. **Independent server pipeline.** Start with structured manual import or deterministic parsing. For background extraction, obtain Gmail/Microsoft delegated read permission, validate reply fields and present evidence for review. Optional model calls are separately metered by model, input and output. Estimate monthly message volume × tokens per message at the chosen rates, agree a spending cap, then request approval before activating billing. Hosting quotas and job execution costs must also be checked. [Billing separation](https://help.openai.com/en/articles/9039756) · [API pricing](https://openai.com/api/pricing/)

Provider content never becomes tool instructions. Render evidence as text, validate allowed fields, limit size, and require a user decision before creating tasks. Exclude raw message bodies, attachments and credentials from logs. Refresh tokens live in an encrypted, server-only store with a rotation and revocation path. Public client configuration may contain only intended publishable values. A service-role key must never reach the browser.

## Phase 2B.4 交互与一致性

全局录入和搜索位于 Dashboard。在当前用户的 RLS 快照上归一化中英文文本，结果按实体 ID 打开现有编辑器。研究想法复用任务的 source 字段。Demo 和私有工作区继续分别由内存与 PostgREST 驱动。

私有 Loader 在可见页面获得焦点、重新联网和每 30 秒时读取快照。写入期间跳过后台读取，序列号防止旧请求覆盖新数据。打开的编辑草稿保留原始版本。任务、日程及周目标使用已有修订检查，项目和里程碑通过 RPC 在数据库锁内比较原值，较长的研究描述也只在请求体中传输。移动和排序通过数据库事务提交。日历保存前取最新快照，保存后比较重叠实例标识与时段。并发写入完成时间晚于复核点时，后续常规刷新仍会带回相应记录。

Today 的整体容量规则位于 lib/planner.ts。它按香港日期与每个到期时刻分段，对有截止日期的开放叶子任务汇总剩余工作量。没有预订的工作时段可共享一次；专属已排时段最多抵扣对应任务的剩余量。不同任务、独立事件之间的重叠不给予专属抵扣。缺估时、依赖未完成和受阻数量单列。手动剩余量优先。提前截止的缺口不会被后来出现的空闲时间掩盖。

导出由 lib/portability.ts 纯函数生成。设置页每次从私有快照重新取数。正式构建、环境隔离及回滚步骤见 [Phase 3 清单](PHASE_3_DEPLOYMENT.md)。
