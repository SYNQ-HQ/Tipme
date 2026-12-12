# TipMe Giving Phase 2, Slice 1: You collect gifts work end to end

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On staging, which is wired to the payment partner's sandbox, a giver can complete a gift to a verified organisation on the You collect route. The gift is taken on TipMe's own partner account and decided only by read-back. It is booked once in TipMe's ledger as money held for the organisation, with the spec's fee. The giver gets a receipt, and the gift shows on the organisation's Giving dashboard. All of it sits behind the `giving_collect` money switch.

**Architecture:** Organisations become a third owner in the ledger, after people and businesses. They own an `organisation_payable` and their own `held_for_recipients`, so the existing reserve sum already counts them. Every organisation has a `giving_route`, and every gift copies it (`giving_gifts.route`) along with a price snapshot (`fee_bps`, `fee_minor`, `organisation_minor`). Giving's collection boundary becomes one `GiftCollection` per route (`GiftCollections`):

- **collect:** `collectGiftCollection` drives the same `initializeCollectCheckout` and `verifyTransaction` calls that You collect tips use, on the pretend provider and on the sandbox.
- **direct:** keeps phase 1's pretend collection on `mock`. It is unwired on the real partner until slice 2.

Gift events on TipMe's own account are matched to gifts before Pro billing. The worker reads gifts back on every provider it holds.

**Tech Stack:** TypeScript strict. NestJS (API), BullMQ worker, Drizzle/Postgres (drizzle-kit migrations), Zod contracts, Next.js App Router (web), `node --test`, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-09-giving-phase2-money-design.md` (#422, merged; "the spec", §n). It builds on the phase 1 spec `docs/superpowers/specs/2026-11-23-tipme-giving-design.md` ("phase 1 spec") and the phase 1 plan `docs/superpowers/plans/2026-11-26-tipme-giving-phase1.md`. Executors read the spec and this plan.

## Global Constraints

**From the spec (verbatim)**

- "**Pretend provider first.** All development and tests run on the pretend provider, extended with organisation accounts, transfers, refunds and disputes. Agents never call the partner's live or sandbox API. The owner runs sandbox checks from a runbook and a `--dry-run` script, as with move-to-collect." (§13)
  - No test, script run or agent step reaches `api.bachs.io` or `sandbox-api.bachs.io`.
  - Tests that drive the Bachs adapter stub `fetch`, and any unstubbed `bachs.io` URL fails the test.
- "**`giving`:** still off in production." (§13) "Turning **`giving_collect`** on in production additionally needs **a copy of the partner's written agreement** on file (P2-9) covering collecting for organisations (Merchant Terms 6.1(14))." (§13)
  - Nothing in this slice turns anything on in production.
  - In code, `bachs-live` gets no gift collection on either route (Task 4), so production can't take a real gift even if both switches were turned on.
- "**`giving_collect`** ... It is off by default." "Staff turn it on with a second person; in production, once the written agreement (P2-9) is on file (§13)." (§5.2)
- "Every gift copies the route when it starts (`giving_gifts.route`, not null). Every later step reads the **gift's** route, never the organisation's." (§5.3)
- "The **organisation pays the fee, all-in**, out of each gift. The giver pays exactly what they chose." (P2-5) "Read-back checks the giver paid the gift amount." (§7)
- "**Exactly-once.** Every partner write has a stable idempotency key per gift, refund, transfer or switch." (§13) The gift checkout key stays `tipme-gift-<giftId>` (`giftIdempotencyKey`).
- "**Naming the partner.** Any giver- or organisation-facing screen naming the payment partner. They see "our payment partner"." (§2 anti-goals)
- "**No claims.** D-04, D-06 and D-07 stay open. No copy implies a licence or approval." (§13) D-03 and D-11 also stay open. Never write "approved", "licensed", "regulated", "insured" or "protected" in user copy.
- "**Tips and businesses unchanged.** With Giving off, no tip or business behaviour changes, and the existing suites prove it." (§13)
- "**Privacy.** Phase 1 spec §8 rules hold." (§13) A real partner's raw event body is never stored for a gift. Only the adapter's normalised event is stored (Task 8).

**Project rules**

- **Copy:** every word a giver or organisation reads lives in `packages/contracts` (`GIVING_COPY` in `copy.ts`). `packages/contracts/test/giving-copy.test.mjs` bans `/bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i`. Staff-only words on ops pages stay inline, as those pages do today.
- **Money:** integer minor units (`bigint`, kobo) and `'NGN'`. Contracts carry amounts as integer strings. Ledger postings balance, are append-only, and have one operation key per business operation.
- **Public repo:** no IPs, secrets, account ids or personal data. Made-up people only: Ada Okafor, Tobi Adeyemi, Grace Nwosu. Organisations in tests are "Grace Assembly" and the like.
- **Never edit** `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`, `docs/design/DECISION-LOG.md` or `docs/design/redesign/README.md`.
- **Migrations:**
  - Task 2 is `0151_giving_collect_gifts.sql` and Task 5 is `0152_giving_ledger.sql`. If dev has moved on, use the next free numbers at build time.
  - Generate with `pnpm --filter @tipme/database generate`, then rename the file and its journal tag. Hand-written SQL (backfills, triggers, `ALTER TYPE ... ADD VALUE`) is appended below the generated part, as `0082_business_release2.sql` does.
  - Each journal `when` must be later than `1796901923717` and later than the entry before it.
  - Never edit a merged migration.
- **TDD:** every task starts with a failing test, and the step after it proves the test fails.
- **Lanes:** integration runs on lane 4 (`TIPME_TEST_DATABASE=tipme_test_lane4`), one file at a time. E2E uses lanes 3–8, never 9, and avoids 6. E2E iteration happens on GitHub runners, not locally: locally, only lint and typecheck a spec. CI's `e2e-burn-in` runs each changed spec 5 times.
- **Mac load:** at most 2 heavy builds or suites at once.
- **Screenshots:** UI changes need phone (390) and desktop (1440) screenshots, with test data only. The controller takes them once, at the end (see "Screenshots").
- **API changes:** regenerate OpenAPI (`pnpm --filter @tipme/api build && pnpm api:openapi`) and docs (`pnpm docs:generate`) in the same task.
- **Git:**
  - All tasks commit on `feat/giving-phase2-collect` in this worktree. Never push. The controller opens one PR into `dev` after Task 11.
  - Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - No `--no-verify`, no bare `git stash`.
- **Evidence:** every task's report names the commands it ran and their pass/fail output (CLAUDE.md, `docs/09-AGENT-PROMPT-PLAYBOOK.md`).

## Review Focus

1. **The partner has taken the money but its fee isn't final yet:** the read-back says `pending` with `collected: true`, past the checkout's 30 minutes and the grace.
   - Expected: the gift stays `pending` and is never `not_paid`.
   - Test: Task 7, `a read-back that took the money without a final fee keeps the gift pending past the grace`.
2. **The partner's webhook and the worker's reconciliation confirm the same gift at the same moment.**
   - Expected: one `gift_payment` transaction, one receipt email and one first-gift email.
   - Test: Task 7, `two confirmations at once book one gift_payment and queue one receipt`.
3. **The start's answer from the partner is lost** (so the gift has no stored reference), and then the giver pays.
   - Expected: the partner's payment webhook, which names the gift by TipMe's reference, reads that checkout back, records it on the gift, and books the gift once.
   - Test: Task 8, `a gift whose start answer was lost is recorded from the payment webhook, once`.
4. **`giving_collect` is turned off, or the organisation is suspended, after the giver reached checkout.**
   - Expected: the paid gift is still recorded, booked on its own route (`collect`) and receipted. The money was taken.
   - Test: Task 7, `a gift paid after giving_collect went off or the organisation was suspended is still booked`.
5. **A refund or dispute event on TipMe's own account for a gift.** This slice doesn't model gift refunds or disputes.
   - Expected: the event is stored for staff as `gift_event`. It never reaches Pro billing and books nothing.
   - Test: Task 8, `a refund or dispute on a gift is kept for staff and never reaches Pro billing or the ledger`.

## The builder's calls (Claude's, each marked in code with a one-line comment)

- **C1 Held money:** organisations get an owner column on the existing `held_for_recipients`, not a new account kind (§14). The reserve sum (`collect-reserve.ts` `heldTotals`) and the ops total then count organisations with no change to their SQL.
- **C2 Organisation payable:** a new account code `organisation_payable` (liability), alongside `business_payable`. A new operation type `gift_payment` and a `ledger_transactions.gift_id` column. The codes stay illustrative pending finance sign-off (ADR-0006), as the You collect codes are.
- **C3 Gift posting:** amount A, fee F (the snapshot) and organisation share O = A − F. P is the partner's actual fee from the read-back. The posting is:
  - debit `held_for_recipients(org)` O;
  - `platform_clearing` F − P (a debit, or a credit when P > F);
  - debit `provider_fee_expense` P;
  - credit `platform_fee_revenue` F;
  - credit `organisation_payable(org)` O.

  A waived gift has F = 0, so TipMe pays P. A `TODO(O5)` marker goes where VAT on F would apply (§2).

- **C4 Default fee rates in code for now:** `GIVING_FEE_DEFAULTS` holds 300 and 250 bps (P2-6). The staff setting and the per-organisation fee (P2-7, `giving_fee.set`) come in slice 3. The snapshot on each gift is what makes every gift correct from the first one.
- **C5 Route columns:**
  - `giving_organisations.giving_route` and `giving_gifts.route` default to `'direct'` in the database, so a forgotten value can never be a collect gift. The application always writes the column explicitly.
  - Registration writes `collect` (`GIVING_DEFAULT_ROUTE`) while `giving_collect` is on, and `direct` while it is off (§5.2).
  - The migration moves every existing organisation to `collect`, the default route (P2-2; owner, 10 Dec: "Every organisation is on TipMe Giving. You collect is the default route"). That way staging's existing organisation takes gifts as soon as the switch is on.
- **C6 Readiness in slice 1:** an organisation takes gifts when it is verified and its route is wired in this copy. For `collect`, `giving_collect` must also be on. Only `mock` and `bachs-sandbox` wire `collect`. The direct route on `mock` stays phase 1's pretend collection, so phase 1's suites keep passing. **The spec's bank and receive-only account conditions for You collect (§5.2) are not in slice 1: see owner question Q1.**
- **C7 Switch build mark:** `giving_collect` is registered with `notBuilt: true` in Task 2. Task 7 removes the mark once booking exists, the same pattern as `giving` and `you_collect`.
- **C8 Late payments:** `reconcileGifts` also re-reads `failed` gifts (`not_paid` and `declined`) that have a reference (§10, the phase 1 `TODO(O1)`). It reads each one at most once an hour, for 24 hours after it was made (`giving_gifts.last_read_at`).
- **C9 Fee shown to the organisation:** not in slice 1. The fee per gift appears with the Settlement view in slice 3. The snapshot is stored now.
- **C10 Refused own-account checkout:** a definite refusal of TipMe's own account (`PlatformCheckoutUnavailableError`) keeps today's 503 `PROVIDER_OUTCOME_UNKNOWN` answer. There is no new giver-facing state in this slice.
- **C11 Routing order on TipMe's account:**
  1. a tip refund's own reference;
  2. a collect tip (`matchCollectAttempt`);
  3. a collect gift (`matchCollectGift`);
  4. only then Pro billing.

  A gift event on a `live` Bachs adapter is never matched, because no live gift can exist in this slice.

## Commands

| What                   | Command                                                                                                                                                                          | Passing output      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Domain                 | `pnpm --filter @tipme/domain build && pnpm --filter @tipme/domain test`                                                                                                          | `# fail 0`          |
| Contracts              | `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test`                                                                                                    | `# fail 0`          |
| API unit               | `pnpm --filter @tipme/api build && pnpm --filter @tipme/api test`                                                                                                                | `# fail 0`          |
| Worker unit            | `pnpm --filter @tipme/worker test`                                                                                                                                               | `# fail 0`          |
| Scripts                | `node --test scripts/giving-collect-sandbox.test.mjs`                                                                                                                            | `# fail 0`          |
| **IT `<file>`**        | `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane4 node --import ./packages/observability/dist/register.js --test --test-concurrency=1 <file>` | `# fail 0`          |
| Migration check        | `pnpm --filter @tipme/database generate` after the task's migration                                                                                                              | "No schema changes" |
| E2E spec (local, only) | `pnpm exec eslint <spec> && pnpm typecheck`                                                                                                                                      | exit 0              |
| Whole gate (each task) | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`                                                                                                                  | exit 0              |

---

### Task 1: Say "isn't taking gifts yet" up front, and answer an unverified organisation that way

Today a copy wired to the real partner shows a verified organisation's amount form and Give button. Only after Give does it answer 503 `GIVING_COLLECTION_NOT_CHOSEN` ("Giving online isn't open here yet"). After this task:

- **The page:** it shows phase 1's not-taking state (`GivingUnavailable`, "{Organisation} isn't taking gifts yet.") with no form and no Give button.
- **The start check order:** `startGift` checks collection-not-chosen before not-taking-gifts, at `giving-gifts.ts` ~line 115. The new order is: unknown organisation, then not verified, then collection not chosen. So an unverified organisation gets 409 `GIVING_NOT_TAKING_GIFTS`, wherever the copy is wired.

This task is independent and small. It makes staging honest at once. The web needs no change: `/give/...` already renders `GivingUnavailable` when `takingGifts` is false.

**Files:**

- Modify: `packages/database/src/operations/giving-public.ts` (`publicGivingPage`, `resolveGivingAddress`, `takingGifts` at ~:250)
- Modify: `packages/database/src/operations/giving-gifts.ts` (`startGift` ~:113–129)
- Modify: `apps/api/src/giving/giving-public.controller.ts` (inject `GIFT_COLLECTION`)
- Modify: `packages/contracts/src/giving.ts:594` (the `takingGifts` doc comment: "verified and this copy can collect gifts")
- Test: `packages/database/test/integration/giving-public.test.mjs`, `packages/database/test/integration/giving-gifts.test.mjs`, `tests/integration/gift-checkout-api.test.mjs`

**Interfaces:**

- Produces:
  - `publicGivingPage(db: Database, orgSlug: string, path: string[], collectionReady: boolean, now?: Date): Promise<PublicGivingPage | null>`.
  - `resolveGivingAddress(db, orgSlug, path, now: Date, collectionReady: boolean): Promise<ResolvedGivingAddress | null>`.
  - `page.organisation.takingGifts === verified && collectionReady`.
  - Task 4 replaces `collectionReady: boolean` with `readiness: GivingReadiness`.

- [ ] **Step 1: Write the failing tests**
  - `giving-public.test.mjs`:
    - Add `const READY = true` and pass it in every existing `publicGivingPage(db, …)` call.
    - New test `a verified organisation whose copy can't collect gifts reads as not taking gifts`: `publicGivingPage(db, 'grace', [], false)` gives `organisation.verified === true` and `organisation.takingGifts === false`. With `true`, `takingGifts === true`.
  - `giving-gifts.test.mjs`, new subtest `an unverified organisation is "not taking gifts" whatever the collection`:
    - A `pending` organisation started with `unchosenGiftCollection('bachs')` is refused `GIVING_NOT_TAKING_GIFTS`.
    - So is a `suspended` one.
    - A verified one is still refused `GIVING_COLLECTION_NOT_CHOSEN`.
    - `gifts()` stays empty in all three cases.
  - `gift-checkout-api.test.mjs`: extend `a copy wired to the real partner boots, and answers 503 GIVING_COLLECTION_NOT_CHOSEN for gifts (G-R20)`:
    - `GET ${api}/v1/give/${org.slug}` answers 200 with `data.organisation.takingGifts === false` and `data.organisation.verified === true`.
    - A gift to a `pending` organisation answers 409 `GIVING_NOT_TAKING_GIFTS`.
    - `partnerCalls` stays `[]`.

