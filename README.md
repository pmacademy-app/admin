# Prodily admin console

The Prodily admin console as a standalone Next.js 16 app. It was extracted from the learner
repo (`web`, app in `web/apps/web`) and runs on its own host, `https://admin.prodily.app`. Both apps talk to the same Supabase project.

The split copies shared code instead of sharing a package. Admin-owned code lives only here.
Shared modules (Supabase clients, auth helpers, `withRoute`, notifications, emails, curriculum
loaders, UI primitives) are copies of the web repo files at the same paths, refreshed with
`npm run sync:web`.

What is still open is in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Layout

- `app/admin/**`: the console (`/admin/*`), the login page (`/admin/login`) and
  `/admin/access-denied`. `/` redirects to `/admin`.
- `app/api/admin/**`: the admin APIs (all `withRoute` with the admin policy).
- `app/api/auth/{login,session,refresh,logout}`: admin sign-in, sign-out (with refresh-token
  revocation) and token refresh. The login refuses non-admin accounts after the password check.
  There is no signup, no Google OAuth and no password reset on this host.
- `proxy.ts`: session refresh, the `/admin/*` guard (guests to `/admin/login`, signed-in
  non-admins to `/admin/access-denied`), the same-origin check for cookie-bearing API writes.
- `content/`: a snapshot of `web/content/dist` and `web/content/.ids`. The lesson loader reads it
  from `process.cwd()/content`, and `next.config.ts` traces it into every server function.
- `lib/learner-revalidate.ts`: purges learner caches on the learner site (see below).
- `lib/admin/cron-trigger.ts` and `POST /api/admin/system/cron/[name]`: runs a learner cron job.
- `components/admin/ui` and `components/admin/shell`: the shared console components. Pages use
  these and the `--admin-*` colors in `app/globals.css`, light mode only.
- `lib/admin/format.ts`: every date and number shown in the console goes through it.
- `scripts/sync-from-web.mjs`: refreshes the shared copies and the content snapshot.

## Rules the code follows

| Rule | Why |
| --- | --- |
| `lib/admin/ops-signals.ts` is the only place that defines failed, alert, overdue and healthy | Five pages each had their own rule and disagreed |
| `lib/admin/format.ts` is the only place that formats dates and numbers, in Asia/Kolkata | Server and browser differed, which gave wrong days |
| A read that can pass 1,000 rows uses `fetchAllRows` (`lib/db/pagination.ts`) with a unique `.order('id')` | The database API silently stops at 1,000 |
| A count that cannot be read is shown as unavailable, never as zero | A failure must not look like good news |
| Funnels count distinct people, as a share of sign-ups | Percentages went above 100 |
| Dialogs, tabs and form fields come from `components/admin/ui` | Focus, Escape and labels work once, everywhere |
| Destructive actions write their audit row first. Cancel, pause and switch-off are never blocked by an audit or rate-limit failure | Stopping something must always work |
| A template the learner site cannot send is refused, with the reason | It would be reported as sent and never arrive |
| Light mode only, no em-dashes in the UI, no AI grader, no paid services | Owner decisions |

## How it relates to the web repo

The admin app does not host `/api/cron/*`, the email webhooks, the send-email hook or
unsubscribe. Those stay on the learner site. Two server-to-server calls connect the apps:

1. Learner cache refresh. When an admin change affects what learners see, the admin app calls
   `POST ${LEARNER_SITE_URL}/api/internal/revalidate` with
   `Authorization: Bearer ${INTERNAL_REVALIDATE_SECRET}` and a JSON body
   `{ "tags"?: [{ "tag": string, "expire"?: number }], "paths"?: string[] }`.
   5 second timeout, best effort, never throws. Tags sent: `system_settings`, `leaderboard`
   (`expire: 0` on privacy changes and account deletion), `testimonials`. Paths sent:
   `/academy`, `/dashboard`, `/progress`, `/capstones` (the first four were `layout`
   revalidations in the web repo), `/p/<username>`, `/p/<username>/capstones/<slug>`,
   `/api/og/portfolio/<username>`, `/api/og/portfolio/<username>/capstones/<slug>`.
   Admin-only caches (`admin-dashboard`, `admin-analytics`, `admin-shell`, `admin-automations`,
   `/admin/...` paths) are still revalidated locally.
