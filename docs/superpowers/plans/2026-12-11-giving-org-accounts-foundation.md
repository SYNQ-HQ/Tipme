# TipMe Giving Phase 2: Shared Foundation for Slices 2 and 3 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lay the smallest shared base so that slice 2 (the direct route and route switching, spec §5.1, §6) and slice 3 (fees, organisation limits, settlement details, withdrawals, Settlement view, Paid out, spec §7, §8, §11) can be built at the same time in two worktrees, touching mostly different files. Nothing a giver, an organisation or a person tipping sees changes.

**Architecture:** Four kinds of shared work, and nothing else:

1. **One migration (0154):** organisations can own partner accounts, at most one merchant account and one receive-only account per provider and environment (§13's two rule changes, widened for organisations only). Two owner-only permissions, `giving.route` and `giving.fees`.
2. **Organisation accounts in code:** one reader, the reference lookup that webhooks use, and the existing sweeps kept blind to organisation rows.
3. **Seams.** Small files that hold today's behaviour behind a stable signature. Each slice then fills in its own file and never edits a shared one:
   - account readiness per route;
   - the fee rates a gift is priced with;
   - booking a direct gift;
   - scheduling a You collect gift's transfer;
   - two more inputs on the gift collection's `start`.
4. **Homes for each slice's list values.** Permissions, serious actions, audit actions, notification kinds, issue kinds and copy are each spread in from one file per slice, so neither slice edits the same list line.

**Tech Stack:** TypeScript strict. NestJS (API), Drizzle/Postgres (drizzle-kit migrations), Zod contracts, `node --test`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-09-giving-phase2-money-design.md` ("the spec", §n). Slice 1, built and merged: `docs/superpowers/plans/2026-12-10-giving-phase2-slice1-collect.md` (its C1–C11 stand). Who owns which files after this lands: `docs/superpowers/plans/2026-12-11-giving-slices-2-3-split.md` ("the split").

## Global Constraints

**From the spec (verbatim)**

- "**Pretend provider first.** All development and tests run on the pretend provider ... Agents never call the partner's live or sandbox API." (§13)
  - No test, script or agent step reaches `api.bachs.io` or `sandbox-api.bachs.io`.
- "**Tips and businesses unchanged.** With Giving off, no tip or business behaviour changes, and the existing suites prove it." (§13)
- "`payment_accounts` allows one account per owner per provider and environment; an organisation may need two (§6); `receive_only` is allowed only for businesses (`payment_accounts_receive_only_business`). Both are widened for organisations only, and tested so they stay as they were for people and businesses." (§13)
- "**Claude's call:** `giving.route` and `giving_fee.set` are held by the owner role only, until the owner names others." (§13)
- "Every gift copies the route when it starts ... Every later step reads the **gift's** route, never the organisation's." (§5.3)
- "**Naming the partner.**" and "**No claims.**" (§2, §13). Every new copy object is covered by `giving-copy.test.mjs`'s ban: `/bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i`.

**Project rules** (as slice 1's plan; repeated where they bind this plan)

- **Never edit** `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`, `docs/design/DECISION-LOG.md` or `docs/design/redesign/README.md`.
- **Migration:**
  - Task 2 makes `0154_giving_org_accounts.sql`, the next free number after #442's `0153_partner_event_gaps`. Build on dev once #442 is merged; if dev has moved on, use the next free number at build time.
  - Generate it with `pnpm --filter @tipme/database generate`, then rename the file and its journal tag. Hand-written SQL is appended below the generated part.
  - The journal `when` must be later than `1796941253281`.
  - Never edit a merged migration.
- **TDD:** each task starts with a failing test and proves that it fails.
- **Lanes:** integration runs on lane 4, one file at a time. No local full suites (owner, 10 Dec). Mac load: at most 2 heavy builds at once.
- **Public repo:** made-up people only (Ada Okafor, Tobi Adeyemi, Grace Nwosu). Organisations are "Grace Assembly" and the like.
- **Git:**
  - Commit on `feat/giving-org-accounts`. Never push without the owner's go-ahead.
  - Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - No `--no-verify`, no bare `git stash`.
- **Evidence:** every task report names the commands it ran and their pass/fail output.
- **Seam markers:** every stub this plan adds carries one comment, `// SEAM(slice 2): …` or `// SEAM(slice 3): …`. It names who replaces the body, so a grep finds every hand-off.

## Review Focus

1. **A person or a business tries to get a second payment account on the same provider and environment.**
   - Expected: still refused (`payment_accounts_profile_provider_environment` / `payment_accounts_business_provider_environment`). A person's account is still never `receive_only`.
   - Test: Task 2, `people and businesses keep one account per provider and environment, and only businesses and organisations receive only`.
2. **An organisation gets a second merchant account, or a second receive-only account, on the same provider and environment.**
   - Expected: refused by `payment_accounts_organisation_provider_environment_kind`. One of each is accepted.
   - Test: Task 2, `an organisation holds one merchant and one receive-only account, never two of a kind`.
3. **The partner sends an account update or a payout event for an organisation's account.**
   - Expected: the account update is `ignored`. It is never parked as an unknown account and never refreshed as a person's (no `personOf` throw).
   - Test: Task 3, `an organisation's account event is ignored, not parked or treated as a person's`.
4. **An organisation's route account turns not ready (a seam answers false) while a giver is already at checkout, and then they pay.**
   - Expected: new starts and repeat starts get 409 `GIVING_NOT_TAKING_GIFTS`. A payment that is confirmed is still recorded and booked, because the confirm path never reads readiness.
   - Test: Task 4, `an organisation whose route account is not ready takes no new gift, and a paid gift is still booked`.
5. **A per-organisation fee and a TipMe-pays waiver both apply.**
   - Expected: the waiver wins (fee 0, 0 bps). A custom fee overrides the plan rate on Free and on Pro alike. A repeat start keeps the snapshot it was made with.
   - Test: Task 5, the `priceGift` table and `a repeat start keeps its snapshot when the rates change`.

## Commands

| What            | Command                                                                                                                                                                          | Passing output      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Domain          | `pnpm --filter @tipme/domain build && pnpm --filter @tipme/domain test`                                                                                                          | `# fail 0`          |
| Contracts       | `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test`                                                                                                    | `# fail 0`          |
| API unit        | `pnpm --filter @tipme/api build && pnpm --filter @tipme/api test`                                                                                                                | `# fail 0`          |
| **IT `<file>`** | `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane4 node --import ./packages/observability/dist/register.js --test --test-concurrency=1 <file>` | `# fail 0`          |
| Migration check | `pnpm --filter @tipme/database generate`                                                                                                                                         | "No schema changes" |
| Task gate       | `pnpm format:check && pnpm lint && pnpm typecheck`                                                                                                                               | exit 0              |

Run every command from `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/giving-org-accounts`.

---

### Task 1: Owner-only permissions, and a home for each slice's list values and copy

Two permissions are added, and each slice gets its own files to add list values to. After this task, neither slice edits `OPS_PERMISSIONS`, `SERIOUS_ACTIONS`, `GIVING_AUDIT_ACTIONS`, the notifications kind list, `ISSUE_KINDS`, the Giving audit words, `registerRealSeriousActions` or the gating test's `wired` map.

**Files:**

- Modify: `packages/contracts/src/ops-catalogue.ts`
  - Add `'giving.route'` and `'giving.fees'` to `OPS_PERMISSIONS`, after `'bank_names.review'`.
  - Catalogue entries, both `group: 'money'`, `sensitive: true`:
    - `giving.route`: "Switch a Giving organisation between the direct route and You collect, with a second person"
    - `giving.fees`: "Set Giving fees and limits, for every organisation or for one, with a second person"
  - `SERIOUS_ACTIONS` ends `...GIVING_ROUTE_SERIOUS_ACTIONS, ...GIVING_SETTLEMENT_SERIOUS_ACTIONS`.
  - `SERIOUS_ACTION_WORDS` and `SERIOUS_ACTION_PERMISSIONS` spread the matching per-slice records.
- Create: `packages/contracts/src/giving-route-copy.ts` and `packages/contracts/src/giving-settlement-copy.ts`. Both are zod-free. Each exports, all empty (`[] as const` / `{} as const`):
  - `GIVING_<S>_SERIOUS_ACTIONS`, `GIVING_<S>_SERIOUS_ACTION_WORDS`, `GIVING_<S>_SERIOUS_ACTION_PERMISSIONS`;
  - `GIVING_<S>_AUDIT_ACTIONS`, `GIVING_<S>_AUDIT_WORDS`;
  - `GIVING_<S>_NOTIFICATION_KINDS`;
  - `GIVING_<S>_ISSUE_KINDS`;
  - `GIVING_<S>_COPY`.

  `<S>` is `ROUTE` or `SETTLEMENT`. Type the records so that adding a value to a list without its words or permission fails typecheck. For example: `satisfies Record<(typeof GIVING_ROUTE_SERIOUS_ACTIONS)[number], string>`.

- Create: `packages/contracts/src/giving-route.ts` and `packages/contracts/src/giving-settlement.ts`. These are empty modules with a header comment ("slice 2's / slice 3's DTOs and schemas live here").
- Modify: `packages/contracts/src/index.ts` and `packages/contracts/src/copy.ts`. Add one `export *` per new file (index gets all four; copy gets the two `-copy` files).
- Modify: `packages/contracts/src/giving.ts`
  - `GIVING_AUDIT_ACTIONS` ends `...GIVING_ROUTE_AUDIT_ACTIONS, ...GIVING_SETTLEMENT_AUDIT_ACTIONS`.
  - New `GIVING_NOTIFICATION_KINDS = ['giving_verified', 'giving_more_needed', ...GIVING_ROUTE_NOTIFICATION_KINDS, ...GIVING_SETTLEMENT_NOTIFICATION_KINDS] as const`.
- Modify: `packages/contracts/src/ops.ts`. `ISSUE_KINDS` ends with the two `..._ISSUE_KINDS` spreads.
- Modify: `packages/database/src/operations/issues.ts`, `SEVERITY: Record<IssueKind, IssueSeverity>` (~:77). It ends with `...GIVING_ROUTE_ISSUE_SEVERITY, ...GIVING_SETTLEMENT_ISSUE_SEVERITY`, at the same fixed point as the kind spreads. Without this the record no longer covers `IssueKind` once a slice adds a kind, and typecheck fails.
- Create: `packages/database/src/operations/giving-route-issues.ts` and `giving-settlement-issues.ts`. Each exports an empty `GIVING_<S>_ISSUE_SEVERITY = {} satisfies Record<(typeof GIVING_<S>_ISSUE_KINDS)[number], IssueSeverity>`, with a SEAM marker. The severity type lives in the database package, so these records can't sit in contracts.
- Modify: `packages/contracts/src/copy.ts`. The Giving audit words record (~line 945) spreads `GIVING_ROUTE_AUDIT_WORDS` and `GIVING_SETTLEMENT_AUDIT_WORDS`.
- Modify: `packages/database/src/schema.ts:1024`. Replace the inline `'giving_verified', 'giving_more_needed'` with `${sql.raw(GIVING_NOTIFICATION_KINDS…)}`, in the same position, so the generated SQL is unchanged.
- Create: `packages/database/src/operations/serious-actions-acting.ts`. Move `servicesOf`, `DryRunDone`, `dryRun` and `acting` (`serious-actions-registered.ts` ~:189–235) here unchanged and export them. `serious-actions-registered.ts` imports them from here. The per-slice files below import them from here too: importing from `serious-actions-registered.ts` would be a cycle, because that file imports the per-slice files.
- Create: `packages/database/src/operations/serious-actions-giving-route.ts` and `serious-actions-giving-settlement.ts`.
  - They export `registerGivingRouteActions(): void` and `registerGivingSettlementActions(): void`, with empty bodies and a SEAM marker.
  - Call both at the end of `registerRealSeriousActions` (`serious-actions-registered.ts`).
- Create: `tests/integration/serious-gating-giving-route.mjs` and `serious-gating-giving-settlement.mjs`.
  - They export `givingRouteWired(ctx)` and `givingSettlementWired(ctx)`, each returning `{}`.
  - `ctx` is `{ q, db: () => database.db, person }`.
  - Spread both into `wired` in `tests/integration/ops-serious-gating.test.mjs`.
- Modify: `docs/runbooks/admin-roles.md`. Add the two permission rows after `bank_names.review`: "owner holds it; no other role until the owner names one (spec §13)".
- Test: `packages/contracts/test/ops-catalogue.test.mjs`, `packages/contracts/test/giving-copy.test.mjs`

**Interfaces:**

- Produces:
  - `OpsPermission` gains `'giving.route' | 'giving.fees'`.
  - The sixteen exports above, which are the only place slices 2 and 3 add list values and words.
  - `GIVING_NOTIFICATION_KINDS`.
  - `GIVING_ROUTE_ISSUE_SEVERITY` and `GIVING_SETTLEMENT_ISSUE_SEVERITY` (`@tipme/database`).
  - `servicesOf`, `dryRun` and `acting` from `serious-actions-acting.ts`, with their current signatures.
  - `registerGivingRouteActions` and `registerGivingSettlementActions`.
  - `givingRouteWired` and `givingSettlementWired`.

- [ ] **Step 1: Write the failing tests**
  - In `ops-catalogue.test.mjs`:
    - `OPS_PERMISSIONS.length === 35`.
    - `OPS_CATALOGUE['giving.route'].sensitive === true` and `.group === 'money'`; the same for `'giving.fees'`.
    - The `SERIOUS_ACTIONS` size assertion becomes `41 + GIVING_ROUTE_SERIOUS_ACTIONS.length + GIVING_SETTLEMENT_SERIOUS_ACTIONS.length`.
    - New test `every Giving slice action has words and a permission`: for each action in both slice lists, `SERIOUS_ACTION_WORDS[a]` is non-empty and `SERIOUS_ACTION_PERMISSIONS[a]` is in `OPS_PERMISSIONS`.
  - In `giving-copy.test.mjs`:
    - The ban test also scans `GIVING_ROUTE_COPY`, `GIVING_SETTLEMENT_COPY`, `GIVING_ROUTE_AUDIT_WORDS` and `GIVING_SETTLEMENT_AUDIT_WORDS`.
    - Keep `words.length > 8` on `GIVING_COPY` only; the new objects may be empty.
- [ ] **Step 2: Run Contracts.** Expected: FAIL. The imports are undefined and the length is 33.
- [ ] **Step 3: Implement** as listed in Files.
- [ ] **Step 4: Run Contracts, then the Task gate, then the Migration check.**
  - Expected: `# fail 0` and exit 0.
  - The Migration check must still say "No schema changes": the list values are the same until Task 2.
  - Do not run the gating IT file here; Task 2 runs it after the migration.
- [ ] **Step 5: Commit** `feat(giving): owner-only route and fee permissions, a home for each slice's lists`

---

### Task 2: Organisations own partner accounts (migration 0154)

**Files:**

- Modify: `packages/database/src/schema.ts`, `paymentAccounts` (~:804):
  - Add `organisationId: uuid('organisation_id').references(() => givingOrganisations.id)`.
  - Keep the constraint name `payment_accounts_owner` (an existing test matches it). Its body becomes `num_nonnulls(profile_id, business_id, organisation_id) = 1`.
  - Drop `payment_accounts_receive_only_business`. Add `payment_accounts_receive_only_owner`: `NOT receive_only OR business_id IS NOT NULL OR organisation_id IS NOT NULL`.
  - Add `unique('payment_accounts_organisation_provider_environment_kind').on(organisationId, provider, environment, receiveOnly)`. This allows one merchant and one receive-only account per organisation, and leaves people and businesses as they are.
  - Update the comments on `profileId` and `receiveOnly` to name organisations (§5.1, §5.2).
- Create: `packages/database/drizzle/0154_giving_org_accounts.sql`. It is generated, with its journal entry and snapshot. It also regenerates `role_permissions_known` and `staff_permission_overrides_known` for Task 1's permissions.
  - Append by hand, as `0148` did:
    ```sql
    -- ensureOwnerRole runs only when an owner is granted, so the existing owner gets the new
    -- permissions here (spec §13: owner role only). Safe to run twice.
    INSERT INTO role_permissions (role_id, permission)
    SELECT id, p FROM roles, unnest(ARRAY['giving.route', 'giving.fees']) AS p WHERE id = 'owner'
    ON CONFLICT DO NOTHING;
    ```
- Test: `packages/database/test/integration/business-r2-schema.test.mjs` (existing rules) and `packages/database/test/integration/giving-schema.test.mjs` (new)

**Interfaces:**

- Produces: the `payment_accounts.organisation_id` column and the three constraints named above. Task 3, slice 2 and slice 3 rely on those exact names.

- [ ] **Step 1: Write the failing tests** (raw inserts, as `business-r2-schema.test.mjs` does)
  - `giving-schema.test.mjs`, test `an organisation holds one merchant and one receive-only account, never two of a kind`:
    - A merchant row (`receive_only false`) and a receive-only row for the same organisation, `bachs`/`sandbox`, are both accepted.
    - A second merchant row is refused with `/payment_accounts_organisation_provider_environment_kind/`.
    - So is a second receive-only row.
    - A second merchant row on `live` is accepted.
  - The same file, test `an account has exactly one owner`:
    - `organisation_id` together with `profile_id` is refused with `/payment_accounts_owner/`.
    - All three owners null is refused the same way.
  - `business-r2-schema.test.mjs`, test `people and businesses keep one account per provider and environment, and only businesses and organisations receive only`:
    - The existing duplicate-row refusals stand.
    - A person's row with `receive_only true` is refused with `/payment_accounts_receive_only_owner/`.
  - `tests/integration/ops-roles.test.mjs`: after migration the owner role holds `giving.route` and `giving.fees`, and no other seeded role does.
- [ ] **Step 2: Run IT on each file.** Expected: FAIL, because the column and constraints don't exist.
- [ ] **Step 3: Implement**, generate, rename to `0154_giving_org_accounts`, and append the grant.
- [ ] **Step 4: Run the Migration check, IT on the files above, and IT on `tests/integration/ops-serious-gating.test.mjs`.**
  - Expected: "No schema changes", then `# fail 0`.
  - The gating test proves Task 1's empty spreads leave the catalogue wired.
- [ ] **Step 5: Commit** `feat(giving): organisations can own a merchant and a receive-only partner account (0154)`

---

### Task 3: Organisation accounts in code: one reader, the reference lookup, quiet sweeps

**Files:**

- Create: `packages/database/src/operations/giving-accounts.ts`. Export it from `packages/database/src/index.ts`, after `giving-money.js`.
- Modify: `packages/database/src/operations/payment-accounts.ts`, `findPaymentAccountByReference` (~:689).
- Modify: `apps/api/src/webhooks/webhook.service.ts`, the account-event path (~:841). An organisation's account is `'ignored'`, with `// SEAM(slice 2): refresh a merchant account's readiness`. The payout path (~:682) needs only the type change.
- Modify: `packages/database/src/operations/provider-split.ts` (~:143) and `packages/database/src/operations/issues.ts`, both the unknown-account detector (~:557) and its resolver (~:843). Each scan adds `organisation_id IS NULL`, with `// SEAM(slice 2): organisation accounts' own issues`.
- Modify: `packages/database/test/integration/giving-fixtures.mjs` and `tests/e2e/giving-fixtures.ts`:
  - Add `seedOrganisationAccount` to both.
  - `seedOrganisation` in both gains `merchantAccount = status === 'verified'`. When true, it seeds a ready `mock` merchant account (`ACTIVE`, charges and payouts enabled, `manual_payouts_at` set). Then slice 2's real `directAccountReady` keeps the phase 1 and slice 1 suites passing, and neither slice edits `seedOrganisation`.
  - Below `seedOrganisationAccount`, leave the marker comment `// Slice 3: seedOrganisationBank goes here.` Slice 3 adds its bank fixture at that spot only, in both files.
- Test: `packages/database/test/integration/giving-accounts.test.mjs` (new), `packages/database/test/integration/provider-split.test.mjs`, `packages/database/test/integration/issues.test.mjs`, `tests/integration/bachs-account-webhooks.test.mjs`

**Interfaces:**

- Produces (`@tipme/database`):
  ```ts
  export interface OrganisationAccountRow {
    id: string;
    status: PaymentAccountStatus;
    providerAccountReference: string | null;
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    requirementsDue: string[];
    manualPayouts: boolean; // manual_payouts_at IS NOT NULL
  }
  export interface OrganisationAccounts {
    merchant: OrganisationAccountRow | null; // receive_only = false
    receiveOnly: OrganisationAccountRow | null; // receive_only = true
  }
  /** One copy holds one environment's accounts (as issues.ts assumes), so provider alone picks them. */
  export function organisationPaymentAccounts(
    db: Database | Tx,
    input: { organisationId: string; provider: string },
  ): Promise<OrganisationAccounts>;
  ```
  `provider` is the recorded name (`'mock'` or `'bachs'`). If more than one row of a kind exists, the newest `created_at` wins.
- Changes `findPaymentAccountByReference`'s return type to `{ profileId: string | null; businessId: string | null; organisationId: string | null } | null`, with exactly one of the three non-null. Callers that read `profileId === null` as "a business" must now check `businessId`.
- Produces (test fixture):

  ```js
  export async function seedOrganisationAccount(pool, organisationId,
    { receiveOnly = false, status = 'ACTIVE', provider = 'mock', environment = 'sandbox',
      reference = `acct_${randomUUID().slice(0, 8)}`, chargesEnabled = !receiveOnly,
      manualPayouts = true } = {}) // → account id; manualPayouts sets manual_payouts_at = now()
  ```

- [ ] **Step 1: Write the failing tests**
  - `giving-accounts.test.mjs`:
    - `an organisation with no accounts has neither`: returns `{ merchant: null, receiveOnly: null }`.
    - `an organisation's merchant and receive-only accounts are read apart`: after two `seedOrganisationAccount` calls, each kind comes back with its own reference, and `manualPayouts` reflects `manual_payouts_at`.
    - `findPaymentAccountByReference names the organisation`: returns `{ organisationId, profileId: null, businessId: null }`. A person's and a business's rows still return their own owner.
  - `giving-accounts.test.mjs`: `a verified organisation is seeded with a ready mock merchant account, a pending one with none`. `seedOrganisation()` gives `merchant.status 'ACTIVE'` and `manualPayouts true`. `seedOrganisation({ status: 'pending' })` and `seedOrganisation({ merchantAccount: false })` give `merchant: null`.
  - `provider-split.test.mjs`: `an organisation's account changes no person's or business's split`. Seed an organisation account on an old provider; the split results equal those of the same run without it.
  - `issues.test.mjs`: `an organisation's unknown account opens no person's issue`. An organisation row with status `UNKNOWN` and no reference opens no `payment_account_unresolved` issue.
  - The webhook test: `an organisation's account event is ignored, not parked or treated as a person's`. A Bachs `account` event naming an organisation's reference answers `'ignored'`, records no unmatched event, and never calls `getRecipientAccount`.
- [ ] **Step 2: Run IT on each file.** Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces and Files.
- [ ] **Step 4: Run IT on each file, API unit, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): read an organisation's partner accounts; keep tip sweeps to people and businesses`