- [ ] **Step 2: Run them and see them fail**
  - Run IT on each of the three files.
  - Expected: FAIL. `takingGifts` is `true` on the sandbox-wired copy, and the pending organisation answers `GIVING_COLLECTION_NOT_CHOSEN`.

- [ ] **Step 3: Implement**
  - Thread `collectionReady` through the two resolver functions.
  - In `startGift`, resolve with `collectionChosen(collection)`, then check in this order:
    1. `GIVING_ORGANISATION_NOT_FOUND` for an unknown organisation;
    2. `GIVING_NOT_TAKING_GIFTS` when `!page.organisation.verified`;
    3. `GIVING_COLLECTION_NOT_CHOSEN` when `!collectionChosen(collection)`.

    Keep "nothing stored, partner never asked" for every refusal.

  - In `GivingPublicController`, inject `GIFT_COLLECTION` and pass `collectionChosen(this.collection)`.

- [ ] **Step 4: Run them and see them pass**
  - Run IT on the three files.
  - Expected: `# fail 0`.

- [ ] **Step 5: Commit** `fix(giving): say "isn't taking gifts yet" up front where gifts can't be collected`

---

### Task 2: The `giving_collect` switch, routes and the gift's money columns (migration 0151)

**Files:**

- Modify: `packages/contracts/src/switches.ts`. Add `'giving_collect'` after `'giving'` in `FEATURE_SWITCHES`, and a catalogue entry:
  - `label: 'You collect for Giving'`;
  - `money: true`, `default: false`, `env: onOff('GIVING_COLLECT')`, `notBuilt: true` (C7);
  - `description: 'Organisations on You collect take gifts through TipMe’s own account with our payment partner, and TipMe holds the money for them. Needs TipMe Giving on. Off, those organisations take no new gifts; gifts already paid are still recorded. In production it also needs the partner’s written agreement on file.'`