2. Scheduled jobs. Run-now calls `POST ${LEARNER_SITE_URL}/api/cron/<name>` with
   `Authorization: Bearer ${CRON_SECRET}` from the server. Allowed names: `process-email-queue`,
   `retry-failed`, `daily-reminder`, `weekly-recap`, `cleanup`, `lifecycle`,
   `process-broadcasts`. `cleanup` started from here is always a dry run.

Email to learners is sent by the learner site, never by this app. A direct message, a broadcast
or a retry only adds or changes rows in the shared email queue here, then asks the learner site
to run `process-email-queue`. When the learner site cannot be reached the email stays queued for
its next scheduled run, and the console says so. The one exception is a test email to an admin,
which this app sends itself.

The console loads no analytics or tracking script.

Session cookies are host-only (no `Domain` attribute), so an admin session is never sent to the
learner site and a learner session is never sent here. Admins sign in again on the admin host.

## Setup

```bash
npm ci
npm run sync:web -- --dry-run   # see what changed in ../web since the last sync
npm run sync:web                # copy shared modules and the content snapshot
npx tsc --noEmit && npx eslint . && npx vitest run
```

`sync:web` reads the web repo from `../web`, or from `WEB_REPO_DIR` when set. It never writes
to the web repo, never touches admin-owned files, and never overwrites the files modified for the
split. It prints a warning when one of those changed upstream since the split, so the change can
be merged by hand. Protected files:

- `lib/lesson-loader.ts` (content path)
- `lib/portfolio-revalidate.ts`, `lib/og/revalidate-capstone-cards.ts`, `lib/leaderboard-db.ts`
  (purge through `revalidateLearner`)
- `lib/security/origin-check.ts` (the admin host is the only trusted origin)
- `lib/auth/logout.ts` (no Quick Start, admin login fallback)
- `lib/brand.ts` (`siteUrl` reads `LEARNER_SITE_URL`)
- `app/api/auth/{login,session,refresh,logout}/route.ts`, `vitest.setup.ts`
- `lib/api/actor.ts`, `lib/auth.ts` and the other modules that diverged when the web repo
  removed the admin console (see the list in `scripts/sync-from-web.mjs`)
- `lib/notifications/queue/processor.ts` (only adds to the queue, the learner site sends)
- `lib/notifications/automations/service.ts` (refuses to save when the current settings could not
  be read)
- `lib/settings/settings-service.ts` (an admin reset also clears capstones, reflections and flashcards)
- `lib/auth/revoke-session.ts` (a network failure is not reported as a revoked session)
- the monitoring files: `lib/monitoring/{logger,redaction,client-error-beacon,client-error-listeners,release}.ts`,
  `lib/api/with-route.ts`, `lib/errors/api-response.ts`, `instrumentation.ts`,
  `app/api/client-errors/route.ts`

Every synced file also gets one automatic rewrite: `process.env.NEXT_PUBLIC_SITE_URL` becomes
`process.env.LEARNER_SITE_URL`, because here `NEXT_PUBLIC_SITE_URL` is the admin host and the
links in emails, certificates and portfolios must point at the learner site.

Never run a `supabase` command from this repo, and never commit `.env*` files.

## Dependency audit

CI runs `npm run audit:gate` before the other checks. It fails on every high or critical `npm audit`
finding, development tools included; moderate and low ones are only printed. A new advisory can
therefore stop a deploy that did not touch any dependency. When that happens:

1. Run `npm audit`, then `npm audit fix`. Do not use `--force`: read what it wants to change first.
2. If there is no safe fix and the vulnerable code cannot be reached in production, add the
   advisory to `scripts/ci/npm-audit-allowlist.json` with what you checked and a review date.
   The gate blocks again after that date.

