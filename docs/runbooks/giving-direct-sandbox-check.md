# The direct route: the staging check

Staff-only runbook for the owner. TipMe Giving phase 2, slice 2. Script: `scripts/giving-direct-sandbox.mjs`.

It checks, against the payment partner's **sandbox**, that an organisation's **own account** can be created and
set up, and that a gift on it carries TipMe's share and reads back the way TipMe expects. Then it walks the same
route through staging.

## What this is, and is not

- **Staging only.** Nothing here runs in production.
- **Nothing here is a regulatory approval.** It is a technical check with test money. It says nothing about licences,
  the partner's written agreement, or what the regulator allows. Those stay in `docs/00-DECISIONS.md`.
- **Production stays off.** `giving` and `giving_collect` stay off in production. The script refuses to start there.
  Before either goes on in production, a second staff member must hold `giving.route` (owner, 11 Dec 2026).
- **Agents never run the real script.** Only its tests (against a fake partner) and `--dry-run` are run by agents. You run
  the real check.

## Part A: the script

Use a checkout of the repository whose `.env` has `BACHS_SANDBOX_API_KEY=sk_sandbox_…` (the same variable the app
uses) and `GIVING_CHECK_CONTACT_EMAIL=<your own address>` (the partner mails it; the script never prints or saves it).
The script refuses any other key. It refuses to start if `NODE_ENV=production`, `RELEASE_KIND=live`,
`PAYMENT_PROVIDER=bachs-live`, `PAYMENTS_LIVE_ENABLED=true` or `NODE_TLS_REJECT_UNAUTHORIZED=0`. Never run it on a
server. Every request goes to `https://sandbox-api.bachs.io` or not at all, never follows a redirect, and times out
after 15 seconds. It never prints the key, a name, an email or a bank number.

```sh
cd /Users/dev/Workspace/SynqHQ/Tipme && pnpm sandbox:giving-direct-check --dry-run   # first: builds @tipme/payments, prints every request, sends nothing
cd /Users/dev/Workspace/SynqHQ/Tipme && pnpm sandbox:giving-direct-check --out-dir=/Users/dev/Workspace/SynqHQ/tipme-notes   # the real run: test money, waits for you twice
```

Both build `@tipme/payments` first. The dry run ends with "sent nothing" and writes no file. Options:
`--wait-minutes=N` (how long it waits for each step you do by hand; default 15, at most 60) and `--out-dir=<dir>`
(default: the `tipme-notes` folder beside the repository).

The real run uses TipMe's own adapter with a made-up organisation (run id `directcheck-<time>`):

| Check  | What it does                                                                                                                                                                                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **D1** | Creates a `company` account with a made-up name, key `tipme-org-acct-check-<runId>`. The same key again gives the same account.                                                                             |
| **D2** | Asks for the hosted set-up link. It is a partner-hosted URL, requested as an `onboarding` link and not `payout_destination`.                                                                                |
| **D3** | You finish the hosted set-up by hand (the script prints the link). Then the account reads as `ACTIVE`: card and bank transfer both `active`, fees collected by the platform.                                |
| **D4** | Does what the app does before a gift: holds naira when the new account holds only USD, asks for the payout capabilities when they are missing, then sets payouts to manual (TipMe-controlled). It succeeds. |
| **D5** | A ₦10,000 checkout on that account with TipMe's share ₦300 (`platform_fee "300.00"`). The same key gives the same checkout. Skipped (INCOMPLETE) if D3 did not reach ACTIVE.                                |
| **D6** | You pay D5 by sandbox test card (the script prints the link). The read-back, asked for a platform fee of ₦300, is `succeeded` with amount `1000000`, platform fee `30000` and the fee paid by the platform. |

It waits up to the wait time at D3 and again at D6. Then it prints the verdicts and writes
`sandbox-giving-direct-check-<time>.json`. The JSON holds ids, statuses and amounts only (the links are on screen, not in
the file).

### Reading the verdicts

- **PASS:** the sandbox answered and the result is what slice 2 needs.
- **FAIL:** a documented refusal (the partner answering 400 or 422 about the request itself) or a wrong result: a
  different account or checkout for the same key, a link that had to be asked for as a payout destination, a restricted
  account, or a paid read-back whose amount, platform fee or fee bearer is not as above.
- **INCOMPLETE:** the sandbox did not answer, or a step you do by hand was not done in time (set-up not finished, gift not
  paid). Run it again; a new run makes a new organisation account.
- **NOT TESTABLE:** the sandbox cannot show it.

## Part B: the staging click-through

On staging, with the sandbox key. Use a made-up organisation (for example Grace Assembly) and test cards only.

1. In **Ops → Giving**, open the organisation (verified, on You collect or direct) and, on its route panel, press
   **Open its own account…**, give a reason ("Why open it?"), press **Open its own account** and enter a fresh code.
2. As the organisation's owner, open **Dashboard → Giving → How gifts reach you** and press **Set up account** and finish the partner's hosted
   set-up (**Continue setting up** if you stopped part way).
3. Wait for the line to say the direct route is **ready** (press **Check again**, on the owner's page or on the Ops route panel, if it does not).
4. In Ops, press **Switch to Direct…** on the route panel, give a reason and enter a fresh code. A second person approves it (a lone owner switches
   alone and the alert goes out, which is accepted on staging).
5. From `/give/<slug>`, give ₦10,000 by sandbox test card.
6. Check:
   - the receipt turns successful, and the receipt email arrives;
   - the gift shows on the organisation's Giving dashboard;
   - **Ops → Giving → Gift lookup** shows the route `Account collects`, and the organisation's panel shows `Direct` with the
     switch in its history.

## Part C: switching back to You collect

1. Make sure `giving_collect` is on in **Ops → Switches**, and that the organisation is ready for You collect (the
   panel says so). If the panel says it is not ready, the switch is refused (`GIVING_ROUTE_NOT_READY`).
2. On the route panel press **Switch to You collect…**, give a reason, and have a second person approve it.
3. The history row shows both switches. Gifts already paid on the direct route stay as they were. New gifts take You
   collect. Money held for the organisation is released by slice 3's rule, not by the switch.

Send back: the JSON file from Part A, the verdict block from the terminal (six lines, D1 to D6), and the gift
reference from Part B. If any line is INCOMPLETE, send that run too, then run it again.

## What it leaves behind

Nothing is deleted. The sandbox keeps the made-up account (named with the run id) and its checkout. The script lists
their references on screen and in the JSON.
