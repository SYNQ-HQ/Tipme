# The 1-minute outside check

A small Cloudflare Worker (`deploy/uptime/`) that looks at TipMe from outside, every minute. It exists because of 21 December 2026: the server was suspended, nothing on it could raise an alarm, and the status page was rechecked hours late because GitHub runs its 5-minute schedule only a few times a day.

## What it does

| Every minute                                                                     | When it speaks in Slack                                                                   | How long that takes              |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------- |
| Asks the website, App API, Developer API and developer docs for an answer        | After 2 failed checks in a row, once. Again when the service is back.                     | 1 to 2 minutes                   |
| Asks the App API whether it reaches its database and queue (`/health/ready`)     | The same                                                                                  | 1 to 2 minutes                   |
| Asks the App API whether the background workers still write (`/health/payments`) | After 2 checks in a row that say they stopped, once. Again when they run.                 | 30 to 47 minutes after they stop |
| The same question, with no usable answer                                         | After 10 checks in a row, once: it can't tell whether the workers run. Again when it can. | 10 minutes                       |
| Reads from the same answer whether the job queue is nearly full                  | After 5 checks in a row at three quarters or more, once. Again when there is room.        | 5 minutes                        |
| Compares the server's clock with Cloudflare's                                    | After 2 checks more than 45 seconds off, once. Again when it is right.                    | 1 to 2 minutes                   |

A failed question is asked again 5 seconds later, and only then does the minute count as failed. So one slow answer, or a deploy, raises no alarm: a copy that is stopping answers "not ready" for a few seconds, and the workers are paused for far less than 45 minutes.

- **The workers' alarm is slow on purpose.** The workers write a reading every 15 minutes, and the App API calls them stopped after 45 minutes without one. It works only while live payments are on: with payments off there is nothing to be late.
- **"App API is down" can mean the database.** The edge sends requests only to copies that reach the database and queue. When none does, every question to the App API fails, and that is the alert you get. If the website is still up, check the database (Aiven) and Redis first.
- **While the App API is down,** nothing is said about its database, queue or workers: they can't be asked.

It also starts the status page's own check every 5 minutes, and at once when something goes down or comes back.

Slack messages wait and are sent again if Slack refuses them. Services that go down together share one message.

## Set it up (owner, once)

You need a Cloudflare login. The Workers free plan is enough: this uses about 1,440 runs a day.

1. Sign in to Cloudflare. A browser window opens.

   ```bash
   cd /Users/dev/Workspace/SynqHQ/Tipme/deploy/uptime && npx wrangler@4 login
   ```

2. Put it online.

   ```bash
   cd /Users/dev/Workspace/SynqHQ/Tipme/deploy/uptime && npx wrangler@4 deploy
   ```

3. Add the Slack link. Paste it when asked; it is not shown. Use the same link as `ALERT_WEBHOOK_URL` in production.

   ```bash
   cd /Users/dev/Workspace/SynqHQ/Tipme/deploy/uptime && npx wrangler@4 secret put SLACK_WEBHOOK_URL
   ```

   Within about 2 minutes Slack shows "The outside check is on" and what it looks at. If it does not, the link is wrong.

4. Add the status page token. On GitHub: Settings → Developer settings → Fine-grained tokens → Generate. Resource owner **SYNQ-HQ**, only the repository **status**, permission **Actions: Read and write**, nothing else. Then paste it here:

   ```bash
   cd /Users/dev/Workspace/SynqHQ/Tipme/deploy/uptime && npx wrangler@4 secret put STATUS_DISPATCH_TOKEN
   ```

   Within about 5 minutes a new "Uptime CI" run appears at https://github.com/SYNQ-HQ/status/actions. Without this token the Slack alerts still work. Note the token's expiry date: when it expires, the status page goes back to GitHub's slow schedule.

## See what it is doing

```bash
cd /Users/dev/Workspace/SynqHQ/Tipme/deploy/uptime && npx wrangler@4 tail
```

A line such as `api.github.com answered 401` means the status token has expired or is wrong.

## Change or stop it

- What it checks and how fast it speaks: the constants at the top of `deploy/uptime/check.mjs`. Test with `node --test scripts/uptime-worker.test.mjs` and merge. **A merge alone does not update it.** Put the version that is in `dev` online with this, whatever branch your folder is on (it copies the files to a temporary folder, and the secrets stay as they are):

  ```bash
  cd /Users/dev/Workspace/SynqHQ/Tipme && git fetch origin dev && UPTIME_COPY="$(mktemp -d)" && git archive origin/dev deploy/uptime | tar -x -C "$UPTIME_COPY" && cd "$UPTIME_COPY/deploy/uptime" && npx wrangler@4 deploy
  ```

  If it says you are not signed in, run step 1, then this again. When what it looks at has changed, Slack shows "The outside check is on" again within about 2 minutes: that is the proof the new version runs.

- Turn it off: `cd /Users/dev/Workspace/SynqHQ/Tipme/deploy/uptime && npx wrangler@4 delete`.

## What it cannot tell you

- That tips work. It only knows that each service answers, that the App API reaches its database and queue, and that the workers still write.
- That it has stopped itself. If Cloudflare has an outage, or the Worker is deleted, Slack is simply quiet.