No package that ships to the server may install jsdom. Next loads jsdom at runtime, and newer
versions cannot be loaded on Vercel, so pages fail there while the build and the tests pass. HTML
is cleaned with `sanitize-html` instead: `lib/markdown/sanitize-html.ts` for Markdown,
`lib/admin/sanitize-email-html.ts` for emails.

## Monitoring

Errors are recorded in the shared `system_errors` table, self-hosted, with no third-party SDK.
Both apps write to it; `details.app` says which one (`admin` here, `web` on the learner site).

What is captured:

- Server: every unexpected fault in a `withRoute` handler, every server render, route, action
  or proxy error Next.js reports to `instrumentation.ts`, and the failures the System page
  answers with a fallback. Each row carries the message, `details.stack` (redacted, at most
  30 frames and 4000 characters), `details.release`, `details.app`, `details.runtime`
  (`server`), the request id, and the signed-in admin in `user_id`.
- Browser: the error boundaries (`app/global-error.tsx`, `app/error.tsx`, the console and
  communications boundaries) and global `error` / `unhandledrejection` listeners mounted by the
  console shell post to `POST /api/client-errors` (`details.runtime` is `client`,
  `details.source` is `boundary`, `window.onerror` or `unhandledrejection`). At most 5 reports
  per page load, deduplicated, with ResizeObserver, opaque "Script error." and extension noise
  dropped. The route accepts anonymous reports (8 KB body cap, 10 per minute per IP and 300 per
  10 minutes overall) and attributes a report to the admin only from the session cookie.

Repeats of one fingerprint within 15 minutes of its last occurrence (`updated_at`) increment
`occurrence_count` instead of adding a row. A fingerprint whose latest row is resolved gets a new
row marked `details.regression = true`.

Both System lists show error groups (`lib/admin/error-groups.ts`): every row with the same
fingerprint is one problem. Occurrences are the sum of `occurrence_count`, last seen is the latest
`updated_at`, and the group is as open as its most open row. A status change applies to the whole
group.

- System > Alerts is the list to act on. It opens on the groups that need attention: new, critical
  or error, and seen in the last 7 days. The sidebar, the bell and the dashboard count the same
  groups. Several can be acknowledged or resolved at once, and "Resolve old alerts" resolves every
  open group that has not been seen for 7 to 90 days.
- System > Errors is the full log, resolved errors and warnings included, with filters for app and
  release. The drawer shows the stack and the details of the latest occurrence.

A resolved error that happens again opens again right away. In this app an acknowledged one stays
quiet for 7 days after the acknowledgement, or 24 hours when it is critical. The learner site has
no such quiet period yet: there, a repeat more than 15 minutes after the last one opens it again.

Ignore list: "Ignore" in the error drawer adds the fingerprint to the `system_settings` key
`monitoring_ignored_fingerprints` (a JSON array, at most 500 entries, audited). Ignored groups
are still recorded but never alert, and are hidden from the Errors list unless "Show ignored" is
on. "Unignore" removes the entry. The logger caches the list for 60 seconds per instance and
alerts as usual when it cannot read it.

Release tagging: Vercel sets `VERCEL_GIT_COMMIT_SHA` automatically and the server tags rows
with its first 12 characters. `next.config.ts` copies it into
`NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` at build time so browser reports carry the same release;
set `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` yourself only when building outside Vercel. Without
either, rows have no release.

## Security summary

A rule-based daily security summary (no AI, no paid services). Every sentence in it is a fixed
template filled with counts.

**Tables.** `security_event_counts`, `security_digests` and the `record_security_event` function come
from `20261119000007_security_events.sql` in the web repo, applied on 2026-11-21. In a database
without them the page says "not set up yet", the cron answers `200` with `status: "not_set_up"`,
and the event recorder switches itself off for 10 minutes at a time.

