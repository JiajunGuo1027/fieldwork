# Fieldwork

A local Phase 1 prototype of a personal research and life dashboard for a robotics PhD researcher. Open Today to inspect the sample schedule, then try a project, task or inbox suggestion. All records are fictional. The demo clock is fixed at 30 November 2026 in Asia/Hong_Kong so reviewers see the same deadlines. Refreshing restores the fixtures and preferences.

## Run locally

From the repository root on Windows or macOS, use Node 24 and pnpm 11.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the loopback URL printed by Next.js, normally http://127.0.0.1:3000. The review session uses port 3136. The browser needs access only to the local server. To check the production version, stop the development server, run the following commands and open the printed URL.

```sh
pnpm check
pnpm build
pnpm start
```

## Environment inspected

Windows PowerShell, Node 24.22.3, pnpm 11.25.0 and Git were available. The initial directory held an empty Git repository with no remote. npm and psql were unavailable on PATH. Phase 1 runs without a database, environment file, API key or hosted service. The lockfile records the resolved versions of Next, React, TypeScript, Tailwind, PostCSS and Lucide. Webpack is selected in the scripts because Turbopack's PostCSS subprocess failed in the inspected Windows sandbox.

## Review in five minutes

1. On Today, mark the calibration priority complete. The completed count moves from 2/5 to 3/5 and the due-this-week count falls from 3 to 2.
2. Open New task. Enter a Chinese or English title, choose a project, priority and optional deadline. Find the record under Tasks. Switch the pending/completed filter and inspect Deadlines. Creating a dated task leaves the calendar free.
3. Open Research, choose the calibration project and inspect milestone tasks. In Calendar, open a time block, advance a day, then return to Demo today.
4. Accept one sample in AI Inbox. Its badge decreases and Tasks contains the accepted item. Dismiss the other suggestion.
5. Switch the interface language and appearance in Settings. Narrow the browser to phone width and navigate with the menu. Reload to restore the initial state.

## Verification and scope

The production build, static prerender and TypeScript check passed on Windows. The loopback production server returned HTTP 200. Desktop browser checks confirmed task completion updated both counts, creation displayed a Chinese task title in Tasks, and accepting a suggestion reduced the review queue. The desktop Today layout was visually inspected. Physical iPhone/macOS, account integration, database permissions and cross-device sync require later testing.

The prototype uses session-only React state. Calendar currently offers a day agenda. Research shows project/milestone detail and tasks. Full hierarchy editing, durable records, recurring events, exports, configurable colours, email import and AI processing have later milestones. The sample content remains in English when switching the interface language.

## Project map

- `app/` contains the Next App Router shell, interactive views and responsive theme.
- `lib/demo.ts` contains typed fixtures and demo date arithmetic.
- `public/arm.svg` is a local robotics illustration.
- [Requirements](docs/REQUIREMENTS.md), [architecture and integration choices](docs/ARCHITECTURE.md), [database design](docs/DATABASE_SCHEMA.md), [phase gates](docs/ROADMAP.md) and [change history](docs/CHANGELOG.md) are maintained alongside the code.

Phase 1 ends at local review. Approve Phase 2 separately. Later account and spending decisions are listed in the roadmap.

