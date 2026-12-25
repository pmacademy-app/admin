# Admin console: what is left

**Updated:** 2026-12-25

The December overhaul and the new capstone review are live. This file lists only what is still open. Security items are not listed, because this repository is public: ask the owner. The finished overhaul plan can be read with `git show 0b3011d:docs/ADMIN-OVERHAUL-DEC-2026.md`.

## Capstone review

1. **Show the last review beside a new version.** The old scores and feedback are stored in `review_history`, but the drawer does not show them. Small.
2. **Mark improved work in the list.** A learner who improves approved work joins the same queue as a first submission. An "Approved before" label is enough. Small.
3. **Average score per part, per capstone.** Shows which part of a brief learners fail. Wait for about 30 reviews on the new briefs.

## Code

- **Bring the shared files up to date with the web repo.** On 2026-12-25 a sync changed 136 files and left imports that do not resolve, because the web repo moved files into folders (for example `lib/portfolio.ts` to `lib/portfolio/portfolio.ts`). It needs its own pull request, with those moves made by hand.
- **`scripts/sync-from-web.mjs` ignores options it does not know.** Anything except `--dry-run` starts a real sync. It should refuse instead.
- **`lib/admin/service.ts` does several jobs.** Move each part beside its feature service.

## Waiting on the web repo

- **Builders** (`/admin/builders`) needs the tables and the public form. See the README.
