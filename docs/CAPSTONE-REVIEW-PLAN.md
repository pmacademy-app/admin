# Capstone review, after the new briefs

Branch `feat/capstone-review-v2`, cut from `main` at c8e71b8. Not pushed.

## Order of release

1. Run `20261225000001_capstone_workspace.sql` from the web repo. It adds `brief_version`, which this branch reads.
2. Deploy the learner site.
3. Deploy the admin console.

The console must not go first: the capstone list fails without the column.

## Built on this branch

- A submission is reviewed against the edition of the brief it was written for (`brief_version`). Work from before the change keeps its old parts and titles.
- Approving needs a score of 2 or more on every part. The drawer names the parts below 2, and the server refuses the approval too.
- The drawer explains each score, and shows the scenario and data pack so a number can be checked.
- A learner who improves approved work and is approved again gets a new note and email.

## Not built, in the order I would do it

1. **Show the last review beside a new version.** The old scores and feedback are in `review_history`, but the drawer does not show them, so a reviewer cannot see what they asked for. Small.
2. **Mark improved work in the list.** A learner who improves approved work joins the same queue as a first submission. A label "Approved before" is enough. Small.
3. **Average score per part, per capstone.** It shows which part of which brief learners fail, so the brief or the lesson can be fixed. Medium. Wait until about 30 reviews on the new briefs, or the averages mean nothing.
4. **Full `npm run sync:web`.** The shared files have drifted (134 files, mostly lesson content), so this branch copied only the files it needs. Do it as its own pull request.

## Shared files copied by hand

`config/capstones.ts`, `config/capstones-v1.ts`, `config/capstones-v2.ts`, `lib/capstones/rubric.ts`. Two lines each changed in `lib/notifications/events/connectors.ts` and `lib/notifications/in-app/service.ts`, and two columns added to `types/database.ts`.
