# Moving a person to You collect: the sandbox check

Staff-only runbook. Spec: `docs/superpowers/specs/2026-12-09-move-to-you-collect-design.md` (§4.3, Appendix A), on
the `docs/move-to-collect` branch until it merges. Script: `scripts/move-to-collect-sandbox.mjs`.

It asks the payment partner's **sandbox** what happens when direct ("Account collects") accounts are used the You
collect way. It checks two account shapes:

- **Q1-today:** an account made the way TipMe makes one today (card collection and the recipient payouts and
  transfers, asked for at creation).
- **Q1-old:** an account made the way TipMe made one before commit a292901b (1 Nov 2026) started asking for the
  recipient payouts and transfers at creation: card collection only, as in commit ddd3f566. Payouts and transfers
  were asked for later by the payout setup, with `POST /v1/accounts/{id}`.

It also checks the plan for the move itself: TipMe makes a **new** receive-only person account and sweeps the old
account's balance back to TipMe.

- **Q5:** does a receive-only person account, made the way You collect makes one, owe anything beyond the person's
  name and a payout destination?
- **Q6:** can the old (Q1-old) account's available balance, less a ₦100 buffer, be swept back to TipMe (as the account,
  `destination: "self"`)? **Q6b:** the same sweep tried before that account's `transfers` capability was asked for.
- **Q7:** can the same bank account be the person account's payout destination while the Q1-today account already has
  it?
- **Q8:** what the closure check says about the old account after the sweep. It is a read only: nothing is closed or
  deleted.

Test money only. It is run by the owner (or staff with the sandbox key), never by CI or an agent. It is not the
partner's written answer: Appendix A still goes to the partner.

## Before you start

- Use a checkout of the repository whose `.env` has `BACHS_SANDBOX_API_KEY=sk_sandbox_…` (the same variable the app
  uses). The script refuses any other key. It refuses to start if `NODE_ENV=production`, `RELEASE_KIND=live`,
  `PAYMENT_PROVIDER=bachs-live`, `PAYMENTS_LIVE_ENABLED=true` or `NODE_TLS_REJECT_UNAUTHORIZED=0`. Never run it on a
  server.
