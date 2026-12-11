# TipMe Giving Phase 2, Slice 3: Fees, limits, settlement details and withdrawals — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On staging, an organisation's gift fee comes from staff settings (or its own fee), its bank is checked against its registered name, You collect gifts move from TipMe to the organisation's receive-only account after the organisation's release wait, and the owner (and HQ admins the owner allows) withdraw that money to the bank. The organisation sees Given, Fees, Paid out and Pending in a Settlement view that never mixes with the Giving view.

**Architecture:** Organisations become the third owner of the existing money machinery, as businesses did in release 2:

- **Settings.** Fee rates and organisation limits are append-only settings tables (the `plan_fee_rates` / `collect_settings` pattern). A per-organisation fee is a column. Each change is a serious action under `giving.fees`.
- **Bank and account.** The bank lives in `payout_destinations` (organisation owner, one row per partner account), checked by a new organisation-name rule built on `domain/bank-name-match.ts`. A partial match opens an "organisation" row in the existing Bank names queue. Saving the bank also makes the receive-only account.
- **Transfers.** `collect_transfers` learns gift `share` rows (`tipme-gift-transfer-<giftId>`). The existing machine sends them. The release wait is the individuals' mechanism with organisation values, and a collect gift whose organisation is now on `direct` has no wait (foundation call F1).
- **Withdrawals.** `payouts.ts` learns an organisation owner (`PayoutOwner`). Its parts are the organisation's partner **accounts** (receive-only first, then merchant), not just providers. The fee, limits, fresh code and states are the tip withdrawal flow's.
- **Reading it.** One read model (`giving-settlement-view.ts`) answers the Settlement view, the Paid out card, the gift's Paid out step and fee, and the Pro settlement report.

The slice is two PRs, **3a** (Tasks 1–9) and **3b** (Tasks 10–17, with 11b); see "Where 3a ends".

**Tech Stack:** TypeScript strict. NestJS (API), BullMQ worker, Drizzle/Postgres (drizzle-kit migrations), Zod contracts, Next.js App Router (web), `node --test`, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-09-giving-phase2-money-design.md` ("the spec", §n). It builds on:

- the foundation plan, `docs/superpowers/plans/2026-12-11-giving-org-accounts-foundation.md` ("the foundation", F1–F8). Its Interfaces are taken as built.
- the binding file split, `docs/superpowers/plans/2026-12-11-giving-slices-2-3-split.md` ("the split").
- slice 1, `docs/superpowers/plans/2026-12-10-giving-phase2-slice1-collect.md` (C1–C11 and its owner question Q1 stand).

Executors read the spec, the split and this plan.

## Global Constraints

**From the spec (verbatim)**

- "**Pretend provider first.** All development and tests run on the pretend provider ... Agents never call the partner's live or sandbox API. The owner runs sandbox checks from a runbook and a `--dry-run` script" (§13).
  - No test, script run or agent step reaches `api.bachs.io` or `sandbox-api.bachs.io`. Tests that drive the Bachs adapter stub `fetch`; an unstubbed `bachs.io` URL fails the test.
- "**Naming the partner.** Any giver- or organisation-facing screen naming the payment partner. They see "our payment partner"." (§2)
- "**No claims.** D-04, D-06 and D-07 stay open. No copy implies a licence or approval." (§13) Every new copy object is covered by `giving-copy.test.mjs`'s ban `/bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i`. Staff-only words on ops pages stay inline.
- "**Mixed-up money.** A gift's money, or a fee, booked to the wrong organisation, the wrong route or the wrong owner." "**Double payment.**" "**Hidden cost.** A church that can't tell given from paid out" (§2 anti-goals).
- "**Exactly-once.** Every partner write has a stable idempotency key per gift, refund, transfer or switch." (§13) The gift transfer key is `tipme-gift-transfer-<giftId>` (§5.2).
- "**Tips and businesses unchanged.** With Giving off, no tip or business behaviour changes, and the existing suites prove it." (§13)
- "**Privacy.** ... Bank details are personal or financial data: sealed, as for You collect." (§13) Only bank name and last four digits are stored, never the account number. The bank's account name is kept sealed only while a review is open.
- Fees: "`giving_fee_free_bps = 300` and `giving_fee_pro_bps = 250` ... within 150–1000 bps" and "`organisations.custom_fee_bps` ... set with the serious action `giving_fee.set` (second approver, reason) ... and is clearable back to the plan rate" (§7).
- Limits: "Daily withdrawal limit ₦2,000,000", "First-withdrawal cap ₦500,000", "first ₦200,000 of gifts released with no wait; then 24 h, halving per clean day, to none" (§7).
- "**Withdrawal fee.** ₦50 per withdrawal, paid by the organisation" (§7). "The organisation pays one ₦50 fee per withdrawal it asks for, and TipMe pays the second payout's ₦50" (§6).
- "The **owner** always can. The owner can allow named HQ admins to withdraw ... `may_withdraw`, set only by the owner. ... Branch admins can't withdraw." (§8)
- "**Name check.** The name at the bank must match the organisation's **registered name** (`giving_verifications.registered_name`) ... **no match:** refused before anything is written to the partner; **partial:** saved, with a staff review in the Bank names queue (a new "organisation" kind of row) and withdrawals held until staff decide." (§8)
- "A change is held for 24 hours before the first withdrawal to the new bank" (§8).

**Project rules**

- **Files:** edit only slice 3's files and the shared touch-points at the split's insertion points (split §2). New files start `giving-settlement`, `giving-collect`, `giving-fee`, `giving-limit` or `giving-withdraw` in `packages/database/src/operations/`, `packages/domain/src/`, `apps/api/src/giving/`, `apps/api/src/ops/` and `apps/web/src/lib/giving/`. `packages/payments/src/mock/**` and `bachs/**` are slice 2's; this plan needs no change there.
- **Never edit** `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`, `docs/design/DECISION-LOG.md` or `docs/design/redesign/README.md`.
- **Lists with a database check** (serious actions, audit actions, notification kinds, issue kinds) go only in `packages/contracts/src/giving-settlement-copy.ts`. DTOs and zod schemas go in `packages/contracts/src/giving-settlement.ts`. API error codes go in one `// Giving slice 3` block at the end of `packages/contracts/src/errors.ts`, and their words and statuses at the end of each map in `apps/api/src/http/api-exception.filter.ts`.
- **Migrations:** 3a's Task 1 makes `0155_giving_settlement`; 3b's Task 10 makes `0156_giving_withdrawals`. Generate with `pnpm --filter @tipme/database generate`, rename, append hand-written SQL below the generated part. New tables go at the very end of `schema.ts`; new columns on existing tables go in those tables. If slice 2 merged first, renumber by split §3. Never edit a merged migration or slice 2's.
- **Money:** integer minor units (`bigint`, kobo), `'NGN'`. Contracts carry amounts as integer strings. Postings balance, are append-only, one operation key per business operation.
- **TDD:** each task starts with a failing test and proves it fails.
- **Lanes and load:** integration on lane 4, one file at a time. No local full suites (owner, 10 Dec). At most 2 heavy builds at once. E2E iterates on GitHub runners; locally only lint and typecheck a spec.
- **UI:** UI tasks need phone (390) and desktop (1440) screenshots in the PR body, test data only, on the `pr-assets` branch. Read `docs/design/DESIGN-CONSTITUTION.md` before a UI task. The current direction is the approved redesign (#423) and "crisp, not restyle".
- **Public repo:** made-up people (Ada Okafor, Tobi Adeyemi, Grace Nwosu) and organisations ("Grace Assembly").
- **API changes:** regenerate OpenAPI (`pnpm --filter @tipme/api build && pnpm api:openapi`) and docs (`pnpm docs:generate`) in the same task. Generated files are never hand-merged (split §2).
- **Git:** commit on `feat/giving-slice3-settlement`. Never push without the owner's go-ahead. Messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No `--no-verify`, no bare `git stash`.
- **Evidence:** every task report names the commands it ran and their pass/fail output.
- **Markers:** remove each `TODO(O1)` this slice settles (Paid out, settlement report, settlement details in `takingGifts`). Where a marker also covers refunds, keep only that part, renamed `TODO(slice 4)`. Leave the verification-documents `TODO(O1)` markers alone; they are not this slice's.

## Review Focus

1. **A payout path this slice didn't touch meets an organisation's payout** (a staff screen, a reversal hook, the mailer).
   - Expected: it stops with `NOT_A_PERSON`. It never treats the organisation's money as a person's. `ownerOf` keeps refusing a row with neither a profile nor a business; only paths moved to `payoutOwnerOf` accept organisations.
   - Test: Task 10, `ownerOf refuses an organisation payout and payoutOwnerOf names it`. Task 11 also runs the person and business withdrawal suites unchanged.
2. **The owner and an allowed HQ admin press Withdraw at the same moment.**
   - Expected: the organisation row lock serialises them. Together they never exceed the balance, the first-withdrawal cap or the daily limit, and each charges its own ₦50.
   - Test: Task 11, `two withdrawals at once never overdraw or pass the daily limit`.
3. **One withdrawal spans the receive-only and merchant accounts, and the merchant part fails.**
   - Expected: two payouts in one group, receive-only first. The organisation pays one ₦50, on the larger part. The failed part's money is back in the balance. The organisation is told once that part was paid and part failed.
   - Test: Task 11, `a withdrawal across both accounts is two payouts and one fee, and a failed part comes back`. Task 13 tests the notice.
4. **The owner changes the bank while a partial-match review is open, or right after one was approved.**
   - Expected: the open review is superseded and a new check runs on the new bank. Transfers and withdrawals stay held until the new bank passes. Withdrawals to a replacing bank also wait 24 hours.
   - Test: Task 6, `a new bank supersedes an open review and is held 24 hours`.
5. **A gift is booked twice (webhook and sweep), or the organisation switches to direct while its gifts wait out the release wait.**
   - Expected: one `share` row per gift. After the switch, the next sweep releases every waiting gift at once to the receive-only account. A gift that is not yet past its wait, on an organisation still on collect, stays waiting.
   - Test: Task 8, `scheduling a gift transfer twice makes one row` and `a switch to direct releases waiting gifts at once`.

## Commands

| What                   | Command                                                                                                                                                                          | Passing output      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Domain                 | `pnpm --filter @tipme/domain build && pnpm --filter @tipme/domain test`                                                                                                          | `# fail 0`          |
| Contracts              | `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test`                                                                                                    | `# fail 0`          |
| API unit               | `pnpm --filter @tipme/api build && pnpm --filter @tipme/api test`                                                                                                                | `# fail 0`          |
| Web unit               | `pnpm --filter @tipme/web test`                                                                                                                                                  | `# fail 0`          |
| **IT `<file>`**        | `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane4 node --import ./packages/observability/dist/register.js --test --test-concurrency=1 <file>` | `# fail 0`          |
| Migration check        | `pnpm --filter @tipme/database generate`                                                                                                                                         | "No schema changes" |
| E2E spec (local, only) | `pnpm exec eslint <spec> && pnpm typecheck`                                                                                                                                      | exit 0              |
| Task gate              | `pnpm format:check && pnpm lint && pnpm typecheck`                                                                                                                               | exit 0              |

Run every command from `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/giving-slice3`.

---

# Slice 3a: fees, limits, settlement details, readiness and gift transfers

### Task 1: The schema for 3a and slice 3's list values (migration 0155)

**Files:**

- Modify: `packages/database/src/schema.ts`
  - At the very end: `givingFeeRates` (`giving_fee_rates`: `id`, `free_bps integer`, `pro_bps integer`, `effective_from`, `staff_user_id`, `approved_by`, `reason`, `created_at`; checks `free_bps BETWEEN 150 AND 1000`, the same for `pro_bps`, `char_length(reason) > 0`).
  - At the very end: `givingLimitSettings` (`giving_limit_settings`: `id`, `daily_limit_minor`, `first_withdrawal_cap_minor`, `allowance_minor`, `delay_hours integer`, `effective_from`, `staff_user_id`, `approved_by`, `reason`, `created_at`; checks as Task 3's bounds).
  - `givingOrganisations`: `customFeeBps: integer('custom_fee_bps')`, check `giving_organisations_custom_fee` `custom_fee_bps IS NULL OR custom_fee_bps BETWEEN 150 AND 1000`.
  - `payoutDestinations`:
    - add `organisationId` (FK `giving_organisations`) and `paymentAccountId` (FK `payment_accounts`);
    - `payout_destinations_owner` becomes `num_nonnulls(profile_id, business_id, organisation_id) = 1`;
    - add `payout_destinations_account_owner`: `payment_account_id IS NULL OR organisation_id IS NOT NULL`;
    - add unique `payout_destinations_organisation_account_active` on `(payment_account_id)` where `replaced_at IS NULL AND payment_account_id IS NOT NULL`;
    - add unique `payout_destinations_organisation_accountless_active` on `(organisation_id, provider)` where `replaced_at IS NULL AND organisation_id IS NOT NULL AND payment_account_id IS NULL`;
    - `payout_destinations_name_check` is unchanged (`matched`, `review`, `approved`).
  - `collectBankNameReviews`: `profile_id` nullable; add `organisationId`; check `collect_bank_name_reviews_owner` `num_nonnulls(profile_id, organisation_id) = 1`; unique `collect_bank_name_reviews_organisation_open` on `(organisation_id)` where `status = 'open' AND organisation_id IS NOT NULL`.
  - `collectTransfers`:
    - `tip_id` and `profile_id` nullable; add `giftId` (FK `giving_gifts`) and `organisationId` (FK `giving_organisations`);
    - check `collect_transfers_owner`: `(tip_id IS NOT NULL AND profile_id IS NOT NULL AND gift_id IS NULL AND organisation_id IS NULL) OR (kind = 'share' AND gift_id IS NOT NULL AND organisation_id IS NOT NULL AND tip_id IS NULL AND profile_id IS NULL AND business_id IS NULL)`;
    - `collect_transfers_key` gains `OR (kind = 'share' AND gift_id IS NOT NULL AND idempotency_key = 'tipme-gift-transfer-' || gift_id::text)`; the tip branches add `AND tip_id IS NOT NULL`;
    - unique `collect_transfers_one_gift_share` on `(gift_id)` where `kind = 'share' AND gift_id IS NOT NULL`;
    - index `collect_transfers_organisation` on `(organisation_id, status)` where `organisation_id IS NOT NULL`.
- Create: `packages/database/drizzle/0155_giving_settlement.sql` (generated, with snapshot and journal). It also regenerates the serious-action, audit, notification-kind and issue-kind checks from the lists below.
- Modify: `packages/contracts/src/giving-settlement-copy.ts`. Fill the foundation's empty lists that carry a database check (serious actions carry none, so Tasks 2, 3 and 5 each add their own, with its registration and gating fixture):
  - `GIVING_SETTLEMENT_AUDIT_ACTIONS` with words: `'giving.bank_saved'`, `'giving.bank_review_decided'`, `'giving.withdrawal_requested'`, `'giving.may_withdraw_changed'`.
  - `GIVING_SETTLEMENT_NOTIFICATION_KINDS`: `'giving_withdrawal_paid'`, `'giving_withdrawal_failed'`, `'giving_bank_approved'`, `'giving_bank_refused'`.
  - `GIVING_SETTLEMENT_ISSUE_KINDS`: `'giving_bank_name'`.
- Modify: `packages/contracts/src/errors.ts`, one `// Giving slice 3` block at the end: `GIVING_BANK_NAME_MISMATCH`, `GIVING_REGISTERED_NAME_MISSING`, `GIVING_BANK_NEEDED`, `GIVING_WITHDRAW_NOT_ALLOWED`, `GIVING_SETTLEMENT_NOT_ALLOWED`. Words and statuses (409, 409, 409, 403, 403) at the end of each map in `apps/api/src/http/api-exception.filter.ts`.
- Test: `packages/database/test/integration/giving-settlement-schema.test.mjs` (new), `packages/contracts/test/ops-catalogue.test.mjs`, `packages/contracts/test/giving-copy.test.mjs`

**Interfaces:**

- Produces: the tables, columns and constraint names above. Later tasks rely on the exact names `collect_transfers_owner`, `collect_transfers_one_gift_share`, `payout_destinations_organisation_account_active` and `collect_bank_name_reviews_organisation_open`.
- Produces: the three checked slice 3 lists and five error codes.

- [ ] **Step 1: Write the failing tests** (raw inserts, as `business-r2-schema.test.mjs` does)
  - `giving-settlement-schema.test.mjs`:
    - `a gift share names its gift and organisation and nothing else`: a gift row with key `tipme-gift-transfer-<giftId>` is accepted; with `tipme-collect-<giftId>` it is refused (`/collect_transfers_key/`); with a `profile_id` too it is refused (`/collect_transfers_owner/`); a second share for the same gift is refused (`/collect_transfers_one_gift_share/`); a gift row of kind `back` is refused.
    - `tip transfers are unchanged`: a tip share without `tip_id` is refused; an existing-shape tip share is accepted.
    - `an organisation's bank is one per partner account`: two active rows on the same `payment_account_id` are refused; one per account on two accounts is accepted; a `payment_account_id` with a `profile_id` owner is refused (`/payout_destinations_account_owner/`).
    - `an organisation has one open bank-name review`.
    - `fees stay within 150 to 1000 bps`: `custom_fee_bps 149` and `1001` refused, `150` and `1000` accepted; the same for `giving_fee_rates`.
  - `giving-copy.test.mjs`: every audit action in `GIVING_SETTLEMENT_AUDIT_ACTIONS` has non-empty words.
- [ ] **Step 2: Run Contracts and IT on the new file.** Expected: FAIL (lists empty, columns missing).
- [ ] **Step 3: Implement**, generate, rename to `0155_giving_settlement`.
- [ ] **Step 4: Run the Migration check, IT on the new file, IT on `tests/integration/ops-serious-gating.test.mjs`, `packages/database/test/integration/collect-transfers.test.mjs`, `packages/database/test/integration/bank-name-reviews.test.mjs`, then the Task gate.**
  - Expected: "No schema changes", `# fail 0`, exit 0. Typecheck will show every `collect_transfers` and `collect_bank_name_reviews` reader that assumed `tipId`/`profileId` non-null. Narrow each with a guard that throws `'a tip transfer needs its tip'` for now; Task 9 gives gift rows their own path.
  - The gating test still passes: no serious action is added in this task.
- [ ] **Step 5: Commit** `feat(giving): settlement schema and slice 3 list values (0155)`

---

### Task 2: Gift fee rates as staff settings, and a fee for one organisation

**Files:**

- Create: `packages/domain/src/giving-settlement.ts` (export from `packages/domain/src/index.ts`, one line at the end).
- Create: `packages/database/src/operations/giving-fee-settings.ts`.
- Modify: `packages/database/src/operations/giving-fee-rates.ts` (the foundation's seam body; remove its `SEAM(slice 3)` line).
- Modify: `packages/contracts/src/giving-settlement-copy.ts`. Add `'giving_fees.change'` and `'giving_fee.set'` to `GIVING_SETTLEMENT_SERIOUS_ACTIONS`, with staff words and permission `giving.fees`.
- Modify: `packages/database/src/operations/serious-actions-giving-settlement.ts` (register both), `tests/integration/serious-gating-giving-settlement.mjs` (wire both).
- Create: `apps/api/src/ops/giving-fee-settings.controller.ts` (add to `ops.module.ts` at the end of the list). Routes, all `giving.fees`: `GET /v1/ops/giving/fees` (in force, history), `POST /v1/ops/giving/fees` (asks for `giving_fees.change`), `POST /v1/ops/giving/organisations/:organisationId/fee` (asks for `giving_fee.set`, body `{ customBps: string | null, reason }`).
- Modify: `packages/contracts/src/giving-settlement.ts` (DTOs and zod: `GivingFeeSettings`, `givingFeeChangeSchema`, `organisationFeeSetSchema`).
- Test: `packages/domain/test/giving-settlement.test.mjs` (new), `packages/database/test/integration/giving-fee-settings.test.mjs` (new), `tests/integration/giving-fee-settings-api.test.mjs` (new)

**Interfaces:**

- Produces (`@tipme/domain`):
  ```ts
  export const GIVING_FEE_BPS_MIN = 150n;
  export const GIVING_FEE_BPS_MAX = 1000n;
  /** null when 150 <= bps <= 1000 and whole; else a staff-facing reason. */
  export function givingFeeBpsProblem(bps: bigint): string | null;
  ```
- Produces (`@tipme/database`):
  ```ts
  export const GIVING_FEES_CHANGE_ACTION = 'giving_fees.change';
  export const GIVING_FEE_SET_ACTION = 'giving_fee.set';
  export function givingFeeRatesInForce(
    db: Database | Tx,
    now: Date,
  ): Promise<{ freeBps: bigint; proBps: bigint; rowId: string | null }>; // GIVING_FEE_DEFAULTS with no row
  export function setGivingFeeRates(
    tx: Tx,
    i: {
      freeBps: bigint;
      proBps: bigint;
      staffUserId: string;
      approvedBy: string | null;
      reason: string;
      now: Date;
    },
  ): Promise<{ id: string }>;
  export function setOrganisationFee(
    tx: Tx,
    i: {
      organisationId: string;
      customBps: bigint | null;
      staffUserId: string;
      approvedBy: string | null;
      reason: string;
      now: Date;
    },
  ): Promise<{ customBps: bigint | null }>;
  ```
  `giftFeeRatesFor(db, { organisationId, now })` now returns the rates in force at `now` plus the organisation's `custom_fee_bps`. It stays the only place a gift's rate is decided; the gift's snapshot stays the truth after start.
- The serious actions pin `current` on the row in force (`rowId`, both rates) and, for `giving_fee.set`, on the organisation's `custom_fee_bps`. A change made after asking makes the approval stale. Both write a staff audit row (`recordAudit`, permission `giving.fees`).

- [ ] **Step 1: Write the failing tests**
  - `giving-settlement.test.mjs`: `givingFeeBpsProblem` is null for `150n`, `300n`, `1000n` and a reason for `149n`, `1001n`, `-1n`.
  - `giving-fee-settings.test.mjs`:
    - `with no setting, gifts are priced at 300 and 250 bps`: `giftFeeRatesFor` gives `{ freeBps: 300n, proBps: 250n, customBps: null }`.
    - `a new rate applies to gifts started after it`: `setGivingFeeRates(400, 300)`, then `startGift` on a Free organisation stores `fee_bps 400`; a gift started before keeps `300` on repeat start.
    - `an organisation's own fee wins on Free and Pro and outlives a plan change`: `customBps 200n` gives `fee_bps 200` on Free, then after `plan = 'pro'` still `200`.
    - `clearing an organisation's fee goes back to the plan rate`: `customBps null` then a Pro gift stores `250`.
    - `a fee outside 150 to 1000 is refused before anything is written`: `INVALID_INPUT`, no row.
  - `ops-catalogue.test.mjs`: both actions map to `giving.fees`.
  - `giving-fee-settings-api.test.mjs`: a staff member without `giving.fees` gets 403. With it, `POST .../fee` opens an approval; approving as a second person sets `custom_fee_bps`; one person alone can't (the existing two-person rule).
