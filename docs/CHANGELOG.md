# Changelog

## 2026-12-22 · Assistant task order

- New project tasks and subtasks follow the submitted sequence within each sibling group, even when the database assigns identical timestamps. Assistant reads reflect that sequence and subsequent manual moves. Existing rows keep their saved positions.

## 2026-12-22 · Separate task views

- Research shows project tasks and their subtasks. Tasks shows independent tasks and their subtasks, including archived results. Moving a tree or assigning a project opens its destination view.
- Global search still covers both groups. Today, planning, deadlines, calendar and assistant scope are unchanged.

## 2026-12-22 · Dot renewal and Calendar worker

- Enabled sliding 30-day access on one explicitly approved Dot pairing. Successful workspace reads renew it. Revocation, fixed-duration devices and manual review rules remain in force.
- Restored the background busy-calendar refresh when the Edge runtime has no global Buffer. Confirmed the scheduled run refreshed both the primary busy calendar and the dedicated sync target.

## 2026-12-22 · Phase 5A.3 deployed

- Published the private owner inbox and separate paired gateway from `23b3955`. The gateway requires a new browser to get owner approval. The QA gateway limits proposals to a single synthetic project.
- Applied migrations 21–24 with no seed data. Verified the v4 snapshot, Calendar binding and event mappings against the protected backup. Personal import and scheduled writes remain separate owner decisions.

## Unreleased · Phase 5A.3 · 2026-12-14

- Added opt-in browser grants, one-time owner pairing, three permission levels, per-session revocation and conservative write limits in QA migration 24.
- Added a separate gateway build, explicit initial import path, QA fixture screening, and automated checks against real QA and an isolated database. Preserved the hosted 5A.2 portal for the shutdown test.
- Kept production v0.3.0, Calendar identities, both OAuth observations, and the personal workspace unchanged. [Scope and evidence](PHASE_5A_3.md).

## Unreleased · Phase 5A.2 · QA only · 2026-12-13

- Published the separate [QA login site](ASSISTANT_QA_PORTAL.md) after owner approval. Added a restricted project view, review-only task drafts, local test credential viewer and a real hosted Chrome check. Anonymous requests were denied. Two submissions produced one receipt and left existing tasks unchanged. Dot and Work each queried the synthetic project and submitted a distinct draft. Both receipts matched the original QA inbox and remained pending. The Windows host was on. Windows launchers were checked without the terminal's PATH.

- Added authenticated web queries, plan import by paste or file, source review and partial confirmation for mixed batches. Web imports stay in Fieldwork and require an owner decision.
- Added QA migration 23, origin and deployment checks, an isolated launcher check and browser tests with two real QA accounts. Preserved the original assistant protocol, the calendar worker and production v0.3.0.
- Documented the Work and Dot sign-in barrier, the [cloud operating options](PHASE_5A_2_FEASIBILITY.md), [release gates](ASSISTANT_RELEASE.md) and [initial import](ASSISTANT_INITIAL_IMPORT.md).

## Unreleased · Phase 5A · QA only · 2026-12-13

- Added the Windows desktop Fieldwork QA plugin, loopback tool host, isolated viewer and owner-controlled AI Inbox. Queries include project structure, task deadlines, calendar conflicts and free intervals.
- Added opt-in batch writes with source evidence, review, duplicate protection, original-state checks and owner undo. Two QA migrations, no change to production or the v4 backup format.
- Verified a natural-language request in this desktop conversation with live QA storage and a fresh browser session. See [acceptance evidence](PHASE_5A.md). Mailbox integration and unattended model execution remain future work.

## v0.3.0 · Connected Calendar · 2026-12-13

Google Calendar read-only overlays, dedicated-calendar two-way sync, explicit conflict resolution, reminders and opt-in background runs. [Personal setup](PERSONAL_CALENDAR.md). [Deployment and acceptance](RELEASE_0_3_0.md) from stable `production` commit `e1f4d89`. The owner selected zero existing events and enabled the production worker. [Long-term checks](GOOGLE_LONG_TERM_CHECK.md) remain separate for QA and Personal.

### Phase 4D preparation

- New dedicated calendars stay paused until their owner reviews and confirms existing events. Nothing is selected by default. Stale, replayed and cross-account approvals are rejected.
- Added a production foreground sync deadline, build checks for credential isolation, v0.2.0 upgrade tests and a one-time long-term QA grant check.
- Recorded real Google and device reminder evidence, Personal mode guidance, migration and recovery steps, and a research-only [Phase 5 proposal](PHASE_5_PROPOSAL.md). This preparation milestone preceded the authorised release. [4D report](PHASE_4D.md)

### Phase 4C QA

- Added opt-in automatic calendar sync on local edits, app focus and connectivity, plus independent Supabase Cron / Edge execution, durable owner-scoped jobs, bounded retries and renewal monitoring.
- Added default, disabled and multiple event reminders to the editor, dedicated-calendar mapping, recurrence exceptions and portable restore.
- Added a two-page OAuth information site, long-term authorization guidance, Apple native-calendar acceptance steps, production-specific configuration gates and a v0.3.0 release checklist. [Phase record](PHASE_4C.md)

### Phase 4B QA

- Added manual two-way synchronization with a server-verified application-created calendar, conditional event writes, per-occurrence exceptions, persistent mappings and explicit conflict resolution.
- Added per-event sync eligibility, Calendar status, deduplicated planning occupancy and safe backup restore. Disconnect pauses the binding and retains local time blocks. [Mapping design](DATABASE_SCHEMA.md) · [QA report](PHASE_4B.md)

