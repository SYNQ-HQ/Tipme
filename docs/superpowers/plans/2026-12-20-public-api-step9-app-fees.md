# Public API step 9 (App fees) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Approval:** owner approved the boards (artifact `WuaZC9HXBo6ezBisVDKGG3`, route `#/app-fees`, F1–F10, version `1797768063-4a22`) and all 13 defaults on 20 Dec 2026 ("the screens and defaults are approved"). Two money values are NOT defaults and stay open until the owner's margin check (Global Constraints, "Open money items").

**Goal:** An OAuth app (step 8) may add its own fee on top of a tip, only for TipMe users who connected it and allowed that fee on the consent screen, and only where TipMe collects for them (You collect). The supporter sees tip + app fee + total before paying and on the receipt; the fee lands in the app's own App earnings balance (`app_payable`), which the app owner withdraws separately with the ₦50 fee; a staff refund keeps the fee, a chargeback takes it back and below zero holds withdrawals. Ops sets the cap and the processing payer (two-person) and per-app custom TipMe rates. Everything sits behind `developer_app_fees` (money switch, off), which cannot be turned on until the cap is set.

**Architecture:** The fee is chosen once per checkout and frozen on three rows: the grant records the fee the person allowed (`oauth_grants.allowed_fee_*`), the API checkout records the fee asked (`api_checkouts.app_fee_*`), and the quote records the priced fee in minor units (`tip_quotes.app_fee_minor`, `app_fee_processing_minor`, `app_id`). `payerTotalMinor` becomes tip + app fee; TipMe's fee and the recipient's net are priced on the tip alone, exactly as today. The payment posting (`buildCollectPaymentPosting`) gains `app_payable` credit and processing lines; refunds already take back only the recipient's and business's lines (so the app fee is kept with no change), and chargebacks already reverse every credit line (so `app_payable` is taken back in proportion). App earnings is a fourth payable owner (`oauth_app_id`) on `ledger_accounts` and `payouts`, paid out through the existing payout machine to the bank on the app owner's TipMe account.

**Tech Stack:** NestJS 12 (main API + public app), Drizzle/Postgres (one migration), `@tipme/domain` (bigint postings), `@tipme/contracts` (zod 4), Next.js 16 App Router, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("The owner's decisions" 8–12, "Must be confirmed before launch", "App fee mechanics", "OAuth", "Checkouts: hosted pending checkout", "Ops screens and permissions", build order 9, "Open items" 2–4). Previous plans: `2026-12-19-public-api-step8-oauth.md` (apps, grants, consent, A1–A8), `2026-12-19-public-api-step10-ops-secret-scanning.md` (Ops Developers tabs, Limits). Step 9 merges AFTER step 10.

## What the code does today (checked 20 Dec 2026 on `dev`, d7432af79)