**What feeds it.** Both apps count security events into `security_event_counts` per day
(Asia/Kolkata calendar day), event type, app, network (`ip_bucket`: the client IP coarsened to
its IPv4 /24 or IPv6 /48, or `unresolved`; paths are stored without query or fragment) and hashed account
(`subject_hash`, the first 16 hex characters of sha256 of the lowercased email, with a masked
hint such as `v***m@example.com`; raw emails are never stored). This app records
`admin_login_failed` (wrong password, unknown or unconfirmed account), `admin_login_rate_limited`
and `admin_login_non_admin` from `/api/auth/login`, and `cron_auth_failed` from the digest cron.
The digest also reads `admin_audit_logs`, `system_errors` and the count of new `users` rows for
the day, and the 7 days before it for averages.

**What it detects** (thresholds are named constants in `lib/admin/security-digest/rules.ts`):

| Rule | Fires when | Severity |
| --- | --- | --- |
| `credential_stuffing` | one network has 30 or more `login_failed` + `admin_login_failed` over 10 or more accounts | high |
| `brute_force_account` | one account has 20 or more login failures from any networks | high if any were on the admin login, else medium |
| `admin_login_attack` | any `admin_login_rate_limited`, or 10 or more `admin_login_failed` | high |
| `non_admin_probing` | 3 or more `admin_login_non_admin` | medium |
| `secret_probing` | 5 or more webhook, email hook, cron and internal revalidate auth failures combined | medium, high at 50 |
| `csrf_attempts` | 20 or more `origin_rejected` | low, medium at 200 |
| `reset_spam` | one account with 5 or more reset requests, or total resets above 3x the 7-day daily average and at least 20 | medium |
| `bot_signups` | 20 or more `signup_blocked` + `turnstile_failed` (medium); new signups above 3x the 7-day average and at least 20 (low, possible bot wave) | medium or low |
| `client_error_flood` | any `client_errors_flood` | medium |
| `quiz_abuse` | 20 or more `quiz_check_rate_limited` | low |
| `privilege_changes` | any `grant_admin_role` in the audit log (high, review it); other sensitive actions such as `revoke_admin_role`, `admin_user_deleted`, progress resets, ignore list changes, settings updates and bulk actions are listed (low) | high or low |
| `error_spike` | 1 or more critical `system_errors` (medium); 10 or more new fingerprints or 1 or more regressions (low) | medium or low |
| `rate_limit_trips` | any `*_rate_limited` event, listed per limiter | low |

