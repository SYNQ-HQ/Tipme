# Settlement: the sandbox check

Staff-only runbook for the owner. TipMe Giving phase 2, slice 3. Script: `scripts/giving-settlement-sandbox.mjs`.

It checks, against the payment partner's **sandbox**, the four calls an organisation's settlement makes: the receive-only
account, the bank, one gift transfer and one withdrawal. Test money only.

## What this is, and is not

- **Nothing here is a regulatory approval.** It is a technical check with test money. It says nothing about licences, the
  partner's written agreement, or what the regulator allows.
- **Production stays off.** The script refuses to start if `NODE_ENV=production`, `RELEASE_KIND=live`,
  `PAYMENT_PROVIDER=bachs-live`, `PAYMENTS_LIVE_ENABLED=true` or `NODE_TLS_REJECT_UNAUTHORIZED=0`, and refuses any key that
  does not start `sk_sandbox_`. Never run it on a server.
- **Agents never run the real script.** Only its test and `--dry-run` are run by agents, with `fetch` stubbed to throw. You
  run the real check.

## Before you start

Use a checkout whose `.env` has `BACHS_SANDBOX_API_KEY=sk_sandbox_…` (the variable the app uses). Add:

- `GIVING_CHECK_CONTACT_EMAIL`: your own address (the partner mails it; the script never prints or saves it);
- `GIVING_CHECK_BANK_CODE` and `GIVING_CHECK_ACCOUNT_NUMBER`: a sandbox test bank account (a bank code and ten digits).
  Never a real account. The script never prints the number.

## Run it

```sh
cd /Users/dev/Workspace/SynqHQ/Tipme && pnpm sandbox:giving-settlement-check --dry-run   # first: prints each call with its idempotency key, sends nothing
cd /Users/dev/Workspace/SynqHQ/Tipme && pnpm sandbox:giving-settlement-check             # the real run: test money
```

The dry run ends with "sent nothing". Every real request goes to `https://sandbox-api.bachs.io` or not at all, never
follows a redirect, and times out after 15 seconds.

## What it checks

| Step   | Call                            | Key                              | PASS when                                                                                             |
| ------ | ------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **S1** | `POST /v1/accounts`             | `tipme-org-acct-check-<runId>`   | A receive-only account is made, holds naira, is set to manual payouts and its payouts read as active. |
| **S2** | `POST /v1/payouts/destinations` | none; the adapter makes its own  | The bank is added on that account and reads as usable.                                                |
| **S3** | `POST /v1/transfers`            | `tipme-gift-transfer-<giftId>`   | A ₦10,000 transfer to the account goes through, and the same key again gives the same transfer.       |
| **S4** | `POST /v1/payouts`              | `tipme-withdrawal-check-<runId>` | A ₦5,000 withdrawal from the account to the bank is accepted (status `pending` or `processing`).      |

S4 is skipped (INCOMPLETE) if S2 did not add a bank.

## Reading the verdicts

- **PASS:** the sandbox answered as TipMe expects.
- **FAIL:** the partner refused, or answered with something different (for example a second transfer for the same key).
  The line shows the error name, code and status only.
- **INCOMPLETE:** the step could not be shown (no bank, or the account's payouts were not active yet). Run it again; a new
  run makes a new account.

Send the verdict lines (no key, no account number) back with the run id. What the sandbox cannot show, such as settlement
timing in live, stays open and is not something this check claims.

Partner docs: https://docs.bachs.io/connect/payouts.md and https://docs.bachs.io/connect/transfers.md.