- Modify: `docs/runbooks/settings-and-switches.md`. Add a row for `GIVING_COLLECT` / `giving_collect` (money, off, staging only), and a paragraph under "Giving: turning it on and off".
- Modify: `packages/domain/src/giving.ts`: `GIVING_ROUTES`, `GivingRoute` and `GIVING_DEFAULT_ROUTE`.
- Modify: `packages/database/src/schema.ts`:
  - `givingOrganisations`: `givingRoute: text('giving_route').notNull().default('direct')`, with check `giving_organisations_route` (`giving_route IN ('direct','collect')`).
  - `givingGifts`:
    - `route: text('route').notNull().default('direct')`;
    - `feeBps: integer('fee_bps')`, `feeMinor: minor('fee_minor')`, `organisationMinor: minor('organisation_minor')`;
    - `chargeReference: text('charge_reference')`, with a partial unique index `giving_gifts_charge_reference` where not null;
    - `lastReadAt: timestamp('last_read_at', { withTimezone: true })`.
  - `givingGifts` checks:
    - `giving_gifts_route`: `route IN ('direct','collect')`.
    - `giving_gifts_price`: the three snapshot columns are null together or set together. When set, `fee_bps BETWEEN 0 AND 1000 AND fee_minor >= 0 AND organisation_minor >= 0 AND fee_minor + organisation_minor = amount_minor`.
    - `giving_gifts_collect_priced`: `route <> 'collect' OR fee_minor IS NOT NULL`.
- Create: `packages/database/drizzle/0151_giving_collect_gifts.sql` (generated, plus the journal entry and snapshot). Append by hand: `UPDATE giving_organisations SET giving_route = 'collect';` (C5).
- Modify: `packages/database/src/operations/giving-organisations.ts` `registerOrganisation`. Inside its transaction, write `givingRoute: (await readFeatureSwitch(tx, 'giving_collect')) ? GIVING_DEFAULT_ROUTE : 'direct'`. Comment it "§5.2; TODO(slice 2): the default route becomes a staff setting (P2-2)".
- Modify the fixtures: `packages/database/test/integration/giving-fixtures.mjs` `seedOrganisation` and `tests/e2e/giving-fixtures.ts` `seedOrganisation` gain `route = 'direct'`, written to `giving_route`. `seedGift` in the e2e fixtures gains `route = 'direct'`.
- Test: `packages/contracts/test/switches.test.mjs`, `packages/database/test/integration/giving-schema.test.mjs`, `packages/database/test/integration/giving-organisations.test.mjs`, `packages/domain/test/giving.test.mjs`

**Interfaces:**

- Produces:
  - `export const GIVING_ROUTES = ['direct', 'collect'] as const`;
  - `export type GivingRoute = (typeof GIVING_ROUTES)[number]`;
  - `export const GIVING_DEFAULT_ROUTE: GivingRoute = 'collect'`;
  - the `'giving_collect'` switch key;
  - the columns above, which Tasks 3, 4, 7 and 8 write.

- [ ] **Step 1: Write the failing tests**
  - `switches.test.mjs`:
    - `FEATURE_SWITCH_CATALOGUE.giving_collect` is `money: true`, `default: false`, `env.name === 'GIVING_COLLECT'`.
    - `featureSwitchBuilt('giving_collect') === false`.
    - Its description doesn't match `/bachs/i`.
  - `giving-schema.test.mjs`, raw inserts:
    - A collect gift without `fee_minor` is refused by `giving_gifts_collect_priced`.
    - `fee_minor + organisation_minor ≠ amount_minor` is refused by `giving_gifts_price`.
    - `route = 'other'` is refused.
    - Two gifts with the same `charge_reference` are refused.
    - A direct gift with no snapshot is accepted (phase 1 rows).
  - `giving-organisations.test.mjs`:
    - `registering with giving_collect off starts on direct; with it on, on You collect`: `setSwitch` off, then `registerOrganisation`, then `giving_route = 'direct'`; on gives `'collect'`.
  - `giving.test.mjs`: `GIVING_DEFAULT_ROUTE === 'collect'` and `GIVING_ROUTES` deep-equals `['direct','collect']`.

- [ ] **Step 2: Run them and see them fail**
  - Run Contracts, Domain, then IT on each database file.
  - Expected: FAIL. The key, the columns and the constants don't exist yet.

- [ ] **Step 3: Implement** as listed in Files.
  - Run the Migration check. It must say "No schema changes".
  - Then run `apps/api/test/config.test.mjs` and `scripts/production-compose.test.mjs`. Follow what each demands for a new switch, using `giving`'s rows as the model.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands and `node --test scripts/production-compose.test.mjs`.
  - Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(giving): giving_collect switch, organisation and gift routes, gift money columns`

---

### Task 3: The gift's price snapshot and the card rule (P2-5, P2-6, P2-11)

**Files:**

- Modify: `packages/domain/src/giving.ts` (`priceGift`, `GiftPrice`, ~:236–287)
- Modify: `packages/database/src/operations/giving-gifts.ts` (`startGift`: store the snapshot, and offer methods by the fee)
- Test: `packages/domain/test/giving.test.mjs`, `packages/database/test/integration/giving-gifts.test.mjs`, `packages/database/test/integration/giving-fee-waiver.test.mjs`

**Interfaces:**

- Produces (`@tipme/domain`):
  - `export const GIVING_FEE_DEFAULTS: { freeBps: bigint; proBps: bigint } = { freeBps: 300n, proBps: 250n }` (P2-6; C4).
  - `export interface GiftPrice { giverTotalMinor: bigint; feeBps: bigint; feeMinor: bigint; organisationMinor: bigint; feeWaiverId: string | null }`.
  - `export function priceGift(input: { amountMinor: bigint; plan: 'free' | 'pro'; waiver: { payer: 'tipme' | 'default'; ruleId: string | null }; rates?: { freeBps: bigint; proBps: bigint } }): GiftPrice`. The giver total is always the amount (P2-5). Waived gives fee 0 and fee bps 0. Otherwise the fee is `basisPointsOf(amount, rate)`. The old `decided`, `openDecision`, `tipmeShareMinor` and `giverFeeMinor` fields go.
- Consumes: `basisPointsOf` (`packages/domain/src/fees.ts`), `checkoutMethodsFor`, `cardCostAt`.

- [ ] **Step 1: Write the failing tests**
  - `giving.test.mjs`:
    - `priceGift` on `600_000n` Free gives fee `18_000n`, organisation `582_000n`, total `600_000n`, bps `300n`.
    - On Pro: fee `15_000n`, bps `250n`.
    - Waived: fee `0n`, organisation `600_000n`, bps `0n`, `feeWaiverId` the rule.
    - A rule-less waiver still throws `RangeError`.
    - `rates` overrides the defaults.
  - `giving-gifts.test.mjs`:
    - `a gift stores its price snapshot when it starts`: Free ₦6,000 gives row `fee_bps 300`, `fee_minor 18000`, `organisation_minor 582000`.
    - `card is offered only when the fee covers the card cost (P2-11)`. Read the methods the fake collection was asked for:
      - Free ₦5,999 gives `['bank_transfer']`, and ₦6,000 gives `['bank_transfer','card']`;
      - Pro ₦11,998 gives `['bank_transfer']`, and ₦12,000 gives both.
    - `a repeat start keeps the snapshot it was made with`: start a Pro ₦12,000 gift and set the organisation's plan to `free`. Repeating with the same idempotency key keeps `fee_bps 250` and asks for the same methods.
    - Delete the `priceOf`-forced giver-fee subtests that tested a giver fee (P2-5 removes it). Keep `GIVING_TOTAL_CHANGED` coverage with a stale `totalMinor`.
  - `giving-fee-waiver.test.mjs`: a waived ₦12,000 gift stores fee 0 and bps 0, and is offered `['bank_transfer']` only.

- [ ] **Step 2: Run them and see them fail**
  - Run Domain, then IT on the two database files.
  - Expected: FAIL. `GiftPrice` has no `feeMinor`, and no snapshot is stored.

- [ ] **Step 3: Implement**
  - `priceGift` as specified.
  - In `startGift`:
    - store `feeBps: Number(price.feeBps)`, `feeMinor` and `organisationMinor` on insert;
    - price a repeat start from the row's stored snapshot, never from today's rates;
    - call `checkoutMethodsFor({ amountMinor, tipmeShareMinor: price.feeMinor, card })`.
  - Drop `requireChargeable` and the `TODO(O2)` comments it carried. The giver total is the amount by construction.
  - Keep `GIVING_TOTAL_CHANGED`.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands.
  - Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(giving): price each gift at the organisation's all-in fee and offer card when it covers the cost`

---

### Task 4: Route readiness and one collection per route

**Files:**

- Modify: `packages/domain/src/giving.ts` (`givingReadiness`)
- Modify: `packages/database/src/operations/giving-collection.ts` (`GiftCollections`, `wiredRoutes`)
- Modify: `packages/database/src/operations/giving-public.ts`. Replace `collectionReady` with `readiness`. Select `giving_route`. `ResolvedGivingAddress` gains `route` and `notTakingReason`.
- Modify: `packages/database/src/operations/giving-gifts.ts`. `startGift` takes `collections` and `collectOn`, writes `route` and `provider = collections[route].name`, and a repeat start uses `collections[row.route]`.
- Modify: `apps/api/src/giving/gift-collection.provider.ts`. `GIFT_COLLECTION` becomes `GIFT_COLLECTIONS`, built by `giftCollectionsFor`.
- Create: `apps/api/src/giving/giving-readiness.ts`
- Modify: `apps/api/src/giving/gift.controller.ts`, `apps/api/src/giving/giving-public.controller.ts`, and `apps/api/src/webhooks/webhook.service.ts` (the optional injection becomes `GIFT_COLLECTIONS`; `applyGiftEvent` uses `.direct` for `mock_gift_` references)
- Test: `packages/domain/test/giving.test.mjs`, `packages/database/test/integration/giving-gifts.test.mjs`, `packages/database/test/integration/giving-public.test.mjs`, `apps/api/test/gift-collections.test.mjs` (new), `tests/integration/gift-checkout-api.test.mjs`

