# Admin overhaul, December 2026

Branch `admin/overhaul-dec-2026`, cut from `origin/main` at b92a752. Not merged. Findings come from walking the live panel on 23 December 2026 and seven code audits (security, system, frontend, design, communications, architecture, metrics). IDs in brackets are used in commits and reviews.

## Ground rules

- Production is read-only for this work: no migrations, no emails, no flag changes, no job runs.
- No new SQL. Every fix works on the schema that is live today.
- Owner decisions stay: light mode only, original green and navy brand, no em-dashes in the UI, email verification off, Core lessons and module-entry unlock on, no AI grader, no new paid services.
- A count that cannot be read is shown as unavailable. It is never shown as zero, and a failure is never shown as success.
- Files synced from the web repo (everything outside `scripts/sync-from-web.mjs` `ADMIN_OWNED`) change only when an admin-owned fix is impossible. Each such change is added to `PROTECTED` and to "Web repo follow-ups" below.

## Architecture decisions

| Decision | Why |
|---|---|
| `lib/admin/ops-signals.ts` defines failed, alert, overdue and healthy once | Five pages each had their own rule and disagreed |
| `lib/admin/format.ts` is the only place that formats dates and numbers, in Asia/Kolkata | Server and browser locales differed, which caused hydration errors and wrong days |
| `fetchAllRows` (`lib/db/pagination.ts`) with a unique `.order('id')` for every read that can pass 1,000 rows | PostgREST silently caps at 1,000 |
| Funnels count distinct people and never exceed 100% of sign-ups | "175% of prev" destroyed trust in the page |
| One modal, one confirm dialog, one tab bar, one field wrapper in `components/admin/ui` | Seven hand-rolled modals had no focus trap or labels |
| Quick broadcast is retired in favour of the two full composers | It ignored the schedule, reported success on failure, and its emails never sent |
| The admin only queues email. The learner site sends it, started through `triggerLearnerCron('process-email-queue')` | The admin's processor copy ignored send lanes and could use up the sign-in email allowance |
| Templates the learner site cannot send are refused with a reason | It marks their rows `skipped`, so the admin would report sends that never happen |
| Destructive actions write their audit row first. Cancel, pause and switch-off are never blocked by an audit or rate-limit failure | Stopping something must always work |

## Wave 0: shared foundation (done, commit 3bb0b63)

Shared signals, formatter, cron jobs, contrast tokens, text sizes, shell contract, tests.

## Wave 1: backend and UI kit (parallel, disjoint files)

### A. Metrics and people

Files: `lib/admin/{dashboard-service,dashboard-aggregation,analytics-service,analytics-aggregation,analytics-rpc,north-star-service,achievements-service,achievements-aggregation,leaderboard-admin-service,curriculum-service,curriculum-aggregation,funnel-service,funnel-aggregation,experiment-readout-service,users-aggregation,user-proof-service,builders-service,baseline-aggregation,cache-tags,types}.ts`, `lib/admin/service.ts`, `app/api/admin/{users,summary,content,builders,cache}/**`, their tests.

- [DATA-3] Leaderboard reads `xp_amount`, pages through all events, chunks `.in()`, returns `failed`, has page and pageSize.
- [DATA-4, DATA-5, DATA-17] Stable `.order('id')` tiebreak on every paged read. User list: progress and last-active read without the 1,000 cap, no per-row `getUserById`, bounded URL length for id lists.
- [DATA-6] Remove "Verified users". Replace with "Started learning": distinct people with at least one completed lesson.
- [DATA-7] Funnel steps are distinct people, all time, shown as a percent of sign-ups only (`pctOfPrevious` goes): Signed up, Completed a lesson, Finished a module (every lesson of any module, as in `lib/academy/module-completion.ts`), Submitted a capstone, Earned the full certificate. Dashboard and Analytics share one implementation.
- [DATA-8, DATA-10] Week in progress compares with the same number of days of last week. The last chart point carries `inProgress: true`.
- [DATA-9] Call answered questions "Questions answered", or count distinct quiz sessions where a session id exists.
- [DATA-11] XP by source reads `source_type` and names real sources.
- [DATA-12, DATA-13] Errors throw or set `failed`. Failed results are never cached. Curriculum, funnel and experiment tags join `REVALIDATABLE_ADMIN_TAGS`.
- [DATA-15] Level distribution uses the nine levels from `lib/xp/xp.ts`.
- [DATA-16] Experiment status comes from the flag value stored in the database, with "unknown" when it is not stored.
- [DATA-18, DATA-19] Null user ids are not people. Month edges use the admin time zone. `joinedFrom` and `joinedTo` are validated.
- [SEC-4] `reset_module` accepts only a slug that exists in the curriculum, matched exactly.
- [SEC-1, part] User delete and reset need a rate limit that fails closed, a strict audit row written first, and `confirmEmail` in the body matching the target user's email.
- [ARCH-1] Builders services return `available: false` when the table is missing.
- [SYS-21, SYS-22] Remove `getContentOverview`, `/api/admin/content` and `/api/admin/summary` with their dead callers.

