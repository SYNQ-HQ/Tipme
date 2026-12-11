# Partner Connect format fallback (design)

Date: 11 Dec 2026. Owner approved the approach in chat on 11 Dec.

## Why

The payment partner's old Connect API stops on 17 December 2026, 11:59pm Lagos (22:59 UTC).
After that, every platform is on the new Connect and a call in the old format is refused
(https://docs.bachs.io/connect/migrate/overview.md). A platform can also be switched earlier
on request. TipMe still sends the old format for account sign-up, payout setup and account
links, and reads the old capability names. Without this change, new sign-ups, payout setup
and business payout links break at the switch.

## Goals

- Every account call works before the switch, after it, and whenever the partner switches us.
- No saved "switched" flag. Owner: avoid extra moving parts that can break.
- Nothing visible to users. No re-entry of details.

## Non-goals

- Removing the old format. That comes in a follow-up PR once the partner switch is confirmed.
- The two webhook gaps (payout_destination, app.deauthorized). Those are a separate design.

## Approaches considered

1. **Old format first, new on refusal, no saved flag (chosen).** The docs name the refusal
   errors (`400 configuration_not_used`, `400 capability_renamed`), and a refusal creates
   nothing. After the switch, each call costs one extra quick refused call until the
   follow-up removes the old format.
2. New format first, old on refusal. The docs don't say what a new-format call does on a
   platform that hasn't been switched. A silent partial accept (account created without
   features) would never trigger the fallback. Rejected until the partner answers.
3. Old first with a saved "switched" flag. This saves the extra call, but the owner chose
   fewer moving parts.

## Design

All of it lives in `packages/payments/src/bachs/`:

- **Refusal check.** A `BachsApiError` with status 400 and provider code `configuration_not_used`
  or `capability_renamed` (case-insensitive) means the old format was refused. Only these two
  codes trigger the retry. Timeouts, 5xx and 409 stay as they are today: the outcome is unknown
  and nothing is retried.
- **Retry key (changed after review).**
  - The new format goes out under the **same** idempotency key. Suppose an earlier call's answer
    was lost but the account was created, and the caller asks again after the switch. The partner
    then replays that account or reports a conflict (an unknown outcome for staff), so it never
    creates a second account.
  - Only if the partner replays the refusal itself is the new format sent under a fresh key,
    `<key>.c2`. A key holding a refusal created nothing. Long keys get a hash so they stay distinct
    within 255 characters. This is the one case with a third call.
  - When the old format is removed, keep the fresh-key step for creates and payout setup. A write
    that went out under the fresh key must be asked again under it.
- **Note.** Each fallback writes a note through `onNote` (default: a process warning), with the
  operation name only, never request values.
- **Account sign-up** (`createRecipientAccount`, `createReceiveOnlyAccount`,
  `createReceiveOnlyPersonAccount`):
  - The new body drops `configuration` and sends a top-level `capabilities`.
  - Direct accounts ask for `ngn_card_payments`, `ngn_bank_transfer_payments`, `payouts` and
    `platform_transfers`.
  - Receive-only accounts ask for `payouts` and `platform_transfers`, which matches today's
    recipient persona (`payouts` and `transfers`).
  - Everything else (responsibilities, `dashboard_features.refunds: false`, names) is unchanged.
    The docs say both are unchanged.
- **Payout setup** (`requestPayoutCapabilities`): the new body is `{ capabilities: { payouts,
platform_transfers } }`.
- **Account links** (`createOnboardingLink`):
  - First send `type: onboarding`, as today.
  - On `400 ONBOARDING_LINK_IS_FOR_SELLERS` (a payout-only account after the switch), send
    `type: payout_destination` with the same refresh and return URLs.
- **Reading capabilities**:
  - Accept the new name first, then the old one: `ngn_card_payments`/`ngn_card_collection`,
    `ngn_bank_transfer_payments`/`bank_transfer`, `platform_transfers`/`transfers`.
  - The same applies to `requirements.entries[].restricts_capabilities` in payout setup.
  - This also covers the partner checklist item "webhook handler accepts both old and new
    capability names". TipMe's `capability.updated` handling only triggers an account read, so
    the read is what needs to understand both.
- **If the new format also fails** with anything other than a replayed refusal, its error reaches
  the caller exactly as any partner error does today.

## Open questions for the partner or the sandbox check

- Receive-only accounts ask for `platform_transfers` as well as `payouts`. The docs say a
  payout-only account asks for `payouts`. Check that the pair adds no requirements.
- Direct accounts send no `dashboard` and no requirements collector. Check that a new direct
  sign-up still gets a working onboarding link after the switch.
- Is a refused call stored against its idempotency key?
- `scripts/move-to-collect-sandbox.mjs` still sends and reads the old format. Update it in the
  follow-up PR, before it is next run against a switched sandbox.

## Left to the builder

The helper names, and the test layout within the existing `packages/payments/test` files.

## Tasks

1. Fallback helper, capability-name reading, and payout setup (`payouts.ts`), with tests.
2. The three account sign-ups and the account link (`provider.ts`), with tests.
