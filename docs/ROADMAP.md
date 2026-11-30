# Delivery and authorisation

| Phase | Working version and exit check | Owner action |
|---|---|---|
| 1 · Prototype | Local dashboard with labelled fixtures, reviewable architecture, schema and seven views. Exercise the README walkthrough. | Review navigation, hierarchy, date semantics and scope before starting Phase 2. |
| 2 · Core planner | Persistent local project/milestone/task/subtask editing, dependencies, task fields, deadline tracking, daily/weekly/monthly planning, drag and form rescheduling. Verify records survive restart and exports round-trip. | Approve Phase 2 after prototype review. |
| 3 · Private cloud | Supabase Auth, migrations, RLS and two-device reconciliation. Deliver private deployment and test two-account isolation and recovery. | Select GitHub owner/private repository, Supabase organisation/region, allowed account and sign-in method. Approve Vercel project, repository access, hosting region and deployment access. |
| 4 · Calendar | Google-authoritative events, native reminders, incremental sync, recurrence and deletion recovery. Test a change made in Apple Calendar on a user-selected test calendar. | Register/approve OAuth client, select calendars, approve minimum read/write scopes, enable calendar notifications on devices. Confirm individual external meeting changes. |
| 5 · Email and AI | Read-only Gmail/Graph ingestion or manual import, duplicate prevention, evidence-based review, planning proposals and conflict checks. Test hostile email text, retries and disabled AI. | Select account/folders and data retention. Grant delegated read consent and obtain HKU tenant admin approval if required. Select AI route, allowed data, usage budget and provider before implementation. |
| 6 · Mobile and reliability | Installable PWA, offline reads, recovery, advanced research views and configurable colours. Test on Windows, macOS and iPhone, including reconnection across networks. | Approve device testing and any future change in hosted services. |

At every gate record the release, checks run, failures, known gaps and reproduction instructions. Explicit approval precedes purchases of domains, servers, subscriptions or API credits. Mail sending and deletion are outside the requested read/extraction integration and require separate approval.