---

### Task 4: Account readiness per route (the readiness seam)

Today an organisation takes gifts when it is verified, its route is wired, and (for You collect) the switch is on. §5.1 and §5.2 also need the route's partner account, and for You collect the bank. This task adds that condition behind one dispatcher, with each route's check in its own file. Both stubs answer `true`, so behaviour is unchanged until a slice fills them in. Slice 1's Q1 (You collect without a bank, staging only) keeps holding until slice 3.

**Files:**

- Modify: `packages/domain/src/giving.ts`
  - `GivingNotTakingReason` gains `'account_not_ready'`.
  - `GivingReadiness` gains `providers: Readonly<Record<GivingRoute, string>>`.
  - `givingReadiness` input gains `accountReady: boolean`.
  - Add `givingRefusalCode`.
- Create: `packages/database/src/operations/giving-account-readiness.ts` (the dispatcher; owned by neither slice).
- Create: `packages/database/src/operations/giving-direct-account.ts` (`// SEAM(slice 2)`) and `packages/database/src/operations/giving-collect-account.ts` (`// SEAM(slice 3); slice 1 Q1`).
- Modify: `packages/database/src/operations/giving-public.ts` (`resolveGivingAddress` ~:83 and the readiness call ~:262) and `packages/database/src/operations/giving-gifts.ts` (`startGift` ~:115–170). Both use `givingRefusalCode` instead of the inline mapping.
- Modify: `apps/api/src/giving/giving-readiness.ts`. `givingReadinessNow` fills `providers` from `collections[route].name`.
- Modify: `packages/database/src/operations/giving-ops.ts` (~:205). The ops organisation detail also calls `givingReadiness`. It passes `accountReady` from `routeAccountReady`, the same way `resolveGivingAddress` does, so staff see the same answer the page gives.
- Modify: `packages/contracts/src/giving.ts` (~:429). `OpsGivingOrganisationDetail.notTakingReason` gains `'account_not_ready'`.
- Modify: `apps/web/src/app/ops/giving/organisations/[organisationId]/page.tsx` (~:83). `NOT_TAKING_WORDS` gains `account_not_ready: 'Its partner account or bank isn’t ready for this route yet'` (staff-only words, inline as the others). Without these two changes, the foundation's own typecheck fails.
- Export the three new files from `packages/database/src/index.ts`.
- Test: `packages/domain/test/giving.test.mjs`, `packages/database/test/integration/giving-public.test.mjs`, `packages/database/test/integration/giving-gifts.test.mjs`, `packages/database/test/integration/giving-collect-confirm.test.mjs`