- [ ] **Step 2: Run Domain, IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement.** Model `giving-fee-settings.ts` on `plan-fee-rates.ts` (no large-change confirm; see call S16).
- [ ] **Step 4: Run Domain, Contracts, IT on the three files, `packages/database/test/integration/giving-gifts.test.mjs` and `tests/integration/ops-serious-gating.test.mjs`, API unit, OpenAPI and docs, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): gift fee rates and an organisation's own fee as staff settings`

---

### Task 3: Organisation limits and the release wait

**Files:**

- Modify: `packages/domain/src/giving-settlement.ts`.
- Create: `packages/database/src/operations/giving-limit-settings.ts` and `packages/database/src/operations/giving-limit-trust.ts`.
- Modify: `giving-settlement-copy.ts` (`'giving_limits.change'`, permission `giving.fees`), `serious-actions-giving-settlement.ts` and the gating fixture.
- Create: `apps/api/src/ops/giving-limit-settings.controller.ts` (`GET`/`POST /v1/ops/giving/limits`, `giving.fees`), added at the end of `ops.module.ts`.
- Modify: `packages/contracts/src/giving-settlement.ts` (`GivingLimitSettings`, `givingLimitsChangeSchema`).
- Test: `packages/domain/test/giving-settlement.test.mjs`, `packages/database/test/integration/giving-limits.test.mjs` (new)

**Interfaces:**

- Produces (`@tipme/domain`):
  ```ts
  export interface GivingLimits {
    dailyLimitMinor: bigint;
    firstWithdrawalCapMinor: bigint;
    allowanceMinor: bigint;
    delayHours: number;
  }
  export const GIVING_LIMIT_DEFAULTS: Readonly<GivingLimits>; // 200_000_000n, 50_000_000n, 20_000_000n, 24
  export function givingLimitsProblem(l: GivingLimits): string | null;
  ```
  Bounds (call S13): `dailyLimitMinor` ₦10,000–₦50,000,000; `firstWithdrawalCapMinor` from `withdrawalMinimumMinor()` up to `dailyLimitMinor`; `allowanceMinor` 0 (no allowance) up to ₦50,000,000; `delayHours` 0–168.