**Interfaces:**

- Produces (`@tipme/domain`):
  ```ts
  export type GivingNotTakingReason =
    'not_verified' | 'collect_off' | 'route_unavailable';
  export interface GivingReadiness {
    wired: Readonly<Record<GivingRoute, boolean>>;
    collectOn: boolean;
  }
  export function givingReadiness(
    input: { verified: boolean; route: GivingRoute } & GivingReadiness,
  ): { takingGifts: boolean; reason: GivingNotTakingReason | null };
  ```
  The order is: `not_verified`, then (`route === 'collect' && !collectOn`) gives `collect_off`, then `!wired[route]` gives `route_unavailable`.
- Produces (`@tipme/database`):
  - `export type GiftCollections = Readonly<Record<GivingRoute, GiftCollection>>`;
  - `export function wiredRoutes(collections: GiftCollections): Record<GivingRoute, boolean>`, which is `collectionChosen` per route;
  - `startGift(db, collections: GiftCollections, sealing, input: GiftStart & { collectOn: boolean; … })`;
  - `publicGivingPage(db, orgSlug, path, readiness: GivingReadiness, now?)`.
- `startGift` refusals by reason:
  - `not_verified` and `collect_off` give 409 `GIVING_NOT_TAKING_GIFTS`;
  - `route_unavailable` gives 503 `GIVING_COLLECTION_NOT_CHOSEN` (Task 1's semantics).
- Produces (API):
  - `export const GIFT_COLLECTIONS: unique symbol`;
  - `export function giftCollectionsFor(name: PaymentProviderName, deps: { mock: MockProvider; bachs: BachsProvider | null }): GiftCollections`. In this task:
    - `mock` gives `{ direct: pretendGiftCollection(mock), collect: unchosenGiftCollection('mock') }`;
    - `bachs-sandbox` and `bachs-live` give both routes `unchosenGiftCollection(name)`.

    Task 6 wires `collect`.

  - `export async function givingReadinessNow(db: Database, collections: GiftCollections): Promise<GivingReadiness>`, which reads `featureOn(db, 'giving_collect')`.

- [ ] **Step 1: Write the failing tests**
  - `giving.test.mjs`: a table test of `givingReadiness` covering all 8 combinations of verified, route and collectOn, with `wired` both true. Also `wired.collect = false` with collect on gives `route_unavailable`, and unverified wins over every other reason.
  - `giving-gifts.test.mjs`. Use a fake `collections` built from the file's existing recording fake collection, one per route, both named `'mock'`:
    - `a gift copies its organisation's route and starts on that route's collection`: a collect organisation with `collectOn: true` gives row `route 'collect'`, only `collections.collect` called, and `provider` its name.
    - `a collect organisation takes no gifts while giving_collect is off`: `collectOn: false` gives `GIVING_NOT_TAKING_GIFTS`, and nothing is stored.
    - `a repeat start after the organisation's route changed keeps the gift's own route` (update `giving_route` between the starts).
  - `giving-public.test.mjs`: a collect organisation with `collectOn: false` gives `takingGifts false`, and `true` once it is on.
  - `apps/api/test/gift-collections.test.mjs`:
    - `giftCollectionsFor('mock')` has `wiredRoutes` `{ direct: true, collect: false }`.
    - `'bachs-sandbox'` and `'bachs-live'` give `{ direct: false, collect: false }`.
  - `gift-checkout-api.test.mjs` (mock stack): existing gifts still start on direct organisations, and their row has `route 'direct'`.

- [ ] **Step 2: Run them and see them fail**
  - Run Domain, API unit, then IT on the three integration files.
  - Expected: FAIL. `givingReadiness`, `GiftCollections` and `giftCollectionsFor` don't exist.

- [ ] **Step 3: Implement** as in Interfaces.
  - The API controllers compute `givingReadinessNow(db, this.collections)` once per request.
  - `GivingPublicController` passes it to `publicGivingPage`, and `GiftController` passes `collections` and `collectOn` to `startGift`.
  - Update the integration test helpers that build an API module, since the injection token is renamed.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands, then the whole gate.
  - Expected: `# fail 0`, exit 0.

- [ ] **Step 5: Commit** `feat(giving): take gifts by route readiness, one collection per route`

---

### Task 5: Organisations in the ledger: `organisation_payable` and the gift posting (migration 0152)

**Files:**

- Modify: `packages/domain/src/ledger.ts`:
  - `AccountCode` gains `'organisation_payable'`;
  - `LedgerLine` gains `organisationId?`;
  - `Owner` gains `{ organisationId: string }`;
  - `ownerOf`, `heldLine` and `payableOf` handle three owners;
  - add `buildGiftCollectPosting`.
- Modify: `packages/database/src/operations/ledger.ts`:
  - `KIND.organisation_payable = 'liability'`;
  - `accountId` keys on `organisationId` too;
  - `postLedgerTransaction` accepts `operationType: 'gift_payment'` and `giftId?: string`, and writes `organisation_id` on entries.
- Modify: `packages/database/src/schema.ts`:
  - `operationType` enum gains `'gift_payment'`.
  - `ledgerAccounts.organisationId` (FK `giving_organisations.id`). The `ledger_accounts_identity` unique gains `organisation_id` (NULLS NOT DISTINCT).
  - `ledger_accounts_one_owner` becomes `num_nonnulls(profile_id, business_id, organisation_id) <= 1`.
  - New check `ledger_accounts_organisation`: `(code <> 'organisation_payable' OR organisation_id IS NOT NULL) AND (organisation_id IS NULL OR code IN ('organisation_payable','held_for_recipients'))`.
  - `ledgerEntries.organisationId`.
  - `ledgerTransactions.giftId` (FK `giving_gifts.id`, indexed). Check `ledger_transactions_gift`: `operation_type::text <> 'gift_payment' OR (gift_id IS NOT NULL AND tip_id IS NULL)`. The cast to text is needed because the enum value is new in this migration.
- Create: `packages/database/drizzle/0152_giving_ledger.sql` (generated). Append by hand the trigger `tipme_entry_organisation` / `ledger_entries_organisation`. It mirrors `tipme_entry_business` in `0082_business_release2.sql`: an entry's `organisation_id` must equal its account's, with constraint name `ledger_entries_organisation_account`.
- Create: `packages/database/src/operations/giving-money.ts` (`bookGiftPayment`, `organisationHeld`)
- Test: `packages/domain/test/ledger-giving.test.mjs` (new), `packages/database/test/integration/giving-ledger.test.mjs` (new)

**Interfaces:**

- Produces (`@tipme/domain`):
  ```ts
  export function buildGiftCollectPosting(input: {
    amountMinor: bigint;
    feeMinor: bigint;
    organisationMinor: bigint;
    actualProviderFeeMinor: bigint;
    organisationId: string;
  }): LedgerLine[]; // C3; zero lines dropped; RangeError if fee + organisation ≠ amount, any part < 0, or actual fee outside 0..amount
  ```
- Produces (`@tipme/database`, `giving-money.ts`):

  ```ts
  export async function bookGiftPayment(
    tx: Tx,
    gift: {
      id: string;
      organisationId: string;
      route: GivingRoute;
      amountMinor: bigint;
      currency: string;
      feeMinor: bigint | null;
      organisationMinor: bigint | null;
    },
    actualProviderFeeMinor: bigint,
  ): Promise<{ booked: boolean }>;
  export function organisationHeld(
    db: Database | Tx,
    organisationId: string,
  ): Promise<bigint>;
  ```
  - `bookGiftPayment`:
    - On `collect`, it posts `gift_payment` with operation key `gift_payment.<giftId>`, `giftId` and `traceId: null`.
    - On `direct`, it posts nothing and answers `{ booked: false }`, with a `TODO(slice 2)` comment for direct gift bookings.
    - A collect gift with a null snapshot throws.
  - `organisationHeld` is Σ `held_for_recipients` for that organisation (debits less credits).

- [ ] **Step 1: Write the failing tests**
  - `ledger-giving.test.mjs`:
    - `a Free ₦6,000 collect gift with a ₦90 partner fee`: amount `600_000n`, fee `18_000n`, organisation `582_000n`, actual `9_000n`. The lines are exactly:
      - debit `held_for_recipients` `582_000n` with `organisationId`;
      - debit `platform_clearing` `9_000n`;
      - debit `provider_fee_expense` `9_000n`;
      - credit `platform_fee_revenue` `18_000n`;
      - credit `organisation_payable` `582_000n` with `organisationId`.

      `isBalanced` is true.

    - `a fee above TipMe's share credits platform_clearing`: fee `18_000n`, actual `20_000n` gives credit `platform_clearing` `2_000n`.
    - `a waived gift`: fee 0, amount `500_000n`, actual `7_500n` gives no revenue line and credit `platform_clearing` `7_500n`.
    - It refuses `fee + organisation ≠ amount` and an actual fee above the amount.
    - Existing `ledger-collect.test.mjs` stays green: person and business owners are unchanged.
  - `giving-ledger.test.mjs`:
    - `a collect gift books once under gift_payment.<id>`: call `bookGiftPayment` twice in two transactions. That gives one `ledger_transactions` row (`operation_type 'gift_payment'`, `gift_id` set) and five entries, and `organisationHeld` is `582000n`.
    - `heldTotal(db, 'NGN')` includes it (C1).
    - `a direct gift books nothing (slice 2)`.
    - Raw SQL:
      - an `organisation_payable` account with no organisation is refused;
      - an organisation on `platform_fee_revenue` is refused;
      - an entry whose `organisation_id` differs from its account's is refused with `ledger_entries_organisation_account`;
      - a `gift_payment` without `gift_id` is refused.

- [ ] **Step 2: Run them and see them fail**
  - Run Domain, then IT `packages/database/test/integration/giving-ledger.test.mjs`.
  - Expected: FAIL. There is no `buildGiftCollectPosting`, `organisation_payable` or `gift_payment` yet.

- [ ] **Step 3: Implement** as in Files and Interfaces.
  - Put `// TODO(O5): VAT on TipMe's fee would apply to the fee line here (§2).` beside the revenue line.
  - Run the Migration check.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands, plus IT on `tests/integration/collect-payment.test.mjs` and `tests/integration/collect-reserve.test.mjs`, which prove tips are unchanged.
  - Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(ledger): organisations as a third owner, organisation_payable and the gift posting`

---

### Task 6: You collect gift checkouts on TipMe's own account (pretend and sandbox)

**Files:**

- Modify: `packages/database/src/operations/giving-collection.ts`:
  - `GiftVerified` gains `feeMinor`, `collected?` and `chargeReference?`;
  - add `CollectGiftProvider`, `collectGiftCollection` and `giftVerifiedOf`;
  - `PretendGiftProvider.verifyTransaction` returns `feeMinor`;
  - delete the no-op `bookGift`. Task 7 calls `bookGiftPayment`.
- Modify: `packages/payments/src/mock/mock-provider.ts`:
  - `initializeCollectCheckout` stores the offered `methods` when `paymentMethods` is given (`giftMethods` validation);
  - `giftCheckoutMethods` answers for `platform:mock_collect_` references too;
  - the recorded `method` default stays `NGN_CARD`, so tips are unchanged.
- Modify: `apps/api/src/checkout/mock-checkout.controller.ts`. A `COLLECT_REFERENCE` that `findGiftByReference(db, { provider: 'mock', providerReference })` finds takes the gift path in both `summary` and `pay` (`payGift`). Any other reference keeps the tip path.
- Modify: `apps/api/src/giving/gift-collection.provider.ts`. `giftCollectionsFor`:
  - `mock` gives `collect: collectGiftCollection(mock)`;
  - `bachs-sandbox` gives `collect: collectGiftCollection(bachs)`;
  - `bachs-live` keeps both unchosen, with the comment `TODO(giving-live): slice 3, and only with the P2-9 agreement on file`.
- Test: `packages/payments/test/integration/mock-gift.test.mjs`, `packages/database/test/integration/giving-gifts.test.mjs`, `apps/api/test/gift-collections.test.mjs`, `tests/integration/gift-checkout-api.test.mjs`

**Interfaces:**

- Produces (`@tipme/database`):

  ```ts
  export interface GiftVerified {
    status: 'succeeded' | 'failed' | 'pending' | 'not_found';
    amountMinor: bigint;
    currency: string;
    feeMinor: bigint;
    method?: 'NGN_CARD' | 'NGN_BANK_TRANSFER';
    collected?: true;
    chargeReference?: string;
  }
  export interface CollectGiftProvider {
    name: string;
    initializeCollectCheckout(input: {
      attemptId: string;
      amountMinor: bigint;
      currency: 'NGN';
      successUrl: string;
      cancelUrl: string;
      idempotencyKey: string;
      paymentMethods?: readonly GiftCheckoutMethod[];
    }): Promise<{
      providerReference: `platform:${string}`;
      checkoutUrl: string;
      expiresAt: Date;
    }>;
    verifyTransaction(providerReference: string): Promise<{
      status: string;
      amountMinor: bigint;
      currency: string;
      feeMinor: bigint;
      method?: 'NGN_CARD' | 'NGN_BANK_TRANSFER';
      collected?: true;
      chargeReference?: string;
    }>;
  }
  export function collectGiftCollection(
    provider: CollectGiftProvider,
  ): GiftCollection; // name = recordedProviderName(provider.name); start passes attemptId = giftId
  export function giftVerifiedOf(
    read: Awaited<ReturnType<CollectGiftProvider['verifyTransaction']>>,
  ): GiftVerified; // unknown statuses ('review', 'unknown', …) → 'pending'
  ```

- [ ] **Step 1: Write the failing tests**
  - `mock-gift.test.mjs`:
    - `a collect checkout keeps the gift's methods`: `initializeCollectCheckout({ attemptId: giftId, …, paymentMethods: ['bank_transfer','card'] })` then `giftCheckoutMethods(ref)` deep-equals `['bank_transfer','card']`.
    - The same `attemptId` twice gives the same reference.
    - Without methods, a tip's collect checkout still verifies with `method 'NGN_CARD'`.
  - `gift-collections.test.mjs`:
    - `wiredRoutes(giftCollectionsFor('mock', …))` is `{ direct: true, collect: true }`.
    - `'bachs-sandbox'` gives `{ direct: false, collect: true }`, with a stub Bachs object.
    - `'bachs-live'` gives `{ direct: false, collect: false }`.
  - `giving-gifts.test.mjs`: `giftVerifiedOf` maps `review` to `pending` and keeps `collected`, `feeMinor` and `chargeReference`.
  - `gift-checkout-api.test.mjs`:
    - **Mock stack:** `a You collect gift starts on TipMe's own pretend checkout`. Set up a collect organisation with `setSwitch(pool, 'giving_collect', true)`.
      - `POST /v1/gifts` for ₦6,000 gives 201, with a `checkoutUrl` path `/mock-checkout/platform:mock_collect_…`.
      - The row has `route 'collect'`, `provider 'mock'` and that `provider_reference`.
      - `GET /v1/mock-provider/checkout/<ref>` lists `methods: ['bank_transfer','card']` and `recipientDisplayName: 'Grace Assembly'`.
    - **Sandbox-wired copy:** extend the G-R20 test. The `fetch` stub now answers `POST https://sandbox-api.bachs.io/v1/checkout-sessions` with a checkout fixture copied from `packages/payments/test/bachs-collect.test.mjs` (~:194). Every other `bachs.io` URL fails the test. Then, with a verified collect organisation and `giving_collect` on, `POST /v1/gifts` (₦6,000) gives 201, and the one partner call has:
      - header `Idempotency-Key: tipme-gift-<giftId>`;
      - no `X-Account-Id`;
      - `body.reference === giftId`, `body.pricing.amount === '6000.00'`;
      - `body.payment_method_types` deep-equals `['NGN_BANK_TRANSFER','NGN_CARD']`;
      - `body.customer_bears_fee === false`.

      The row has `provider 'bachs'` and `provider_reference` `platform:<checkout_id>`. A direct organisation on the same copy still answers 503 `GIVING_COLLECTION_NOT_CHOSEN` with no partner call.

- [ ] **Step 2: Run them and see them fail**
  - Run `pnpm --filter @tipme/payments build`, then IT `packages/payments/test/integration/mock-gift.test.mjs`. Then API unit, then IT on the two other integration files.
  - Expected: FAIL. `collect` is unwired, and the mock ignores methods on collect checkouts.

- [ ] **Step 3: Implement** as in Files and Interfaces. `collectGiftCollection.start` maps `giftId` to `attemptId` and passes `paymentMethods`.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands, plus IT `tests/integration/collect-checkout.test.mjs` (collect tips are unchanged).
  - Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(giving): You collect gift checkouts on TipMe's own account`

---

### Task 7: Confirming and booking a You collect gift

**Files:**

- Modify: `packages/database/src/operations/giving-gifts.ts` (`confirmGift` ~:458–576)
- Modify: `packages/contracts/src/switches.ts`. Remove `notBuilt` from `giving_collect` (C7), and drop the `featureSwitchBuilt('giving_collect') === false` assertion from Task 2.
- Test: `packages/database/test/integration/giving-collect-confirm.test.mjs` (new), `packages/contracts/test/switches.test.mjs`

**Interfaces:**

- Consumes: `bookGiftPayment` (Task 5) and `GiftVerified` (Task 6).
- Produces:
  - `confirmGift(db, input: { giftId; verified: GiftVerified; sealing; now; givingOn?; pendingGraceMs?; adoptReference?: string })`.
  - `adoptReference` is written to `provider_reference` only when that is null. Task 8 uses it.
  - On success the gift stores `charge_reference = verified.chargeReference ?? null` and `last_read_at = now`, then calls `bookGiftPayment(tx, row, verified.feeMinor)` in the same transaction as the status change, before the receipt is queued.

- [ ] **Step 1: Write the failing tests** (`giving-collect-confirm.test.mjs`). Each test seeds a verified collect organisation and starts a gift with a fake collect collection (Free, ₦6,000).
  - `a succeeded read-back makes the gift successful, books it, and queues the receipt and first-gift email`:
    - the gift is `successful` with `method 'card'` and `charge_reference 'ch_1'`;
    - one `gift_payment` transaction has the five Task 5 lines, with `verified.feeMinor 9_000n`;
    - one `mail_queue` row has `gift_receipt:<id>`, and one has `giving_first_gift:<orgId>`.
  - `two confirmations at once book one gift_payment and queue one receipt` (Review Focus 2): `Promise.all` two `confirmGift` calls. The outcomes are `successful` and `already`, with one transaction and one receipt row.
  - `a read-back that took the money without a final fee keeps the gift pending past the grace` (Review Focus 1): `{ status: 'pending', collected: true }` with `now` = created + 30 min + grace + 1 min gives `still_pending`. Status is `pending`, and no transaction exists.
  - `a gift paid after giving_collect went off or the organisation was suspended is still booked` (Review Focus 4): `setSwitch` off and status set to `suspended`, then a succeeded read-back gives `successful` and one transaction.
  - `a partner fee outside 0..amount books nothing and opens a staff issue`: `feeMinor: 600_001n` gives `still_pending` and an issue with dedupe key `giving.gift_fee.<id>`, kind `payment_mismatch`.
  - `a late payment after not_paid is booked once`: a gift failed as `not_paid`, then a succeeded read-back, gives `successful` and one transaction.
  - `a direct gift is recorded as before and books nothing`: the phase 1 behaviour.
  - `switches.test.mjs`: `featureSwitchBuilt('giving_collect') === true`.

- [ ] **Step 2: Run them and see them fail**
  - Run IT on the new file, then Contracts.
  - Expected: FAIL. Nothing is booked, `collected` is ignored, and `charge_reference` is not stored.

- [ ] **Step 3: Implement**
  - In `confirmGift`:
    - `pending` with `collected` gives `still_pending`, whatever its age.
    - A succeeded read-back checks `feeMinor` is within `0..amountMinor`. Otherwise it opens the issue and answers `still_pending`.
    - Amount and currency mismatch keeps phase 1's `amount_mismatch` path.
    - Success sets the columns and calls `bookGiftPayment`.
  - Remove the `TODO(O2)` and `TODO(O1)` comments this settles.
  - Keep `givingOn` behaviour.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands, plus IT `packages/database/test/integration/giving-gifts.test.mjs` and `giving-receipts.test.mjs`.
  - Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(giving): book a confirmed You collect gift once, as money held for the organisation`

---

### Task 8: Gift events on TipMe's own account, and reconciliation

**Files:**

- Modify: `packages/database/src/operations/giving-gifts.ts`. Add `matchCollectGift`. Extend `reconcileGifts` with the late re-read (C8). `recordGiftEvent` stays as is, and callers pass the normalised event.
- Modify: `packages/database/src/operations/unmatched.ts`. The `reason` gains `'gift_event'`.
- Modify: `apps/api/src/webhooks/webhook.service.ts`:
  - `applyBachs`: route gift payments, and gift refunds and disputes, per C11. A gift payment goes to the new private `applyCollectGift(event, giftId, bachs)`.
  - `apply` (mock): a `platform:mock_collect_` payment whose reference is a gift's goes to `applyGiftEvent`, read back through `collections.collect`.
- Modify: `apps/worker/src/handlers/giving-gifts.ts` and its call in `apps/worker/src/job-worker.ts` (~:956). Reconcile gifts for each held provider by recorded name, not only `mock`.
- Modify: `packages/database/src/operations/collect-recon.ts` (the dispute check ~:241). A partner dispute whose charge matches a gift raises `collect_recon_mismatch` `dispute.<id>.gift`.
- Modify: `packages/database/src/operations/giving-retention.ts:93`. Replace the `TODO(O1)` with a note that a real partner's gift events are stored normalised.
- Modify: `docs/security/privacy-register.md` (the Giving entry). Partner gift events are stored as the adapter's normalised event (ids, status, amounts), never the raw body. Add `charge_reference`.
- Test: `tests/integration/gift-collect-webhooks.test.mjs` (new), `packages/database/test/integration/giving-gifts.test.mjs`, `apps/worker/test/giving-gifts.test.mjs`, `tests/integration/collect-recon.test.mjs`

**Interfaces:**

- Produces:
  ```ts
  export function matchCollectGift(
    db: Database,
    i: {
      providerReference: string | null;
      operationReference: string | null;
      chargeReference: string | null;
    },
  ): Promise<{ giftId: string; providerReference: string | null } | null>;
  ```
  - It considers only gifts with `route 'collect'` and `provider 'bachs'`.
  - It ranks the match as `matchCollectAttempt` does: by gift id (`operationReference`), then `provider_reference`, then `charge_reference`. Two at the same rank give null.
- `reconcileGifts` input gains `lateWindowMs?: number` (default `24 * 3_600_000`), `lateEveryMs?: number` (default `3_600_000`) and `lateLimit?: number` (default 20).
  - Besides pending gifts, it reads back `failed` gifts with failure `not_paid` or `declined` that have a reference. They must be younger than `lateWindowMs`, with `last_read_at` null or older than `lateEveryMs`. It sets `last_read_at` on each read.
- `handleGivingGifts(deps: { db; providers: readonly (readonly [string, { verifyTransaction(reference: string): Promise<…> }])[]; sealing; now; minAgeMs; givingOn; log?; reconcile? })`:
  - each provider's collection is named by its recorded name and reads back through `giftVerifiedOf`;
  - the totals are summed.

- [ ] **Step 1: Write the failing tests**
  - `gift-collect-webhooks.test.mjs` uses `new WebhookService({ db }, sealing, { warn() {} }, …)` and `applyBachs(event, bachs)` with a fake `bachs = { environment: 'sandbox', verifyTransaction }`, as `tests/integration/collect-payment.test.mjs` does.
    - `a collect gift's platform payment is read back and booked, never sent to Pro billing`: a `kind: 'payment', scope: 'platform', operationReference: giftId` event gives `'gift_successful'`.
      - It produces one `gift_payment` transaction.
      - No `pro_purchases` change, and no `unmatched_provider_events` row.
      - `giving_gift_events.payload` has no key outside the normalised event's own keys.
    - `a gift whose start answer was lost is recorded from the payment webhook, once` (Review Focus 3): the gift has a null `provider_reference`, and the event names `operationReference: giftId` and `providerReference: 'platform:chk_9'`.
      - The read-back of `platform:chk_9` gives `successful`, and `provider_reference = 'platform:chk_9'`.
      - Replaying the event gives `gift_already` and still one transaction.
    - `a refund or dispute on a gift is kept for staff and never reaches Pro billing or the ledger` (Review Focus 5): a platform `reversal` and a `dispute` naming the gift's `chargeReference` each give `'gift_event_stored'`. Each stores one `unmatched_provider_events` row with `reason 'gift_event'`, and nothing is added to the ledger or to Pro.
    - `a live adapter never matches a gift`: the same payment with `environment: 'live'` doesn't reach the gift.
    - `a collect tip is still matched first`: a collect tip event is unchanged, reusing `collect-payment.test.mjs`'s `collectTip` setup.
    - **Mock:** a signed `payment.succeeded` for a `platform:mock_collect_` gift reference, posted to `/v1/webhooks/mock` on a mock stack, gives a `successful` gift with one transaction.
  - `giving-gifts.test.mjs`:
    - `reconciliation re-reads a not-paid gift for a day, at most hourly, and records a late payment`:
      - a `not_paid` gift 2 h old with `last_read_at` null is read and becomes `successful`;
      - one 25 h old is not read;
      - one read 10 min ago is not read.
  - `apps/worker/test/giving-gifts.test.mjs`: with providers `[['mock', a], ['bachs', b]]`, `reconcile` is called once per name with `collection.name` equal to that name, and the totals are summed.
  - `collect-recon.test.mjs`: a partner dispute whose `chargeReference` is a gift's raises one issue `dispute.<id>.gift`, once across two runs.

- [ ] **Step 2: Run them and see them fail**
  - Run IT on each integration file, then Worker unit.
  - Expected: FAIL. A gift's platform event goes to Pro billing, and failed gifts are never re-read.

- [ ] **Step 3: Implement** as in Interfaces and C11.
  - `applyCollectGift` reads back `gift.providerReference ?? event.providerReference` (only a `platform:` one), never a reference the event alone supplies for a gift that already has one.
  - It calls `confirmGift` with `adoptReference` when the gift has none.
  - It stores the normalised `event` as the gift event's payload.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands, plus IT `tests/integration/collect-payment.test.mjs` and `tests/integration/gift-checkout-api.test.mjs`.
  - Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(giving): route gift events on TipMe's account, reconcile gifts on every provider`

---

### Task 9: The reserve and staff views count organisations' money

**Files:**

- Modify: `packages/database/src/operations/collect-reserve.ts` (`collectInUse` ~:109). It is in use when money is held, or when `you_collect` or `giving_collect` is on.
- Modify: `packages/database/src/operations/collect-ops.ts` (`collectHeldMoney`). Add an `organisations` list. Contract: `packages/contracts/src/collect.ts` gets `OpsCollectHeldOrganisation` and `OpsCollectHeld.organisations`.
- Modify: `packages/database/src/operations/giving-ops.ts`:
  - `opsGivingOrganisation(db, id, readiness)` adds `route`, `takingGifts` and `notTakingReason` (`givingReadiness`).
  - `opsGiftByReference` adds `route`, `feeMinor`, `organisationMinor` and `booked`.
  - Contracts: `OpsGivingOrganisationDetail` and `OpsGiftRow` in `packages/contracts/src/giving.ts`.
- Modify: `apps/api/src/ops/giving.controller.ts`. `organisations/:id` passes `givingReadinessNow`, so it injects `GIFT_COLLECTIONS`.
- Modify: `apps/web/src/app/ops/giving/organisations/[organisationId]/page.tsx`, `apps/web/src/app/ops/giving/gifts/page.tsx` and `apps/web/src/app/ops/collect/held/page.tsx`. Each gets one line or one list, in the page's own components and words.
- Test: `tests/integration/collect-reserve.test.mjs`, `tests/integration/collect-ops-api.test.mjs`, `tests/integration/giving-ops-api.test.mjs`

**Interfaces:**

- Produces:
  - `OpsCollectHeldOrganisation { organisationId: string; name: string; heldMinor: string; currency: string }`.
  - `OpsGivingOrganisationDetail` gains `route: GivingRoute`, `takingGifts: boolean` and `notTakingReason: GivingNotTakingReason | null`.
  - `OpsGiftRow` gains `route: GivingRoute`, `feeMinor: string | null`, `organisationMinor: string | null` and `booked: boolean`. `booked` is true when a `gift_payment` transaction exists for the gift.
- Staff words (inline, staff-only):
  - route: `You collect` or `Account collects`;
  - the reasons: `Not verified`, `The giving_collect switch is off`, `This copy can't collect gifts on this route yet`;
  - gift lines: `Fee`, `To the organisation`, `Booked` / `Not booked`.

- [ ] **Step 1: Write the failing tests**
  - `collect-reserve.test.mjs`:
    - `money held for an organisation counts in the reserve check`: book a collect gift (Task 5 helper) with `you_collect` off and the platform balance below the held amount. The reading is `broken` and `heldMinor` includes the organisation's `582000`.
    - `giving_collect on with nothing held puts You collect in use`: the own-money levels apply. Assert the same level the `you_collect`-on case gives.
  - `collect-ops-api.test.mjs`: `GET /v1/ops/collect/held` lists `organisations[0]` = `{ name: 'Grace Assembly', heldMinor: '582000' }`, and `totals` equals the sum of the three lists.
  - `giving-ops-api.test.mjs`:
    - `GET /v1/ops/giving/organisations/:id` for a collect organisation with the switch off gives `route 'collect'`, `takingGifts false` and `notTakingReason 'collect_off'`.
    - With the switch on, `takingGifts true`.
    - `GET /v1/ops/giving/gifts?reference=<TMG-…>` for a booked gift gives `route 'collect'`, `feeMinor '18000'`, `organisationMinor '582000'` and `booked true`.

- [ ] **Step 2: Run them and see them fail**
  - Run IT on each file.
  - Expected: FAIL. The fields and the list are missing, and `collectInUse` ignores `giving_collect`.

- [ ] **Step 3: Implement** as in Files and Interfaces.
  - Regenerate OpenAPI and docs.
  - The web pages render the new fields beside today's lines. No new components.

- [ ] **Step 4: Run them and see them pass**
  - Run the Step 2 commands, then the whole gate.
  - Expected: `# fail 0`, exit 0.

- [ ] **Step 5: Commit** `feat(giving): reserve and ops views count money held for organisations`

---

### Task 10: The giver's journey end to end (e2e, pretend provider)

**Files:**

- Modify: `playwright.config.ts`. Seed `GIVING_COLLECT: 'on'` beside `GIVING: 'on'`, with a comment that only organisations registered through the UI, or seeded with `route: 'collect'`, use it.
- Create: `tests/e2e/giving-collect.spec.ts`
- Test: `tests/integration/giving-collect-journey.test.mjs` (new; lane 4)

**Interfaces:** consumes `seedOrganisation({ route: 'collect' })` from Task 2 and `giftsOf` from `tests/e2e/giving-fixtures.ts`.

- [ ] **Step 1: Write the failing tests**
  - `giving-collect-journey.test.mjs` runs a mock stack with `giving` and `giving_collect` on and drives everything over HTTP:
    1. `GET /v1/give/<slug>` shows `takingGifts true`;
    2. `POST /v1/gifts` for ₦6,000 to `offering`;
    3. `POST /v1/mock-provider/checkout/<ref>` with `{ outcome: 'succeed', method: 'card' }`;
    4. `GET /v1/gifts/<id>/receipt` with the token shows `status 'successful'`;
    5. the owner's `GET /v1/me/giving/organisations/<orgId>/gifts` contains the gift's reference;
    6. the ledger has one `gift_payment` for the gift, and `organisationHeld` is `582000n`. The mock's ₦90 fee is TipMe's cost, not the organisation's.

    The test is named `a You collect gift goes from the giving page to a booked, receipted gift on the dashboard`.

  - `giving-collect.spec.ts`, one `test.describe`, scoped to `main` and the checkout region, never page-wide text:
    - `a giver completes a You collect gift and the organisation sees it`:
      - Seed a verified collect organisation ("Grace Assembly").
      - The giver opens `/give/<slug>/offering`, types ₦6,000 and presses `Give ₦6,000`.
      - The pretend checkout shows both `Pay by bank transfer` and `Pay by card`.
      - The giver pays by card and lands on `/gift/<id>`, which reaches the successful state ("Paid via TipMe for Grace Assembly").
      - `giftsOf` shows `status 'successful'`, `route 'collect'`.
      - The owner's `/dashboard/giving` gifts list shows the gift's reference.
    - `a ₦5,000 You collect gift offers bank transfer only`.

- [ ] **Step 2: Prove the journey test guards the wiring**
  - Tasks 1–9 are already in, so the test can pass at once. Temporarily put `collect: unchosenGiftCollection('mock')` back in `giftCollectionsFor` and run IT on the journey file. Expected: FAIL at step 1 (`takingGifts false`). Then restore the line.
  - Lint and typecheck the spec locally (Commands, E2E spec).

- [ ] **Step 3: Implement**
  - Seed the switch in `playwright.config.ts`.
  - Fix only what the journey exposes. Any product change goes back to its owning task's file with its own test.

- [ ] **Step 4: Run and pass**
  - Run IT on the journey file and expect `# fail 0`.
  - The spec runs on GitHub's `e2e-burn-in` (5 repeats) once the controller opens the PR.

- [ ] **Step 5: Commit** `test(giving): You collect gift journey, API and browser`

---

### Task 11: The owner's staging check, a runbook and a `--dry-run` script

The owner checks the slice on staging, which is wired to the partner's sandbox. Agents never run the real script. They only run its tests against a fake partner and the `--dry-run`. The script and its tests follow `scripts/move-to-collect-sandbox.mjs` and `scripts/move-to-collect-sandbox.test.mjs`:

- an exported `main`, `sandboxOnlyFetch` and `SANDBOX_ORIGIN`;
- an `sk_sandbox_` key only;
- it refuses `NODE_ENV=production`, `RELEASE_KIND=live`, `PAYMENT_PROVIDER=bachs-live`, `PAYMENTS_LIVE_ENABLED=true` and `NODE_TLS_REJECT_UNAUTHORIZED=0`;
- no redirects, a 15 s timeout per request;
- it never prints the key, a name, an email or a bank number;
- it writes its result to `tipme-notes` beside the repository (`--out-dir=`).

**Files:**

- Create: `scripts/giving-collect-sandbox.mjs`, `scripts/giving-collect-sandbox.test.mjs`, `docs/runbooks/giving-collect-sandbox-check.md`
- Modify: `package.json`. Add `"sandbox:giving-check": "pnpm exec turbo run build --filter=@tipme/payments && node --env-file-if-exists=.env scripts/giving-collect-sandbox.mjs --sandbox"`.

**What the script checks** (verdicts PASS, FAIL, INCOMPLETE and NOT TESTABLE, read as in the move-to-collect runbook). It uses TipMe's own adapter (`initializeCollectCheckout`, `verifyTransaction`) with made-up gift ids:

- **G1:** a ₦6,000 gift checkout on TipMe's own account. The reference is the gift id, the key is `tipme-gift-<id>`, and the methods are `['bank_transfer','card']`. It is created.
- **G2:** the same key again gives the same checkout.
- **G3:** a ₦2,000 checkout with `['bank_transfer']` only. The partner's read of the session lists bank transfer only. If the partner doesn't echo methods, the verdict is NOT TESTABLE.
- **G4:** once the owner has paid G1 by card, the read-back is `succeeded`, with amount `600000`, currency `NGN`, a fee present, `method 'NGN_CARD'` and a `chargeReference`. These are exactly the fields `confirmGift` and `bookGiftPayment` need.
- **G5:** if the sandbox offers a test bank transfer, the owner pays G3 and the read-back gives `method 'NGN_BANK_TRANSFER'`. Otherwise NOT TESTABLE.
- **G6:** TipMe's sandbox platform balance before and after is reported, not checked (other sandbox activity moves it).

**The runbook** has three parts:

- **Part A:** the script, with `--dry-run` first.
- **Part B:** the staging click-through:
  1. Confirm `giving` is on, then turn `giving_collect` on in Ops → Switches (second person, or a lone admin with the alert).
  2. Open the organisation in Ops → Giving and see `You collect` and `Taking gifts`.
  3. Wait up to 5 minutes for cached giving pages.
  4. Give ₦6,000 by test card from `/give/<slug>`.
  5. See the receipt turn successful, the receipt email, the gift on the organisation's Giving dashboard, Ops → Giving → Gifts showing `You collect`, `Fee ₦180`, `To the organisation ₦5,820`, `Booked`, and Ops → You collect → Held listing the organisation.
- **Part C:** turning it off. `giving_collect` off stops new gifts, and gifts already paid are still recorded. Also what to send back: the JSON, the verdict block, and the gift reference from Part B.

The runbook states plainly:

- nothing here is a regulatory approval;
- production stays off;
- money stays held by TipMe until slice 3 adds transfers.

- [ ] **Step 1: Write the failing tests** (`giving-collect-sandbox.test.mjs`, a fake partner through a mocked `fetch`; nothing touches the network):
  - `refuses a live key, a production environment and TLS checks off` (one assertion each, exit code 2);
  - `--dry-run prints every request and sends none` (zero fake-partner calls);
  - `G1 and G2 send TipMe's own checkout with the gift's reference and key, and the same key returns the same checkout`;
  - `G4 passes on a paid card read-back with fee and charge, and fails when the charge reference is missing`;
  - `never prints the key` (captured stdout and stderr don't contain it);
  - `writes the result JSON with ids, statuses and amounts only`.

- [ ] **Step 2: Run them and see them fail**
  - Run Scripts.
  - Expected: FAIL. The module isn't found.

- [ ] **Step 3: Implement** the script and write the runbook.

- [ ] **Step 4: Run them and see them pass**
  - Run Scripts, then `pnpm sandbox:giving-check --dry-run`, which builds payments, prints requests and sends nothing.
  - Expected: `# fail 0`, and the dry run exits 0 with "sent nothing".

- [ ] **Step 5: Commit** `docs(giving): You collect gifts sandbox check, runbook and dry-run script`

---

## Screenshots (the controller, once, after Task 11)

Phone (390) and desktop (1440), test data only, on the `pr-assets` branch under `pr-<n>/`:

1. `/give/<slug>` on a verified organisation whose copy can't collect: "Grace Assembly isn't taking gifts yet.", with no form.
2. The pretend checkout for a ₦6,000 You collect gift, offering card and bank transfer.
3. `/gift/<id>` successful.
4. The organisation's Giving dashboard listing the gift.
5. Ops → Giving → organisation (route and taking gifts).
6. Ops → Giving → Gifts (fee, to the organisation, booked).
7. Ops → You collect → Held with the organisation.

## Not in this slice

- **Slice 2:** the direct route, with the organisation's own partner account (§5.1). Switching an organisation between routes, with `giving_route.switch`, `giving_route_switches`, `GIVING_ROUTE_UNAVAILABLE`, notifications and money carried across (§6). The default route as a staff setting (P2-2). The settings line saying how gifts reach the organisation (§11).
- **Slice 3:**
  - fees and limits for real: the `giving_fee_free_bps` / `giving_fee_pro_bps` staff settings, `custom_fee_bps` with `giving_fee.set`, and the waiver cost estimate in `fee-waivers.ts` (§7);
  - organisation limits and the release wait (§7);
  - settlement details: the bank with the name check, the receive-only account and readiness including them (§5.2, §8);
  - transfers TipMe → organisation (`tipme-gift-transfer-<giftId>`, `collect-transfers.ts`), withdrawals, `may_withdraw` and the ₦50 fee (§8);
  - the Settlement view and the fee per gift in the gift detail (§11);
  - opening `bachs-live` to gifts once P2-9's agreement is on file.
- **Slice 4:** refunds (P2-10, §9), disputes with `giving_gift_disputes` (§9), and reconciliation beyond this slice: the daily transfers-by-group check for organisations and direct gift charges in `reconcile.ts` (§10). Then Giving Pro live (§12).

## Spec coverage

| Spec                 | Slice 1          | Where, or what is left                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §1 Intent, §2 Goals  | partly           | Real You collect gifts on staging. The direct route, payouts, refunds and Pro come later. Anti-goals are held by Global Constraints.                                                                                                                                                                                                                                                                                                                                             |
| §3 P2-1              | partly           | Both routes exist as data (Task 2). Only You collect collects (Task 6).                                                                                                                                                                                                                                                                                                                                                                                                          |
| §3 P2-2              | partly           | You collect is the default for new organisations while the switch is on (Task 2). It is a coded default, not yet a staff setting.                                                                                                                                                                                                                                                                                                                                                |
| §3 P2-3, P2-4, P2-7  | not              | Slices 2 and 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| §3 P2-5              | **fully**        | The giver pays the amount and the organisation pays the fee (Tasks 3, 5).                                                                                                                                                                                                                                                                                                                                                                                                        |
| §3 P2-6              | partly           | 300 and 250 bps apply (Task 3). The staff setting is slice 3.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| §3 P2-9              | partly           | Production stays closed in code (Task 4). The agreement is the owner's to file.                                                                                                                                                                                                                                                                                                                                                                                                  |
| §3 P2-10             | not              | Slice 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| §3 P2-11             | **fully**        | Task 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| §4 Approach 3        | partly           | Organisations own ledger accounts (Task 5). Payment accounts, payouts and destinations come in slice 3.                                                                                                                                                                                                                                                                                                                                                                          |
| §5.1 Direct          | not              | Slice 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| §5.2 You collect     | partly           | The checkout on TipMe's account, booking as held, the `giving_collect` switch and the reserve counting it are done (Tasks 2, 5–9). The receive-only account, the transfer and the bank in readiness are slice 3 (Q1).                                                                                                                                                                                                                                                            |
| §5.3 Route per gift  | **fully**        | Tasks 2 and 4. Only a switch, which doesn't exist yet, changes an organisation's route.                                                                                                                                                                                                                                                                                                                                                                                          |
| §6 Switching         | not              | Slice 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| §7 Fees and limits   | partly           | The snapshot, the plan rates, the card rule and a waived gift booked as TipMe's cost are done (Tasks 3, 5). The settings, the custom fee, the waiver estimate, the withdrawal fee and the organisation limits are slice 3.                                                                                                                                                                                                                                                       |
| §8 Settlement        | not              | Slice 3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| §9 Refunds, disputes | partly           | Gift events on TipMe's account are matched and kept for staff, never sent to Pro (Task 8). Handling is slice 4.                                                                                                                                                                                                                                                                                                                                                                  |
| §10 Reconciliation   | partly           | Pending and late gifts are read back on every provider (Task 8). The 15-minute reserve check counts organisations (Task 9), and the daily dispute check knows gift charges (Task 8). The transfers-by-group check and direct charges are slices 3 and 4.                                                                                                                                                                                                                         |
| §11 What org sees    | partly           | Gifts on the Giving view (Task 10). The Paid out card, the Settlement view, the route line and the notifications come later.                                                                                                                                                                                                                                                                                                                                                     |
| §12 Pro live         | not              | After slice 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| §13 Gates            | partly           | `giving` stays off in production. `giving_collect` is off by default and needs two people. There is the pretend provider, the runbook with `--dry-run` (Task 11), idempotency keys and normalised event storage. The two `payment_accounts` rule changes aren't needed until slice 2 or 3. "What the code needs first": the gift postings and the organisation payable (Task 5), and the gift match (Task 8), are done. `collect_transfers` and the bank-name check are slice 3. |
| §14 Builder's        | done for slice 1 | C1 to C11.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| §15 Claude's calls   | carried          | The `giving_collect` gate (Tasks 2, 4) is in. The others belong to later slices.                                                                                                                                                                                                                                                                                                                                                                                                 |

## Owner question (only the owner can answer)

- **Q1: gifts before the organisation's bank is set.** Spec §5.2 says a You collect organisation is ready only once its receive-only account exists and its bank has passed the name check. §7 says one "can't take gifts without a verified bank". Settlement details are slice 3. So slice 1 lets a verified organisation on staging take You collect gifts while TipMe holds them, with no bank on file yet.
  - **Recommended:** yes, on staging only.
  - Production can't take a real gift in this slice: `bachs-live` has no gift collection (Task 4). Slice 3 adds the bank and receive-only account to readiness before transfers, and before `bachs-live` is opened.