**Interfaces:**

- Produces (`@tipme/domain`):
  ```ts
  export type GivingNotTakingReason =
    'not_verified' | 'collect_off' | 'route_unavailable' | 'account_not_ready';
  export function givingReadiness(
    input: {
      verified: boolean;
      route: GivingRoute;
      accountReady: boolean;
    } & GivingReadiness,
  ): { takingGifts: boolean; reason: GivingNotTakingReason | null };
  /** not_verified, collect_off, account_not_ready → 'GIVING_NOT_TAKING_GIFTS'; route_unavailable → 'GIVING_COLLECTION_NOT_CHOSEN'. */
  export function givingRefusalCode(
    reason: GivingNotTakingReason | null,
  ): 'GIVING_NOT_TAKING_GIFTS' | 'GIVING_COLLECTION_NOT_CHOSEN' | null;
  ```
  The order is `not_verified`, `collect_off`, `route_unavailable`, `account_not_ready`. A copy that can't take the route says so before the organisation's own setup does.
- Produces (`@tipme/database`):
  ```ts
  export type RouteAccountCheck = (
    db: Database | Tx,
    input: { organisationId: string; route: GivingRoute; provider: string },
  ) => Promise<boolean>;
  export const routeAccountReady: RouteAccountCheck; // dispatches on route
  export function directAccountReady(
    db: Database | Tx,
    input: { organisationId: string; provider: string },
  ): Promise<boolean>; // stub: true
  export function collectAccountReady(
    db: Database | Tx,
    input: { organisationId: string; provider: string },
  ): Promise<boolean>; // stub: true
  ```