- Produces (`@tipme/database`):

  ```ts
  export const GIVING_LIMITS_CHANGE_ACTION = 'giving_limits.change';
  export function givingLimitsInForce(
    db: Database | Tx,
    now: Date,
  ): Promise<GivingLimits & { rowId: string | null }>;
  export function setGivingLimits(
    tx: Tx,
    i: GivingLimits & {
      staffUserId: string;
      approvedBy: string | null;
      reason: string;
      now: Date;
    },
  ): Promise<{ id: string }>;
  /** Completed Lagos days with a successful gift since the later of the organisation's creation day and the day after its latest bad event; at most cap. */
  export function cleanGiftDays(
    tx: Database | Tx,
    organisationId: string,
    now: Date,
    cap: number,
  ): Promise<number>;
  /** waitHoursFor(limits.delayHours, cleanGiftDays(...)) */
  export function giftWaitHours(
    tx: Database | Tx,
    organisationId: string,
    now: Date,
    limits: Pick<GivingLimits, 'delayHours'>,
  ): Promise<number>;
  /** Sum of amount_minor over gifts with a share row for the organisation, any status. Caller holds the organisation lock. */
  export function giftAllowanceUsedMinor(
    tx: Tx,
    organisationId: string,
  ): Promise<bigint>;
  ```

  `waitHoursFor` and `cleanDaysNeeded` are reused from `collect-trust.ts` unchanged. A bad event (call S7) is the organisation's suspension (`suspended_at`) or a refused organisation bank-name review (`decided_at`). Mark the query with `// SEAM(slice 4): gift refunds and disputes are bad events too`.

- [ ] **Step 1: Write the failing tests**
  - Domain: `givingLimitsProblem(GIVING_LIMIT_DEFAULTS) === null`; a first cap above the daily limit, a daily limit of ₦9,999, and `delayHours 169` each give a reason.
  - `giving-limits.test.mjs`:
    - `with no setting the spec's defaults apply`: `givingLimitsInForce` equals `GIVING_LIMIT_DEFAULTS`.
    - `the wait halves per clean gift day`: an organisation created 10 days ago with gifts on 0, 1, 2 and 5 earlier Lagos days gives `24`, `12`, `6` and `0` hours.
    - `a day without gifts doesn't count and today doesn't count`.
    - `a suspension starts the count again`: gifts on 5 days, then `suspended_at` yesterday, gives `24`.
    - `the allowance counts what givers gave on gifts with a share`: two gifts of ₦150,000 and ₦60,000 with share rows give `21_000_000n`.
- [ ] **Step 2: Run Domain and IT.** Expected: FAIL.
- [ ] **Step 3: Implement.** Model the settings on `collect-settings.ts` and `cleanGiftDays` on `cleanTipDays` (`giving_gifts.verified_at`, `status = 'successful'`, index `giving_gifts_organisation_created`).
- [ ] **Step 4: Run Domain, IT, IT `tests/integration/ops-serious-gating.test.mjs`, API unit, OpenAPI and docs, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): organisation limits and the halving release wait`

---

### Task 4: Ops pages for Giving fees and limits, and the organisation's money panel

**Files:**

- Create: `apps/web/src/app/ops/giving/fees/page.tsx`. Rates in force, history, a change form asking for a second person. Model it on `apps/web/src/app/ops/plan-fees/page.tsx`.
- Create: `apps/web/src/app/ops/giving/limits/page.tsx`. Model it on `apps/web/src/app/ops/collect/settings/page.tsx`.
- Create: `apps/web/src/app/ops/giving/organisations/[organisationId]/org-money-panel.tsx`, `<OrgMoneyPanel organisationId>`. It fetches its own endpoint and shows:
  - the fee in force and the organisation's own fee, with set and clear (asks for `giving_fee.set`);
  - **each partner account separately** (§6 "Ops: shows each account separately"): kind, status, reference (last 6), balance read;
  - the bank (name, last 4, name-check state);
  - held, owed and the release wait now.
- Modify: `apps/web/src/app/ops/giving/organisations/[organisationId]/page.tsx`. Mount `<OrgMoneyPanel>` at the end (split §2). Nothing else on the page changes.
- Modify: `apps/web/src/app/ops/giving/layout.tsx`. Add "Fees" and "Limits" links.
- Create: `apps/api/src/ops/giving-settlement-ops.controller.ts`, `GET /v1/ops/giving/organisations/:organisationId/money` (`giving.manage` to read). Add it at the end of `ops.module.ts`.
- Modify: `packages/contracts/src/giving-settlement.ts` (`OpsOrganisationMoney`).
- Modify: `docs/runbooks/settings-and-switches.md`. Add a "Giving fees and limits" subsection at the end: what each setting does, its bounds, and that it needs a second person.
- Test: `apps/web/test/giving-settlement-ops.test.mjs` (new, pure formatting helpers), `tests/integration/giving-settlement-ops-api.test.mjs` (new)

**Interfaces:**

- Consumes: Tasks 2 and 3. `organisationPaymentAccounts` (foundation). The provider's `payoutBalance` through the existing `PAYOUT_PROVIDERS_TOKEN` set.
- Produces: `OpsOrganisationMoney = { fee: { inForceBps; customBps: string | null; freeBps; proBps }; accounts: { kind: 'receive_only' | 'merchant'; status; referenceEnd: string | null; balanceMinor: string | null }[]; bank: { bankName; last4; nameCheck } | null; heldMinor; owedMinor; waitHoursNow: number }`.

- [ ] **Step 1: Write the failing tests**
  - API: `the money panel shows each account apart`. Seed a merchant and a receive-only account (`seedOrganisationAccount`) and get two `accounts` rows with their kinds. A staff member without `giving.manage` gets 403.
  - Web unit: `bpsAsPercent(250n) === '2.5%'`, and an organisation with no own fee reads "Plan rate".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Staff words inline. Ops pages may name the partner (staff only); never in organisation copy.
- [ ] **Step 4: Run IT, Web unit, API unit, OpenAPI and docs, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(ops): Giving fees, limits and an organisation's money panel`
- **PR body:** phone and desktop screenshots of Ops → Giving → Fees, Limits, and an organisation's money panel with two accounts.

---

### Task 5: The organisation name check and organisation rows in the Bank names queue

**Files:**

- Modify: `packages/domain/src/giving-settlement.ts`.
- Create: `packages/database/src/operations/giving-settlement-reviews.ts`.
- Modify: `packages/database/src/operations/bank-name-reviews.ts`. `bankNameReviewsForStaff` returns both kinds, each row with `kind: 'page' | 'organisation'` and the organisation's name. Page rows are unchanged.
- Modify: `giving-settlement-copy.ts` (`'giving_bank_name.approve'`, permission `bank_names.review`), `serious-actions-giving-settlement.ts` and the gating fixture. The action is pinned on the review's status and destination reference, as `collect_bank_name.approve`.
- Modify: `apps/api/src/ops/giving-settlement-ops.controller.ts`: `POST .../bank-name-reviews/:reviewId/approve` (asks for the serious action) and `POST .../bank-name-reviews/:reviewId/refuse` (staff alone, `bank_names.review`, reason). Both are for organisation rows only.
- Modify: `apps/web/src/app/ops/collect/bank-names/page.tsx`. Organisation rows show "Organisation", the registered name and the bank's name (unsealed for staff), and act through the routes above.
- Modify: `packages/contracts/src/giving-settlement-copy.ts`. The notice words for `giving_bank_approved` and `giving_bank_refused`, with no partner name.
- Modify: `apps/web/src/lib/notification-link.ts`. Two cases just before `default`, linking to `/dashboard/giving?org=<id>#bank`.
- Test: `packages/domain/test/giving-settlement.test.mjs`, `packages/database/test/integration/giving-settlement-reviews.test.mjs` (new), `apps/web/test/notification-link.test.mjs`

**Interfaces:**

- Produces (`@tipme/domain`):
  ```ts
  /** Filler words dropped from both names before comparing (call S5). */
  export const ORGANISATION_NAME_FILLER: readonly string[]; // 'the','of','and','ltd','limited','plc','inc','incorporated','trustees','registered','rc','gte','llc','co','company','nig','nigeria'
  export function compareOrganisationBankName(
    registeredName: string,
    bankName: string,
  ): BankNameMatch;
  ```
  The rule uses `nameWords` from `bank-name-match.ts`, then drops the filler:
  - `match`: the two remaining word sets are equal;
  - `partial`: they share a word of 3 letters or more, or one side is one word equal to the initials of the other side's words before filler was dropped;
  - `none`: otherwise, or either side is empty.
- Produces (`@tipme/database`):

  ```ts
  export function openOrganisationBankNameReviewIn(
    tx: Tx,
    i: {
      organisationId: string;
      destinationRef: string;
      registeredName: string;
      bankAccountName: string;
      sealing: MailSealing;
      now: Date;
    },
  ): Promise<{ reviewId: string }>;
  export function supersedeOrganisationBankNameReviewIn(
    tx: Tx,
    i: { organisationId: string; now: Date },
  ): Promise<void>;
  export function approveOrganisationBankNameReview(
    tx: Tx,
    i: { reviewId: string; staffUserId: string; reason: string; now: Date },
  ): Promise<void>;
  export function refuseOrganisationBankNameReview(
    db: Database,
    i: { reviewId: string; staffUserId: string; reason: string; now?: Date },
  ): Promise<void>;
  ```
  - Opening a review writes the `giving_bank_name` issue (subject `{ organisationId }`) and the sealed bank name, as `openBankNameReviewIn` does.
  - Approving sets every current destination of the organisation from `review` to `approved`, writes the Giving audit `giving.bank_review_decided`, and tells the owner `giving_bank_approved`.
  - Refusing marks those destinations `rejected` and replaced, wipes the sealed name, and tells the owner `giving_bank_refused`.
  - Both resolve the issue, keep only the registered name's digest, and ignore a page's review.

- [ ] **Step 1: Write the failing tests**
  - Domain, a `compareOrganisationBankName` table:
    - `('Grace Assembly', 'GRACE ASSEMBLY')` → `match`;
    - `('The Incorporated Trustees of Grace Assembly', 'Grace Assembly')` → `match`;
    - `('Grace Assembly Ltd', 'Grace Assembly Lekki')` → `partial`;
    - `('Redeemed Christian Church of God', 'RCCG')` → `partial`;
    - `('Grace Assembly', 'Tobi Adeyemi')` → `none`;
    - `('Grace Assembly', 'Ltd')` → `none`.
  - `giving-settlement-reviews.test.mjs`:
    - `approving an organisation's review lifts its hold and tells the owner`: the destination goes `review` → `approved`, the issue is resolved, one `giving_bank_approved` notification, the sealed name is wiped.
    - `refusing it rejects the bank and tells the owner`.
    - `a page's approval never touches an organisation's review, nor the other way round`.
    - `the staff queue lists both kinds`: one page row and one organisation row, each with its kind.
  - `notification-link.test.mjs`: both new kinds link to `#bank` on the organisation.
- [ ] **Step 2: Run Domain, IT, Web unit.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, IT `packages/database/test/integration/bank-name-reviews.test.mjs` (page rows unchanged), IT `tests/integration/ops-serious-gating.test.mjs`, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): check an organisation's bank against its registered name; organisation rows in Bank names`
- **PR body:** phone and desktop screenshots of Ops → You collect → Bank names with an organisation row.

---

### Task 6: Settlement details: the bank and the receive-only account

**Files:**

- Create: `packages/database/src/operations/giving-settlement-account.ts`. Claim and record the organisation's receive-only account, modelled on `business-payment-account.ts`. The partner key is `tipme-org-acct-<row id>`.
- Create: `packages/database/src/operations/giving-settlement-bank.ts`.
- Modify: `packages/database/src/operations/payout-destinations.ts`. `setPayoutDestination` accepts an organisation owner only through `setOrganisationBank`, which passes `{ organisationId, paymentAccountId }`. `destinationOf` gains the organisation branch.
- Create: `apps/api/src/giving/giving-settlement.controller.ts`, added at the end of `giving.module.ts`. Routes under `/v1/giving/organisations/:organisationId/settlement`, owner only (`GIVING_SETTLEMENT_NOT_ALLOWED` otherwise):
  - `GET bank`: the bank view and the 24-hour hold;
  - `POST bank/resolve`: the bank's account name, as the business route does;
  - `POST bank/code`: `requestPayoutDestinationCode` for the acting owner;
  - `PUT bank`: the flow below.
