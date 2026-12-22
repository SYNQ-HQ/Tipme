# The 1-minute outside check

A small Cloudflare Worker (`deploy/uptime/`) that looks at TipMe from outside, every minute. It exists because of 21 December 2026: the server was suspended, nothing on it could raise an alarm, and the status page was rechecked hours late because GitHub runs its 5-minute schedule only a few times a day.

## What it does

| Every minute                                                              | When it speaks in Slack                                                |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Asks the website, App API, Developer API and developer docs for an answer | After 2 failed checks in a row, once. Again when the service is back.  |
| Compares the server's clock with Cloudflare's                             | After 2 checks more than 45 seconds off, once. Again when it is right. |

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

   Within about 2 minutes Slack shows "The outside check is on." If it does not, the link is wrong.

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

- What it checks and how fast it speaks: the constants at the top of `deploy/uptime/check.mjs`. Test with `node --test scripts/uptime-worker.test.mjs`, merge, then run step 2 again. A merge alone does not update it.
- Turn it off: `cd /Users/dev/Workspace/SynqHQ/Tipme/deploy/uptime && npx wrangler@4 delete`.

## What it cannot tell you

- That tips work. It only knows that each service answers.
- That it has stopped itself. If Cloudflare has an outage, or the Worker is deleted, Slack is simply quiet.