- Changes:
  - `resolveGivingAddress(db, orgSlug, path, now, readiness: GivingReadiness & { accountCheck?: RouteAccountCheck })` and `publicGivingPage(..., readiness, now?)` with the same widened type.
  - `startGift`'s input gains `accountCheck?: RouteAccountCheck`. It defaults to `routeAccountReady` everywhere.
  - The check runs only when the organisation is verified, the route is wired, and (for collect) collect is on, so a page that is already refused costs no query.
  - The repeat-start path checks the gift's own route (§5.3).
- **Slice 2's switch reuses `routeAccountReady` for "the new route isn't ready" (§6).** No other readiness code exists for the switch.

- [ ] **Step 1: Write the failing tests**
  - `giving.test.mjs`:
    - Extend the table test with `accountReady`. `accountReady: false` on an otherwise-ready organisation gives `account_not_ready`. Every earlier reason still wins over it.
    - `givingRefusalCode` maps each of the four reasons, and `null` to `null`.
  - `giving-public.test.mjs`: `a page whose route account is not ready isn't taking gifts`. With `accountCheck: async () => false`, the page has `takingGifts false`; without it, `true`, as today.
  - `giving-gifts.test.mjs`: `an organisation whose route account is not ready takes no new gift, and a repeat start is refused too`. With `accountCheck` false: `GIVING_NOT_TAKING_GIFTS`, nothing stored, and the collection is never called.
  - `giving-collect-confirm.test.mjs`: `an organisation whose route account is not ready takes no new gift, and a paid gift is still booked`. Start a collect gift with the default check, then confirm it with the read-back succeeding. It is `successful`, with one `gift_payment`. The confirm path takes no `accountCheck` at all; assert by signature that `confirmGift`'s input has no such field.
  - `giving-account-readiness` (in `giving-public.test.mjs`): `the route checks answer ready until a slice fills them in`. `routeAccountReady` is `true` for both routes on a verified organisation with no accounts.
