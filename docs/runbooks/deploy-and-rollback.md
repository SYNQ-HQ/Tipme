# Runbook: deploying and rolling back staging

## Deploy a commit

**Normally: GitHub Actions → Deploy staging → Run workflow** (or automatically after the checks pass on a push to `dev`, when `STAGING_AUTO_DEPLOY` is `true` on the `staging` environment; staging follows `dev`). The workflow:

1. runs every check on the commit;
2. builds `tipme-app:<version>` once (version = the 12-character commit id);
3. **ships it**: the image streams to the server over SSH (`docker save | gzip | ssh … docker load`), and that version's deploy files go to `/srv/tipme/releases/<version>/`;
4. runs `deploy.sh` on the server:
   1. back up the database;
   2. run migrations (guarded);
   3. switch the API and worker;
   4. wait until `/health/release` reports the new version;
   5. record it (`/srv/tipme/releases/current`, and `/srv/tipme/live` points at its files);
   6. keep only the last 5 versions;
5. runs the release check against staging (full once the release-check staff exists). Since 10 Dec 2026 (owner, UI revamp) the speed budget and accessibility only report (`--speed report --a11y report`); every functional check still fails the deploy. See [production.md §7](production.md#7-deploy-roll-back-override) for how to switch back.

**If the new version never becomes healthy, it puts the previous one back automatically and the workflow fails.**

**By hand** (the same steps from your machine):

```sh
docker build -f deploy/Dockerfile -t tipme-app:$(git rev-parse --short=12 HEAD) .
# The website, with staging's build args (the workflow's "Build the web image (staging)" step lists them):
docker build -f deploy/web.Dockerfile --build-arg TIPME_BUILD_VERSION=$(git rev-parse --short=12 HEAD) \
  --build-arg SITE_URL=https://staging.<domain> --build-arg NEXT_PUBLIC_API_ORIGIN=https://api.staging.<domain> \
  --build-arg NEXT_PUBLIC_PREVIEW_GATE=on --build-arg NEXT_PUBLIC_PRETEND_DELIVERY=on \
  --build-arg NEXT_PUBLIC_SENTRY_ENVIRONMENT=staging -t tipme-web-staging:$(git rev-parse --short=12 HEAD) .
STAGING_SSH=deploy@<server> scripts/ship-staging.sh $(git rev-parse --short=12 HEAD)
```

The website ships and deploys with the API, on the same version (since 26 Nov 2026; it was on Vercel before).

## Roll back

1. **API, worker and website:** on the server, `/srv/tipme/live/scripts/rollback.sh` returns to the version deployed before the current one, or `rollback.sh <version>` to an earlier one still on the server (the last 5 are kept). No migration runs, nothing is built or downloaded: the image is already there.
2. **Website:** it rolls back with them (that version's `tipme-web-staging` image). A version from before the website ran on the server is refused, since going back to it would stop the site.
3. **Prove it:** run the release check (`--expect-version <old sha>`, then `--full`).
4. **Rolling back past PR-011** (to a version without point-in-time recovery) restarts Postgres with WAL archiving off; `rollback.sh` warns, and the staging watcher reports it within 15 minutes. Daily logical backups continue. Deploy a newer version again to turn it back on.
5. **Rolling back past the Pro old price** (migration 0159): first cancel any waiting `pro_price.change` and `business_pro_price.change` requests in Approvals. Older code ignores the old price, so an approved request would set the price without the struck price its summary promised, and a request for the old price alone would fail. The column stays; older code writes it as empty.
6. **Rolling back past the owner's invite code** (migration 0188): the older version can't invite an owner (the page says it couldn't send; the database refuses an owner invitation with no code), and its worker drops any `business_owner_invite_code` email still waiting. Everything else about a business works, and owner invitations already made with a code can still be accepted.

## Releasing the owner's invite code (migration 0188)

- **The new worker before the new API.** An older worker can't write the code's email and drops it for good. `deploy.sh` and `deploy-production.sh` already see to it: the old workers are stopped before the migration and only new ones start after it, so an email asked for in between waits for them. If you ever switch by hand, do the worker first.
- **If the first new worker doesn't start, act at once.** In production the new API is already serving by then, and as the deploy stops it starts the paused old worker (`worker-b`) again: the log says `Workers resumed (the deploy stopped after migrating, before the new workers started)`. That worker can't write the owner's code email, or the notice that an owner was invited or joined, so any it picks up fails for good (`render_failed`) and is never sent again. Until every worker is new, an owner who asks for a code gets none. Fix the worker and release again, or [roll back](#roll-back). Afterwards the owner asks for a new code (three an hour); a lost notice isn't sent again, but Business shows who was invited and who joined. On staging the deploy puts the whole previous version back instead, so only emails queued in those minutes are lost.
- **Owner invitations still open are cancelled** by one marked statement in the migration, because nobody confirmed them with a code. Whoever runs the business sees them under "Owners to invite again" (Business, then Team or People) and sends each again with a code. Someone who opens the old one reads "That invitation isn't valid any more. Ask whoever invited you for a new one." Staff and location managers' invitations stay open. To see how many before the release:

  ```sql
  SELECT count(*) FROM business_invitations
   WHERE manager_role = 'owner' AND accepted_at IS NULL AND declined_at IS NULL
     AND revoked_at IS NULL AND expires_at > now();
  ```

- **Until the switch**, the older version can't invite an owner; staff and location managers are invited as usual. A page left open from before gets `409 OWNER_INVITE_CODE_NEEDED` and says it couldn't send; refreshing it brings the code step.

## The rule that makes rollback safe

Migrations only ever go forward and must work with the **previous** release's code:

- **Adding** a column, table or index is fine, as long as old code doesn't need to know about it.
- **Renaming, removing, or making a column required** happens in two releases. First add the new shape and write to both; later, once no deployed version reads the old shape, remove it.
- Never edit a migration that has run anywhere.

The rollback drill proves this rule on a real stack: A → B (with a migration) → back to A → full check green. Run it locally before any release that adds a migration:

```sh
pnpm staging:local:up <A tag>
node scripts/staging-local.mjs release-staff <A tag>
node scripts/rollback-drill.mjs <A tag>
```

## If a migration itself fails

The deploy stops before switching, so the old version keeps running. Read the error, fix forward in a new commit, and deploy again. If data was changed wrongly, restore from the backup taken just before ([backup-and-restore](backup-and-restore.md)); it is the newest file in `/srv/tipme/backups`.