- Modify: `packages/contracts/src/giving-settlement.ts` (`OrganisationBankView`, `organisationBankUpdateSchema` = the person's `payoutDestinationUpdateSchema` shape).
- Test: `packages/database/test/integration/giving-settlement-bank.test.mjs` (new), `tests/integration/giving-settlement-bank-api.test.mjs` (new; pretend provider and a stubbed-`fetch` Bachs adapter)

**Interfaces:**

- Consumes: Task 5's compare and review functions; `organisationPaymentAccounts` (foundation); `registerBankEverywhere`'s shape (`apps/api/src/profiles/register-bank-everywhere.ts`).
- Produces (`@tipme/database`):
  ```ts
  export const GIVING_BANK_CHANGE_HOLD_MS = 24 * 3_600_000;
  export function registeredNameOf(
    db: Database | Tx,
    organisationId: string,
  ): Promise<string | null>; // the approved verification's registered_name
  export function claimOrganisationReceiveOnlyAccount(
    db: Database,
    i: {
      organisationId: string;
      provider: string;
      environment: PaymentAccountEnvironment;
      userId: string;
      now?: Date;
    },
  ): Promise<{
    created: boolean;
    account: OrganisationAccountRow;
    registeredName: string;
    contactEmail: string | null;
  }>;
  export function recordOrganisationReceiveOnlyAccount(
    db: Database,
    i: {
      organisationId: string;
      provider: string;
      environment: PaymentAccountEnvironment;
      status: 'ONBOARDING' | 'ACTIVE' | 'RESTRICTED' | 'FAILED' | 'UNKNOWN';
      providerAccountReference?: string;
      manualPayouts?: boolean;
      now?: Date;
    },
  ): Promise<OrganisationAccountRow>;
  export function setOrganisationBank(
    db: Database,
    i: {
      organisationId: string;
      userId: string;
      provider: string;
      paymentAccountId: string | null;
      destinationRef: string;
      bankCode: string;
      bankName: string;
      last4: string;
      nameCheck: 'matched' | 'review';
      review?: { bankAccountName: string; registeredName: string };
      changeId: string;
      sealing: MailSealing;
      now?: Date;
    },
  ): Promise<{ replaced: boolean }>;
  export function organisationBankView(
    db: Database | Tx,
    i: { organisationId: string; provider: string; now: Date },
  ): Promise<{
    bankName: string;
    last4: string;
    nameCheck: 'matched' | 'review' | 'approved';
    heldUntil: string | null;
  } | null>;
  ```
- **`PUT bank`** does the following, in this order (calls S2, S3, S4):
  1. Checks the organisation is `verified` and has a registered name (`GIVING_REGISTERED_NAME_MISSING`). Checks the bank code is listed. Spends the email code.
  2. Resolves the account name at the active provider and runs `compareOrganisationBankName`. `none` refuses with `GIVING_BANK_NAME_MISMATCH`, and nothing is written to the partner or to TipMe.
  3. On a connected-account provider: claims and makes the receive-only account (`createReceiveOnlyAccount`, `displayName` = registered name, key `tipme-org-acct-<row id>`), as the business route does. On the pretend provider there is no account; the organisation's id stands in.
  4. Registers the bank on **every** organisation account at that provider (receive-only, and the merchant account if slice 2 made one). It saves one `payout_destinations` row per account (`payment_account_id`), all sharing one `changeId`.
  5. `partial` saves with `name_check 'review'` and opens one review. `match` saves `matched`.
  6. A new bank supersedes any open review (`supersedeOrganisationBankNameReviewIn`). When it replaces an existing bank, withdrawals to it wait `GIVING_BANK_CHANGE_HOLD_MS` from its `created_at` (`heldUntil`).
  7. Writes the Giving audit `giving.bank_saved` and the existing bank-change security email to the owner.

- [ ] **Step 1: Write the failing tests**
  - `giving-settlement-bank.test.mjs`:
    - `a matching bank is saved on every account of the organisation`: two seeded accounts (receive-only, merchant) give two rows, both `matched`, same bank and last 4.
    - `a partial match is saved for review`: one review, rows `review`.
    - `a new bank supersedes an open review and is held 24 hours` (Review Focus 4): the old review is `superseded`, a new review opens if partial again, and `heldUntil = created_at + 24 h`. The first bank ever has `heldUntil null`.
    - `only the owner sets the bank`: an HQ admin gets `GIVING_SETTLEMENT_NOT_ALLOWED`.
  - `giving-settlement-bank-api.test.mjs`:
    - `a bank whose name doesn't match is refused before the partner is written to`: with the Bachs adapter on a stubbed `fetch`, the resolve call happens, `createReceiveOnlyAccount` and `addPayoutDestination` are never called, and there is no row.
    - `the first bank makes the receive-only account once`: two `PUT`s with the same claim send one account creation with key `tipme-org-acct-<id>`.
    - `an unverified organisation can't add a bank`: 409 `GIVING_REGISTERED_NAME_MISSING`.
    - On the pretend provider (`markResolvedName`), a full add gives a `matched` row with `payment_account_id` null.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse `registerBankEverywhere` by passing the organisation's accounts as the targets. If its provider-keyed signature can't take two accounts at one provider, add a sibling `registerOrganisationBank` in `apps/api/src/giving/giving-settlement-register.ts`. Don't change the person's helper.
- [ ] **Step 4: Run both files, IT `tests/integration/business-payouts-api.test.mjs` (businesses unchanged), API unit, OpenAPI and docs, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): an organisation's bank, checked against its registered name, and its receive-only account`

---

### Task 7: You collect readiness needs the bank (ends slice 1's Q1), and the owner's bank step

**Files:**