### B. Communications backend

Files: `emails/**`, `lib/admin/sanitize-email-html.ts`, `lib/admin/{communications-service,broadcast-service,in-app-manager-service,announcements-service,user-filter-query,template-variables,cron-trigger,nudge-readout}.ts`, `lib/notifications/**` except `feature-flags`, `app/api/admin/{emails,notifications,announcements,contact,automations}/**`, their tests.

- [COMM-10, DATA-1, DATA-2, COMM-1] Audience reads use `fetchAllRows`, throw on error and have no 200-person limit. Id lists are chunked by 100. Execute needs the previewed count and refuses if the audience has grown. In-app sends run about 10 writes at a time, are safe to run again and set `maxDuration = 60`. Scheduling in-app to more than 200 people is refused, because the learner job still stops at 200.
- Filtered email audiences are stored as `{ userIds, sourceFilters }` at schedule or first execute, so the preview and the send match.
- [COMM-2, COMM-17] Delete the quick broadcast route and its test.
- [COMM-3] Unknown automation keys stay off. Custom templates are refused at schedule, execute and production send, with the reason.
- [COMM-4] Cancel also marks that broadcast's pending and retrying rows `skipped`. The batch's last update applies only while the status is still `sending`. The copy does not promise an instant stop.
- [COMM-5] Every `processEmailQueue` call in the admin becomes a learner cron trigger, including the flush inside `enqueueNotificationItem`. The processor copy goes if nothing else needs it.
- [COMM-12] Not ported. The learner site already resumes `sending` rows. Execute returns 409 for `sending` or `paused` rows started more than 48 hours ago unless explicitly confirmed.
- [COMM-9] A template with missing variables is refused and lists them. Subject overrides are refused until the learner site reads them.
- [COMM-11, COMM-16] A person who opted out is skipped, not failed. In-app create is idempotent and reports failure as failure.
- [COMM-6] Publishing clears a future `scheduled_at`.
- [COMM-8] Weekly recap "Run now" calls the real cron.
- [COMM-13] Failure counts come from `ops-signals`.
- [COMM-18 to COMM-26] Retry-all covers the last 7 days only. Atomic publish, honest production-send result, suppression check on test sends, validated filters, dates and statuses, uncapped volume chart.
- Automation toggles are not saved when the current settings could not be read.
- [SEC-1, SEC-2, SEC-3, SEC-8, part] Fail-closed rate limits on every send route, sanitized test-send HTML, server variables win over client variables, zod on every body.

### C. System, moderation, settings and security backend

Files: `lib/admin/{system-service,settings-service,moderation-service,feedback-service,fellow-request-service,guard,monitoring-ignore-service,key-tripwire,ops-signals,cron-jobs,authorization}.ts`, `lib/notifications/feature-flags/**`, `lib/api/**`, `lib/admin/security-digest/**`, `lib/monitoring/**`, `lib/security/**`, `lib/auth/**`, `proxy.ts`, `next.config.*`, `app/api/admin/{system,settings,feature-flags,capstones,feedback,fellow-requests,security,cron,search,audit,dev,internal,verify}/**`, `app/api/{auth,client-errors}/**`, their tests.