- [ ] **Step 2: Run Domain, then IT on each file.** Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run Domain, API unit, IT on each file and on `tests/integration/gift-checkout-api.test.mjs`, then the Task gate.**
  - Expected: `# fail 0`, exit 0. Phase 1 and slice 1 suites are unchanged.
- [ ] **Step 5: Commit** `feat(giving): route account readiness behind one check, one file per route`

---

### Task 5: The fee rates a gift is priced with (the fee seam)

**Files:**

- Modify: `packages/domain/src/giving.ts`. `priceGift` input gains `customBps?: bigint | null`. Add `GiftFeeRates`.
- Create: `packages/database/src/operations/giving-fee-rates.ts` (`// SEAM(slice 3): staff settings giving_fee_free_bps / giving_fee_pro_bps and organisations.custom_fee_bps`). Export it from index.
- Modify: `packages/database/src/operations/giving-gifts.ts` `startGift` (~:193). Read `giftFeeRatesFor` and pass `rates` and `customBps` to `priceGift`. The repeat path (~:297) still prices from the snapshot; it is untouched.
- Test: `packages/domain/test/giving.test.mjs`, `packages/database/test/integration/giving-gifts.test.mjs`

**Interfaces:**

- Produces (`@tipme/domain`):
  ```ts
  export interface GiftFeeRates {
    freeBps: bigint;
    proBps: bigint;
    customBps: bigint | null;
  }
  // priceGift: a TipMe-pays waiver wins; else customBps when non-null (P2-7, any plan); else the plan rate.
  ```