- Modify: `packages/database/src/operations/giving-collect-account.ts` (the foundation's seam body; remove `SEAM(slice 3)` and the Q1 note).
- Modify: `packages/contracts/src/giving.ts:617`. The `takingGifts` comment becomes "Verified, this copy can collect gifts, and the route's account is ready (§5)" with no `TODO(O1)`. Change only this comment.
- Modify: `apps/web/src/lib/giving/get-ready.ts`. `GetReadyStepId` gains `'bank'`, after `'verified'`. `getReadySteps` also answers for a **verified** organisation's owner while `bank` is not done, with every earlier step done and `bank` current.
- Create: `apps/web/src/app/dashboard/giving/sections/settlement-bank.tsx`. The owner's "Your organisation's bank" card:
  - resolve, then code, then save;
  - states: none, checking ("We're checking this bank's name"), ready, held until a time, refused;
  - for other roles, read only, last 4 digits.
- Modify: `apps/web/src/app/dashboard/giving/get-ready.tsx` (shows the bank step) and `apps/web/src/app/dashboard/giving/page.tsx` (mount `settlement-bank.tsx` next to Plan, `id="bank"`).
- Create: `apps/web/src/lib/giving/giving-settlement-api.ts` (the section's fetchers).
- Modify: `packages/contracts/src/giving-settlement-copy.ts` (`GIVING_SETTLEMENT_COPY.bank`, `.getReady.bank`).
- Test: `packages/database/test/integration/giving-public.test.mjs`, `packages/database/test/integration/giving-collect-confirm.test.mjs`, `apps/web/test/giving-get-ready.test.mjs`, `packages/contracts/test/giving-copy.test.mjs`

**Interfaces:**

- Produces: `collectAccountReady(db, { organisationId, provider })`. It normalises `provider` with `recordedProviderName`, then is true only when all of these hold:
  - on a connected-account provider, the organisation's receive-only account is `ACTIVE` with manual payouts;
  - there is a current destination for that account (on the pretend provider, for `(organisation, 'mock')`) whose `status = 'usable'` and `name_check IN ('matched', 'approved')`;
  - no organisation bank-name review is open.

  The organisation's verification is already checked by `givingReadiness`.

- [ ] **Step 1: Write the failing tests**
  - `giving-public.test.mjs`: `a You collect organisation without a checked bank isn't taking gifts`: verified, collect on, no bank gives `takingGifts false` with reason `account_not_ready`. With a `matched` mock bank, `true`. With a `review` bank, `false`.
  - `giving-collect-confirm.test.mjs`: `a gift started before the bank went to review is still booked`.
  - `giving-get-ready.test.mjs`: a verified owner without a bank gets six steps with `bank` current. With a bank, `null`. An HQ admin gets `null`.
- [ ] **Step 2: Run IT on both files, and Web unit.** Expected: FAIL. Today `collectAccountReady` answers `true`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, IT `tests/integration/gift-checkout-api.test.mjs` (fixtures that expect a taking organisation now seed a `matched` bank with `seedOrganisationBank`, a helper added to `giving-fixtures.mjs` at its end), Contracts, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): You collect takes gifts only with a checked bank; the owner's bank step`
- **PR body:** phone and desktop screenshots of the get-ready list with the bank step, and the bank card in each state (none, checking, ready, held).
- **Staging note for the PR body:** an organisation that took gifts under Q1 without a bank stops taking gifts until its owner adds one. Its held gifts wait for the bank. Production is unaffected: `bachs-live` has no gift collection.

---

### Task 8: Gift transfers: scheduled once, released after the wait or at a switch to direct

**Files:**

- Modify: `packages/database/src/operations/giving-collect-transfers.ts` (the foundation's seam body).
- Modify: `packages/database/src/operations/collect-transfers.ts`: `releaseWaitingTransfers`, `currentAccount` and `canReceive` learn gift rows.
- Test: `packages/database/test/integration/giving-collect-transfers.test.mjs` (new)

**Interfaces:**

- Consumes: Task 3 (`givingLimitsInForce`, `giftWaitHours`, `giftAllowanceUsedMinor`).
- Produces:
  - `giftTransferKey(giftId: string): string`, returning `'tipme-gift-transfer-' + giftId`.
  - `scheduleGiftTransfer(tx, gift)` (foundation signature) reads the gift row in `tx` (`provider`, `charge_reference`, `verified_at`, `amount_minor`). It throws `'a gift transfer needs its verified time'` if `verified_at` is null; slice 1's `confirmGift` writes it before booking. It locks the organisation row and computes `release_after` as the tips' rule does, with organisation values:
    - `verified_at` while `giftAllowanceUsedMinor + amount <= allowanceMinor`;
    - else `verified_at + giftWaitHours`.

    It inserts one `share` row (`gift_id`, `organisation_id`, `amount_minor = organisationMinor`, status `waiting`, `next_try_at = verified_at`) with `ON CONFLICT DO NOTHING`. A zero share (a 100% fee can't happen; a waived gift has the full amount) inserts nothing.

  - `releaseWaitingTransfers` (signature unchanged; `i.organisationId?: string` added) releases a gift row when either:
    - `release_after <= now`, or
    - **F1:** its organisation's `giving_route = 'direct'`. This is evaluated at the sweep, with no stamp.
  - For gift rows, `currentAccount` is the organisation's receive-only account reference for the row's provider and environment, or the organisation's id on the pretend provider. `canReceive` is Task 7's `collectAccountReady` condition, plus `giving_organisations.status = 'verified'` (a suspended organisation's money waits, call S12). Tip rows are unchanged.

- [ ] **Step 1: Write the failing tests** (`giving-collect-transfers.test.mjs`; a Free You collect organisation with a `matched` mock bank, defaults)
  - `scheduling a gift transfer twice makes one row` (Review Focus 5): `bookGiftPayment` twice gives one `share` row keyed `tipme-gift-transfer-<id>`, with `amount_minor = organisation_minor`.
  - `the first ₦200,000 of gifts has no wait`: a ₦150,000 gift gets `release_after = verified_at`. Then a ₦60,000 gift (crossing the line) gets `verified_at + 24 h`.
  - `the wait halves per clean gift day`: with 1 clean day, `+ 12 h`.
  - `a gift waits for a checked bank`: with no bank, `releaseWaitingTransfers` past the wait releases nothing. After a `matched` bank, it releases it, with `account_reference` = the organisation's id (mock).
  - `a switch to direct releases waiting gifts at once` (Review Focus 5, F1): a gift with `release_after` tomorrow. `UPDATE giving_organisations SET giving_route = 'direct'`, then release now: `ready`. The same on a collect organisation: still `waiting`.
  - `a suspended organisation's gifts wait`.
  - `tip shares release as before`: one tip share, the existing expectations.
- [ ] **Step 2: Run IT.** Expected: FAIL. The seam is a no-op.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run IT on the new file, `packages/database/test/integration/collect-transfers.test.mjs`, `packages/database/test/integration/collect-trust.test.mjs` and `packages/database/test/integration/giving-ledger.test.mjs`, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): schedule each You collect gift's transfer once, after the organisation's wait`

---

### Task 9: Gift transfers: sent, booked and reconciled

**Files:**

- Modify: `packages/database/src/operations/collect-transfers.ts`:
  - `runCollectTransfers`: the per-recipient cap groups by `coalesce(profile_id, organisation_id)`.
  - Claim and send: unchanged calls (`sendCollectTransfer`, `listAccountTransfers`).
  - `finishPaid` / `bookPaid`: a gift row locks the **gift** row (not a tip). It posts `buildCollectTransferPosting({ amountMinor, organisationId })` with `giftId` on the ledger transaction (`operation_type 'collect_transfer'`, key `collect_transfer.<rowId>`). Every tip-only step (refund holds, returns, dispute holds) is skipped for gift rows.
  - Issues name `{ giftId, organisationId }`. The capability prefix is per owner id.
  - Staff paths (`collectTransferForStaff`, `holdCollectTransfer`, `retryCollectTransfer`, `recordReviewTransferPaid`) accept gift rows.
- Modify: `packages/database/src/operations/collect-recon.ts`. `COLLECT_GROUP` becomes `/^tipme-(collect|gift-transfer)-/`, and the subject of a gift row's difference is `{ giftId, organisationId }`.
- Modify: `packages/database/src/operations/collect-ops.ts` (staff transfer list shows the organisation for gift rows), if it reads `tip_id`.
- Test: `packages/database/test/integration/giving-collect-transfers.test.mjs`, `packages/database/test/integration/collect-recon.test.mjs`

**Interfaces:**

- Produces: a paid gift row moves `held_for_recipients(org)` to `provider_clearing` once. `collect_transfers.paid_at` on a gift's share is **the gift's Paid out time on You collect** (§11, Task 14).

- [ ] **Step 1: Write the failing tests**
  - `a released gift transfer is sent and booked once`: `runCollectTransfers` with the pretend provider gives `paid`, one `collect_transfer` ledger transaction with `gift_id`, and the organisation's held balance goes down by the share. A second run sends nothing.
  - `a lost answer is read back by its group, never sent twice` (`markCollectAnswer(key, 'collect-no-reply')`): `unknown`, then `paid` by read-back, with one transfer at the pretend partner.
  - `a refused transfer goes to review with the gift named`: an issue whose subject has `giftId` and `organisationId`.
  - `collect-recon.test.mjs`: `a gift transfer at the partner with no row opens a difference`; a matching one opens none.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement.** Replace Task 1's interim guards with a gift branch.
- [ ] **Step 4: Run both files, IT `collect-transfers.test.mjs`, `collect-reserve.test.mjs` and `tests/integration/collect-transfers-worker.test.mjs` (or the worker's collect transfer test, if named otherwise), Worker unit, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): send and book gift transfers through the You collect machine`

## Where 3a ends

After Task 9 the controller runs the whole gate once (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`) and confirms `git grep -n "SEAM(slice 3)"` is empty. It then opens PR 3a into `dev` once the owner says so, with Tasks 4, 5 and 7's screenshots.

3a stands alone: gifts get their fee from settings, organisations add a checked bank, and held gifts reach the organisation's partner account. Nothing leaves that account yet. 3b branches from `dev` after 3a merges.

---

# Slice 3b: withdrawals, the Settlement view and Paid out

### Task 10: Organisations as a payout owner: ledger lines, owner helpers and their accounts in order (migration 0156)

**Files:**

- Modify: `packages/database/src/schema.ts`:
  - `payouts`: `organisationId` (FK), `payouts_owner` becomes `num_nonnulls(profile_id, business_id, organisation_id) = 1`, plus index `payouts_organisation_created` on `(organisation_id, created_at desc, id desc)` where `organisation_id IS NOT NULL`;
  - `givingAdmins`: `mayWithdraw: boolean('may_withdraw').notNull().default(false)`, check `giving_admins_may_withdraw` `NOT may_withdraw OR role = 'hq_admin'`;
  - the email-code purpose check (~:220) gains `'giving_withdrawal'` at the end of its list (call S15);
  - `feeWaivers` (Task 11b, S17): `organisationId: uuid('organisation_id').references(() => givingOrganisations.id)`. `fee_waivers_account` gains the branch `(scope = 'account' AND kind = 'giving' AND fee = 'withdrawal' AND organisation_id IS NOT NULL AND profile_id IS NULL AND business_id IS NULL)`, and its kind-scope branch adds `AND organisation_id IS NULL`. The person and business branches add `AND organisation_id IS NULL`. Index `fee_waivers_organisation_key` on `(organisation_id, fee, starts_at desc)` where `organisation_id IS NOT NULL`.
- Create: `packages/database/drizzle/0156_giving_withdrawals.sql`.
- Modify: `packages/domain/src/ledger.ts`. `buildPayoutPosting`, `buildUserPayoutFeePosting` and `buildUserPayoutFeeRefundPosting` take `organisationId?`, posting to `organisation_payable(org)`. Exactly one owner, as today.
- Modify: `packages/database/src/operations/owner.ts`. `MoneyOwner` is unchanged. Add:
  ```ts
  /** A payout's owner (Giving phase 2): a person, a business or an organisation. Only the payout path takes it. */
  export type PayoutOwner = MoneyOwner | { organisationId: string };
  export function payoutOwnerOf(row: {
    profileId: string | null;
    businessId: string | null;
    organisationId: string | null;
  }): PayoutOwner;
  export const payoutOwnerColumns: (owner: PayoutOwner) => {
    profileId: string | null;
    businessId: string | null;
    organisationId: string | null;
  };
  export function ownerKind(
    owner: PayoutOwner,
  ): 'person' | 'business' | 'organisation';
  ```
  `ownerOf` keeps throwing `NOT_A_PERSON` for a row with neither profile nor business, so an organisation row can't pass as a person (Review Focus 1).
- Create: `packages/domain/src/giving-settlement.ts` addition: `export const GIVING_WITHDRAWAL_ORDER = ['receive_only', 'merchant'] as const;` (the split's call: receive-only first).
- Create: `packages/database/src/operations/giving-withdraw-routes.ts`:
  ```ts
  /** The organisation's payout routes at one provider, in GIVING_WITHDRAWAL_ORDER; one accountless route at the pretend provider. */
  export function organisationPayoutRoutes(
    db: Database | Tx,
    i: { organisationId: string; provider: PayoutReader },
  ): Promise<Route[]>;
  ```
  Each `Route` has payouts.ts's existing shape, with the destination read by `payment_account_id`.
- Test: `packages/domain/test/ledger.test.mjs`, `packages/database/test/integration/giving-withdraw-schema.test.mjs` (new), `packages/database/test/integration/giving-withdraw-routes.test.mjs` (new), `packages/database/test/unit/owner.test.mjs` (or wherever `ownerOf` is tested)

**Interfaces:**

- Produces: the columns and names above; `PayoutOwner`, `payoutOwnerOf`, `payoutOwnerColumns`, `ownerKind`; `organisationPayoutRoutes`; the ledger builders' `organisationId`. Export `Route` from `payouts.ts` as `PayoutRoute` for this file.

- [ ] **Step 1: Write the failing tests**
  - Ledger: an organisation payout of `100_000n` is debit `organisation_payable(org)` and credit `provider_clearing`, balanced. Two owners at once throw.
  - Owner: `ownerOf refuses an organisation payout and payoutOwnerOf names it` (Review Focus 1).
  - Schema: a payout with an organisation and a profile is refused (`/payouts_owner/`). `may_withdraw` on a `finance` admin is refused (`/giving_admins_may_withdraw/`).
  - Schema: an account-scope `giving` waiver with an `organisation_id` and fee `withdrawal` is accepted; the same with fee `tip`, or with a `profile_id` too, is refused (`/fee_waivers_account/`). Existing person and business waiver rows are still accepted.
  - Routes: with a merchant and a receive-only account (both with destinations), `organisationPayoutRoutes` returns two routes, receive-only first. On the pretend provider, one accountless route.
- [ ] **Step 2: Run Domain and IT.** Expected: FAIL.
- [ ] **Step 3: Implement**, generate, rename to `0156_giving_withdrawals`.
- [ ] **Step 4: Run Domain, the Migration check, IT on the files, IT `packages/database/test/integration/payouts.test.mjs`, and the Task gate.** Expected: "No schema changes", `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): organisations as a payout owner, with their accounts in withdrawal order (0156)`

---

### Task 11: An organisation's withdrawal quote and request

**Files:**

- Modify: `packages/database/src/operations/payouts.ts`:
  - The internal quote and request take `PayoutOwner`. Every `'businessId' in owner` choice there becomes a `switch (ownerKind(owner))`. `git grep -n "'businessId' in owner" packages/database/src/operations/payouts.ts` must be empty after this task.
  - **Parts by account.** `quoteFor` and `readRequestParts` iterate a list of part sources (`{ provider, route, role }`) instead of `reach.providers`. For a person or business it is built as today, one per provider. For an organisation it is `organisationPayoutRoutes` at each configured provider, active first. `committedAtProvider` takes the part's `accountReference` for an organisation (payouts already store `account_reference`). The carrier is found by part index, not by provider.
  - The lock is the organisation row (`giving_organisations FOR UPDATE`). Under it, `mayWithdrawUnderLock(tx, userId, organisationId)` runs.
  - Limits: `organisationWithdrawalRoom` feeds the existing `refuseOverCollectLimits` / `withinCollectLimits`.
  - No partner quote cache for organisations (call S11).
  - Exports `organisationWithdrawalQuote(db, input: QuoteInput & { organisationId: string })` and `requestOrganisationWithdrawal(db, input: RequestInput & { organisationId: string; userId: string })`. The fingerprint is `['withdrawal', 'organisation', organisationId, amount]`.
  - `quoteGate` for an organisation: a suspended organisation is `paused` / `review` (call S12); an open bank review or a bank in its 24 hours is `destination_pending`.
- Modify: `packages/database/src/operations/payout-start.ts` (~:533, ~:602–612). Holds and the lock use `payoutOwnerOf`, with an organisation branch locking `giving_organisations`.
- Modify: the `PAID` / `FAILED` paths in `recordPayoutOutcome` and the fee postings. They post with `...payoutOwnerColumns`-derived owner ids; the outbox payload carries `organisationId`.
- Modify: `packages/database/src/operations/fee-waivers.ts`. `feeWaiverFor` takes `PayoutOwner`. With an organisation it reads the organisation's own rule, then the kind-wide `giving` / `withdrawal` rule (the per-organisation rule itself is Task 11b). `estimateFeeWaiverMonthlyCost` for `giving` / `withdrawal` sums the user fees (and `waived_fee_minor`) of non-FAILED organisation payouts, instead of 0 (§7).
- Create: `packages/database/src/operations/giving-withdraw-limits.ts`:
  ```ts
  /** First cap only while the organisation has never withdrawn and has had a You collect gift (call S10); the daily limit always. Counts non-FAILED payouts' amount + user fee in the Lagos day. */
  export function organisationWithdrawalRoom(
    tx: Database | Tx,
    organisationId: string,
    now: Date,
  ): Promise<{
    firstCapMinor: bigint | null;
    dailyLimitMinor: bigint | null;
    dailyLeftMinor: bigint | null;
  }>;
  /** Owner always; an HQ admin with may_withdraw who isn't lapse-suspended; nobody else. Throws GIVING_WITHDRAW_NOT_ALLOWED. */
  export function mayWithdrawUnderLock(
    tx: Tx,
    userId: string,
    organisationId: string,
  ): Promise<void>;
  ```
- Test: `packages/database/test/integration/giving-withdrawals.test.mjs` (new), `packages/database/test/integration/fee-waivers.test.mjs`

**Interfaces:**

- Consumes: Task 10. `givingLimitsInForce` (Task 3). `organisationPaymentAccounts` (foundation).
- Produces: `organisationWithdrawalQuote` → `WithdrawalQuoteResult` (unchanged type; `ordinalToday` is 1). `requestOrganisationWithdrawal` → `RequestResult` (unchanged). Payout rows carry `organisation_id`, `account_reference` and the part's `destination_id`.

- [ ] **Step 1: Write the failing tests** (`giving-withdrawals.test.mjs`; pretend provider unless stated; an organisation with ₦600,000 owed and held money already transferred)
  - `the owner withdraws to the checked bank`: ₦100,000 gives one `REQUESTED` payout with `organisation_id` and `fee_payer 'user'`, `user_fee_minor 5_000n`, and one `payouts.start` job.
  - `an HQ admin withdraws only when the owner allowed it`: without `may_withdraw`, `GIVING_WITHDRAW_NOT_ALLOWED`; with it, accepted. Finance, a viewer and a branch admin are always refused.
  - `the first withdrawal is capped at ₦500,000 and the day at ₦2,000,000`: ₦500,001 first gives `WITHDRAWAL_FIRST_CAP`. After a ₦500,000 first, the day's room is `200_000_000n - 505_000n`.
  - `a direct-only organisation has no first cap`: no share rows, ₦600,000 is accepted.
  - `two withdrawals at once never overdraw or pass the daily limit` (Review Focus 2): `Promise.all` of owner and admin, each asking ₦400,000 against ₦600,000. One succeeds and one gets `INSUFFICIENT_BALANCE`.
  - `a withdrawal across both accounts is two payouts and one fee, and a failed part comes back` (Review Focus 3):
    - Bachs adapter on a stubbed `fetch`; receive-only balance ₦300,000 and merchant ₦300,000, both seeded with `seedOrganisationAccount` and destinations.
    - ₦450,000 gives two payouts in one group: part 1 on the receive-only reference.
    - The ₦50 is paid by the organisation on the larger part, and the other part's `fee_payer 'tipme'`.
    - `recordPayoutOutcome` FAILED on part 2 leaves the balance at what it was minus part 1.
  - `withdrawals wait while the bank is in review or in its 24 hours`: the quote is `destination_pending`, and the request is refused.
  - `a kind-wide Giving withdrawal waiver makes TipMe pay the fee`: `fee_payer 'tipme'`, `waived_fee_minor 5_000n`.
  - `fee-waivers.test.mjs`: `the Giving withdrawal estimate counts organisation withdrawals` gives `5_000n` per paid one in the window.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both files, then IT `payouts.test.mjs`, `per-provider-balances.test.mjs` (or the per-provider withdrawal suite as named), `business-withdrawals.test.mjs`, `collect-limits.test.mjs` and `payout-start.test.mjs`.** These person and business suites must pass unchanged. Then the Task gate.
  - Expected: `# fail 0`, exit 0. If a suite file name differs, find it with `git grep -ln "requestBusinessWithdrawal\|requestWithdrawal" packages/database/test tests`.
- [ ] **Step 5: Commit** `feat(giving): organisations withdraw across their accounts, one fee, organisation limits`

---

### Task 11b: A withdrawal fee waiver for one organisation (owner decision, 11 Dec)

The existing fee-waiver controls are reused as they are: one table, one serious action, one ops page, one notices job. An organisation becomes a third kind of account for an **account-scope** rule. This is for the withdrawal fee only, since a gift's fee keeps its kind-wide rule (`givingFeeWaiver`). No new mechanism is added.

**Files:**

- Modify: `packages/domain/src/fee-waivers.ts`. `feeWaiverShapeProblem`:
  - an account-scope `giving` rule is allowed when `fee === 'withdrawal'`;
  - with `fee === 'tip'` it answers "A gift's fee has only a kind-wide rule.", replacing today's "Giving has no accounts yet" message.
- Modify: `packages/database/src/operations/fee-waivers.ts`:
  - `FeeWaiverKey`'s account owner becomes `PayoutOwner`. `kindOf` maps an organisation to `'giving'`, and `ownerIs` maps it to `organisation_id`. `keyIs`'s kind scope adds `isNull(feeWaivers.organisationId)`. `toRow`'s `accountId` is `profileId ?? businessId ?? organisationId`.
  - `FeeWaiverSetPayload` gains `organisationId?: string`. It is checked in `checkedFeeWaiverPayload` (exactly one account id, matching `kind`) and named in `feeWaiverTarget` (`fee_waiver:account:giving:<organisationId>:withdrawal`).
  - `setFeeWaiver` refuses an unknown organisation (`GIVING_ORGANISATION_NOT_FOUND`) and writes `organisation_id`.
  - `feeWaiverAccountNames` gains `organisationIds` (the organisations' names).
- Modify: `packages/database/src/operations/fee-waiver-cost.ts`. `FeeWaiverCostInput.owner` becomes `PayoutOwner`. For an organisation, `payoutOwner` is `AND p.organisation_id = <id>` and `tipOwner` matches nothing, because no gift is waived per account.
- Modify: `packages/database/src/operations/serious-actions-registered.ts`, `fee_waiver.set`'s `subjects` (~:824). An `organisationId` payload returns the organisation's owner (`givingOwnerUserId`), so the organisation's own owner can't approve a waiver for it, as for pages and businesses. Change nothing else in the action.
- Modify: `packages/database/src/operations/fee-waiver-notices.ts`. The account notices (the waiver starting, the cover ending) reach the organisation's owner in-app for an organisation rule, with words from `GIVING_SETTLEMENT_COPY.waiver`, which name no partner.
- Modify: `apps/api/src/ops/fee-waivers.controller.ts`:
  - `GET /v1/ops/fee-waivers/organisations/:organisationId` (`fees.manage`), returning the same `OpsAccountFeeWaivers` as the profile and business routes;
  - `POST` accepts `organisationId` through the existing schema.
- Modify: `packages/contracts/src/ops.ts` (or wherever `feeWaiverSetSchema` lives). Add an optional `organisationId` to the existing schema.
- Modify: `apps/web/src/app/ops/plan-fees/waivers/page.tsx`. Organisation rules are listed with the organisation's name, and an organisation can be chosen as the account for a withdrawal-fee rule.
- Modify: `apps/web/src/app/ops/giving/organisations/[organisationId]/org-money-panel.tsx`. A "Withdrawal fee" line shows who pays now and links to the waivers page with the organisation chosen.
- Test: `packages/domain/test/fee-waivers.test.mjs`, `packages/database/test/integration/fee-waivers.test.mjs`, `packages/database/test/integration/giving-withdrawals.test.mjs`, `tests/integration/ops-serious-gating.test.mjs`, `tests/integration/fee-waivers-api.test.mjs` (or the existing fee-waiver API test, as named)

**Interfaces:**

- Consumes: Task 10 (`PayoutOwner`, the `fee_waivers.organisation_id` column) and Task 11 (`feeWaiverFor` in the organisation's quote and request).
- Produces: the same `fee_waiver.set` serious action with an `organisationId` payload. It needs permission `fees.manage` and a second approver, as account waivers do today. A per-account rule needs no cost confirm today (`feeWaiverNeedsCostConfirm` is kind-wide only), and that stays.
- **Audit:** the existing `recordAudit` row, action `fee_waiver.set`, permission `fees.manage`, subject `fee_waiver`. Its change JSON keys on `fee_waiver:account:giving:<organisationId>:withdrawal`. The organisation's own Giving audit gets nothing, as a business's or page's waiver writes only the staff audit.
- **The quote:** a waived organisation's quote has `feePaidBy 'tipme'` and every `feeParts[].feePaidBy 'tipme'`. The request records `fee_payer 'tipme'`, `user_fee_minor 0`, `fee_waiver_id` and `waived_fee_minor 5_000n` on the carrier part only. TipMe books the ₦50 as its own cost when the payout is paid (`buildPayoutFeePosting`). The withdraw sheet (Task 15) shows "Fee ₦0. TipMe pays the ₦50 withdrawal fee."
- **The cost:** the account view's cost (`feeWaiverCost({ owner: { organisationId } })`) counts the waived fees of the organisation's paid withdrawals. The kind-wide Giving withdrawal estimate (Task 11) counts a payout an organisation rule covered at its `waived_fee_minor`, once, as it does for people.

- [ ] **Step 1: Write the failing tests**
  - Domain: `feeWaiverShapeProblem` allows `{ scope: 'account', kind: 'giving', fee: 'withdrawal', hasAccount: true }` and refuses the same with `fee: 'tip'`.
  - `giving-withdrawals.test.mjs`: `one organisation's waiver covers only that organisation`. Grace Assembly has an account rule `payer 'tipme'`; Hope Chapel has none; both are in the same run.
    - Grace's quote: `feePaidBy 'tipme'`. A ₦100,000 request gives `fee_payer 'tipme'`, `user_fee_minor 0`, `waived_fee_minor 5_000n` and the rule's id. When paid, Grace's `organisation_payable` falls by exactly ₦100,000, and one `provider_fee_expense` line of ₦50 is TipMe's.
    - Hope's quote: `feePaidBy 'user'`, with `user_fee_minor 5_000n` and no waiver id.
  - The same file: `an organisation's own rule wins over the kind-wide one`. Kind-wide `tipme` with Grace's own rule `account` gives Grace `user` and Hope `tipme`.
  - The same file: `a waived withdrawal across both accounts has no fee for the organisation`. Every part is `fee_payer 'tipme'`, and only the carrier has `waived_fee_minor 5_000n`.
  - `fee-waivers.test.mjs`:
    - `an organisation's account cost counts only its waived withdrawals`: with Grace waived and Hope not, `feeWaiverCost({ owner: { organisationId: grace } })` gives `cashPaidMinor 5_000n` per paid withdrawal, and Hope's gives `0n`.
    - `the Giving withdrawal estimate counts each organisation withdrawal once`: one waived (Grace) and one not (Hope), both paid in the window, give `10_000n`.
  - Gating: `fee_waiver.set` with an `organisationId` needs `fees.manage` and a second person. Grace's own owner, if also staff, can't approve it.
  - API: `GET .../fee-waivers/organisations/:id` lists Grace's rule. A `POST` for an unknown organisation gives 404.
- [ ] **Step 2: Run Domain and IT on each file.** Expected: FAIL. The table refuses the row, and the payload has no `organisationId`.
- [ ] **Step 3: Implement** as in Files and Interfaces.
- [ ] **Step 4: Run Domain, IT on each file, IT on the existing person and business waiver suites (unchanged), API unit, OpenAPI and docs, Web unit, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): waive the withdrawal fee for one organisation with the existing waiver controls`
- **PR body:** phone and desktop screenshots of the waivers page with an organisation rule, and the money panel's "Withdrawal fee" line.

---

### Task 12: Who may withdraw, and the withdrawal API

**Files:**

- Modify: `packages/database/src/operations/giving-admins.ts`:
  - `setMayWithdraw(db, { organisationId, ownerUserId, adminId, mayWithdraw })`: owner only; the admin must be an open `hq_admin`; Giving audit `giving.may_withdraw_changed`.
  - `listGivingAdmins` returns `mayWithdraw`.
  - A role change away from `hq_admin`, or removal, clears it.
- Modify: `apps/api/src/giving/giving-admins.controller.ts`. `PUT .../admins/:adminId/may-withdraw` `{ mayWithdraw: boolean }`.
- Create: `apps/api/src/giving/giving-withdraw.controller.ts`, added at the end of `giving.module.ts`. Routes under `/v1/giving/organisations/:organisationId/settlement`:
  - `GET quote`;
  - `POST withdrawals/code`: the email code, purpose `giving_withdrawal`;
  - `POST withdrawals`: an `Idempotency-Key` header and body `{ amountMinor, feePaidBy?, emailCode }`. It spends the code, then `requestOrganisationWithdrawal`;
  - `GET withdrawals?cursor`.

  Only those who may withdraw see `quote` and `POST`. Owner, HQ admin and Finance see the list (`GIVING_SETTLEMENT_NOT_ALLOWED` otherwise).

- Create: `packages/database/src/operations/giving-withdraw-codes.ts`. `requestGivingWithdrawalCode` and `spendGivingWithdrawalCode`, using `issueEmailCode` with purpose `giving_withdrawal` and mail type `giving_withdrawal_code`.
- Create: `packages/mail/src/templates/types/giving-withdrawal-code.ts` (`codeMail`: subject "Confirm your organisation's withdrawal", no partner name), registered in the mail template index at its end. Add `'giving_withdrawal_code'` to `mail-failover.ts`'s code list.
- Modify: `packages/contracts/src/giving-settlement.ts` (`organisationWithdrawalRequestSchema`, `OrganisationWithdrawalRow`, `mayWithdrawSchema`), and `packages/contracts/src/giving.ts` only if `GivingAdminRow` must gain `mayWithdraw` (one field; call it out in the PR).
- Test: `packages/database/test/integration/giving-admins.test.mjs`, `tests/integration/giving-withdraw-api.test.mjs` (new), `packages/mail/test/templates.test.mjs`

**Interfaces:**

- Consumes: Task 11.
- Produces: the routes above. `OrganisationWithdrawalRow = { groupId: string; reference: string; createdAt: string; amountMinor: string; feeMinor: string; parts: { amountMinor: string; status: 'requested' | 'processing' | 'paid' | 'failed' }[]; status: 'on_the_way' | 'paid' | 'part_paid' | 'failed' }`. A request with one part has `groupId` = its payout id.

- [ ] **Step 1: Write the failing tests**
  - `giving-admins.test.mjs`:
    - `only the owner allows an HQ admin to withdraw`;
    - `a branch admin can't be allowed` (`INVALID_INPUT`);
    - `changing the admin's role clears it`.
  - `giving-withdraw-api.test.mjs`:
    - `a withdrawal needs a fresh code`: without one, 400 `CODE_INVALID`. With one, 201, and a replay with the same key returns the same payouts.
    - `a code is spent once`.
    - `Finance sees the list but can't withdraw`: 403 `GIVING_WITHDRAW_NOT_ALLOWED`.
    - `a branch admin sees no organisation money`: 403 `GIVING_SETTLEMENT_NOT_ALLOWED`.
    - `with the withdrawals switch off, 409 WITHDRAWALS_SWITCHED_OFF`.
  - Mail: the template renders with no `/bachs/i` and the code.
- [ ] **Step 2: Run IT on both files and the mail test.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, API unit, OpenAPI and docs, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): the owner allows HQ admins to withdraw; the organisation's withdrawal API`

---

### Task 13: Withdrawal sent and failed notices

**Files:**

- Create: `packages/database/src/operations/giving-withdraw-notices.ts`:
  ```ts
  /** In-app and email, once per outcome: to the owner, and to the admin who asked when that isn't the owner. A request in parts is told once every part has settled, as account-mail does. */
  export function tellOrganisationWithdrawalOutcome(
    db: Database,
    sealing: MailSealing,
    i: { payoutId: string; event: 'payout.paid' | 'payout.failed' },
  ): Promise<void>;
  ```
  The request's asker is found from the Giving audit `giving.withdrawal_requested`, which Task 11's request writes with the payout id as subject.
- Modify: `packages/database/src/operations/account-mail.ts`. One line at the start of the `payout.paid` / `payout.failed` branch: when the payout has `organisation_id`, call `tellOrganisationWithdrawalOutcome` and return. Read `organisationId` in the same select. Nothing else changes.
- Modify: `apps/worker/src/handlers/domain-events.ts` only if the analytics branch would misread an organisation payout as a person's. It reads `profileId`, so it already skips one; assert that in a test.
- Modify: `packages/contracts/src/giving-settlement-copy.ts` (notice and email words: "₦100,000 is on its way to your bank ending 1234", "A withdrawal of ₦100,000 didn't go through. It's back in your organisation's balance."). Email templates go in `packages/mail/src/templates/types/giving-withdrawal-outcome.ts`.
- Modify: `apps/web/src/lib/notification-link.ts`. Two cases just before `default`, linking to `/dashboard/giving/settlement?org=<id>`.
- Test: `packages/database/test/integration/giving-withdraw-notices.test.mjs` (new), `apps/web/test/notification-link.test.mjs`, `apps/worker/test/domain-events.test.mjs`

**Interfaces:**

- Consumes: Tasks 11 and 12. The notification kinds from Task 1.

- [ ] **Step 1: Write the failing tests**
  - `a paid withdrawal tells the owner and the admin who asked, once`: two `giving_withdrawal_paid` notifications and two mail rows. Handling the event again adds none.
  - `a request in parts is told once both settle, paid and failed apart` (Review Focus 3): one paid notice for part 1's amount, then one failed notice.
  - `a person's and a business's withdrawal mail is unchanged`.
  - Worker: an organisation payout's `payout.paid` records no `payout_paid_verified` analytics event for a person.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, IT `packages/database/test/integration/account-mail.test.mjs`, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): tell the organisation when a withdrawal is paid or fails`

---

### Task 14: The settlement read model: totals, withdrawals, Paid out and the fee per gift

**Files:**

- Create: `packages/database/src/operations/giving-settlement-view.ts`.
- Modify: `packages/database/src/operations/giving-dashboard.ts`. `giftDetail` adds the fee and the Paid out time through `giftSettlementOf`. Remove the `TODO(O1)` at :45 and the Paid-out half of :291 (the refund half becomes `TODO(slice 4)`).
- Modify: `apps/api/src/giving/giving-dashboard.controller.ts:51` (marker as above). In `giving-withdraw.controller.ts`, add `GET .../settlement` (`organisationSettlement`) and `GET .../settlement/paid-out?from&to` (`paidOutInPeriod`; owner, HQ admin and Finance).
- Modify: `packages/contracts/src/giving-settlement.ts`:
  - `OrganisationSettlement`;
  - `GiftSettlementPart = { feeMinor: string; organisationMinor: string; paidOutAt: string | null; paidOutTo: 'account' | 'bank' | null }`;
  - `type GiftDetailWithSettlement = GiftDetail & { settlement: GiftSettlementPart }`.

  `GiftDetail` itself isn't changed. In `packages/contracts/src/giving.ts`, edit only the comments at :742 and :769 to drop `TODO(O1)` (keep "refund: TODO(slice 4)").

- Test: `packages/database/test/integration/giving-settlement-view.test.mjs` (new), `packages/database/test/integration/giving-dashboard.test.mjs`

**Interfaces:**

- Produces (`@tipme/database`):
  ```ts
  export interface OrganisationSettlementTotals {
    givenMinor: bigint; // successful gifts, all time
    giftFeesMinor: bigint; // their fee_minor
    withdrawalFeesMinor: bigint; // user_fee_minor of non-FAILED organisation payouts
    paidOutMinor: bigint; // amount_minor of PAID organisation payouts
    pending: {
      heldMinor: bigint;
      inAccountMinor: bigint;
      inWithdrawalMinor: bigint;
    };
  }
  export function organisationSettlement(
    db: Database | Tx,
    i: { organisationId: string; seat: GivingSeat },
  ): Promise<
    | {
        scope: 'organisation';
        totals: OrganisationSettlementTotals;
        differences: { kind: string; openedAt: Date }[];
      }
    | { scope: 'branch'; givenMinor: bigint; giftFeesMinor: bigint }
  >;
  export function giftSettlementOf(
    db: Database | Tx,
    giftId: string,
  ): Promise<{
    feeMinor: bigint;
    organisationMinor: bigint;
    paidOutAt: Date | null;
    paidOutTo: 'account' | 'bank' | null;
  }>;
  export function paidOutInPeriod(
    db: Database | Tx,
    i: { organisationId: string; from: Date; to: Date },
  ): Promise<bigint>;
  ```
- The rules (call S8):
  - `heldMinor` is the organisation's `held_for_recipients` balance.
  - `inWithdrawalMinor` is `REQUESTED`/`PROCESSING` organisation payouts (amount + user fee).
  - `inAccountMinor = organisation_payable − held − inWithdrawal`, floored at 0.
  - **The totals add up, all time:** `given − giftFees − withdrawalFees = paidOut + held + inAccount + inWithdrawal`.
  - **Paid out on a gift:**
    - You collect: its share's `paid_at`, `paidOutTo 'account'`.
    - Direct: the first moment PAID payouts drawn on the merchant account (by `account_reference`), in `paid_at` order, cover the direct gifts' `organisation_minor` up to and including this gift, in `verified_at` order (first in, first out), `paidOutTo 'bank'`.
    - Otherwise null.
  - `differences` are open issues whose subject names the organisation, of the collect transfer and payout kinds. Kinds only, never partner words.
  - Branch admins get `scope 'branch'`: given and fees for their branch only.
  - Viewers get `GIVING_SETTLEMENT_NOT_ALLOWED` (call S9).

- [ ] **Step 1: Write the failing tests**
  - `the totals add up`: three collect gifts (₦100,000 Free, ₦50,000, ₦20,000), two transferred, one ₦60,000 withdrawal paid, one ₦10,000 requested. Check each total and the identity above.
  - `a collect gift is paid out when its transfer lands`.
  - `direct gifts are paid out first in, first out`: three direct gifts (seeded `successful`, `route 'direct'`, with `organisation_payable` credits written as slice 2's `bookDirectGift` would) and one paid merchant withdrawal covering the first two. The first two have `paidOutAt` = that payout's `paid_at`; the third is null.
  - `a branch admin sees only their branch's given and fees`. `a viewer sees no settlement`.
  - `the fee per gift is in the gift detail`: `giftDetail(...).settlement.feeMinor === '300000'` for ₦100,000 Free.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, API unit, OpenAPI and docs, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): settlement totals, Paid out per gift and the fee per gift`

---

### Task 15: The Settlement view, Withdraw, the Paid out card and step, and who may withdraw

**Files:**

- Create: `apps/web/src/app/dashboard/giving/settlement/page.tsx` and `settlement-view.tsx`, inside `GivingMoneyPage`. The view has:
  - **Totals** in the order Given, Fees (gift fees, then withdrawal fees), Paid out, Pending (held, in the account, on its way);
  - a **Withdraw** button for those who may withdraw;
  - **Withdrawals**: reference, date, amount, fee, status, and both lines when in parts;
  - **Differences**, only when there are any: "We're checking a difference between our records. We'll tell you when it's sorted." Never "safe" or "protected" (the copy ban);
  - Refunds and disputes: not shown until slice 4 (call S14).
- Create: `apps/web/src/app/dashboard/giving/settlement/withdraw-sheet.tsx`. The person's withdraw flow, reused in look and states: amount, the ₦50 fee line, what reaches the bank, the code step, and the limits' words. Model it on the business withdraw sheet. With `feePaidBy 'tipme'` (Task 11b), the fee line reads "Fee ₦0. TipMe pays the ₦50 withdrawal fee." and the whole amount reaches the bank.
- Modify: `apps/web/src/app/dashboard/giving/giving-shell.tsx`. A "Settlement" nav link next to Plan, for the owner, HQ admin, Finance and branch admins.
- Modify: `apps/web/src/app/dashboard/giving/overview.tsx`. The **Paid out** card (`paidOutInPeriod` through `GET .../settlement/paid-out?from&to`), shown apart from the gift totals, linking to Settlement. Remove the `TODO(O1)` at :96 and :257.
- Modify: `apps/web/src/app/dashboard/giving/gifts/[giftId]/gift-view.tsx`:
  - the timeline gains **Paid out**: "Sent to your organisation's account" (You collect) or "Paid to your bank" (direct), with the time;
  - a fee line, "Fee ₦3,000 · To your organisation ₦97,000";
  - remove the `TODO(O1)` at :139 and keep :149 (refunds).
- Modify: `apps/web/src/lib/giving/dashboard-period.ts:91` (drop the marker; add the Paid out step to its helper if it builds the timeline).
- Modify: `apps/web/src/app/dashboard/giving/sections/admins.tsx`. For the owner, a "Can withdraw" switch on each HQ admin.
- Modify: `apps/web/src/lib/giving/giving-settlement-api.ts`, and `packages/contracts/src/giving-settlement-copy.ts` (every word above). In `packages/contracts/src/copy.ts:809`, edit only the comment: drop the Paid-out part of `TODO(O1)`, keep the refund part as `TODO(slice 4)`.
- Test: `apps/web/test/giving-settlement-view.test.mjs` (new, pure helpers: totals order, statuses, the fee line), `packages/contracts/test/giving-copy.test.mjs`

**Interfaces:**

- Consumes: Tasks 12 and 14.

- [ ] **Step 1: Write the failing tests**
  - `settlementRows(totals)` returns the labels in the order Given, Fees, Paid out, Pending.
  - `withdrawalStatusWords('part_paid')` is "Part paid, part back in your balance".
  - `feeLine({ feeMinor: '300000', organisationMinor: '9700000' })` gives "Fee ₦3,000 · To your organisation ₦97,000".
  - The copy ban covers `GIVING_SETTLEMENT_COPY`, and no string contains "safe" or "protected".
- [ ] **Step 2: Run Web unit and Contracts.** Expected: FAIL.
- [ ] **Step 3: Implement.** Read `docs/design/DESIGN-CONSTITUTION.md` first. Flat buttons, the `#0b0b0b` primary (redesign #423). Every amount comes from the API; the web never computes a fee.
- [ ] **Step 4: Run Web unit, Contracts, `pnpm --filter @tipme/web build`, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): the Settlement view, Withdraw, and Paid out on the Giving view and each gift`
- **PR body:** phone and desktop screenshots of:
  - Settlement (owner; a branch admin's view);
  - the withdraw sheet at the amount, code and done steps, plus one refusal (first-withdrawal cap);
  - the Giving view's Paid out card;
  - a gift with the Paid out step and fee line, on each route;
  - Admins with "Can withdraw".

---

### Task 16: The Pro settlement report

**Files:**

- Modify: `packages/contracts/src/giving.ts:689`. `GIVING_REPORT_KINDS` becomes `['summary', 'category', 'branch', ...GIVING_SETTLEMENT_REPORT_KINDS]`, and the `TODO(O1)` comment goes. `GIVING_SETTLEMENT_REPORT_KINDS = ['settlement'] as const` lives in `giving-settlement-copy.ts`.
- Modify: `packages/database/src/operations/giving-reports.ts` (remove the `TODO(O1)` at :28). `givingReport` for `settlement` returns, for the period:
  - Given, gift fees, withdrawal fees and Paid out;
  - the closing Pending at the period's end;
  - one row per withdrawal: reference, asked, paid, amount, fee, status.
- Modify: `apps/api/src/giving/reports/report-data.ts:7` and `apps/api/src/giving/giving-reports.controller.ts:52`. The settlement report is Pro only; owner, HQ admin and Finance only; never for a branch admin. Drop the markers.
- Modify: `apps/web/src/app/dashboard/giving/reports/reports-view.tsx:39` and `packages/contracts/src/copy.ts:961`. The new report row; drop the markers.
- Test: `packages/database/test/integration/giving-reports.test.mjs`, `tests/integration/giving-reports-api.test.mjs`

**Interfaces:**

- Consumes: Task 14 (`organisationSettlement`'s rules for the closing figures).

- [ ] **Step 1: Write the failing tests**
  - `the settlement report lists the period's withdrawals and adds up`.
  - `a Free organisation can't get it` (`GIVING_PRO_REQUIRED`).
  - `a branch admin can't get it`.
  - PDF and Excel both render; the Excel has the withdrawal rows.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement**, reusing the report renderers as they are.
- [ ] **Step 4: Run them, API unit, Web unit, OpenAPI and docs, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): the Pro settlement report`
- **PR body:** phone and desktop screenshots of Reports with the settlement row, and the first page of the PDF.

---

### Task 17: End to end, the runbook and the owner's sandbox check

**Files:**

- Create: `tests/e2e/giving-settlement.spec.ts`, on the pretend provider. Run locally only with `pnpm exec eslint tests/e2e/giving-settlement.spec.ts && pnpm typecheck`; CI's `e2e-burn-in` runs it 5 times. The scenario:
  1. The owner adds a bank (pretend name match, code from the test mailbox).
  2. A giver gives ₦150,000 on You collect.
  3. The worker sends the transfer.
  4. The owner withdraws ₦100,000 with a code.
  5. Settlement shows the totals adding up, and the gift shows Paid out.
- Modify: `tests/e2e/giving-dashboard.spec.ts:16` and `tests/e2e/giving-reports.spec.ts:9`. Drop the `TODO(O1)`; look for the Paid out card and the settlement report row.
- Create: `docs/runbooks/giving-settlement-sandbox-check.md` and `scripts/giving-settlement-sandbox.mjs` with `scripts/giving-settlement-sandbox.test.mjs`. The owner's steps on sandbox:
  1. make the receive-only account;
  2. add a bank;
  3. one gift transfer;
  4. one withdrawal.

  `--dry-run` prints each call with its idempotency key and sends nothing. The agent runs only the test and `--dry-run` with a stubbed `fetch`.

- Modify: `docs/runbooks/admin-roles.md`. At the end of the table: the Giving `may_withdraw` rule (owner sets; HQ admins only), and that `giving_bank_name.approve` uses `bank_names.review`.
- Test: `node --test scripts/giving-settlement-sandbox.test.mjs`

- [ ] **Step 1: Write the failing test.** `--dry-run sends nothing and names every key`: with `fetch` stubbed to throw, the script exits 0 and prints `tipme-org-acct-`, `tipme-gift-transfer-` and a withdrawal key.
- [ ] **Step 2: Run it.** Expected: FAIL (no script).
- [ ] **Step 3: Implement** the script, the runbook and the e2e spec.
- [ ] **Step 4: Run the script test, the E2E spec's local check, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `test(giving): settlement end to end; docs: the owner's sandbox check`

## After Task 17

The controller runs the whole gate once and confirms `git grep -n "TODO(O1)"` lists only the verification-documents markers (`giving-settings.ts`, `ops/giving/settings/page.tsx`, `ops/giving/verifications/page.tsx`, the ops organisation page, `contracts/src/giving.ts:963`). It then opens PR 3b into `dev` once the owner says so, with Tasks 15 and 16's screenshots.

## Integration tests for whichever slice merges second (not this plan's tasks)

Split §4: these only exist once slices 2 and 3 are both on `dev`. **The second to merge adds them** in `tests/integration/giving-route-settlement.test.mjs`, each driving the real `giving_route.switch` serious action:

1. **A switch to You collect is refused by a real `collectAccountReady`.** The organisation has no checked bank, so the refusal is "the new route isn't ready". Adding a `matched` bank lets the switch through.
2. **A switch to direct releases held money through slice 3's due rule.** Gifts waiting out their wait become `ready` on the next `releaseWaitingTransfers` and go to the receive-only account.
3. **A withdrawal spans a real merchant account.** The merchant account is made by slice 2's onboarding, not the fixture. The bank is added again so it reaches both accounts (call S2). The request is two payouts in drain order with one organisation fee.

If slice 3 merges second, add them as one more task after Task 17, under the same TDD steps.

## Calls made (Claude's; the spec leaves these open)

| #   | Call                                                                                                                                                                                                                                                                                                                                                               | What it costs if wrong                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1  | **Two PRs.** 3a (Tasks 1–9: settings, bank, readiness, transfers; migration 0155) and 3b (Tasks 10–17 with 11b: withdrawals, Settlement view, report; migration 0156). 3a moves money only TipMe → the organisation's partner account.                                                                                                                             | A reviewer sees transfers before withdrawals; money can sit in the organisation's account on staging until 3b ships.                                                           |
| S2  | **One bank row per partner account** (`payout_destinations.payment_account_id`). Saving the bank registers it on every account the organisation has. A merchant account made later (slice 2) needs the owner to add the bank again; until then its part shows the existing "add your bank details again".                                                          | One extra step for an organisation after a first switch to direct. The other way (copying the bank to a new account) is impossible: TipMe never keeps the full account number. |
| S3  | **The receive-only account is made when the owner first saves the bank, whatever the route**, after the name check and before the bank is registered.                                                                                                                                                                                                              | Direct-only organisations get a light account they may never use. In return, a later switch to You collect needs no new step.                                                  |
| S4  | **The bank can be added only once the organisation is verified**, using the approved registered name. Get-ready gains a "bank" step after "verified".                                                                                                                                                                                                              | A church waits for verification before adding its bank. Letting it add earlier risks checking against a name staff later correct.                                              |
| S5  | **The organisation name rule:** filler words dropped (`the`, `of`, `ltd`, `trustees`, ...). Equal sets match; a shared word of 3+ letters or initials (RCCG) is partial; else none.                                                                                                                                                                                | Too strict sends more banks to staff (the safe side). Too loose lets a near-name bank through. The list is one constant, and a partial always reaches a person.                |
| S6  | **A partial match holds transfers too, not only withdrawals**, and keeps the page from taking new You collect gifts, because §5.2's "ready" needs a bank that passed.                                                                                                                                                                                              | A church with a near-name bank can't take You collect gifts until staff decide (hours). Direct gifts are unaffected.                                                           |
| S7  | **A clean gift day** is a completed Lagos day with a successful gift. Bad events are a suspension or a refused bank-name review; slice 4 adds refunds and disputes (`SEAM(slice 4)`).                                                                                                                                                                              | Until slice 4, a church with chargebacks still sees its wait shrink. Nothing is refundable in this slice, so none can happen.                                                  |
| S8  | **Settlement totals are all time**, so they add up: Given − Fees (gift and withdrawal, shown apart) = Paid out (PAID withdrawals to the bank) + Pending (held, in the account, on its way). The Paid out card and the report use periods.                                                                                                                          | A church wanting "this month's" totals uses the Pro report. A per-period Pending would not add up.                                                                             |
| S9  | **Viewers don't see organisation money.** §11 names the owner, HQ admin and Finance; §8 mentions Viewers. §11 is the narrower reading. Branch admins see their branch's given and fees.                                                                                                                                                                            | The owner may want Viewers to see it: one line in `organisationSettlement`'s seat check.                                                                                       |
| S10 | **The first-withdrawal cap applies only to an organisation that has had a You collect gift**, and only to its first withdrawal. The daily limit applies on both routes and counts amount plus fee, as the individuals' limit does.                                                                                                                                 | A direct-only church's first withdrawal isn't capped by TipMe. Its money came through its own partner account, under the partner's limits (§7 "Direct route").                 |
| S11 | **No partner quote cache for organisations.** Each Settlement visit reads each account once.                                                                                                                                                                                                                                                                       | More partner reads (there are few organisations). Adding the cache later is one key shape.                                                                                     |
| S12 | **A suspended organisation's transfers and withdrawals wait** (quote `paused`/`review`). Its gifts already stop at the page.                                                                                                                                                                                                                                       | A wrongly suspended church waits for its money until staff lift the suspension.                                                                                                |
| S13 | **Limit bounds:** daily ₦10,000–₦50,000,000; first cap from the minimum withdrawal to the daily limit; allowance ₦0–₦50,000,000; wait 0–168 h.                                                                                                                                                                                                                     | Staff can't set a value outside them without a code change.                                                                                                                    |
| S14 | **No refunds or disputes section in Settlement until slice 4.** The view shows what exists.                                                                                                                                                                                                                                                                        | §11's list is incomplete until slice 4 ships; nothing is hidden, since there is nothing to show.                                                                               |
| S15 | **The withdrawal's fresh code is an email code with its own purpose** (`giving_withdrawal`) and its own email ("Confirm your organisation's withdrawal"). The bank code's email talks about bank accounts.                                                                                                                                                         | One shared `schema.ts` line (the purpose check). If slice 2 also adds a purpose, the second to merge keeps both.                                                               |
| S16 | **Giving fee rate changes have no "large change" confirm** (unlike tip plan rates), and apply to gifts started after them. The per-organisation fee goes in the staff audit only, not the organisation's log.                                                                                                                                                      | The second approver is the guard. The organisation sees the fee on each gift.                                                                                                  |
| S17 | **Owner decision (11 Dec 2026), replacing Claude's call:** staff can waive the withdrawal fee for one organisation, as well as for all of them. The existing account-scope waiver is extended to organisations (`fee_waivers.organisation_id`, withdrawal fee only), under the same `fee_waiver.set` serious action, `fees.manage` and second approver (Task 11b). | Not a call. A per-organisation _gift_ fee waiver is still kind-wide only; the per-organisation fee (`giving_fee.set`) covers that need.                                        |
| S18 | **The gift timeline's Paid out follows §11 literally**: You collect when its transfer lands ("Sent to your organisation's account"), direct when withdrawals cover it first in, first out ("Paid to your bank"). The Paid out card and totals count money paid to the bank.                                                                                        | On You collect a gift can read "Sent" while the money is still in the organisation's partner account. The words say where it went.                                             |

## Changes needed in the foundation plan or the split

- **Foundation: none.** Its Interfaces fit as they are:
  - `scheduleGiftTransfer`'s gift input lacks provider, charge reference and verified time, but the body reads them from the gift row in the same transaction.
  - `collectAccountReady`'s `provider` may be an adapter name (`bachs-sandbox`); the body normalises it.
- **Split: two shared files it doesn't name.** Slice 3 edits both only at fixed points. Please add them to split §2's shared table:
  - `packages/database/src/operations/account-mail.ts`: one early-return line in the payout branch (Task 13). Slice 2's switch email, if it goes here, should be a separate branch.
  - `apps/api/src/http/api-exception.filter.ts`: slice 3's codes at the end of each map; slice 2's after the existing Giving codes.
- **Split: the per-organisation fee waiver (Task 11b) touches files the split doesn't name.** None of them is slice 2's, and slice 2 has no reason to edit them. Slice 3 asks to own them for this change:
  - `packages/domain/src/fee-waivers.ts` (`feeWaiverShapeProblem`);
  - `packages/database/src/operations/fee-waiver-notices.ts`;
  - `apps/api/src/ops/fee-waivers.controller.ts`;
  - `apps/web/src/app/ops/plan-fees/waivers/page.tsx`;
  - the contracts file holding `feeWaiverSetSchema`;
  - `fee_waiver.set`'s `subjects` in `packages/database/src/operations/serious-actions-registered.ts`. That file is shared in spirit, since the foundation calls both slices' registrations from it. The edit is inside one existing action, not at the registration calls.
- **Small edits in shared contract files, comments and one list only:**
  - `packages/contracts/src/giving.ts`: comments at :617, :742, :769 and :689, `GIVING_REPORT_KINDS` spread, and possibly `mayWithdraw` on the admin row;
  - `packages/contracts/src/copy.ts`: comments at :809 and :961.

## Collision risk with slice 2

| Where                                                                                    | Risk    | Why                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.ts` `givingOrganisations` (`custom_fee_bps`) and `givingAdmins` (`may_withdraw`) | low     | Columns inside phase 1 tables that neither slice owns. Slice 2 only writes `giving_route` and adds new tables after `givingGifts`.                                                  |
| `schema.ts` email-code purpose check (~:220)                                             | low     | One inline list; slice 2 has no user code.                                                                                                                                          |
| Migration numbers `0155` (and `0156`) and `drizzle/meta`                                 | certain | Both slices start at 0155. The second to merge renumbers by split §3. Generated files are never hand-merged.                                                                        |
| `giving.module.ts`, `ops.module.ts`, `database/src/index.ts`, `domain/src/index.ts`      | low     | Slice 3 appends at the end of each list; keep both lines.                                                                                                                           |
| `api-exception.filter.ts`, `errors.ts`, `notification-link.ts`                           | low     | Fixed insertion points (end / before `default`).                                                                                                                                    |
| Ops organisation page, `dashboard/giving/page.tsx`, `giving-shell.tsx`                   | low     | One mount each at the split's points.                                                                                                                                               |
| `serious-actions-registered.ts` (`fee_waiver.set` subjects), `schema.ts` `feeWaivers`    | low     | One existing action's `subjects` and one existing table's checks. Slice 2 adds its own actions in its own file and doesn't touch fee waivers.                                       |
| `account-mail.ts`                                                                        | medium  | Not in the split. If slice 2 puts its switch email in the same branch area, a textual conflict is likely, though in different branches.                                             |
| `contracts/src/giving.ts` comments and `GIVING_REPORT_KINDS`                             | low     | Slice 2 has no reason to touch these lines.                                                                                                                                         |
| `mock-provider.ts`, `bachs/**`, `webhook.service.ts`, `issues.ts`                        | none    | Slice 3 doesn't edit them. The pretend provider already moves money to any account reference, so organisations need no new pretend call.                                            |
| Behaviour: `giftFeeRatesFor` and `collectAccountReady` change under slice 2's tests      | medium  | Slice 2 tests that start collect gifts or switch to collect on a fixture with no bank will see `account_not_ready` once 3a lands. Seed a bank with `seedOrganisationBank` (Task 7). |
