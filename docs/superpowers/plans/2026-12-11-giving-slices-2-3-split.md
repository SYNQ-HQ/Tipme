# Giving phase 2: who owns what in slices 2 and 3

Slices 2 and 3 are built at the same time, in two worktrees, after the foundation (`2026-12-11-giving-org-accounts-foundation.md`) merges into `dev`. This file says which files each slice may edit, where the two slices meet, and what the foundation gives both. Spec: `docs/superpowers/specs/2026-12-09-giving-phase2-money-design.md`.

- **Slice 2:** the direct route on the real partner (§5.1), and route switching with a second approver (§6). It also covers the default route as a staff setting (P2-2) and the settings line saying how gifts reach the organisation (§11).
- **Slice 3:** fee settings and the per-organisation fee (§7), organisation limits and the release wait (§7), and settlement details with the bank-name check (§8). It also covers the receive-only account, gift transfers TipMe → organisation, withdrawals (both accounts, `may_withdraw`, ₦50), the Settlement view and the Paid out step (§11).
- **In neither slice:** refunds and disputes (slice 4), opening `bachs-live` to gifts (needs P2-9's agreement on file), and Giving Pro live.

## 1. What the foundation gives both slices

| Interface                                                                                                                                                     | File                                                                     | Who fills it                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `payment_accounts.organisation_id`. At most one merchant (`receive_only false`) and one receive-only account per organisation, provider and environment       | migration `0154`                                                         | slice 2 creates merchant rows; slice 3 receive-only rows                                                                    |
| `organisationPaymentAccounts(db, { organisationId, provider }) → { merchant, receiveOnly }`                                                                   | `operations/giving-accounts.ts`                                          | read by both, edited by neither                                                                                             |
| `findPaymentAccountByReference` returns `{ profileId, businessId, organisationId }`                                                                           | `operations/payment-accounts.ts`                                         | read by both                                                                                                                |
| `routeAccountReady(db, { organisationId, route, provider })`. The page, `startGift` and slice 2's switch refusal ("the new route isn't ready", §6) all use it | `operations/giving-account-readiness.ts`                                 | edited by neither                                                                                                           |
| `directAccountReady(db, { organisationId, provider })`, stub `true`                                                                                           | `operations/giving-direct-account.ts`                                    | **slice 2**: merchant account ACTIVE and charges enabled (§5.1)                                                             |
| `collectAccountReady(db, { organisationId, provider })`, stub `true`                                                                                          | `operations/giving-collect-account.ts`                                   | **slice 3**: receive-only account exists, bank passed the name check (§5.2)                                                 |
| `giftFeeRatesFor(db, { organisationId, now }) → { freeBps, proBps, customBps }`. `priceGift` takes `customBps`                                                | `operations/giving-fee-rates.ts`                                         | **slice 3**                                                                                                                 |
| `bookDirectGift(tx, gift, actualProviderFeeMinor)`, stub `{ booked: false }`                                                                                  | `operations/giving-direct-money.ts`                                      | **slice 2**. It must credit `organisation_payable(org)` with `organisation_minor`, which slice 3's withdrawals debit        |
| `scheduleGiftTransfer(tx, gift)`, stub no-op. Called on every collect booking, so it must be idempotent                                                       | `operations/giving-collect-transfers.ts`                                 | **slice 3**                                                                                                                 |
| `GiftCollection.start` input carries `organisationId` and `feeMinor` (TipMe's platform fee)                                                                   | `operations/giving-collection.ts`                                        | slice 2's direct collection uses them                                                                                       |
| Permissions `giving.route` and `giving.fees`, owner only                                                                                                      | `contracts/ops-catalogue.ts` and `0154`                                  | slice 2 maps `giving_route.switch` → `giving.route`; slice 3 maps `giving_fee.set` and its settings actions → `giving.fees` |
| Per-slice lists: serious actions (+ words, permission), Giving audit actions (+ words), notification kinds, issue kinds, copy                                 | `contracts/giving-route-copy.ts` / `contracts/giving-settlement-copy.ts` | each slice its own                                                                                                          |
| Per-slice DTO and zod modules                                                                                                                                 | `contracts/giving-route.ts` / `contracts/giving-settlement.ts`           | each slice its own                                                                                                          |
| Serious-action registration: `registerGivingRouteActions()` / `registerGivingSettlementActions()`                                                             | `operations/serious-actions-giving-route.ts` / `-settlement.ts`          | each slice its own                                                                                                          |
| Gating test fixtures: `givingRouteWired(ctx)` / `givingSettlementWired(ctx)`                                                                                  | `tests/integration/serious-gating-giving-route.mjs` / `-settlement.mjs`  | each slice its own                                                                                                          |
| Test fixture `seedOrganisationAccount(pool, organisationId, { receiveOnly, status, provider, environment, reference })`                                       | `packages/database/test/integration/giving-fixtures.mjs`                 | both use it; slice 3 seeds merchant accounts with it instead of waiting for slice 2                                         |

**Contracts between the slices**, so that each can test without the other:

- **The switch releases held money (§6).** Slice 2 only flips `giving_organisations.giving_route` and records the switch. Slice 3's due rule says: a `collect` gift whose organisation's `giving_route` is `direct` has no release wait (foundation call F1). Slice 3 tests this by setting `giving_route = 'direct'` directly.
- **One balance across two accounts (§6).** Slice 3 owns it. Slice 3's call: the withdrawal order is **receive-only account first, then merchant**. It is one constant in slice 3's code, and the cost if wrong is more two-part withdrawals after a switch. Slice 3 seeds the merchant account with the fixture.
- **Ready to switch to You collect.** This is whatever slice 3's `collectAccountReady` says. Until slice 3 merges, it answers `true` on staging (slice 1 Q1).

## 2. Files each slice may edit

**Naming rule for new files.** Slice 2's new files start `giving-route` or `giving-direct`. Slice 3's start `giving-settlement`, `giving-collect`, `giving-fee`, `giving-limit` or `giving-withdraw`. This applies in `packages/database/src/operations/`, `packages/domain/src/`, `apps/api/src/giving/`, `apps/api/src/ops/` and `apps/web/src/lib/giving/`. A new file outside this rule needs the other builder's nod first.

### Slice 2 only

- Every new `giving-route*` and `giving-direct*` file. That includes the `giving_route_switches` table and the switch serious action.
- `operations/giving-direct-account.ts`, `operations/giving-direct-money.ts` (seam bodies).
- `operations/giving-settings.ts`, `apps/web/src/app/ops/giving/settings/page.tsx` and the `giving_settings` table (the default route, P2-2). Slice 3 puts its fee and limit settings in **its own** tables and pages (`ops/giving/fees`, `ops/giving/limits`), modelled on `plan_fee_rates` and `collect_settings`.
- `operations/giving-organisations.ts` `registerOrganisation` (it reads the default route setting).
- `apps/api/src/giving/gift-collection.provider.ts` (wiring the direct route on `mock` and `bachs-sandbox`; `bachs-live` stays unchosen).
- `packages/payments/src/bachs/**` and `packages/payments/src/mock/**`, for organisation merchant accounts, onboarding and charges on an organisation's account.
- `apps/web/src/app/dashboard/giving/sections/settings.tsx` (the route line), plus a new `sections/route.tsx` for the partner-account onboarding card.
- `packages/domain/src/ledger.ts`: no edit. The direct gift posting goes in a new `packages/domain/src/giving-direct.ts`.

### Slice 3 only

- Every new `giving-settlement*`, `giving-collect*`, `giving-fee*`, `giving-limit*` and `giving-withdraw*` file.
- `operations/giving-collect-account.ts`, `operations/giving-fee-rates.ts`, `operations/giving-collect-transfers.ts` (seam bodies).
- `operations/collect-transfers.ts`, `collect-recon.ts`, `collect-reserve.ts`, and the `collect_transfers` table (gift keys `tipme-gift-transfer-<giftId>`, `tip_id`/`profile_id` nullable, an `organisation_id`/`gift_id` owner check).
- `operations/payouts.ts`, `payout-start.ts`, `payout-destinations.ts`, `payout-providers.ts`, `withdrawal-allocation` (domain), and the `payouts` and `payout_destinations` tables (`organisation_id`).
- `operations/bank-name-reviews.ts` and the `collect_bank_name_reviews` table (the "organisation" kind of row).
- `operations/fee-waivers.ts` / `fee-waiver-cost.ts` (the Giving cost estimate stops returning 0).
- `packages/domain/src/ledger.ts` (payout lines for an organisation owner).
- `giving_admins.may_withdraw`, `operations/giving-admins.ts`, `apps/web/src/app/dashboard/giving/sections/admins.tsx`.
- Verification's settlement-details step: `operations/giving-verification.ts`, `apps/web/src/lib/giving/get-ready.ts`, `apps/web/src/app/dashboard/giving/get-ready.tsx`, `sections/verification*.tsx`.
- The Settlement view and the Paid out card: new `apps/web/src/app/dashboard/giving/settlement/**`, `overview.tsx`, `money-page.tsx`, `operations/giving-dashboard.ts`, `operations/giving-reports.ts`, and `apps/web/src/app/ops/giving/layout.tsx` (new ops nav links).
- `organisations.custom_fee_bps` on `giving_organisations` (its own migration).

### Shared touch-points (both may edit; how to avoid a conflict)

| File                                                                                                                            | Slice 2 edits                                                                                               | Slice 3 edits                                                                                       | Rule                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/database/src/schema.ts`                                                                                               | new tables at the end of the Giving block                                                                   | new tables after slice 2's anchor, new columns on its own tables                                    | Slice 2 appends after `givingGifts`; slice 3 appends at the very end of the file. Neither edits the other's tables.                   |
| `packages/database/src/index.ts`, `apps/api/src/giving/giving.module.ts`, `apps/api/src/ops/ops.module.ts`, worker job registry | one line per new module or controller                                                                       | the same                                                                                            | Slice 2 inserts directly after the `giving-money` / last Giving line; slice 3 at the end of the list. Keep both lines when resolving. |
| `apps/api/src/webhooks/webhook.service.ts`                                                                                      | account-event path for organisation merchant accounts (the `SEAM(slice 2)` line), direct gift charge events | payout or transfer events for organisation accounts, only if the existing paths don't already match | Slice 3 avoids this file if it can: the payout path already accepts organisation accounts.                                            |
| `packages/database/src/operations/issues.ts`                                                                                    | the `SEAM(slice 2)` lines (organisation account issues)                                                     | new detectors at the end of the detector list                                                       | Different functions.                                                                                                                  |
| `packages/contracts/src/errors.ts` (API error codes)                                                                            | `GIVING_ROUTE_*`                                                                                            | settlement and withdrawal codes                                                                     | Each slice adds one block under its own `// Giving slice N` comment: slice 2 after the existing Giving codes, slice 3 at the end.     |
| `apps/web/src/lib/notification-link.ts`                                                                                         | new `case`s right after `giving_more_needed`                                                                | new `case`s just before `default`                                                                   | As stated.                                                                                                                            |
| `apps/web/src/app/ops/giving/organisations/[organisationId]/page.tsx`                                                           | mounts `<OrgRoutePanel organisationId>` after the facts section                                             | mounts `<OrgMoneyPanel organisationId>` at the end                                                  | Each panel lives in its own component file and fetches **its own** endpoint. Neither extends `OpsGivingOrganisationDetail`.           |
| `apps/web/src/app/dashboard/giving/page.tsx` / `giving-shell.tsx`                                                               | mounts `sections/route.tsx`                                                                                 | adds the Settlement nav link and mounts the bank section                                            | Slice 2 mounts next to Settings; slice 3 next to Plan.                                                                                |
| `docs/runbooks/admin-roles.md`, `docs/runbooks/settings-and-switches.md`                                                        | rows after `giving.verify`; a "Giving routes" subsection                                                    | rows at the end of the table; a "Giving fees and limits" subsection                                 | As stated.                                                                                                                            |
| `packages/contracts/test/ops-catalogue.test.mjs`                                                                                | none needed (the counts read the slice lists)                                                               | the same                                                                                            |                                                                                                                                       |
| Generated: OpenAPI output, `docs` generated pages, `packages/database/drizzle/meta/*`, `pnpm-lock.yaml`                         | regenerate                                                                                                  | regenerate                                                                                          | **Never hand-merge.** The second to merge takes the first's version, then reruns the generator.                                       |

**List values with a database check** (permissions, notification kinds, issue kinds, audit actions, `operation_type`) go only in the slice's own `-copy.ts` list. The spread puts them into the check. The generator then rewrites the constraint in that slice's migration, and nobody edits a shared list line.

## 3. Migration numbering

- **The foundation** takes `0154_giving_org_accounts` (after `0153_partner_event_gaps` from #442, which merges first).
- **Slice 2 and slice 3 both start at `0155`** (`0155_giving_route_switch` / `0155_giving_settlement`). If either needs more than one migration, it numbers on from there.
- **The first to merge keeps its numbers. The second to merge renumbers:**
  1. Rebase on `dev`.
  2. Delete its own migration SQL files, their snapshots and their journal entries.
  3. Run `pnpm --filter @tipme/database generate` against the merged `schema.ts`.
  4. Rename to the next free numbers, and re-append its hand-written SQL below the generated part.
  5. Make each journal `when` later than the entry before it.
  6. Run the Migration check: it must say "No schema changes".
- **No hand edits to the other slice's migration, ever.** If `dev` gained other migrations meanwhile, the same steps apply.
- **`ALTER TYPE ... ADD VALUE`** (for example a new `operation_type`) stays in the slice's own migration, below the generated part, as `0152` does.

## 4. Conflict risk this split can't remove

- **`webhook.service.ts`.** Slice 2 must edit it (merchant account refresh, direct charge events). Slice 3 should only need it if organisation transfers need new matching. If both edit it, the edits are in different methods.
- **The pretend provider (`mock-provider.ts`).** It is slice 2's. If slice 3 needs a new pretend call (for example a receive-only account create on `mock`), it adds one method at the end of the object and tells slice 2's builder.
- **Behaviour that only exists once both merge:**
  - a switch to You collect refused by a real `collectAccountReady`;
  - a switch to direct releasing held money through slice 3's due rule;
  - a withdrawal spanning a real merchant account.

  Neither slice can test these alone. **The second to merge adds one integration test per item**, driving the real switch serious action, in `tests/integration/giving-route-settlement.test.mjs`.

- **Readiness copy.** Slice 2 may want an organisation-facing reason for `account_not_ready` ("finish setting up your account with our payment partner"). Slice 3 may want one for a missing bank. Both add their words to their own `-copy.ts`. The shared `giving-public.ts` keeps answering one `takingGifts`.