- Produces (`@tipme/database`):

  ```ts
  export function giftFeeRatesFor(
    db: Database | Tx,
    input: { organisationId: string; now: Date },
  ): Promise<GiftFeeRates>; // stub: { ...GIVING_FEE_DEFAULTS, customBps: null }
  ```

  Slice 3 replaces only this body. It stays the one place a gift's rate is decided; the snapshot on the gift remains the truth after start.

- [ ] **Step 1: Write the failing tests**
  - `giving.test.mjs`, the `priceGift` table on ₦10,000 (`1_000_000n`):
    - Free with no custom fee: 300 bps, fee `30_000n`.
    - Pro: 250 bps, `25_000n`.
    - Free with `customBps 400n`: 400 bps, `40_000n`.
    - Pro with `customBps 150n`: 150 bps, `15_000n`.
    - A TipMe waiver with `customBps 400n`: 0 bps, `0n`, and `organisationMinor = amount`.
  - `giving-gifts.test.mjs`:
    - `a new gift is priced at the rates in force`: a Free organisation's gift stores `fee_bps 300`.
    - `a repeat start keeps its snapshot when the rates change`: start, then `UPDATE giving_organisations SET plan = 'pro'`, then repeat start with the same key. Same `fee_bps`, and the total is unchanged.
- [ ] **Step 2: Run Domain and IT.** Expected: FAIL, because `customBps` is ignored and `giftFeeRatesFor` is missing.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run Domain, IT and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): price gifts from one fee-rate reader, with a per-organisation fee`

---

### Task 6: Booking and collection seams: direct booking, transfer scheduling, the collection's inputs

**Files:**

- Create: `packages/database/src/operations/giving-direct-money.ts` (`// SEAM(slice 2)`).
- Create: `packages/database/src/operations/giving-collect-transfers.ts` (`// SEAM(slice 3)`).
- Modify: `packages/database/src/operations/giving-money.ts` `bookGiftPayment`:
  - The `direct` branch returns `bookDirectGift(tx, gift, actualProviderFeeMinor)`.
  - The `collect` branch posts as today, then calls `scheduleGiftTransfer(tx, …)`.
  - After this, neither slice edits `giving-money.ts`.