- Added an explicit QA consent entry for `calendar.app.created`. The existing read-only entry continues to request its two original scopes. [QA configuration](GOOGLE_CALENDAR_SETUP.md) · [Phase record](PHASE_4B.md)

### Phase 4A QA

- Added a separate, read-only Google Calendar connection and manual calendar selection in Settings. Calendar, Today, weekly occupancy and conflict checks use the selected external events.
- Added server-side OAuth with PKCE and encrypted credentials, a private owner-scoped cache and bounded refresh. Workspace backups continue to contain Fieldwork records only. [QA report](PHASE_4A.md)
- Verified six real Google Calendar occurrences in the dedicated QA calendar on 8 December 2026. Today and weekly planning reported 75 and 135 busy minutes respectively. After owner-approved disconnect, Google rejected both the old access token and the refresh grant. [Results and browser screenshots](PHASE_4A.md)

## v0.2.0 Personal Beta · 4 December 2026

The first personal release uses the owner's release label v0.2.0. Entries 0.2.1–0.2.4 below are internal development milestones. The annotated release tag points to production commit `59bb69d`. [GitHub Release](https://github.com/JiajunGuo1027/fieldwork/releases/tag/v0.2.0)

- Added a standard Netlify Next.js build configuration and branch/project checks for Netlify and Vercel. Production and QA use separate projects.
- Added read-only owner-policy verification, a production-build QA test mode, device acceptance steps and personal onboarding. [Release status](PHASE_3.md)
- Linked Netlify to the private repository's `production` branch. The first Git build of `59bb69d` published the raw Next.js output and returned 404 behind Netlify team login. The deployment checklist now requires a verified adapter, server function and working HTTPS entry before accepting a build.
- Restored the production entry point using the official Netlify Next.js Runtime 5.16.10 and the same commit. Deploy `6b10d25e70568bd0ff858b16` went live on 3 December 2026 at 10:23 Hong Kong time. Anonymous access returned HTTP 401. With Netlify team access, the initial page and its reload both returned HTTP 200 and displayed the empty Fieldwork sign-in form. On 4 December the owner confirmed successful sign-in and normal use on Windows, MacBook and iPhone. [Production entry](https://fieldwork-personal-beta.netlify.app/) · [Sign-in screenshot](screenshots/phase-3/production-signin.png)

## 0.2.4 · 2 December 2026 · Phase 2B.4

- Added global capture and search, research tree ordering and optimistic, atomic subtree moves.
- Added visible-session refresh, calendar conflict rechecks and shared deadline capacity warnings.
- Added task CSV, calendar ICS, research JSON and an opt-in static build. [QA and screenshots](PHASE_2B_4.md) · [Release and rollback](PHASE_3_DEPLOYMENT.md)

## 0.2.3 · 2 December 2026 · Phase 2B.3

- Added persistent daily focus ordering, optional carryover, dated daily schedule and progress, and linked weekly research goals.
- Added deadline groups, filters, editable remaining effort and explicit reasons based on dependencies, future bookings and available working time.
- Added owner-protected planning records and JSON v4 with v1–v3 import. [QA results and screenshots](PHASE_2B_3.md)

## 0.2.2 · 1 December 2026 · Phase 2B.2

- Added Hong Kong day/week/month views, an all-day lane, recurring series with single-occurrence exceptions, working hours, custom categories, reminder settings and a deadline overlay.
- Added task-to-calendar drag and equivalent form scheduling, event move/resize, workload totals and conflict confirmation. Series revisions protect stale edits.
- Extended Supabase owner isolation and backup to v3; v1/v2 imports remain available. See the [QA report and screenshots](PHASE_2B_2.md).

## 0.2.1 · 1 December 2026 · Phase 2B.1

- Added persistent milestones, nested tasks and prerequisite edges with owner-scoped references and cycle checks.
- Added research tree and shared task editor, search, filters, archive, display order and active-leaf progress.
- Added Hong Kong timed deadlines, effort tracking and version 2 backup with version 1 import. [QA evidence](PHASE_2B_1.md)

## 0.2.0 · Phase 2A cloud acceptance · 1 December 2026

- Recorded the approved Phase 1 Git baseline. Added Supabase Auth and five owner-scoped PostgreSQL tables, migrations, JSON backup and transactional restore.
- Connected the existing dashboard to authenticated records. Added opt-in Demo, Hong Kong current date, derived totals and stable priority order.
- Added isolated PostgreSQL, Auth integration and browser suites. Verified two cloud accounts, backup restore and browser persistence; reused the browser auth client after a development-mode warning. See [test evidence and screenshots](PHASE_2A.md).

## 0.1.0 · 30 November 2026 · Phase 1 review

- Established the Next.js/React/TypeScript project and locked dependencies. Added Tailwind, responsive navigation, light/dark themes and English/Chinese interface controls.
- Added a shared, in-memory robotics fixture set, task creation and completion, project detail, daily schedule, deadline tracker and simulated inbox review.
- Documented acceptance criteria, schema, ownership, sync/conflict handling, AI options, authorisations and six release gates.
- Verified the production build, typecheck, local HTTP response and representative desktop interactions. See README for observations and the verification walkthrough.
- Durable editing, cloud services, live OAuth, production deployment and PWA features are scheduled for later phases.
