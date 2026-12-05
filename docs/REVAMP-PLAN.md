# Admin revamp plan

Started 2026-12-05 on branch `admin-revamp` (worktree `../admin-revamp`, cut from `builders-p1`, so the Builders workspace is included). Nothing is committed yet.

## Ground rules

- Only admin-owned code changes here: `app/`, `components/admin/`, `lib/admin/`, admin API routes and tests. Files under `lib/`, `emails/`, `components/` and the rest are copies of the web repo (see `scripts/sync-from-web.mjs`). A fix to shared logic goes into web first and is synced across.
- Every step keeps typecheck, lint, the test suite and `next build` green. Baseline before any change: 0 type errors, 58 test files and 698 tests passing, build compiles.

## Phase 1: correctness (started)

Open items from `Prodily-Audit-Report.md`, re-checked against the code on 2026-12-05:

| Item | Status |
| --- | --- |
| M15 "Active learners (30d)" capped at a 5000-row sample | Fixed: uses the paged `admin_active_users` function, old read kept as fallback |
| M16 Global email pause, daily cap and automation toggles not audited | Fixed: written to `admin_audit_logs` |
| L14 Test certificate tool works in production | Fixed: the route returns 404 on production and the panel is hidden there |
| M4 Admin API accepts Bearer tokens from a learner-site login | Open |
| M6 `getClaims` lets a revoked token work until expiry on admin routes | Open |
| M12 Admin copy of the email queue processor still has the 90 second budget | Open, protected shared file: merge web's change by hand |
| M13 Admin CSP allows `unsafe-inline` and any https image; CI has no secret scan | Open |
| L6, L7 Stale admin claim in the proxy; no step-up for demote, delete, reset | Open |
| L14 rest: product settings saved without schema validation, raw provider error from production-send | Open |

## Security: decoy keys (pilot)

One decoy key is planted in `scripts/ops/export-learners.sh`. It points at `/api/admin/internal/export`, which no real feature uses. A request carrying the key gets the ordinary 401 and every admin gets an in-app alert (plus the `ALERT_WEBHOOK_URL` webhook when set) naming where the key was planted. Only its SHA-256 lives in `lib/admin/key-tripwire.ts`. It works only once this branch reaches production. Next, if the pilot is kept: more decoys in other places, decoy routes for scanner paths, a decoy admin account (needs a migration), and a `decoy_key_used` security event type for the daily summary (needs a migration).

## Phase 2: structure (started)

- Done: the 131 flat files in `components/admin/` now live in feature folders that match the console's sections: `shell`, `ui`, `dashboard`, `users`, `communications`, `moderation`, `builders`, `curriculum`, `achievements`, `analytics`, `system`, `settings`. Imports were rewritten mechanically; no behavior changed.
- Next: split the largest components into parts per feature folder:
  - `communications/AdminCreateBroadcastModal.tsx` (1084 lines)
  - `communications/AdminEmailAutomationsView.tsx` (701)
  - `communications/AdminCreateInAppNotificationModal.tsx` (693)
  - `communications/AdminInAppNotificationView.tsx` (595)
  - `settings/OnboardingSettingsSection.tsx` (555)
  - `shell/AdminHeader.tsx` (546)
- Next: `lib/admin/service.ts` is a grab bag; move each part beside its feature service.
- Old addresses (`/admin/emails`, `/admin/templates`, `/admin/feedback` and the like) are kept as redirects on purpose, for bookmarks.

## Phase 3: the console itself (needs the owner's direction)

A visual redesign (layout, navigation, look) cannot be checked without running the app in a browser. It waits for the owner to say whether a redesign is wanted and whether a local preview may be run.