- Modify: `packages/database/src/operations/giving-collection.ts`. `GiftCollection.start`'s input gains `organisationId: string` and `feeMinor: bigint`. `pretendGiftCollection` and `collectGiftCollection` drop them before calling their providers. Slice 1's provider shapes don't change.
- Modify: `packages/database/src/operations/giving-gifts.ts`. `startGift` passes `organisationId: row.organisationId` and `feeMinor: row.feeMinor ?? 0n` (the snapshot).
- Export the two new files from index.
- Test: `packages/database/test/integration/giving-gifts.test.mjs`, `packages/database/test/integration/giving-ledger.test.mjs`

**Interfaces:**

- Produces:

  ```ts
  /** A direct gift's posting (slice 2). Stub: { booked: false }, today's behaviour. */
  export function bookDirectGift(
    tx: Tx,
    gift: {
      id: string;
      organisationId: string;
      amountMinor: bigint;
      currency: string;
      feeMinor: bigint | null;
      organisationMinor: bigint | null;
    },
    actualProviderFeeMinor: bigint,
  ): Promise<{ booked: boolean }>;
  /** Called on every collect booking, repeats included: must be idempotent per gift (slice 3). Stub: no-op. */
  export function scheduleGiftTransfer(
    tx: Tx,
    gift: {
      id: string;
      organisationId: string;
      organisationMinor: bigint;
      currency: string;
    },
  ): Promise<void>;
  ```

  `GiftCollection.start(input & { organisationId: string; feeMinor: bigint })`. `feeMinor` is TipMe's platform fee for a direct charge (§5.1).