- [SYS-1, SYS-9] Alerts are listed and changed by error group. Bulk acknowledge and resolve. Counts refresh after a change.
- [SYS-2] An acknowledged incident last seen within 7 days updates its own row. An older or resolved one that returns opens again. Reads also group by fingerprint, because the learner site has its own logger.
- [SYS-5, SYS-6] A flag write is refused when the current flags could not be read, and returns an error when it did not persist. Only flags that something reads are listed. "Last changed" is the stored time or empty.
- [SYS-10] Audit writes report failure. Destructive actions refuse to run when the audit row cannot be written.
- [SYS-11, SYS-12, SYS-18] Reviews check the current state and change only a pending row. A second reviewer gets a clear conflict.
- [SYS-14, SYS-15, SYS-16] Settings PATCH has a schema and an audit diff. Settings that nothing reads are marked. The learner cache purge result is returned. The email verification default is off.
- [SYS-17, SYS-19 to SYS-26] Digest gaps are flagged. Search failure is not "no results". Dead endpoints go.
- [SEC-5 to SEC-10] CSP tightened without nonces (`'unsafe-inline'` stays in `script-src`), honest logout, admin decided by `users.is_admin` only with a retry page on a lookup error, validated ids, escaped audit search, dev routes closed on every deployed environment.

### D. UI kit and shell

Files: `components/admin/{ui,shell}/**`, `app/globals.css`, `app/layout.tsx`, `app/{error,global-error,not-found}.tsx`, `app/admin/login/**`, `app/admin/access-denied/**`, `app/admin/(console)/{layout,loading,error}.tsx`, new per-route `loading.tsx` files, their tests.

- [FE-12, UI] `AdminModal`, `AdminConfirmDialog` and `AdminDrawer` are real dialogs: focus trap, Escape, labelled, scroll lock, busy state that blocks closing. `AdminField` ties label, hint and error to its control. `AdminTabs` has arrow keys, no visible scrollbar and URL-friendly links.
- [FE-8, SYS-23] Header search ignores stale answers and shows failure as failure.
- [FE-15, FE-16] Loading states match their page. The active page is always highlighted in the sidebar.
- [UI] Table rows do not swallow clicks on inner controls. Toggles have a visible off state. 40px touch targets on phones. Native `confirm()` helpers are replaced by the dialog.
- Vercel Analytics is removed: the script is blocked on every page and nobody reads it.

## Wave 2: pages (parallel, disjoint files, after wave 1 is committed)

### E. Communications pages
`components/admin/communications/**`, `app/admin/(console)/communications/**`. FE-1, FE-2, FE-3, FE-4, FE-18, FE-20, COMM-14, COMM-15, seven modals to the kit, labels, plain copy.

### F. People, learning and overview pages
`components/admin/{users,moderation,achievements,curriculum,analytics,dashboard}/**` and their `app/admin/(console)` pages. FE-5, FE-11, FE-14, FE-17, funnel and chart honesty, pagination on the leaderboard, no jargon.

### G. System, settings, builders and security pages
`components/admin/{system,settings,builders}/**` and their pages. FE-6, FE-7, FE-9, FE-10, grouped alerts with bulk actions, scheduler table, dead settings hidden, honest Builders empty state.

## Wave 3: gate

1. Four independent reviews (correctness, security, data and performance, design and accessibility). Critical and warning findings are fixed, at most two rounds.
2. Signed-in walk of every page on desktop and phone against a local fake database.
3. Typecheck, lint, full tests, production build. CI and Vercel preview on the pushed branch.

## Before merging

Run this read-only query and cancel anything old:

```sql
select id, name, status, template_key, started_at from email_broadcasts where status in ('sending', 'scheduled', 'paused');
```

## Acceptance

- The same number appears on the bell, sidebar, dashboard, communications and system pages.
- No percentage in a funnel is above 100. No tile shows zero because a query failed.
- No send, publish, review or flag action reports success when it did not happen.
- Every dialog traps focus, closes with Escape and has a name. Every form control has a label.
- No console errors on any page. No horizontal scroll at 375px.

## Web repo follow-ups

These go to a separate, unmerged branch in the web repo. The template-gate change there is the real risk: old `sending` broadcasts would start delivering, so it ships with a 48-hour age limit in the same commit.
