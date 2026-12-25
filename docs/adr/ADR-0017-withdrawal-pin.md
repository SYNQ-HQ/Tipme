# ADR-0017 — A PIN on a person's withdrawals

Date: 2026-12-24
Status: ACCEPTED. The owner agreed the rules and approved the build on 24 December 2026. The switch `withdrawal_pin` is off everywhere.
Owners: Product (owner), Engineering

This is a product and security decision. It is not a legal, regulatory or payment-partner approval, and no D-item changes: D-04 and D-06 stay OPEN.

## Context

Anyone holding a signed-in session can withdraw the balance. The money goes only to the saved bank, and changing that bank needs an emailed code, but nothing asks "is this you?" at the moment money leaves.

## Decision

The owner's rules:

- 4 digits, entered on every withdrawal of a person's own balance (`POST /v1/me/withdrawals`). Giving withdrawals are unchanged.
- Also entered when a person pays for Pro from their TipMe balance (`POST /v1/me/pro/purchases`, `method: balance`; owner, 24 December 2026, batch 3). The same PIN, tries, lock and 24-hour wait. Paying by card or bank transfer asks for none.
- Also entered on a business's withdrawals (`POST /v1/me/businesses/{businessId}/withdrawals`) and an app's earnings (`POST /v1/me/developer/apps/{clientId}/earnings/withdrawals`; owner, 24 December 2026, batch 4). It is the signed-in person's own PIN, with the same tries, lock and wait; they must still be an owner of the business, or the app's owner. A business has no PIN of its own.
- An emailed code comes before setting one. One digit four times, and runs up or down, are refused.
- Five wrong tries lock withdrawals until a new PIN is set with an emailed code. The lock does not wear off.
- Replacing a PIN, locked or not, makes withdrawals wait 24 hours. The first PIN works at once.
- The person is emailed when a PIN is set, replaced or locked.

Engineering choices under them:

1. **What is stored.** `withdrawal_pins`, one row per person: `scrypt` (N 2^15, r 8, p 1, 16-byte salt) over an HMAC of the person's id and PIN. The HMAC key is derived from `AUTH_CODE_SECRET` with HKDF, so there is no new variable. A 4-digit PIN has 10,000 values, so the server's key, not the hash's cost, protects a leaked table. The PIN is never stored, returned or logged.
2. **The switch fails closed.** The usual reader (`featureOn`) keeps a value for 15 seconds and falls back to off when it can't read, which would let a withdrawal through without the PIN. So the withdrawal reads `withdrawal_pin` from the database each time, once before the PIN is checked and again in the transaction that writes the payout. A read that fails refuses the withdrawal with 503, for everyone: that blocks people without a PIN too, but only while the database is failing, when nothing can be paid anyway. If the switch's row is missing, a person with a PIN is still asked for it.
3. **Counting tries.** A try is judged and counted under the PIN's row lock, in its own transaction, committed before the refusal is thrown. The refused withdrawal can't undo the count, and guesses sent together are judged one by one: after the fifth, even the right PIN is answered "locked". The slow hash runs outside the transaction so it holds no connection. A right PIN clears the count.
4. **Still true at the end.** The PIN has a `version`, new with each PIN. The payout's transaction checks the version that was right is still the one set, not locked and not waiting. A PIN replaced, locked, or a switch turned on in between stops the payout.
5. **Retries.** A request already accepted is found by its idempotency key before the PIN is looked at. Its retry gets the same answer whatever PIN it carries, and is never a wrong try.
6. **After a sign-in email change**, a set PIN can't be replaced for 72 hours, as for bank changes: a stolen session could otherwise move the email and receive the code. A first PIN is allowed. It gives a thief nothing new, because withdrawals still go only to the bank already saved, which the same 72 hours protect.
7. **Account reset keeps the PIN**, its lock and its wait, so a reset is no way round them. **Closing the account deletes it.**

8. **Paying for Pro from the balance** uses the same two checks as a withdrawal: before the payment partner is asked about the balance, and again in the transaction that opens the purchase and reserves the money. A retry by its key is found first and never judged. Wrong tries on either count together.
9. **A business's owner may have no page.** The PIN belongs to the user, so it is found by the signed-in user there, not through a page, and `GET`, `PUT` and `POST …/code` under `/v1/me/withdrawal-pin` need none. Who may withdraw is asked first: someone who isn't an owner is refused before their PIN is looked at. Both withdrawals keep the order above: a retry by its key first, then the PIN before anything is written, then again under the business's or the app's lock.

## Options considered

- **Lock for some minutes, then allow more tries.** Rejected by the owner's rule. It would also let a patient thief go through all 10,000.
- **Read the switch through the usual cache.** Rejected: it falls back to off.
- **Count the try in the withdrawal's own transaction.** Rejected: the refusal rolls the count back.
- **Ask again for the emailed code on each withdrawal.** Slower, and no help once the inbox is taken.

## Financial, security, privacy and accessibility impacts

No fee, ledger posting or payout amount changes. Someone with a stolen session can lock withdrawals with five wrong tries; the owner is emailed and opens them with their inbox. Someone with both the session and the inbox can replace the PIN, and the owner then has 24 hours and an email to act on. Staff can't see, set or clear a PIN.

## Rollout and rollback

- Migration `0181_withdrawal_pin` only adds: a table and one allowed code purpose. The previous release runs on it unchanged.
- Only the redesigned Withdraw asks for the PIN, so the switch goes on only while `dashboard_redesign` is on, and that one can't go off while this one is on (`needs` in the catalogue, checked under a lock). Today's Business and App earnings screens don't ask for it: with the switch on they say the PIN is needed and nothing was sent. An owner with no page also needs a screen to set one. Turn it on after those screens ship. Turn it on only when every API copy runs a release that checks the PIN: an older copy would not ask.
- Turning it off is the rollback: withdrawals ask for nothing, and PINs, locks and waits are kept for when it is on again.
- Changing `AUTH_CODE_SECRET` makes every PIN wrong. Turn the switch off first and clear the table as part of that change, or people will be locked out one by one.

## Consequences

Support needs an answer for "I'm locked out and my email just changed": they wait out the 72 hours, then set a PIN, then wait 24 hours.

## Validation evidence

`packages/database/test/integration/withdrawal-pin.test.mjs`, `packages/database/test/integration/pro-balance.test.mjs`, `packages/database/test/integration/business-payouts.test.mjs`, `tests/integration/withdrawal-pin-api.test.mjs`, `tests/integration/pro-money-api.test.mjs`, `tests/integration/business-payouts-api.test.mjs`, `tests/integration/app-fee-transfers.test.mjs`, `tests/integration/oauth-app-api.test.mjs`, `packages/contracts/test/withdrawal-pin.test.mjs`. Results are in the pull request.

## Linked PRD requirements

PR-008 (withdrawals), D-06 (stays OPEN).