- [ ] **Step 1: Write the failing tests**
  - `giving-gifts.test.mjs`: `the collection is told whose gift it is and TipMe's fee`. `fakeCollection` records its `start` input. A ₦10,000 Free gift's start receives `organisationId` (the organisation's id) and `feeMinor: 30_000n`.
  - `giving-ledger.test.mjs`: `a direct gift still books nothing until the direct route takes real money`. `bookGiftPayment` on a direct gift gives `{ booked: false }` and no `ledger_transactions` row.
  - `giving-ledger.test.mjs`: `a collect gift books once however often it is confirmed`. Call twice: one `gift_payment` transaction, and no error from the schedule hook.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL on the first test (no `organisationId` in the input).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run IT on both files, `giving-collect-confirm.test.mjs` and `tests/integration/gift-checkout-api.test.mjs`, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): seams for direct gift booking, collect transfer scheduling and the collection's inputs`

---

## After Task 6

The controller runs the whole gate once (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`) and confirms `git grep -n "SEAM(slice"` lists every stub this plan made. It then opens one PR into `dev` once the owner says so. There are no UI changes, so no screenshots are needed. Slices 2 and 3 branch from `dev` after the PR merges.

## Calls made (Claude's; §14 left these to the builder)

| #   | Call                                                                                                                                                                                                                                                                                                                 | What it costs if wrong                                                                                                                                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | **`collect_transfers` extended to gifts is slice 3's work, not the foundation's.** Only slice 3 sends gift transfers. Slice 2's "released at the switch" (§6) becomes slice 3's due rule: _a collect gift whose organisation's `giving_route` is now `direct` has no release wait_. Slice 2 writes no transfer rows. | If the switch flips back to collect before the next transfer sweep, those gifts wait again, and only that short window is affected. No money moves twice and none is stranded. An explicit release stamp costs one column in slice 3. |
| F2  | **Seams are stub files, one per slice-owned behaviour.** Each slice replaces a body and never edits a shared file.                                                                                                                                                                                                   | One more indirection per seam. A slice that needs a different signature edits a foundation file, and that conflict comes back (small, one function).                                                                                  |
| F3  | **At most one merchant account and one receive-only account per organisation, provider and environment** (`payment_accounts_organisation_provider_environment_kind`).                                                                                                                                                | If the partner ever replaces a closed merchant account with a new one, a migration has to relax the unique rule (the FAILED-row restart pattern of `claimBusinessPaymentAccount` avoids that for failed creations).                   |
| F4  | **Organisation account readers filter by provider only.** A copy's database holds one environment's accounts, as `issues.ts` already assumes.                                                                                                                                                                        | A database holding both sandbox and live organisation accounts would read the newest row. That is not a setup TipMe runs.                                                                                                             |
| F5  | **A new permission `giving.fees`, rather than reusing `fees.manage`**, carries `giving_fee.set` and slice 3's Giving fee and limit settings. Both new permissions are owner-only (§13).                                                                                                                              | If the owner wants Giving fees under `fees.manage`, it is one line in each slice's permission record plus a migration that drops the permission.                                                                                      |
| F6  | **`account_not_ready` is the last reason and answers 409 `GIVING_NOT_TAKING_GIFTS`.** The giver sees phase 1's "isn't taking gifts yet".                                                                                                                                                                             | A distinct giver message would need new copy. Staff can still see the reason in ops.                                                                                                                                                  |
| F7  | **Both readiness stubs answer `true`.** Slice 1's Q1 (You collect on staging without a bank) holds until slice 3 makes `collectAccountReady` require the receive-only account and a bank that passed the name check.                                                                                                 | None while production stays closed: `bachs-live` has no gift collection.                                                                                                                                                              |
| F8  | **An organisation's account webhook is `ignored` in the foundation.** Slice 2 adds the merchant refresh. Receive-only accounts are re-read when opened, as businesses' are.                                                                                                                                          | A partner update to a merchant account is lost until slice 2 ships. No organisation has one before then.                                                                                                                              |
