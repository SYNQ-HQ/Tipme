# Partner event gaps: payout destination review and app disconnect (design)

Date: 11 Dec 2026. The owner approved the approach in chat on 11 Dec ("build the two gaps").

## Why

The partner sends two events that TipMe ignores today (see `docs/runbooks/partner-webhook-events.md`, #440).

- **`payout_destination.approved` / `.rejected`.** The partner has reviewed a person's bank account. TipMe only learns the result from a sweep that runs every 15 minutes, or when the person opens Settings. A rejection is never told to anyone: the account just shows "Rejected" in Settings, and a You collect person is treated as having no bank.
- **`app.deauthorized`.** The partner documents it for OAuth app connections, which TipMe doesn't use, so it will most likely never arrive. If it does, staff should know.

## Goals

- A destination review settles on TipMe as soon as the event arrives. The partner's own read-back decides the result, and the event is only the trigger, as with every other event.
- When a person's bank account becomes rejected, by any path (event, sweep, Settings read, account event), they get one in-app notice and one email. Both link to Settings → Get paid.
- `app.deauthorized` opens one staff issue in Ops and writes a log line. Nothing is visible to users.

## Non-goals and anti-goals

- No partner `status_reason` text reaches users, logs or issues. It is free text written by their reviewer (https://docs.bachs.io/api-reference/payouts/get-payout-destination.md) and could name the partner. The person sees TipMe's fixed wording.
- Business payout destinations are not covered. `refreshPendingDestination` and the sweep handle profiles only today, and business destinations stay as they are.
- Staff get no notice for a rejection (owner design).
- No new table. The issue and the log line are the record.

## Approaches

1. **Notify at the status transition (chosen).** The notice and email are written in the same transaction as the move from `pending_review` to `rejected`, inside the shared settle path. Every path that settles a destination tells the person exactly once.
2. Notify only from the webhook handler. This misses rejections found by the sweep or a Settings read, which are the fallback when an event is lost.
3. Store the event and process it in the worker. That adds a queue and a table for something the read-back already covers.

## Design

### Parsing (`packages/payments`)

- **`payout_destination.approved|rejected`** becomes a new kind, `payout_destination`, with fields `{ eventId, eventType, accountReference, destinationReference }`.
  - `destinationReference` comes from `data.destination_id` and must pass `partnerId()`.
  - The account comes from the usual scope rule. An event without a usable account reference or `destination_id` is malformed: it is answered 400 and not retried, as `account.updated` is. No status or reason is carried.
- **`app.deauthorized`** becomes a new kind, `app_deauthorized`, with fields `{ eventId, authorizationReference: string | null, accountReference: string | null, reason }`.
  - `authorizationReference` comes from `data.id`, and `accountReference` from `data.account_id` or the top-level `account`. Both must pass `partnerId()`, otherwise they are null.
  - `reason` is allow-listed to `merchant|app|expired|deleted|suspended`, and anything else becomes `other`.
  - It is accepted with platform scope too. Today the platform branch forces unknown types to `ignored`, so this is a specific exception.

### Settling and telling (`packages/database`)

- Settling a profile destination to `rejected` happens in one transaction. When the row actually moved (so a repeat or race never notifies twice), that transaction also:
  - inserts an in-app notice of kind `payout_bank_rejected`, with id `idFromKey('payout_bank_rejected.<destination row id>')` and `onConflictDoNothing`;
  - enqueues an outbox event, `payout_destination.rejected`, with the profile id and destination row id. `mailForDomainEvent` turns it into mail type `payout_bank_rejected` with `dedupeKey payout_bank_rejected.<destination row id>`. This is the dispute-hold pattern, and it needs no mail sealing in the settle path.
- Copy lives in `packages/contracts/src/copy.ts` as `PAYOUT_BANK_REJECTED_NOTICE`:
  - title: "Your bank account wasn’t accepted"
  - body: "Our payment partner can’t pay to this account. Please add another."
- The mail template `payout_bank_rejected` uses category account and preference null (always sent). It says the same as the notice and has a button to `/dashboard/settings#get-paid`, labelled "Add another account". It names no bank, number, name or partner.
- New issue kind `partner_app_deauthorized`, severity `account`. Its summary carries ids only.
- One migration adds `payout_bank_rejected` to `notifications_kind` and `partner_app_deauthorized` to `issues_kind`.

### Handling (`apps/api` webhook service)

- **`payout_destination`:**
  1. Find the payment account by reference. If it's unknown, do the same as account events today (the setup-in-flight 503, or an unmatched `unknown_account`).
  2. If it's a business account, return `ignored`.
  3. If the profile's current destination isn't this `destination_id`, return `ignored`. The event is stale or the account was replaced.
  4. Otherwise run `refreshPendingDestination` (the read-back), publish `payments.changed` to the profile, and return `destination_refreshed`. A failed read is logged and the sweep picks it up, so the answer is still 200.
- **`app_deauthorized`:**
  - Open the issue with `dedupeKey partner_app_deauthorized.<authorizationReference or eventId>`. Its subject is the matching profile or business if the account is known.
  - Log `webhook.app_deauthorized` with the event id and reason only.
  - Return `issue_opened`.

### Web

- The bell link for `payout_bank_rejected` goes to `/dashboard/settings#get-paid`, using the existing "Go to Get paid" label.
- The Ops label for the issue is "Partner app disconnected".

## Left to the builder

Helper names, the migration file name (from `drizzle-kit generate`), and the test placement inside the existing suites.