The day's severity is the highest finding severity, or `none`. The summary stores a one-line
headline (for example "2 high, 1 medium findings: possible credential stuffing from 1 network,
1 admin role granted"), totals per event type with the 7-day average and change, the top 5
networks by failures, the top 5 targeted accounts (masked hints only), signups and error counts.

**When it runs.** `vercel.json` schedules `GET /api/admin/cron/security-digest` at `30 19 * * *`
(19:30 UTC, 01:00 IST) and builds the summary for the previous Asia/Kolkata day. On the Hobby
plan Vercel runs crons at most once a day and only to within the hour, so expect it between
01:00 and 02:00 IST. Vercel sends `Authorization: Bearer ${CRON_SECRET}`; the route compares it
in constant time and refuses anything else with 401 (an admin session is not accepted there).
The proxy lets that path through without a session for that reason.

**Delivery.** When the severity is low or higher, the plain-text summary (at most 3500
characters) goes to `ALERT_WEBHOOK_URL` through the same out-of-band helper as critical
incidents. When it is high, every admin also gets an in-app notification. The nightly run sends
each of them at most once per day. "Generate now" replaces the stored summary and sends nothing,
unless "Also send the alert" is ticked; that never counts as the nightly delivery. With
`SECURITY_DIGEST_SEND_EMPTY=true`, a day without findings sends one short "no findings" line.

**Where to see it.** Console > System > Security (`/admin/security`): the selected day's
severity, headline, findings with evidence tables, totals against the 7-day average, top
networks and accounts, and the last 30 digests. "Generate now" (admin only,
`POST /api/admin/security/digest` with an optional `day` and `force`) builds yesterday or a
chosen day on demand; the run is written to the audit log as `security_digest_generated`.

**Environment variables.**

- `CRON_SECRET` (required for the cron): must be set in the admin Vercel project; the same
  value as the web project is fine. Without it the cron path refuses every call.
- `ALERT_WEBHOOK_URL` (optional, https only): where the text summary goes.
- `ADMIN_TIMEZONE` (optional): day boundaries for the audit log, errors and signups in the
  summary; defaults to `Asia/Kolkata` there. `security_event_counts.day` is always an
  Asia/Kolkata day because the database computes it.
- `SECURITY_DIGEST_SEND_EMPTY` (optional, `true` to enable): send the daily "no findings" line.

## Builders

`/admin/builders` reviews contributions from a public Builders form on the learner site: filters,
a detail drawer, guarded status changes and notes that can only be added to. The APIs are under
`app/api/admin/builders/`.

**Not usable yet.** As of December 2026 the web repo has neither the migration
`20261130000001_builder_contributions.sql` nor the public form. Until the tables exist the page
says Builders is not set up and shows no numbers.

The types, statuses and request checks are in `lib/builders/contribution-schema.ts`. A form built
in the web repo has to use the same ones.

## Environment variables

Names only. Set them in the Vercel project (Production and Preview).

Required at run time:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_SITE_URL`: the admin URL, for example `https://admin.prodily.app`
- `LEARNER_SITE_URL`: the learner URL, for example `https://prodily.app`
- `INTERNAL_REVALIDATE_SECRET`: the same value as in the web project
- `CRON_SECRET`: the same value as in the web project. Also authenticates the security summary
  cron (see Security summary)

Optional:

- `RESEND_API_KEY` and/or `BREVO_API_KEY`: only for test emails, today's Resend usage and the
  "configured" lines on the System page. With them, `RESEND_FROM_EMAIL`, `RESEND_FROM_NAME`,
  `BREVO_FROM_EMAIL`, `BREVO_FROM_NAME` and `PRIMARY_EMAIL_PROVIDER`
- `ADMIN_TIMEZONE` (day boundaries on the dashboard and in the security summary, defaulting to
  Asia/Kolkata)
- `SECURITY_DIGEST_SEND_EMPTY` (`true` sends a daily "no findings" line for the security summary)
- `ALERT_WEBHOOK_URL` (out-of-band alerts and the daily security summary)

Nothing reads `VERCEL_API_TOKEN` or `SUPABASE_MANAGEMENT_API_KEY` any more. If they are still set in
the project, remove them: they give wide access.

Build time: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are inlined into the
client bundle and shape the CSP, so set them before building. `NEXT_PUBLIC_SITE_URL` sets the
metadata base and the trusted origin.

`LEARNER_SITE_URL` is also inlined into the client bundle, as `NEXT_PUBLIC_LEARNER_SITE_URL`, so
links to learner pages are the same on the server and in the browser. Do not set that name
yourself. Without `LEARNER_SITE_URL` those links go to `https://prodily.app`.

## Deployment

`.github/workflows/ci.yml` checks `main` and then deploys it to `admin.prodily.app`. Vercel's own deploy
of `main` is turned off in `vercel.json`, which also pins the region to `bom1`, like
the web project. To set it up again: import this repository with the root directory at the repository
root, add the environment variables above, add the domain, and add `VERCEL_TOKEN`, `VERCEL_ORG_ID` and
`VERCEL_PROJECT_ID` to the GitHub secrets. `INTERNAL_REVALIDATE_SECRET` and
`CRON_SECRET` must equal the values in the web project. Sign in at `/admin/login` with an account whose
`users.is_admin` is true.

When a change needs a new database column, run the SQL first, then deploy the learner site, then this
console.