- **Quotes** (`packages/database/src/operations/quotes.ts` `createQuote`): one transaction prices the tip with `priceTip` (`packages/domain/src/fees.ts`): `platformFeeMinor + providerFeeMinor` is TipMe's share of the tip (processing paid from it), `payerTotalMinor = tipMinor`, `recipientNetMinor = tip − share`. The rate is the recipient's plan (`planFeeRatesInForce`) or `profiles.custom_fee_bps`; a fee waiver or fee-free credit beats both. `collectionMode` is fixed on the quote (`collect` | `direct`). `findQuoteCharge` tells the checkout what to charge. No `app_fee` anywhere in the repo.
- **API checkouts** (`api_checkouts`, `operations/api-checkouts.ts`): pending checkout with `key_id` or `grant_id` (step 8); `publicApiCreateCheckoutSchema` (`packages/contracts/src/public-api/checkouts.ts`) is `.strict()` and has no fee. Pay on `/checkout/<id>` (`apps/api/src/api-checkout/hosted-checkout.controller.ts`) makes the quote through `checkout.service.ts` and `claimApiCheckout`. The web page is `apps/web/src/app/checkout/[id]/hosted-checkout-view.tsx` (Tip and Total rows, both the tip).
- **Ledger:** account codes in `packages/domain/src/ledger.ts` (`AccountCode`) and kinds in `packages/database/src/operations/ledger.ts` (`KIND`). `ledger_accounts` owners: `profile_id`, `business_id`, `organisation_id` (`ledger_accounts_one_owner` ≤ 1, per-owner code checks). Payment postings in `provider-events.ts` (`buildCollectPaymentPosting` line ~417, `buildPaymentPosting` ~445). Refunds: `buildRefundReversalPosting` takes back only `recipient_payable` / `business_payable` (TipMe keeps its fee); collect refunds use `buildCollectRefundPosting` (owners' parts only). Chargebacks: `buildReversalPosting` reverses every credit line in proportion (`reversals.ts` ~246). Lost collect disputes: `disputeRecovery` (`packages/domain/src/collect.ts`) caps the recipient at the net; TipMe absorbs the rest.
- **Payouts:** `payouts` owner is exactly one of `profile_id`, `business_id`, `organisation_id` (`payouts_owner`); `fee_payer`/`user_fee_minor` carry the ₦50 user fee; `BALANCE_BELOW_ZERO` refuses below zero (`payouts.ts` ~2817, as businesses). You collect money is held on TipMe's own partner account (`held_for_recipients`, `platform_clearing`) and moved by `collect_transfers`.
- **Ops money settings:** plan fees (`plan-fee-rates.ts`, serious action `plan_fees.change`, permission `fees.manage`) and card costs (`card-cost-settings.ts`, `card_costs.change`: rate bps + fixed + margin, the processing cost source). Serious action registry: `serious-actions-registered.ts`; catalogue `packages/contracts/src/ops-catalogue.ts`.
- **Step 8:** `oauth_apps`, `oauth_grants` (migration `0175_oauth_apps`), consent `apps/web/src/app/oauth/authorize/consent-view.tsx`, decide in `apps/api/src/developer-apps/oauth-authorize.controller.ts`, Apps screens in `apps/web/src/components/dashboard-poster/developers/apps/` with "Coming later" (`Soon`) in `app-form.tsx` (App fee) and `app-page.tsx` (App earnings tab). Ops app detail from step 8; Ops Developers tabs from step 10.
- **Switches:** `packages/contracts/src/switches.ts`; `developer_app_fees` does not exist yet.
- **Migrations:** step 10 merged (#559, 20 Dec 2026): dev ends at `0176_developer_key_alerts` (journal `when` 1797767468255), and step 10's Ops Developers tabs and Limits are on dev. This plan takes **`0177_app_fees`** (later `when`, snapshot `prevId` = 0176's id); renumber AND re-timestamp at merge if anything else lands first.

## Global Constraints

- Copy the boards exactly (F1–F10): words, order, sizes, colours. Where the board is silent, the smallest call, listed in the PR body.
- No real payments. Never call the payment partner's APIs in tests or checks. Never name the payment partner in anything that reaches a screen, copy, logs or docs ("payment partner"). Nothing implies regulatory approval. The owner said on 17 Dec 2026 that partner and legal sign-off for the public API is in hand ("Partner and legal ok - we have those"); live still waits for the margin check, the developer terms, the sandbox test and the owner turning on `developer_app_fees`.
- **Open money items (never coded as a number):** the app fee cap and who pays processing on the app fee. There is NO coded default for either: `app_fee_cap_settings` starts empty, `appFeeCapInForce` returns `null`, and with `null` no checkout carries an app fee and `developer_app_fees` cannot be turned on. The spec's 10% is a proposal and is not used. Tests insert a cap row with an obviously test-only value (`1234` bps) and both payer values.
- Processing on the app fee is computed only from Card costs in force (`cardCostInForce`): never a second stored rate.
- Money: integer minor units (bigint), NGN only; amounts as strings in contracts. Every posting balanced, append-only, one operation key per tip (unchanged keys).
- App fees only when ALL hold: `developer_app_fees` on, a cap stored, the checkout was made by an OAuth grant (never an API key), the quote's `collectionMode === 'collect'`, and the grant's allowed fee is set. Otherwise: explicit `app_fee` → `APP_FEE_UNAVAILABLE`; the app's setting alone → fee silently 0.
- TipMe's fee, the recipient's net, minimum tip, waivers, holding cap and trust limits are priced on the tip alone, unchanged. Only `payerTotalMinor` grows.
- Migration `0177_app_fees`, journal `when` later than every existing entry; never edit 0001–0176.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`.
- Checks once each: touched unit and integration tests, web and API typecheck, lint, the new e2e specs, `pnpm api:openapi --check` and `pnpm api:public-openapi --check` before pushing.

## Decisions this plan makes (board defaults; the owner may change them)

1. **Cap (Q1) and processing payer (Q2):** open; stored only via Ops F8 as one serious action `app_fee_cap.change` carrying `{ capBps, processingPayer: 'app' | 'tipme' }`. Bounds for the input: 1–10000 bps, two decimals of a percent.
2. **Direct recipients (Q3):** they can connect; consent says "No fee on tips to you"; explicit `app_fee` on their checkout → `APP_FEE_UNAVAILABLE` (422); the app's setting alone → no fee.
3. **Raising the fee (Q4):** the grant stores the fee allowed. A higher app fee (any change where a ₦5,000 tip would pay more) makes the consent screen show again with the fee marked New; until Allow, checkouts use the grant's allowed fee. Lower fees apply at once (the effective fee is `min(app setting, grant allowed, cap)`).
4. **Fixed fee over the cap (Q5):** the setting is cut to the cap per tip; an explicit `app_fee` above the setting, the grant's allowed fee or the cap → `APP_FEE_TOO_HIGH` (422).
5. **Ready time (Q6):** an app fee is Waiting until the tip's collect share transfer is released (`collect_transfers.release_after` passed and not held), Held while the tip has an unsettled dispute, else Ready. No new waiting number.
6. **Payee (Q7):** App earnings pay to the current verified bank on the app owner's TipMe account, after the owner's You collect verification and bank-name check (shared with tips). Tip withdrawal limits apply. **Changed by the owner, 21 Dec 2026: "move app fees like tip shares".** Each app fee moves to the app owner's own receive-only account (the account You collect users already have, `createReceiveOnlyPersonAccount`) once its tip's collect wait is over, through the collect transfer machine (`collect-transfers.ts`): one row per tip, key and transfer group `tipme-appfee-<tipId>`, read back after a crash, exactly once under concurrent workers. A lost dispute (chargeback) takes the app's part back with a `back` transfer (`tipme-appfee-back-<disputeId>`), capped at what the app still has there; the rest leaves App earnings below zero. Refunds keep the fee, with no transfer. Withdraw (F3) is a normal payout from that account, debiting only `app_payable` (owner `oauth_app_id`, kept apart from tips): ₦50 fee, ₦2,000 smallest, `BALANCE_BELOW_ZERO`, the owner's collect verification and bank-name check, the app row locked so two withdrawals can't overdraw; a returned payout puts the amount and the fee back. An owner with no account keeps earning: fees wait, F2/F3 show `PAYOUT_SETUP_NEEDED`, and waiting fees move oldest first once the owner is verified. (Earlier text, superseded: transfer of exactly the withdrawal at withdrawal time, then the payout.)
7. **Below zero (Q8):** `BALANCE_BELOW_ZERO`; one `balance_below_zero` money issue per app, auto-closed when back to zero; nobody is asked to pay in.
8. **Switch (Q9):** `developer_app_fees` (money, default off, env both). `setFeatureSwitch` refuses turning it on while `appFeeCapInForce` is null (`APP_FEE_CAP_NOT_SET`).
9. **Permission (Q10):** `app_fee_cap.change` and `developer_app_rate.change` need `fees.manage`; reading F8–F10 needs `developers.view` (the ledger lines in F10 also need `collect.view`, as You collect money screens today).
10. **Custom rate (Q11):** `oauth_apps.custom_fee_bps` (200–1000, the plan-fee bounds; never below 200). On tips through the app it replaces the plan rate and `profiles.custom_fee_bps`; a fee waiver or fee-free credit still wins. New quotes only.
11. **Where (Q12):** App earnings per app (tab on each app); Ops tab "App fees" (`/ops/developers/app-fees`, list + F8) and `/ops/developers/app-fees/<app_id>` (F10); custom rate inside step 8's app detail (F9).
12. **Recipient (Q13):** Tips detail adds "Came through <app>" and "<app>'s fee … paid by <name> on top. Not from your tip." Home, Earnings and Withdraw totals are unchanged.

## Review Focus

1. **A fee on someone who never saw it:** a checkout by an API key, by a grant made before the app set a fee, by a grant whose allowed fee is lower, or for a direct recipient must never charge more than the person allowed (Task 4 tests, one per case).
2. **Money adds up under every mix:** app fee + fee waiver, + fee-free credit, + business share, + custom rate, + international card (actual provider fee above quote): the posting balances and the recipient's net equals today's net for the same tip (Task 3 property-style table test).
3. **Chargeback after withdrawal:** `app_payable` goes negative, Withdraw refuses `BALANCE_BELOW_ZERO`, one issue opens, and the next fee reduces it (Task 6 test).
4. **Cap changes mid-flight:** a quote made before a lower cap keeps its fee; a pending checkout claimed after the cap drops is priced at the new cap (Task 4 test).
5. **Switch off or cap missing while checkouts are pending:** Pay prices the fee at 0 for an implicit fee, and refuses `APP_FEE_UNAVAILABLE` only at creation, never at Pay (Task 4 test: a checkout created with an explicit fee, then the switch turned off, is paid with fee 0 and the page shows no fee row).

---

### Task 1: Contracts (switch, permissions, serious actions, errors, schemas)

**Files:**

- Create: `packages/contracts/src/public-api/app-fees.ts` (export from `public-api/index.ts`)
- Modify: `packages/contracts/src/switches.ts` (`developer_app_fees`: label "App fees (apps' own fee on tips)", description, `money: true`, `default: false`, `env: null`), `packages/contracts/src/ops-catalogue.ts` (serious actions `app_fee_cap.change` "Set the app fee cap and who pays processing on it", `developer_app_rate.change` "Set a custom TipMe rate for an app", both → `fees.manage`), `packages/contracts/src/public-api/checkouts.ts` (`app_fee` on create and read), `packages/contracts/src/public-api/oauth.ts` (app input gains `fee`), `packages/contracts/src/errors.ts` (`APP_FEE_UNAVAILABLE`, `APP_FEE_TOO_HIGH`, `APP_FEE_CAP_NOT_SET`), `apps/api/src/public/errors.ts` (public mapping, 422)
- Test: `packages/contracts/test/public-api-app-fees.test.mjs`

**Interfaces (produced):** `appFeeSettingSchema = { kind: 'none' } | { kind: 'percent', bps: 1..10000 } | { kind: 'fixed', amount: minor string }`; `appFeeRequestSchema` (checkout `app_fee`: same union minus `none`); `publicApiCheckoutSchema.app_fee: { amount: string, currency: 'NGN' } | null` (priced fee, null until Pay); `APP_FEE_PROCESSING_PAYERS = ['app', 'tipme']`; `opsAppFeeCapChangeSchema { capBps: int 1..10000, processingPayer, reason 1..500 }`; `opsAppRateChangeSchema { appId, bps: int 200..1000 | null (back to plan), agreement 1..200, reason }`; `appEarningsViewSchema { readyMinor, waitingMinor, heldMinor, belowZero: boolean, currency }`; `appFeeLineSchema` (F4 row: `tip`, `handle`, `tipMinor`, `feeMinor`, `processingMinor | null`, `netMinor | null`, `state: 'waiting'|'ready'|'held'|'refunded'|'charged_back'`).

- [ ] Failing tests: `percent` 2.5% → `bps: 250` accepted, three decimals refused; `fixed` `"0"` refused; checkout create with `app_fee` passes `.strict()`; `FEATURE_SWITCHES` has `developer_app_fees` money, default off; both serious actions map to `fees.manage`; `opsAppRateChangeSchema` refuses `bps: 199` and `1001`; error codes listed in the public subset.
- [ ] Implement; `pnpm --filter @tipme/contracts test`; commit.

### Task 2: Migration `0177_app_fees` and schema

**Files:**

- Create: `packages/database/drizzle/0177_app_fees.sql` + journal entry (fresh `when` > every entry incl. step 10's 0176) + snapshot
- Modify: `packages/database/src/schema.ts`
- Test: `packages/database/test/integration/migration-0177.test.mjs`

Changes:

- `oauth_apps`: `fee_kind` (`none|percent|fixed`, default `none`), `fee_bps` int null, `fee_amount_minor` bigint null, check shape; `custom_fee_bps` int null, check `BETWEEN 200 AND 1000`.
- `oauth_grants`: `allowed_fee_kind`, `allowed_fee_bps`, `allowed_fee_amount_minor` (same check), set on Allow.
- `api_checkouts`: `app_fee_kind`, `app_fee_bps`, `app_fee_amount_minor` (what the app asked; null = use the setting).
- `tip_quotes`: `app_id uuid null → oauth_apps`, `app_fee_minor bigint not null default 0`, `app_fee_processing_minor bigint not null default 0`, check `app_fee_minor >= 0 AND app_fee_processing_minor BETWEEN 0 AND app_fee_minor AND (app_fee_minor = 0 OR (app_id IS NOT NULL AND collection_mode = 'collect'))`, and `payer_total_minor = tip_minor + app_fee_minor` for new rows (check `payer_total_minor >= tip_minor + app_fee_minor`).
- `ledger_accounts`: `oauth_app_id uuid null → oauth_apps`; identity unique gains it (NULLS NOT DISTINCT); `ledger_accounts_one_owner` → `num_nonnulls(profile_id, business_id, organisation_id, oauth_app_id) <= 1`; new check `ledger_accounts_app_payable`: `(code <> 'app_payable' OR oauth_app_id IS NOT NULL) AND (oauth_app_id IS NULL OR code IN ('app_payable','held_for_recipients'))`.
- `ledger_entries`: `oauth_app_id` mirror, as `business_id`.
- `payouts`: `oauth_app_id uuid null`; `payouts_owner` → exactly one of four; index `(oauth_app_id, created_at desc, id desc)`.
- New `app_fee_cap_settings` (append-only, as `card_cost_settings`): `cap_bps`, `processing_payer` (`app|tipme`), `effective_from`, `set_by`, `approved_by`, `reason`, `created_at`. No seed row.

- [ ] Failing migration test: existing quote rows read `app_fee_minor = 0`; a quote with a fee and `collection_mode = 'direct'` refused; an `app_payable` account without an app refused; a payout with two owners refused; `custom_fee_bps = 150` refused; fixture rows from 0175 still valid after.
- [ ] Implement; run on the lane DB and confirm the journal order (memory rule: an older `when` is silently skipped); commit.

### Task 3: Domain pricing and postings

**Files:**

- Create: `packages/domain/src/app-fees.ts`
- Modify: `packages/domain/src/ledger.ts` (`AccountCode` + `'app_payable'`; `LedgerLine.oauthAppId?`; `PaymentPostingInput.appFee?`), `packages/database/src/operations/ledger.ts` (`KIND.app_payable = 'liability'`, `oauthAppId` owner), `packages/domain/src/index.ts`
- Test: `packages/domain/test/app-fees.test.mjs`, `packages/domain/test/ledger-app-fee.test.mjs`

**Interfaces (produced):**

- `priceAppFee(input: { tipMinor: bigint; setting: AppFeeSetting; allowed: AppFeeSetting; asked: AppFeeSetting | null; capBps: bigint; processing: { payer: 'app' | 'tipme'; rateBps: bigint; fixedMinor: bigint } }): { feeMinor: bigint; processingMinor: bigint } | { refused: 'APP_FEE_TOO_HIGH' }` — fee = `asked ?? setting`, percent by `bpsOf` (half up, as `priceTip`), then `min(fee, allowedFee, capFee)` for the setting path; an `asked` above any of the three is refused. Processing = `bpsOf(fee, rateBps) + fixedMinor` capped at `fee` when payer `app`, else 0 (TipMe absorbs: posted as expense, Task 5).
- `buildCollectPaymentPosting(input)` with `appFee: { oauthAppId, feeMinor, processingMinor }`: gross = tip + fee; adds `app_payable` credit `fee − processing` (owner `oauthAppId`), `provider_fee_recovered` credit `processing`, and the `platform_clearing` debit grows by `fee`. Throws if `appFee` is passed to `buildPaymentPosting` (direct) — a direct tip can never carry one.

- [ ] Failing tests: table over {percent 5%, fixed ₦100, fixed above cap, asked above setting, asked above allowed, payer app/tipme} with tip ₦5,000 and test-only rates; every posting balances; the recipient's lines equal `buildCollectPaymentPosting` without `appFee` for the same tip (Review Focus 2, including business share, fee-free and actual fee > quoted); `buildRefundReversalPosting` over a posting with `app_payable` takes nothing from it; `buildReversalPosting` of half the gross takes half of `app_payable`.
- [ ] Implement; pass; commit.

### Task 4: Quotes, API checkouts and the hosted page

**Files:**

- Create: `packages/database/src/operations/app-fee-settings.ts` (`appFeeCapInForce(db, at): { capBps, processingPayer, row } | null`, `appFeeCapHistory`, `waitingAppFeeCapRequest`, `APP_FEE_CAP_CHANGE_ACTION`)
- Modify: `packages/database/src/operations/quotes.ts` (`QuoteInput.appFee?: { appId, grantId, asked }`; inside the existing transaction: switch + cap + `collectionMode === 'collect'` → `priceAppFee`, else 0; custom app rate replaces `shareBps` before waivers (decision 10); stores the three new columns; `QuoteResult.appFee: { appName, feeMinor } | null`; `findQuoteCharge` returns `payerTotalMinor` incl. the fee), `packages/database/src/operations/api-checkouts.ts` (store asked fee; refuse at creation per decision 2 and 4 — creation checks the recipient's current mode and the grant), `apps/api/src/public/live-checkouts.service.ts`, `apps/api/src/api-checkout/hosted-checkout.controller.ts` (pass `appFee` to the quote; view gains `appFee`), `apps/api/src/checkout/checkout.service.ts` (`tipmeShareMinor` unchanged: TipMe's share excludes the app fee), `apps/web/src/app/checkout/[id]/hosted-checkout-view.tsx` (F6 fee row + Pay total), the receipt (`apps/web/src/app/tip/[tipId]/status-view.tsx`, F6 receipt rows), `apps/api/src/public/openapi.ts`
- Test: `packages/database/test/integration/quotes-app-fee.test.mjs`, `apps/api/test/public/checkouts-app-fee.test.mjs`, `tests/e2e/hosted-checkout-app-fee.spec.ts`

- [ ] Failing tests (Review Focus 1, 4, 5): API-key checkout with `app_fee` → `APP_FEE_UNAVAILABLE`; grant with no allowed fee → fee 0; grant allowed 5%, app now 7% → 5%; direct recipient with `app_fee` → `APP_FEE_UNAVAILABLE`, without → 0; cap null → 0 and explicit → `APP_FEE_UNAVAILABLE`; switch turned off after creation → Pay prices 0; cap lowered between create and Pay → new cap; a quote made before the cap dropped keeps its fee; the charge sent to the provider adapter (mock) equals tip + fee; holding-cap check uses the net, unchanged; e2e: F6 rows and words, 390 px no sideways scroll, axe clean.
- [ ] Implement; pass; commit.

### Task 5: Payment, refund, chargeback and dispute postings

**Files:**

- Modify: `packages/database/src/operations/provider-events.ts` (read the quote's app fee; pass `appFee` to `buildCollectPaymentPosting`; when payer `tipme`, post TipMe's processing on the fee as `provider_fee_expense` against `platform_clearing` in the same transaction), `packages/database/src/operations/reversals.ts` (chargeback: unchanged builder; after posting, if the app's `app_payable` < 0 open the `balance_below_zero` issue for the app), `packages/database/src/operations/disputes.ts` (lost collect dispute: the app's part is taken from `app_payable`, never from the recipient or TipMe; `disputeRecovery` caps unchanged for the recipient), `packages/database/src/operations/tip-refunds.ts` (assert no app line is touched; the refund amount offered stays "tip minus TipMe's fee", the app fee kept), `packages/database/src/operations/reconcile.ts` + `attempts.ts` expectation (`platformFeeMinor` expectation excludes the app fee; the amount check uses `payerTotalMinor`)
- Test: `packages/database/test/integration/app-fee-postings.test.mjs`

- [ ] Failing tests: paid collect tip with fee → one balanced transaction with `app_payable` credit; repeat delivery posts nothing (same operation key); staff refund → `app_payable` unchanged and the receipt's refund line unchanged; full chargeback → `app_payable` debited the whole fee net; lost dispute → app's part from `app_payable`; chargeback after the app withdrew → negative + one issue; reconciliation of a fee tip reports no mismatch.
- [ ] Implement; pass; commit.

### Task 6: App earnings reads and withdrawals

**Files:**

- Create: `packages/database/src/operations/app-earnings.ts` (`appEarnings(db, appId, now): AppEarningsView`, `appFeeLines(db, appId, cursor)`, `requestAppEarningsWithdrawal(db, { appId, ownerUserId, amountMinor, idempotencyKey, now })`), `apps/api/src/developer-apps/app-earnings.controller.ts` (`GET /v1/me/developer/apps/:id/earnings`, `GET …/earnings/fees`, `GET …/earnings/fees.csv`, `POST …/earnings/withdrawals` with session, CSRF, `@FreshCode()` as tip withdrawals, `DeveloperOpenGuard`, `OAuthAppsOpenGuard`)
- Modify: `packages/domain/src/ledger.ts` (`payableLine` / `buildPayoutPosting` / user-fee postings accept `oauthAppId`), `packages/database/src/operations/payouts.ts` and `payout-start.ts` (a payout with `oauth_app_id`: lock the app row, `BALANCE_BELOW_ZERO`, minimum = min tip ₦2,000, ₦50 user fee, destination = the owner's current verified destination, verification = the owner's collect verification and bank-name check; decision 6: fees move like tip shares, owner 21 Dec 2026), worker payout handler (owner kinds)
- Test: `packages/database/test/integration/app-earnings.test.mjs`, `apps/api/test/developer-app-earnings.test.mjs`

- [ ] Failing tests: Ready/Waiting/Held split per decision 5; withdraw above Ready → `INSUFFICIENT_BALANCE`; below ₦2,000 → `WITHDRAWAL_TOO_SMALL`; below zero → `BALANCE_BELOW_ZERO` (Review Focus 3, then a new fee reduces the deficit and Withdraw opens at ≥ 0); owner not yet verified or no checked bank → `PAYOUT_SETUP_NEEDED` / `PAYOUT_DESTINATION_NEEDED` (existing codes, as tip withdrawals); the payout's ledger lines touch only `app_payable` and never `recipient_payable`; two concurrent withdrawals cannot overdraw; a returned payout credits the amount and the fee back; only the app's owner can read or withdraw (another account → 404).
- [ ] Implement; pass; commit.

### Task 7: Developer screens (F1–F4) and consent (F5)

**Files:**

- Modify: `apps/web/src/components/dashboard-poster/developers/apps/app-form.tsx` (F1 fee card replaces `Soon`; cap shown as the board's "set in Ops" chip, reading `capSet: boolean` only, never a number when null), `app-page.tsx` (App earnings tab: F2 states, F3 sheet with hold-to-withdraw (owner, 21 Dec 2026: "move app fees like tip shares" — F3 is a normal payout from the owner's own receive-only account, `POST /v1/me/developer/apps/:clientId/earnings/withdrawals` with an Idempotency-Key; below zero opens the refusal slip; no account or verification yet shows `PAYOUT_SETUP_NEEDED`), F4 list + CSV; remove `Soon` there), `apps/api/src/developer-apps/apps.controller.ts` (save fee; a raise marks grants for re-consent by leaving their allowed fee as is), `oauth-authorize.controller.ts` (`check` returns `fee: { kind, value, isNew } | { none: 'route' } | null`; `decide` stores the allowed fee; a raised fee makes the "same scopes → auto" path show the screen), `apps/web/src/app/oauth/authorize/consent-view.tsx` (F5 fee line first in the card)
- Test: `apps/api/test/developer-apps-fee.test.mjs`, `apps/api/test/oauth-authorize.test.mjs` (extend), `tests/e2e/dashboard-app-earnings.spec.ts`, `tests/e2e/oauth-consent.spec.ts` (extend)

- [ ] Failing tests: saving 5% then 7% leaves existing grants at 5% and the next authorize shows the screen with the fee New; lowering to 3% needs no screen and applies; a direct recipient's check returns `{ none: 'route' }` and the line reads "No fee on tips to you"; F1 closed state when no cap; e2e per board state: words, 390 px, axe, footer pinned on short pages, Withdraw "Sent" only after the API answers started.
- [ ] Implement; pass; commit.

### Task 8: Recipient Tips detail (F7)

**Files:**

- Modify: the dashboard tip read (`packages/database/src/operations/dashboard.ts` tip detail: `app: { name } | null`, `appFeeMinor`), `packages/contracts/src/dashboard.ts`, the tip sheet component in `apps/web/src/components/dashboard-poster/` (F7 rows and refund/chargeback lines); public `GET /v1/tips` gains `app_fee` (amount or null) for the recipient's own reads
- Test: `apps/api/test/dashboard-tip-app-fee.test.mjs`, `tests/e2e/tips-app-fee.spec.ts`

- [ ] Failing tests: "You keep" equals today's for the same tip; the app's fee row only when > 0; refunded and taken-back wording per F7; Home/Earnings totals unchanged by app fees.
- [ ] Implement; pass; commit.

### Task 9: Ops (F8–F10) and the switch guard

**Files:**

- Create: `apps/api/src/ops/app-fees.controller.ts` (`GET /v1/ops/developers/app-fees`, `POST …/cap` → `requestSeriousAction('app_fee_cap.change')`, `GET …/app-fees/:appId` ledger lines; `POST /v1/ops/developers/apps/:id/rate` → `developer_app_rate.change`), `apps/web/src/app/ops/developers/app-fees/{page.tsx,[appId]/page.tsx}`
- Modify: `packages/database/src/operations/serious-actions-registered.ts` (two actions: target, apply, audit `app_fee_cap.changed` / `developer_app_rate.changed` with from/to, acted-alone as `plan_fees.change`), `apps/web/src/lib/ops-audit-words.ts`, step 10's `apps/web/src/components/ops/developers-tabs.tsx` (tab "App fees") and Limits table row "App fee cap: set here", step 8's Ops app detail (F9 section), `packages/database/src/operations/feature-switches.ts` `setFeatureSwitch` (`developer_app_fees` on → `APP_FEE_CAP_NOT_SET` while `appFeeCapInForce` is null)
- Test: `apps/api/test/ops-app-fees.test.mjs`, `tests/e2e/ops-app-fees.spec.ts`

- [ ] Failing tests: first request with no second person waits; approve applies; lone admin acts alone with the alert; `fees.manage` missing → 403, view-only sees F8 "view only"; rate 199 bps refused at the API too; turning the switch on with no cap → `APP_FEE_CAP_NOT_SET`; F10 lines match the ledger; e2e: F8 starts "Not set." with no number on the page (assert the page text has no `%` digit next to "cap"), 390 px, axe, hold with keyboard.
- [ ] Implement; pass; commit.

### Task 10: Docs, OpenAPI, checks, draft PR

- [ ] Docs site: new `apps/docs/content/docs/guides/app-fees.mdx` (setting the fee, consent, `app_fee` on checkouts, `APP_FEE_UNAVAILABLE`, `APP_FEE_TOO_HIGH`, refunds keep the fee, chargebacks take it back, App earnings and withdrawals) behind a "Not open yet" callout; cap and processing described as "set by TipMe", no number; `meta.json` entry.
- [ ] `pnpm api:openapi --check` and `pnpm api:public-openapi --check` pass after regenerating.
- [ ] Touched unit/integration tests, web and API typecheck, lint, the new e2e specs once each; record commands and results; search the build output for the payment partner's name (none).
- [ ] Draft PR to `dev` (after step 10 merges; rebase and renumber `0177` if needed): decisions 1–12 and which defaults the owner confirmed, F1–F10 screenshots (phone + desktop) on the pr-assets branch, the migration number, the open money items.

### Task 11 (GATED, not run by the builder): sandbox test

Needs the owner's explicit OK and the margin check's cap and payer stored on staging through F8. Not part of the build.

- [ ] On staging with `you_collect`, `oauth_apps`, `developer_api` and `developer_app_fees` on: a reviewed test app with a 5% fee; a You collect account connects and allows it; one live-sandbox tip through the app; check the partner sandbox charge equals tip + fee, the posting, App earnings Waiting → Ready, a withdrawal to a sandbox bank with the ₦50 fee, a staff refund (fee kept), and a sandbox chargeback (fee taken back, below zero if already withdrawn). Record results in the PR; only then may the owner consider the switch in production.

## Left to the builder

- Exact column names inside the shapes above, and whether the allowed fee on the grant is three columns or one jsonb (columns preferred, checkable).
- The CSV columns of F4 (match the board's table).
- How the request log shows an app fee (it doesn't need to: no bodies are stored).