- Every request goes to `https://sandbox-api.bachs.io` (the repository's sandbox origin) or not at all, never follows
  a redirect, and times out after 15 seconds.
- Have a browser ready: **four** checkout links must be paid by hand with a sandbox test card. That is all you pay:
  Q5, Q7 and Q8 need no payment, and Q6 sweeps back test money the four payments put in.

## Run it

```sh
pnpm sandbox:move-check --dry-run   # optional: builds @tipme/payments, prints every request, sends nothing
pnpm sandbox:move-check             # the real run: test money, waits for you to pay four links
```

Both commands build `@tipme/payments` first. Then the real run:

1. Makes the two accounts (Q1-today and Q1-old) and adds the partner's sandbox test bank twice to Q1-today's. Makes
   the Q5 person account and reads what it owes, then puts the same test bank on it (Q7).
2. Prints **four** checkout links, two for each account (₦1,000 each, TipMe's ₦50 share on each). Open each one and
   pay with any card number except the partner's decline numbers
   (https://docs.bachs.io/integrate/sandbox.md#test-payment-outcomes). It waits up to 20 minutes for all four
   (`--wait-minutes=N`, at most 60).
3. For each account, reads it and its balances, and reports what the two payments added against the ₦1,900 expected.
   Q1-old first tries a ₦50 sweep back to TipMe while its `transfers` is not active (Q6b), then gets payouts and
   transfers asked for if its payout capability reads as missing, as TipMe's payout setup does (it asks only then). Q1-today gets them asked for only if `transfers` is not active.
   Then it sends ₦50 from TipMe's sandbox balance to each account and reads the balances again.
4. Sweeps Q1-old's available balance, less ₦100, back to TipMe (Q6) once its `transfers` is active (after the request,
   or from creation if none was needed), and reads the closure check on it (Q8).
5. Prints a verdict per question and everything it made, and writes the result to the `tipme-notes` folder beside
   the repository (`--out-dir=<dir>` to change it): `sandbox-move-check-<time>.json`.

## What to send back

- The JSON file it names at the end. It holds ids, statuses, capability names, requirement field names and balance
  amounts in test money; no key, email, name or bank number.
- The `== Verdicts` block from the terminal (ten lines: Q1-today, Q1-old, Q2, Q3a, Q3b, Q5, Q6, Q6b, Q7, Q8).
- If a run ends with INCOMPLETE anywhere, send that run too, then run it again.

## Reading the verdicts

- **PASS:** the sandbox answered and the result is what the move needs.
- **FAIL:** a documented refusal (the account's `transfers` capability, a validation error, the partner refusing the
  capability request), or a wrong result: a capability switched off, new due-now fields, anything newly restricting
  `transfers`, or balances moving other than by the ₦50.
- **A new `payout_destination` on Q1-old is expected, not a failure.** Asking for payouts on an account with no bank
  will likely make `payout_destination` (or the person's name) due now and restricting `payouts`. Only those fields,
  restricting only `payouts`, count as expected. The sandbox account
  has no bank; live old accounts already have one. Q1-old's line lists these as "expected for an account with no
  bank". Other new due-now fields, or anything restricting `transfers`, still fail.
- **INCOMPLETE:** the sandbox did not answer. Causes: links not paid in time, no response, a timeout, a key or
  rate-limit refusal, a server error, a transfer still pending, or TipMe's own sandbox balance being too low or
  negative. Run it again; a new run makes new accounts.
- **NOT TESTABLE:** the partner's docs say the sandbox can't show it (below).
- **A refused account create is INCOMPLETE, not an answer.** If the creates are refused with `email_not_persons_own`,
  the partner refused the check's test email, not anything the move depends on. The check uses
  `tipme-move-check-<time>-today@example.com` (and `-old`, `-person`): no `+` alias and no TipMe domain, which the
  partner refuses. Any other create refusal is the check's own setup too; send the result back as it is.
- **Q6b and Q8 are questions, not tests:** PASS means the sandbox answered. Q6b's line says whether the early sweep
  was accepted or refused (and with what code); Q8's says `can_close` and the blockers. Read the line, not just the
  word.
- **Q6's change in TipMe's balance is reported, not checked.** Other sandbox activity can move TipMe's platform balance
  at the same time, so a number that doesn't match the sweep is not a failure. Q6 fails only on the sweep's own
  refusal or on the old account's balances moving wrongly.
- **Q7 fails only when the partner refuses the destination itself** (a field error on `payout_destination`). Any other
  refusal is INCOMPLETE, with its code printed.

## What the sandbox can and cannot answer

| Question                                                                                                                                                                                                                                                               | In the sandbox   | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1-today and Q1-old. The account takes card payments; does a platform → account transfer then succeed, with the balances unchanged apart from it? Which capabilities and configurations does it show? For Q1-old, what does adding payouts and transfers later change? | **Answered**     | Sandbox accounts "can take payments and pay out before those fields are given" (https://docs.bachs.io/connect/testing.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Q2. A transfer into an account with a negative balance                                                                                                                                                                                                                 | **Not testable** | No dispute or chargeback test outcome (https://docs.bachs.io/integrate/sandbox.md lists declined, insufficient funds, expired card and processing error cards, and refund outcomes only). The disputes API has no create endpoint (https://docs.bachs.io/connect/disputes.md). "A transfer or withdrawal above `available_balance` is rejected rather than creating a debt", and "A lost dispute is the one exception to the floor" (https://docs.bachs.io/connect/balances.md). "A refund the debited party cannot fund is refused" (https://docs.bachs.io/connect/refunds.md). |
| Q3a. Does adding a destination run the bank-name check?                                                                                                                                                                                                                | **Not testable** | "The check does not run in the sandbox." (https://docs.bachs.io/connect/requirements.md); "In sandbox, any name is accepted." (https://docs.bachs.io/connect/testing.md)                                                                                                                                                                                                                                                                                                                                                                                                         |
| Q3b. The same bank account added twice: same destination id or a new one?                                                                                                                                                                                              | **Answered**     | Uses the documented sandbox test bank (`bank_code` 999, https://docs.bachs.io/connect/testing.md), added under two different idempotency keys.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Q5. Does a receive-only person account owe only a name and a payout destination?                                                                                                                                                                                       | **Answered**     | Reads the account's requirements after TipMe's own create call. A recipient owes "Their name, and for payouts a payout account in their own name" (https://docs.bachs.io/connect/requirements.md). Live review is not shown (below).                                                                                                                                                                                                                                                                                                                                             |
| Q6 and Q6b. Can the old account's balance be swept back to TipMe, and is it refused while `transfers` is not active?                                                                                                                                                   | **Answered**     | Uses TipMe's own sweep call (`collectToPlatform`, https://docs.bachs.io/connect/transfers.md). Q6b runs only if the merchant-only account shows `transfers` not active; otherwise it is NOT TESTABLE.                                                                                                                                                                                                                                                                                                                                                                            |
| Q7. The same bank as payout destination on two accounts                                                                                                                                                                                                                | **Answered**     | Accepted or refused, with the partner's code. Whether the bank's name matches the person's stays not testable (Q3a).                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Q8. The closure check on the old account                                                                                                                                                                                                                               | **Answered**     | A read of `GET /v1/accounts/{id}/closure-check` (https://docs.bachs.io/connect/guides/remove-an-account.md). The script never closes or deletes anything.                                                                                                                                                                                                                                                                                                                                                                                                                        |

Even a Q1 PASS cannot show these:

- live review timing ("Sandbox grants capabilities at once");
- the full live requirements flow;
- live settlement: a sandbox charge "reaches `available_balance` straight away", so live pending and reserve amounts are
  never exercised.

Those stay with the partner's written answers (Appendix A, Q1).

## What it leaves behind

Nothing is deleted. The run id (`tipme-move-check-<time>`) is on:

- each account's idempotency key, and the two Q1 accounts' display names (the Q5 person account has none);
- each checkout's idempotency key;
- each transfer's and sweep's idempotency key and `transfer_group`.

Checkouts carry no tag in their body, and payout destinations (Q3b's and Q7's) carry no tag at all, because TipMe's adapter sends no
name or metadata for them. The script lists their ids at the end.
