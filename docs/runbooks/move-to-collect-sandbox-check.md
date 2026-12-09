# Moving a person to You collect: the sandbox check

Staff-only runbook. Spec: `docs/superpowers/specs/2026-12-09-move-to-you-collect-design.md` (§4.3, Appendix A), on
the `docs/move-to-collect` branch until it merges. Script: `scripts/move-to-collect-sandbox.mjs`.

It asks the payment partner's **sandbox** what happens when an account made the way TipMe makes direct ("Account
collects") accounts today is used the You collect way. Test money only. It is run by the owner (or staff with the
sandbox key), never by CI or an agent. It is not the partner's written answer: Appendix A still goes to the partner.

## Before you start

- Use a checkout of the repository whose `.env` has `BACHS_SANDBOX_API_KEY=sk_sandbox_…` (the same variable the app
  uses). The script refuses any other key, and refuses to start if `NODE_ENV=production`, `RELEASE_KIND=live`,
  `PAYMENT_PROVIDER=bachs-live` or `PAYMENTS_LIVE_ENABLED=true`. Never run it on a server.
- Every request goes to `https://sandbox-api.bachs.io` (the repository's sandbox origin) or not at all.
- Have a browser ready: two checkout links must be paid by hand with a sandbox test card.

## Run it

```sh
pnpm sandbox:move-check --dry-run   # optional: prints every request it would send, sends nothing
pnpm sandbox:move-check             # the real run: test money, waits for you to pay two links
```

1. It makes one direct account (tagged `tipme-move-check-<time>`) and adds the partner's sandbox test bank twice.
2. It prints two checkout links (₦1,000 each, TipMe's ₦50 share on each). Open each one and pay with any card number
   except the partner's decline numbers (https://docs.bachs.io/integrate/sandbox.md#test-payment-outcomes). It waits
   up to 20 minutes (`--wait-minutes=N`, at most 60).
3. It reads the account, asks for `transfers` if it is not active, sends ₦50 from TipMe's sandbox balance to the
   account, and reads the balances again.
4. It prints a verdict per question, everything it made, and writes the result to the `tipme-notes` folder beside the
   repository (`--out-dir=<dir>` to change it): `sandbox-move-check-<time>.json`.

## What to send back

- The JSON file it names at the end (it holds ids, statuses, capability names, requirement field names and balance
  amounts in test money; no key, email, name or bank number), and
- the `== Verdicts` block from the terminal.

If Q1 says `INCOMPLETE`, the links were not both paid in time, or TipMe's own sandbox balance could not cover the
₦50: run it again (a new run makes a new account).

## What the sandbox can and cannot answer

| Question                                                                                                                                                                                  | In the sandbox   | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1. A direct account takes card payments; does a platform → account transfer then succeed, with the balances unchanged apart from it? Which capabilities and configurations does it show? | **Answered**     | Sandbox accounts "can take payments and pay out before those fields are given" (https://docs.bachs.io/connect/testing.md).                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Q2. A transfer into an account with a negative balance                                                                                                                                    | **Not testable** | No dispute or chargeback test outcome (https://docs.bachs.io/integrate/sandbox.md lists declined, insufficient funds, expired card and processing error cards, and refund outcomes only); the disputes API has no create (https://docs.bachs.io/connect/disputes.md); "A transfer or withdrawal above `available_balance` is rejected rather than creating a debt", and "A lost dispute is the one exception to the floor" (https://docs.bachs.io/connect/balances.md); "A refund the debited party cannot fund is refused" (https://docs.bachs.io/connect/refunds.md). |
| Q3a. Does adding a destination run the bank-name check?                                                                                                                                   | **Not testable** | "The check does not run in the sandbox." (https://docs.bachs.io/connect/requirements.md); "In sandbox, any name is accepted." (https://docs.bachs.io/connect/testing.md)                                                                                                                                                                                                                                                                                                                                                                                                |
| Q3b. The same bank account added twice: same destination id or a new one?                                                                                                                 | **Answered**     | Uses the documented sandbox test bank (`bank_code` 999, https://docs.bachs.io/connect/testing.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Even a Q1 PASS cannot show live review timing ("Sandbox grants capabilities at once"), the full live requirements
flow, or live settlement: a sandbox charge "reaches `available_balance` straight away", so live pending and reserve
amounts are never exercised. Those stay with the partner's written answers (Appendix A, Q1).

Nothing is deleted afterwards: the sandbox account, checkouts, destinations and transfer stay, tagged with the run.
