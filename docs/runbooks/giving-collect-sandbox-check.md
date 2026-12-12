# You collect gifts: the staging check

Staff-only runbook for the owner. TipMe Giving phase 2, slice 1. Script: `scripts/giving-collect-sandbox.mjs`.

It checks, against the payment partner's **sandbox**, that an organisation on **You collect** can take a gift through
TipMe's own account, and that the gift is read back and booked the way TipMe expects. Then it walks the same gift
through staging.

## What this is, and is not

- **Staging only.** The owner's answer to Q1 is yes: slice 1 is checked on staging, wired to the partner's sandbox.
  Nothing here runs in production.
- **Nothing here is a regulatory approval.** It is a technical check with test money. It says nothing about licences,
  the partner's written agreement, or what the regulator allows. Those stay in `docs/00-DECISIONS.md`.
- **Production stays off.** `giving_collect` stays off in production. The script refuses to start there.
- **Money stays held by TipMe.** A You collect gift is held by TipMe for the organisation until slice 3 adds
  transfers. Nothing in this check pays an organisation out.

## Part A: the script

Use a checkout of the repository whose `.env` has `BACHS_SANDBOX_API_KEY=sk_sandbox_…` (the same variable the app
uses). The script refuses any other key. It refuses to start if `NODE_ENV=production`, `RELEASE_KIND=live`,
`PAYMENT_PROVIDER=bachs-live`, `PAYMENTS_LIVE_ENABLED=true` or `NODE_TLS_REJECT_UNAUTHORIZED=0`. Never run it on a
server. Every request goes to `https://sandbox-api.bachs.io` or not at all, never follows a redirect, and times out
after 15 seconds. It never prints the key, a name, an email or a bank number.

```sh
pnpm sandbox:giving-check --dry-run   # first: builds @tipme/payments, prints every request, sends nothing
pnpm sandbox:giving-check             # the real run: test money, waits for you to pay
```

Both build `@tipme/payments` first. The dry run ends with "sent nothing" and writes no file. Options:
`--wait-minutes=N` (default 15, at most 60) and `--out-dir=<dir>` (default: the `tipme-notes` folder beside the
repository).

The real run uses TipMe's own adapter with made-up gift ids (`giftcheck-<time>-1`, `-2`):

| Check  | What it does                                                                                                                                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **G1** | A ₦6,000 gift checkout on TipMe's own account. Reference is the gift id, idempotency key `tipme-gift-<id>`, methods bank transfer and card. It is created.                                                                                  |
| **G2** | The same key again gives the same checkout.                                                                                                                                                                                                 |
| **G3** | A ₦2,000 checkout with bank transfer only. The partner's read of the session lists bank transfer only. If the partner does not echo methods, NOT TESTABLE.                                                                                  |
| **G4** | You pay G1 by test card. The read-back is `succeeded`, amount `600000`, currency `NGN`, a fee present and a charge reference: what the gift confirmation and booking need. Method `NGN_CARD`, or none with a warning; another method fails. |
| **G5** | If the sandbox offers a test bank transfer, you pay G3 and the read-back gives `NGN_BANK_TRANSFER`. Otherwise, or if the partner gives no method, NOT TESTABLE. Paying G3 is optional.                                                      |
| **G6** | TipMe's sandbox platform balance before and after. Reported, not checked: other sandbox activity moves it.                                                                                                                                  |

It prints two checkout links. Pay G1 in a browser with any sandbox test card except the partner's decline numbers
(https://docs.bachs.io/integrate/sandbox.md#test-payment-outcomes). It waits up to the wait time, and a short while
longer for G3 after G1 is paid. Then it prints the verdicts and writes `sandbox-giving-check-<time>.json`. The
JSON holds ids, statuses and amounts only.

If a paid gift reads back with no method, the script also reads that payment's record and lists its field names,
never their values, under `paymentFields` in the JSON (and on screen). That shows where the partner keeps the
method, if anywhere (`null` means the record could not be read). If the record does name a method TipMe does not
recognise, G4 or G5 fails. A gift with no method still confirms and books; only its method line and the by-method totals
stay blank.

### Reading the verdicts

- **PASS:** the sandbox answered and the result is what slice 1 needs.
- **FAIL:** a documented refusal (the partner answering 400 or 422 about the request itself), or a wrong result: a
  paid read-back with the wrong amount or currency, no fee, a method other than the one paid, or no charge reference. A different
  checkout for the same key (G2) also fails.
- **INCOMPLETE:** the sandbox did not answer: not paid in time, no response, a timeout, a key or rate-limit refusal or
  a server error. Run it again; a new run makes new gift ids.
- **NOT TESTABLE:** the sandbox cannot show it (the partner does not echo methods, gives no method on a paid transfer, or has no test bank transfer).

A PASS cannot show live settlement timing: a sandbox charge reaches the balance straight away.

## Part B: the staging click-through

On staging, with the sandbox key:

1. Confirm `giving` is on, then turn `giving_collect` ("You collect for Giving") on in **Ops → Switches**. It is a
   money switch: a second person approves, or a lone admin saves it alone with the alert.
2. With the switch on, register an organisation through the UI (it takes the You collect route only if the switch is on
   when it is registered), then verify it in **Ops → Giving**. Open it there. The details show **Gift route: `You collect`** and
   **`Taking gifts`: Yes**. If it says No, read the reason.
3. Wait up to 5 minutes. Giving pages are cached, so after `giving_collect` is turned on or off they can take up to
   5 minutes to follow: until then a page may not offer Give yet, or (after turning it off) offer it and a gift
   started is refused at Give.
4. Give ₦6,000 by test card from `/give/<slug>`.
5. Note the gift reference. It looks like `TMG-7K2Q-9XJD` and is shown on the giver's receipt (the `/gift/<id>` page
   after paying) and on the gift in the organisation's Giving dashboard.
6. Check:
   - the receipt turns successful, and the receipt email arrives;
   - the gift shows on the organisation's Giving dashboard;
   - **Ops → Giving → Gift lookup**: type the reference and press Find gift. It shows route `You collect`,
     `Fee ₦180`, `To the organisation ₦5,820` and `Booked`;
   - **Ops → You collect → Held money** lists the organisation, with the ₦5,820 held for it.

## Part C: turning it off, and what to send back

- Turn `giving_collect` off in **Ops → Switches**. That stops new gifts. Gifts already paid are still recorded and
  still show in Ops, and the money stays held. Giving pages can take up to 5 minutes to follow the switch, and a gift
  started in that time is refused at Give.
- Send back: the JSON file from Part A, the `== Verdicts` block from the terminal (six lines: G1 to G6), and the gift
  reference from Part B.
- If any line is INCOMPLETE, send that run too, then run it again.

## What it leaves behind

Nothing is deleted. The run id (`giftcheck-<time>`) is on each gift id, so on each checkout's reference and
idempotency key. The script lists the checkout references it made.
