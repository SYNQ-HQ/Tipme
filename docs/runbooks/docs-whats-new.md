# Developer What's new (docs.usetipme.xyz/whats-new)

Public API step 13. The What's new page on the developer docs is made from the changelog: a changelog entry's **For developers** note, once a publisher approves it and production runs the change, appears on the page at the next docs deploy. Plan: `docs/superpowers/plans/2026-12-19-public-api-step13-whats-new.md`. The docs site itself: `docs/runbooks/docs-site.md`.

## How a note gets there

1. A PR body's `## For developers` section drafts the note when the PR merges into dev (up to 1,000 characters; code in backticks; links only to `docs.usetipme.xyz` or a path like `/guides/webhooks`).
2. Staff edit it in **Ops → Changelog → the entry → For developers** ("Show on the developer docs") and approve it with the user text (`changelog.publish`, the usual second person). The same checks apply: never the payment partner's name, no regulator claims.
3. When production runs the change, the entry's `live_at` is set and the note is in the public feed `https://api.usetipme.xyz/v1/changelog/developers` (approved, live, not withdrawn; newest first; at most 100).
4. Every hour (at :17) the **Deploy docs** workflow's `check` job compares the feed's `version` with `https://docs.usetipme.xyz/whats-new-version.txt`. If they differ, it queues the `deploy` job. The version covers the notes and the `developer_api` switch, so turning the live API on (or off) also rebuilds the page and its "isn't open yet" line comes and goes on its own.
5. **The owner approves each docs deploy** (the production environment), as before. Until then the live page stays as it is. The deploy builds the page from the feed; if the feed can't be read, the build fails and nothing ships.

Withdrawing an entry takes its note off the feed at once; the page drops it at the next approved docs deploy.

**Re-approve any note approved during a deploy.** While production switches releases, the old release may still answer and approve an entry; it doesn't know the For developers note, so the note it approves stays unpublished (or keeps its older published wording) rather than going out unseen and unchecked. After the deploy, open each entry approved in that window (Ops → Changelog → the entry). If its **For developers** note differs from "What developers read now" / "will read" (or that section is missing), make any small edit to the note, save, and approve it again on the new release (a save is what lets it be approved again). An entry the old release records in that window (a PR merged meanwhile) gets its user text but not its `## For developers` section: add the note by hand in Ops if it is missing.

## Approving a docs deploy (owner)

Actions → **Deploy docs** → the waiting run → Review deployments → production → Approve. A scheduled run that found no change ends after the `check` job and asks nothing. While a run waits for approval, the hourly check queues no other (the waiting run builds from the live feed when you approve it, so it ships the newest notes). Rejecting a run lets the next check ask again within the hour while the feed still differs from the live page.

## Before the first feed deploy: move the two 18 Dec notes

The committed page carries the two hand-written 18 December notes (Webhooks `data.object`, Balance `held`). The first deploy that reads the feed replaces the page with the feed, so put them in the changelog first or they disappear:

1. Ops → Changelog → open the entry for the webhook PR (#548) → tick **Show on the developer docs** → paste the Webhooks note from `apps/docs/content/docs/whats-new.mdx` (from `Webhooks:` to the end of that bullet) → Save.
2. Do the same on the balance PR's entry (#546) with the Balance note.
3. Approve both (or Ask for approval and have a publisher approve them). Both PRs are already live in production, so they enter the feed at once.
4. Check the feed lists them: `curl -s https://api.usetipme.xyz/v1/changelog/developers` shows two entries.
5. Approve the next waiting Deploy docs run (or run it by hand from main).

## Retry or deploy by hand

- **The feed was down:** the run failed at "Build and test the docs" (`whats-new: could not read the feed`). Nothing changed on the server. Re-run the workflow once the API answers, or wait for the next hourly check.
- **By hand:** Actions → Deploy docs → Run workflow (from main). It deploys whether or not the feed changed, and still waits for approval.
- **Go back:** as in `docs/runbooks/docs-site.md` ("Go back"). The next hourly check sees the old version file and queues a deploy of the current feed again; reject it if the rollback should stay.
