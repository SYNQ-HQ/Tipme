# TipMe Giving Phase 2, Slice 2: the direct route and route switching

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the pretend provider, and on staging wired to the partner's sandbox, an organisation's owner can set up the organisation's own merchant account with the payment partner. A verified organisation on the direct route takes gifts charged on that account, with TipMe's fee as the platform fee. Each gift is decided by read-back and booked once to the organisation's payable. Staff can switch an organisation between routes as a serious action (`giving_route.switch`, `giving.route`), and the organisation is told. The default route for new organisations is a staff setting. The organisation's dashboard says how gifts reach it and shows the account set-up card.

**Architecture:** This slice fills the foundation's slice 2 seams and adds files named `giving-route*` / `giving-direct*`:

- **Accounts.** `giving-direct-accounts.ts` (database) records an organisation's merchant row in `payment_accounts`, using the claim, record and mark pattern that people's accounts already use. `GivingDirectAccountService` (API) drives the partner calls: create, read, onboarding link, manual payouts. `refreshDirectAccount` is shared by the service and the webhook.
- **Gifts.** `directGiftCollection` charges the organisation's account through one `DirectGiftProvider` shape, which has a pretend adapter and a partner adapter. `giftReadBack` passes the gift's fee snapshot as the platform-fee expectation. `bookDirectGift` posts `buildGiftDirectPosting`.
- **Switching.** `giving-route-switch.ts` holds the serious action's work, run in one transaction. Its refusals reuse the foundation's `routeAccountReady`. It writes the switch row, the organisation's audit row, an in-app notice and an email.
- **Screens.** An ops panel (`OrgRoutePanel`), a default-route card on the ops settings page, and a dashboard section (`RouteSection`).

**Tech Stack:** TypeScript strict. NestJS (API), BullMQ worker, Drizzle/Postgres (drizzle-kit), Zod contracts, Next.js App Router, `node --test`, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-09-giving-phase2-money-design.md` ("the spec", §n), mainly §5.1, §5.3, §6, §11, §13 and §15. It builds on:

- the foundation, `docs/superpowers/plans/2026-12-11-giving-org-accounts-foundation.md` (its Interfaces are taken as given, and called "the foundation");
- the binding file split, `docs/superpowers/plans/2026-12-11-giving-slices-2-3-split.md` ("the split");
- slice 1, `docs/superpowers/plans/2026-12-10-giving-phase2-slice1-collect.md` (merged; its C1–C11 stand).

## Global Constraints

**From the spec (verbatim)**

- "**Pretend provider first.** All development and tests run on the pretend provider, extended with organisation accounts, transfers, refunds and disputes. Agents never call the partner's live or sandbox API." (§13)
  - No test, script run or agent step reaches `api.bachs.io` or `sandbox-api.bachs.io`. Partner adapter tests stub `fetch`, and any unstubbed `bachs.io` URL fails the test. `docs.bachs.io` may be read.
- "**The account.** The organisation gets a merchant account with the partner (`createRecipientAccount`, `entityType: 'company'`). The partner's own hosted onboarding (`createOnboardingLink`) collects the partner's full business verification ... TipMe never sees or stores those documents." (§5.1)
- "**Ready means** the partner account is active and able to take payments, and the organisation's TipMe verification is approved." (§5.1)
- "**A gift** is a charge on the organisation's account (`initializePayment` as the organisation's account). TipMe's fee is the platform fee. The money settles into the organisation's own partner balance." (§5.1)
- "Every gift copies the route when it starts ... Every later step reads the **gift's** route, never the organisation's." (§5.3) "A gift already at checkout finishes on the route it started on." (§6)
- "**Serious action:** `giving_route.switch`, with a reason and a second staff approver. **Permission:** a new `giving.route`, held by the owner role." Refusals: "the new route isn't ready (§5); the switch is to You collect and `giving_collect` is off; a switch for this organisation is already in progress." (§6)
- "**On approval, in one transaction:** the organisation's `giving_route` changes; a `giving_route_switches` row records the from-route, to-route, reason, requester, approver and time, with the audit entry; the organisation's owner is notified (in-app and email ...), in partner-neutral words." (§6)
- "**Direct → You collect.** The balance in the organisation's own merchant account **stays there** ... Nothing is swept." (§6) "**Switching back and forth** is allowed. Each switch is its own audited row." (§6)
- "While it is off, no organisation can be switched to You collect (the API refuses with `GIVING_ROUTE_UNAVAILABLE`), and new organisations start on direct even though the default setting says You collect." (§5.2)
- "One line in settings says how gifts reach the organisation ("Gifts go into your organisation's account with our payment partner" or "TipMe collects your gifts and pays them out to you"). The organisation can't change it." (§11)
- "**Naming the partner.**" and "**Claiming approval.**" (§2 anti-goals); "**No claims.** D-04, D-06 and D-07 stay open." (§13)
  - Every user-facing word lives in `GIVING_ROUTE_COPY`, which `giving-copy.test.mjs` scans for `/bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i`.
  - The mail template is scanned the same way (Task 8).
- "**Exactly-once.** Every partner write has a stable idempotency key per gift, refund, transfer or switch." (§13)
- "**Tips and businesses unchanged.**" (§13) No tip or business path changes behaviour. The webhook's tip branches are reached exactly as before (Task 6).

**Owned by slice 3 (do not build here):**

- releasing held money at once on a switch to direct (foundation F1; slice 2 only records the switch);
- the receive-only account, `collectAccountReady`, fees and limits, withdrawals from either account, the Settlement view and Paid out.

**Project rules**

- **The split binds.**
  - Edit only slice 2's files. Shared touch-points are edited only at the split's insertion points.
  - New files start `giving-route` or `giving-direct` in `packages/database/src/operations/`, `packages/domain/src/`, `apps/api/src/giving/`, `apps/api/src/ops/` and `apps/web/src/lib/giving/`.
- **Never edit** `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`, `docs/design/DECISION-LOG.md` or `docs/design/redesign/README.md`.
- **Migration:**
  - Task 2 makes `0155_giving_route_switch.sql`. Generate it with `pnpm --filter @tipme/database generate`, then rename the file and its journal tag. Hand-written SQL goes below the generated part. Its journal `when` must be later than the foundation's `0154` entry.
  - If slice 3 merges first, renumber as split §3 says. Never edit slice 3's migration.
- **Money:** integer minor units (`bigint`, kobo), `'NGN'`. Contracts carry amounts as integer strings. Postings balance, are append-only, and have one operation key per business operation.
- **TDD:** each task starts with a failing test, and the next step proves it fails.
- **Lanes:**
  - Integration runs on lane 4, one file at a time. No local full suites (owner, 10 Dec).
  - E2E iterates on GitHub runners. Locally, only lint and typecheck a spec.
  - Mac load: at most 2 heavy builds at once.
- **Public repo:** made-up people only (Ada Okafor, Tobi Adeyemi, Grace Nwosu). Organisations are named like "Grace Assembly". No account ids, keys or IPs.
- **Screenshots:** every UI task (7, 9, 10) needs phone (390) and desktop (1440) screenshots in the PR body, with test data only, on the `pr-assets` branch. The controller takes them once, at the end (see "Screenshots").
- **API changes:** regenerate OpenAPI (`pnpm --filter @tipme/api build && pnpm api:openapi`) and docs (`pnpm docs:generate`) in the same task.
- **Git:**
  - Commit on `feat/giving-slice2-direct`. Never push without the owner's go-ahead.
  - Messages end `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - No `--no-verify`, no bare `git stash`.
- **Evidence:** every task report names the commands it ran and their pass/fail output.

## Review Focus

1. **The organisation's merchant account is restricted while a giver is already at checkout, and then the giver pays.**
   - Expected: the payment is recorded and booked to `organisation_payable`. The confirm path never reads readiness, so the money taken is never lost.
   - New starts are refused 409 `GIVING_NOT_TAKING_GIFTS`.
   - Test: Task 5, `a direct gift paid after its organisation's account was restricted is still booked once`.
2. **The partner's payment event for a direct gift arrives before TipMe stored the start's answer** (the gift has no reference).
   - Expected: the event's reference is adopted only if it is scoped to that organisation's own merchant account and no other gift holds it. Then the gift is read back and booked once.
   - An event naming another account's checkout is kept for staff.
   - Test: Task 6, `a direct gift whose start answer was lost is recorded from the payment event, once, and never from another account's checkout`.
3. **A switch request is approved after its target route stopped being ready** (the merchant account was restricted, or `giving_collect` turned off).
   - Expected: the approval is refused and the request closed as stale. The route, the switch rows and the notifications are unchanged.
   - Test: Task 8, `an approval whose new route is no longer ready changes nothing`.
4. **A gift starts on You collect, staff switch the organisation to direct, and then the giver pays.**
   - Expected: the gift is read back by the collect collection and booked as held (slice 1's posting), never to `organisation_payable` directly. A gift started after the switch is a direct gift.
   - Test: Task 8, `a gift started before a switch finishes and is booked on the route it started on`.
5. **The partner records a different platform fee than TipMe's snapshot for a direct gift.**
   - Expected: the read-back stays `pending` with `collected: true`. The gift is never booked on an unverified fee, and never expired.
   - Test: Task 5, `a direct read-back passes the gift's own fee and a mismatch keeps the gift pending`.

## Commands

| What            | Command                                                                                                                                                                          | Passing output      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Domain          | `pnpm --filter @tipme/domain build && pnpm --filter @tipme/domain test`                                                                                                          | `# fail 0`          |
| Contracts       | `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test`                                                                                                    | `# fail 0`          |
| Payments unit   | `pnpm --filter @tipme/payments build && pnpm --filter @tipme/payments test`                                                                                                      | `# fail 0`          |
| Mail            | `pnpm --filter @tipme/mail build && pnpm --filter @tipme/mail test`                                                                                                              | `# fail 0`          |
| API unit        | `pnpm --filter @tipme/api build && pnpm --filter @tipme/api test`                                                                                                                | `# fail 0`          |
| Worker unit     | `pnpm --filter @tipme/worker test`                                                                                                                                               | `# fail 0`          |
| Web unit        | `pnpm --filter @tipme/web test`                                                                                                                                                  | `# fail 0`          |
| Scripts         | `node --test scripts/giving-direct-sandbox.test.mjs`                                                                                                                             | `# fail 0`          |
| **IT `<file>`** | `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane4 node --import ./packages/observability/dist/register.js --test --test-concurrency=1 <file>` | `# fail 0`          |
| Migration check | `pnpm --filter @tipme/database generate`                                                                                                                                         | "No schema changes" |
| E2E spec        | `pnpm exec eslint <spec> && pnpm typecheck`                                                                                                                                      | exit 0              |
| Task gate       | `pnpm format:check && pnpm lint && pnpm typecheck`                                                                                                                               | exit 0              |

Run everything from `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/giving-slice2`, after rebasing on `dev` once the foundation PR has merged.

---

### Task 1: The pretend provider models organisation merchant accounts; one readiness rule for both providers

**Files:**

- Create: `packages/payments/src/bachs/organisation-accounts.ts`. Export it from `packages/payments/src/index.ts`.
- Modify: `packages/payments/src/mock/mock-provider.ts`. Add the account methods after the existing gift methods. `initializeGiftCheckout` and `verifyTransaction` gain the optional fields below.
- Test:
  - `packages/payments/test/bachs-organisation-accounts.test.mjs` (new; pure);
  - `packages/payments/test/integration/mock-organisation-accounts.test.mjs` (new; Redis, run as IT);
  - `packages/payments/test/integration/mock-gift.test.mjs`.

**Interfaces:**

- Produces (`@tipme/payments`):
  ```ts
  /** S2: ready to take gifts = bachsAccountReadiness ACTIVE and NGN bank transfer active (bank transfer is always offered, P2-11). */
  export function organisationMerchantReadiness(
    account: BachsRecipientAccount,
  ): {
    status: 'ACTIVE' | 'ONBOARDING' | 'RESTRICTED';
    chargesEnabled: boolean;
  };
  ```
  - ACTIVE by `bachsAccountReadiness` with `bankTransferStatus === 'active'` → ACTIVE.
  - Bank transfer `restricted` or `rejected` → RESTRICTED.
  - Anything else → ONBOARDING, `chargesEnabled: false`.
- `MockProvider` gains:
  ```ts
  createRecipientAccount(input: { contactEmail: string; country: string; displayName?: string; entityType: 'individual' | 'company'; idempotencyKey: string }): Promise<BachsRecipientAccount>; // mock_acct_<uuid>, one per key (Redis NX)
  getRecipientAccount(accountReference: string): Promise<BachsRecipientAccount>;
  createOnboardingLink(input: { accountReference: string; refreshUrl: string; returnUrl: string }): Promise<string>; // `/mock-onboarding/<ref>?return=<encoded returnUrl>`
  holdLocalCurrency(accountReference: string): Promise<BachsRecipientAccount>; // no-op read
  markAccount(accountReference: string, state: 'onboarding' | 'active' | 'restricted' | 'no_bank_transfer'): Promise<void>;
  ```
  - A new account is `onboarding`: `active false`, both capabilities `pending`, `feeCollector 'platform'`, `requirementsDue ['company.verification']`, `holdsLocalCurrency true`.
  - `active` sets both capabilities `active`, `active true` and no requirements.
  - `no_bank_transfer` is `active` with bank transfer `pending`.
  - `getRecipientAccount` on an unknown reference throws (as the partner's 404 would).
- `initializeGiftCheckout` input gains `accountReference?: string` and `platformFeeMinor?: bigint`, both stored. `verifyTransaction` returns `platformFeeMinor` when one was stored.

- [ ] **Step 1: Write the failing tests**
  - `bachs-organisation-accounts.test.mjs`, a table on `organisationMerchantReadiness`:
    - active, card active, bank active, fee collector platform → `ACTIVE`, `true`;
    - the same with bank `pending` → `ONBOARDING`, `false`;
    - bank `rejected` → `RESTRICTED`;
    - fee collector `connected_account` → `RESTRICTED`;
    - a new account → `ONBOARDING`.
  - `mock-organisation-accounts.test.mjs`:
    - `one key creates one pretend account`: two creates with the same key give the same reference.
    - `a pretend account is onboarding until marked`: `organisationMerchantReadiness(get)` is ONBOARDING, then `markAccount('active')` gives ACTIVE, then `'no_bank_transfer'` gives ONBOARDING.
    - `the onboarding link returns to the given page`: matches `^/mock-onboarding/mock_acct_[0-9a-f-]{36}\?return=`.
  - `mock-gift.test.mjs`: `a gift checkout on an organisation's account reads back TipMe's platform fee`. Start with `accountReference` and `platformFeeMinor: 30_000n`; `verifyTransaction` returns `platformFeeMinor 30_000n`. Without them, no `platformFeeMinor` key (phase 1 unchanged).
- [ ] **Step 2: Run Payments unit, and IT on both integration files.** Expected: FAIL. The exports don't exist.
- [ ] **Step 3: Implement** as in Interfaces. Mock keys use the existing `attemptKey(prefix, 'acct:<key>')` pattern.
- [ ] **Step 4: Run them again, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): pretend organisation merchant accounts and one readiness rule`

---

### Task 2: Route lists, error codes and the schema (migration 0155)

**Files:**

- Modify: `packages/contracts/src/giving-route-copy.ts` (the foundation's empty lists). Fill:
  - `GIVING_ROUTE_SERIOUS_ACTIONS` stays empty here. Task 8 adds `giving_route.switch` together with its registration and gating entry, because `ops-serious-gating.test.mjs` asserts that every catalogue action is wired. `approval_requests.action` has no database check, so this needs no migration.
  - `GIVING_ROUTE_AUDIT_ACTIONS = ['route.switched', 'direct_account.started']`, with words:
    - `'TipMe changed how gifts reach the organisation'`;
    - `'Started setting up the organisation’s account with our payment partner'`.
  - `GIVING_ROUTE_NOTIFICATION_KINDS = ['giving_route_switched', 'giving_direct_account_ready', 'giving_direct_account_action_needed']`.
  - `GIVING_ROUTE_ISSUE_KINDS` stays `[]` (S17).
  - `GIVING_ROUTE_COPY`, the exact words below.
- Modify: `packages/contracts/src/giving-route.ts`. Add the DTOs and zod schemas in Interfaces.
- Modify (shared, under a `// Giving slice 2` comment directly after the existing Giving codes, per the split) the codes `GIVING_ROUTE_UNCHANGED`, `GIVING_ROUTE_UNAVAILABLE`, `GIVING_ROUTE_NOT_READY` and `GIVING_ROUTE_SWITCH_PENDING`, all 409, in:
  - `packages/contracts/src/errors.ts`;
  - `packages/database/src/operations/errors.ts`;
  - `apps/api/src/http/api-exception.filter.ts` (messages and statuses).
- Modify: `packages/database/src/schema.ts`.
  - Directly after `givingGifts`, add `givingRouteSwitches` (`giving_route_switches`):
    - `id uuid pk`;
    - `organisation_id → giving_organisations` (not null);
    - `from_route`, `to_route` (text, not null);
    - `reason` (text, not null);
    - `requested_by → users` (not null);
    - `approved_by → users` (null when the action ran alone);
    - `approval_request_id → approval_requests` (null when alone);
    - `created_at`.
    - Checks: `giving_route_switches_routes` (both in `GIVING_ROUTES`, `from_route <> to_route`) and `giving_route_switches_reason` (`char_length(reason) > 0`).
    - Index `giving_route_switches_organisation` on `(organisation_id, created_at)`.
  - On `givingSettings` (slice 2's table): `defaultRoute: text('default_route').notNull().default('collect')`, with check `giving_settings_default_route` (`IN ('direct','collect')`).
- Create: `packages/database/drizzle/0155_giving_route_switch.sql`, generated, with its journal entry and snapshot. It also rewrites the notification-kind, Giving audit-action and approval-action checks that the spreads feed. Append:
  ```sql
  CREATE TRIGGER giving_route_switches_append_only BEFORE UPDATE OR DELETE ON giving_route_switches
    FOR EACH ROW EXECUTE FUNCTION tipme_forbid_mutation();
  CREATE TRIGGER giving_route_switches_no_truncate BEFORE TRUNCATE ON giving_route_switches
    FOR EACH STATEMENT EXECUTE FUNCTION tipme_forbid_truncate();
  ```
- Test:
  - `packages/contracts/test/giving-copy.test.mjs`;
  - `packages/contracts/test/ops-catalogue.test.mjs` (no edit; the counts already read the slice lists);
  - `packages/database/test/integration/giving-schema.test.mjs`.

**Interfaces:**

- `GIVING_ROUTE_COPY` (exact words; it must pass the ban):
  ```ts
  {
    dashboard: {
      title: 'How gifts reach you',
      line: { direct: 'Gifts go into your organisation’s account with our payment partner.', collect: 'TipMe collects your gifts and pays them out to you.' },
      setByTipme: 'TipMe sets this. Contact TipMe if you think it should change.',
      account: {
        none: 'Set up your organisation’s account with our payment partner to start taking gifts.',
        settingUp: 'Your account with our payment partner isn’t finished yet.',
        needsAction: 'Our payment partner needs more from you before gifts can be taken.',
        ready: 'Your account with our payment partner is ready.',
        unavailable: 'Setting up your own account isn’t open here yet.',
        ownerOnly: 'Your organisation’s owner sets this up.',
        setUp: 'Set up account', continue: 'Continue setting up', checkAgain: 'Check again',
      },
    },
    notices: {
      switchedTitle: (name: string, route: 'direct' | 'collect') => route === 'direct'
        ? `${name} now receives gifts into its own account with our payment partner`
        : `${name} now receives gifts through TipMe`,
      switchedBody: 'New gifts go this way from now. Gifts already started finish the way they began.',
      accountReadyTitle: (name: string) => `${name}’s account with our payment partner is ready`,
      accountActionTitle: (name: string) => `Our payment partner needs more from ${name}`,
      accountActionBody: 'Open How gifts reach you on your Giving page to continue.',
    },
    errors: {
      routeUnavailable: 'Setting up your own account isn’t open here yet.',
    },
  }
  ```
- `packages/contracts/src/giving-route.ts`:

  ```ts
  export type GivingDirectAccountState =
    'none' | 'setting_up' | 'needs_action' | 'ready' | 'unavailable';
  export interface GivingRouteView {
    route: 'direct' | 'collect';
    takingGifts: boolean;
    notTakingReason:
      | 'not_verified'
      | 'collect_off'
      | 'route_unavailable'
      | 'account_not_ready'
      | null;
    /** Null on You collect with no merchant account (S14). */
    directAccount: {
      state: GivingDirectAccountState;
      requirementsDue: number;
    } | null;
    canSetUp: boolean; // the viewer is the owner and the copy can set one up
  }
  export interface GivingDirectAccountStart {
    state: GivingDirectAccountState;
    onboardingUrl?: string;
  }
  export const opsGivingRouteSwitchSchema; // { to: 'direct' | 'collect', reason: 1..500 }, strict
  export const opsGivingDefaultRouteSchema; // { route, reason }, strict
  export interface OpsGivingRoutePanel {
    route: 'direct' | 'collect';
    takingGifts: boolean;
    notTakingReason: GivingRouteView['notTakingReason'];
    collectOn: boolean;
    ready: { direct: boolean; collect: boolean };
    accounts: {
      merchant: OpsOrgAccount | null;
      receiveOnly: OpsOrgAccount | null;
    }; // shown apart (§6 Ops)
    pending: {
      requestId: string;
      to: 'direct' | 'collect';
      createdAt: string;
    } | null;
    switches: {
      id: string;
      from: 'direct' | 'collect';
      to: 'direct' | 'collect';
      reason: string;
      requestedBy: string;
      approvedBy: string | null;
      at: string;
    }[];
  }
  export interface OpsOrgAccount {
    status: string;
    chargesEnabled: boolean;
    manualPayouts: boolean;
    requirementsDue: number;
  }
  export interface OpsGivingDefaultRoute {
    route: 'direct' | 'collect';
    collectOn: boolean;
    history: { route: 'direct' | 'collect'; at: string; reason: string }[];
  }
  ```

  Staff ids are shown masked as `…<last 6>`, as the settings page does.

- [ ] **Step 1: Write the failing tests**
  - `giving-copy.test.mjs`:
    - `every route word passes the ban`. Walk `GIVING_ROUTE_COPY`, call the function values with `('Grace Assembly', 'direct')` and `('Grace Assembly', 'collect')`, and include `GIVING_ROUTE_AUDIT_WORDS`.
    - The two `line` values equal the spec's §11 sentences plus a full stop.
  - `giving-schema.test.mjs`:
    - `a route switch is kept as written`: an insert is accepted; `UPDATE` and `DELETE` are refused by the trigger; `from_route = to_route` is refused with `/giving_route_switches_routes/`.
    - `the default route starts as You collect`: a `giving_settings` row inserted without `default_route` reads `'collect'`, and `'bank'` is refused with `/giving_settings_default_route/`.
- [ ] **Step 2: Run Contracts, then IT on `giving-schema.test.mjs`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Generate, rename the file to `0155_giving_route_switch`, and append the triggers.
- [ ] **Step 4: Run the Migration check, Contracts, IT on `giving-schema.test.mjs` and `tests/integration/ops-serious-gating.test.mjs`, then the Task gate.**
  - Expected: "No schema changes", `# fail 0`, exit 0.
  - The gating test still passes, because no slice 2 action is in the catalogue yet.
- [ ] **Step 5: Commit** `feat(giving): route switch table, default route setting, route words and codes (0155)`

---

### Task 3: An organisation's merchant account in the database; the direct readiness check

**Files:**

- Create: `packages/database/src/operations/giving-direct-accounts.ts`. Export it from `packages/database/src/index.ts`, directly after the `giving-money` line (split).
- Modify: `packages/database/src/operations/giving-direct-account.ts`. This is the foundation's `directAccountReady` stub; replace its body.
- Modify (only if the foundation did not; see "Foundation changes", FC-3):
  - `packages/database/test/integration/giving-fixtures.mjs` and `tests/e2e/giving-fixtures.ts`: a verified organisation is seeded with an ACTIVE `mock` merchant account by default.
  - `tests/integration/giving-ops-api.test.mjs`'s own insert: the same.
- Test: `packages/database/test/integration/giving-direct-accounts.test.mjs` (new), `packages/database/test/integration/giving-public.test.mjs`

**Interfaces:**

- Consumes: `organisationPaymentAccounts`, `OrganisationAccountRow` and `seedOrganisationAccount` (foundation Task 3); `routeAccountReady` (foundation Task 4).
- Produces (`@tipme/database`):

  ```ts
  /** One merchant row per organisation, provider and environment (0154). FAILED restarts as CREATING; a row without a reference in CREATING (older than 2 minutes) or UNKNOWN is re-created under the same key (S4). */
  export function claimOrganisationMerchantAccount(
    db: Database,
    input: {
      organisationId: string;
      provider: string;
      environment: 'sandbox' | 'live';
      now?: Date;
    },
  ): Promise<{
    accountId: string;
    create: boolean;
    providerAccountReference: string | null;
    idempotencyKey: string;
  }>;
  // Refuses GIVING_NOT_VERIFIED (not verified) and GIVING_ORGANISATION_SUSPENDED. Key: `tipme-org-acct-<accountId>`.

  /** Normalised state only. The reference is immutable once set (IDEMPOTENCY_CONFLICT). Tells the owner in-app on becoming ACTIVE (giving_direct_account_ready) or newly RESTRICTED (giving_direct_account_action_needed), once per account, state and day. */
  export function recordOrganisationMerchantAccount(
    db: Database,
    input: {
      accountId: string;
      providerAccountReference: string;
      status: 'ACTIVE' | 'ONBOARDING' | 'RESTRICTED';
      chargesEnabled: boolean;
      feeCollector: 'platform' | 'connected_account' | 'unknown';
      requirementsDue: string[];
      now?: Date;
    },
  ): Promise<{
    organisationId: string;
    becameReady: boolean;
    status: string;
  }>;

  export function markOrganisationMerchantAccount(
    db: Database,
    input: {
      accountId: string;
      outcome: 'FAILED' | 'UNKNOWN';
      now?: Date;
    },
  ): Promise<void>;

  /** Stamps payout_capabilities_requested_at / manual_payouts_at once the partner has answered. */
  export function markOrganisationPayoutSetup(
    db: Database,
    input: {
      accountId: string;
      capabilitiesRequested?: true;
      manualPayouts?: true;
      now?: Date;
    },
  ): Promise<void>;

  export function tellOwnerDirectAccount(
    tx: Tx,
    input: {
      organisationId: string;
      kind: 'giving_direct_account_action_needed';
      key: string;
      now: Date;
    },
  ): Promise<void>; // Task 8's staff-opened account uses it

  /** Shared by the dashboard and ops: the state words key. */
  export function directAccountStateOf(
    merchant: OrganisationAccountRow | null,
  ): GivingDirectAccountState;
  // null → none; ACTIVE+charges+reference+manualPayouts → ready; RESTRICTED → needs_action; else setting_up
  ```

  - `directAccountReady(db, { organisationId, provider })` is true only when the merchant row for `provider` has: `status = 'ACTIVE'`, `chargesEnabled`, a reference, `feeCollector = 'platform'` and `manualPayouts` (S2).
  - Notices go through `notifications` with `givingOrganisationId`, keyed `idFromKey('<kind>.<accountId>.<status>.<day>')`, words from `GIVING_ROUTE_COPY.notices`.

- [ ] **Step 1: Write the failing tests**
  - `giving-direct-accounts.test.mjs`:
    - `an organisation gets one merchant claim, and a failed one restarts`: two claims give one row and `create` true then false. After `markOrganisationMerchantAccount(FAILED)` the next claim has `create: true` and the same key.
    - `an unknown creation is asked again under the same key`: UNKNOWN, then claim gives `create: true` and an unchanged `idempotencyKey`.
    - `an unverified or suspended organisation can't claim`: refused with the two codes. Nothing is written.
    - `a reference is never replaced`: recording `acct_a` then `acct_b` gives IDEMPOTENCY_CONFLICT.
    - `the owner is told once when the account becomes ready`: two ACTIVE records on the same day give one `giving_direct_account_ready` notification and `becameReady` true then false.
    - `direct readiness needs an active account with TipMe-controlled payouts`: the table covers no row, ONBOARDING, ACTIVE without manual payouts, ACTIVE with fee collector `connected_account`, and ACTIVE with manual payouts. Only the last is `true`. A `bachs` row doesn't make a `mock` check true.
    - `a person's and a business's accounts are untouched`: their rows are byte-identical before and after the org operations.
  - `giving-public.test.mjs`: `a direct organisation without a ready account isn't taking gifts`. Seed with `merchantAccount: false`: `takingGifts false`, reason `account_not_ready`. A You collect organisation is unaffected.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement.** Add the fixture default (FC-3) if it isn't there yet.
- [ ] **Step 4: Run IT on both files, then IT on `giving-gifts.test.mjs`, `giving-collect-confirm.test.mjs` and `tests/integration/gift-checkout-api.test.mjs`, then the Task gate.**
  - Expected: `# fail 0`, exit 0. Phase 1 and slice 1 suites still pass on the fixture's default account.
- [ ] **Step 5: Commit** `feat(giving): an organisation's merchant account and the direct readiness check`

---

### Task 4: The owner sets up the account: service, owner endpoints, pretend onboarding

**Files:**

- Create:
  - `apps/api/src/giving/giving-direct-account.service.ts` (`GivingDirectAccountService` and the `DIRECT_ACCOUNT_PORT` token);
  - `apps/api/src/giving/giving-direct-refresh.ts` (`refreshDirectAccount`);
  - `apps/api/src/giving/giving-route.controller.ts` (owner endpoints).
- Modify: `apps/api/src/giving/giving.module.ts`. Add one line each for the controller and the service and port providers, after the last Giving line.
- Create: `apps/api/src/checkout/mock-onboarding.controller.ts`. Register it in `apps/api/src/checkout/mock-checkout.module.ts`, which is mounted only when `PAYMENT_PROVIDER=mock`.
- Create: `apps/web/src/app/mock-onboarding/[reference]/page.tsx`, the pretend partner page. It has three buttons ("Finish set-up", "Leave unfinished", "Restrict"), then goes to `return`. A `return` that is not a path under `/dashboard/giving` is replaced by `/dashboard/giving`.
- Test: `tests/integration/giving-direct-account-api.test.mjs` (new), `apps/api/test/giving-direct-refresh.test.mjs` (new; fakes)

**Interfaces:**

- Port (API):
  ```ts
  export interface DirectAccountPort {
    name: string; // 'mock' | 'bachs-sandbox'
    environment: 'sandbox' | 'live';
    createRecipientAccount: BachsProvider['createRecipientAccount'];
    getRecipientAccount: BachsProvider['getRecipientAccount'];
    createOnboardingLink: BachsProvider['createOnboardingLink'];
    holdLocalCurrency: BachsProvider['holdLocalCurrency'];
    setManualPayouts(ref: string): Promise<void>;
    payoutCapability(ref: string): Promise<{ status: string }>;
    requestPayoutCapabilities(ref: string): Promise<void>;
  }
  ```
  - `DIRECT_ACCOUNT_PORT` resolves to the mock on `mock` and the Bachs adapter on `bachs-sandbox`.
  - It is `null` on `bachs-live` (S6). Every set-up then answers 409 `GIVING_ROUTE_UNAVAILABLE`.
- Produces:

  ```ts
  /** Read back from the partner, record, and make payouts TipMe-controlled. A failed manual-payouts call leaves manualPayouts false (not ready) for the next refresh. */
  export function refreshDirectAccount(deps: {
    db: Database;
    port: DirectAccountPort;
    accountId: string;
    reference: string;
    now: Date;
    log?: (e: Record<string, unknown>) => void;
  }): Promise<{
    organisationId: string;
    status: string;
    becameReady: boolean;
  }>;

  class GivingDirectAccountService {
    /** Claim, create (key from the claim) or read, holdLocalCurrency if needed, refresh, then a link unless ACTIVE. No link goes out before manual payouts are marked (as people's accounts). */
    open(
      organisationId: string,
      opts: { returnPath: string },
    ): Promise<GivingDirectAccountStart>;
    refresh(organisationId: string): Promise<GivingDirectAccountState>;
  }
  ```

  - `createRecipientAccount` receives the owner's verified email (`givingOwnerUserId` → `users.email`) and `displayName: org.name` (S3), plus `country: org.country`, `entityType: 'company'` and the claim's key.
  - Errors:
    - a partner refusal (`BachsApiError`) is `FAILED` then 503 `DEPENDENCY_UNAVAILABLE`;
    - any other create error is `UNKNOWN` then 503 `PROVIDER_OUTCOME_UNKNOWN`;
    - a failed read or link is 503 `DEPENDENCY_UNAVAILABLE`.
    - Logs carry error names only.
  - `refreshDirectAccount` uses `organisationMerchantReadiness`. After a refresh that changed the state, the caller calls `GivingPageRefresher.refresh(organisationId)`.

- Owner endpoints (`GivingEnabledGuard`, `SessionGuard`, `CsrfGuard` on writes):
  - `GET /v1/me/giving/organisations/:id/route` → `GivingRouteView`.
    - Needs seat `view_all`.
    - `directAccount` is shown when the route is `direct` or a merchant row exists (S14).
    - `canSetUp = role === 'owner' && port !== null`.
  - `POST /v1/me/giving/organisations/:id/route/direct-account` → `GivingDirectAccountStart`.
    - Needs `manage_verification_plan` (owner only, S5), else 403 `GIVING_OWNER_REQUIRED`. `@RateLimit('intents')`.
    - Return path: `/dashboard/giving?org=<id>&direct-account=return#route`.
    - Records Giving audit `direct_account.started` the first time the row is created.
  - `POST /v1/me/giving/organisations/:id/route/direct-account/refresh` → `GivingRouteView`. Owner or HQ admin (`edit_profile`).
- Pretend endpoints (mock only):
  - `GET /v1/mock-provider/accounts/:reference` → `{ state }`;
  - `POST` with body `{ outcome: 'finish' | 'leave' | 'restrict' }` → `mock.markAccount` (`active` / `onboarding` / `restricted`).
  - Both refuse anything that isn't `^mock_acct_[0-9a-f-]{36}$` with 404.

- [ ] **Step 1: Write the failing tests**
  - `giving-direct-refresh.test.mjs` (fake port and fake database functions):
    - `manual payouts are asked for before the account counts as set up`;
    - `a failed manual-payouts call is logged by name and leaves it not ready`;
    - `an account holding only USD is asked to hold naira`.
  - `giving-direct-account-api.test.mjs` (mock provider):
    - `the owner sets up the organisation's account on the pretend provider`:
      1. A verified direct organisation with `merchantAccount: false` reads `directAccount.state 'none'`, `takingGifts false`.
      2. `POST …/direct-account` answers `onboardingUrl` starting `/mock-onboarding/mock_acct_`.
      3. `POST /v1/mock-provider/accounts/<ref> {outcome:'finish'}`, then `POST …/refresh` gives `state 'ready'`, `takingGifts true`, and one `giving_direct_account_ready` notification for the owner.
    - `an HQ admin sees the account but can't set it up`: 403 `GIVING_OWNER_REQUIRED`, and nothing is written.
    - `pressing again after an unknown creation finds the same account`: make the first create throw a plain error (port double), so the row is UNKNOWN and the answer 503 `PROVIDER_OUTCOME_UNKNOWN`. The second press creates under the same key and ends with one row and one pretend account.
    - `a copy wired to the live partner can't set one up`: 409 `GIVING_ROUTE_UNAVAILABLE`, and `partnerCalls` stays `[]`.
- [ ] **Step 2: Run API unit and IT on the new file.** Expected: FAIL.
- [ ] **Step 3: Implement.** Regenerate OpenAPI and docs.
- [ ] **Step 4: Run API unit, the IT file and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): owners set up their organisation's account with the payment partner`

---

### Task 5: Direct gifts: the collection, the read-back and the booking

**Files:**

- Create:
  - `packages/database/src/operations/giving-direct-collection.ts`;
  - `packages/domain/src/giving-direct.ts` (export it from `packages/domain/src/index.ts`).
- Modify:
  - `packages/database/src/operations/giving-direct-money.ts` (the foundation's `bookDirectGift` stub; replace its body);
  - `apps/api/src/giving/gift-collection.provider.ts` (slice 2's);
  - `apps/api/src/webhooks/webhooks.module.ts` (no change needed if `DatabaseProvider` is global; else import it);
  - `apps/worker/src/handlers/giving-gifts.ts` (the collection's `verify` becomes `giftReadBack`).
- Test:
  - `packages/domain/test/giving-direct.test.mjs` (new);
  - `packages/database/test/integration/giving-direct-gifts.test.mjs` (new);
  - `packages/database/test/integration/giving-ledger.test.mjs`;
  - `apps/worker/test/giving-gifts.test.mjs`;
  - `tests/integration/gift-checkout-api.test.mjs`.

**Interfaces:**

- Produces (`@tipme/domain`), S9:
  ```ts
  /** A direct gift (§5.1): the partner holds A − P across the organisation's balance and TipMe's fee; TipMe earns F; the organisation is owed O = A − F. */
  export function buildGiftDirectPosting(input: {
    amountMinor: bigint;
    feeMinor: bigint;
    organisationMinor: bigint;
    actualProviderFeeMinor: bigint;
    organisationId: string;
  }): LedgerLine[];
  // debit provider_clearing A−P; debit provider_fee_expense P; credit platform_fee_revenue F (TODO(O5) VAT);
  // credit organisation_payable(org) O. Zero lines dropped. RangeError when F+O≠A, A≤0, a part<0, or P∉[0,A].
  ```
- Produces (`@tipme/database`):

  ```ts
  export interface DirectGiftProvider {
    name: string;
    startAccountCheckout(input: {
      accountReference: string;
      giftId: string;
      amountMinor: bigint;
      feeMinor: bigint;
      currency: 'NGN';
      paymentMethods: readonly GiftCheckoutMethod[];
      successUrl: string;
      cancelUrl: string;
      idempotencyKey: string;
    }): Promise<{
      providerReference: string;
      checkoutUrl: string;
      expiresAt: Date;
    }>;
    verifyTransaction: (
      ref: string,
      expectation?: { platformFeeMinor: bigint },
    ) => ReturnType<CollectGiftProvider['verifyTransaction']>;
  }
  /** start: reads the organisation's merchant row on `provider.name`; not ready → OperationError GIVING_NOT_TAKING_GIFTS (the gift stays pending with no reference, as a lost answer does). */
  export function directGiftCollection(
    db: Database,
    provider: DirectGiftProvider,
  ): GiftCollection;
  /** S8: verify with the gift's own fee snapshot as the platform-fee expectation, read by reference (0 when no gift holds it). Used for both routes: a `platform:` read-back ignores it. */
  export function giftReadBack(
    db: Database,
    provider: Pick<DirectGiftProvider, 'verifyTransaction'>,
  ): (providerReference: string) => Promise<GiftVerified>;
  /** The direct gift an event on an organisation's account is about: route 'direct', that organisation, by stored reference or by TipMe's reference (the gift id). */
  export function matchDirectGift(
    db: Database,
    input: {
      organisationId: string;
      providerReference: string | null;
      operationReference: string | null;
    },
  ): Promise<{ giftId: string; providerReference: string | null } | null>;
  ```

  - `bookDirectGift` posts `buildGiftDirectPosting` as `operationType 'gift_payment'`, `operationKey gift_payment.<giftId>`, `giftId`, and returns `{ booked: true }`. A repeat is a no-op, as for collect. A null snapshot throws.

- Wiring in `giftCollectionsFor(name, { mock, bachs, db })`:
  - **`mock`:** `direct: directGiftCollection(db, pretendDirect(mock))`. `pretendDirect` maps to `initializeGiftCheckout({ …, accountReference, platformFeeMinor: feeMinor })`.
  - **`bachs-sandbox`:** `direct: directGiftCollection(db, bachsDirect(bachs))`.
    - `bachsDirect` maps to `initializePayment({ attemptId: giftId, recipientAccountReference: accountReference, tipmeShareMinor: feeMinor, amountMinor, currency, successUrl, cancelUrl, idempotencyKey, paymentMethods })`.
    - It sets `expiresAt = now + 30 min` (S10).
  - **`bachs-live`:** both routes stay unchosen.
  - The provider factory injects `DatabaseProvider`.

- [ ] **Step 1: Write the failing tests**
  - `giving-direct.test.mjs` on ₦10,000 Free (`A 1_000_000n`, `F 30_000n`, `O 970_000n`, `P 15_000n`):
    - the lines are `provider_clearing` debit `985_000n`, `provider_fee_expense` debit `15_000n`, `platform_fee_revenue` credit `30_000n`, `organisation_payable` credit `970_000n` with the organisation;
    - `isBalanced` holds;
    - a waived gift (`F 0n`, `O 1_000_000n`) has no revenue line;
    - `F + O ≠ A` throws.
  - `giving-direct-gifts.test.mjs`:
    - `a direct gift is charged on the organisation's own account with TipMe's fee`: the fake provider records `accountReference` = the seeded merchant reference and `feeMinor 30_000n`.
    - `a direct read-back passes the gift's own fee and a mismatch keeps the gift pending`: `giftReadBack` calls the fake with `{ platformFeeMinor: 30_000n }`. When the fake answers `pending, collected`, `confirmGift` leaves the gift `pending`, with no ledger row.
    - `a direct gift paid after its organisation's account was restricted is still booked once`: start, set the row `RESTRICTED`, confirm succeeded twice. One `gift_payment`, and `organisation_payable` credit `970_000n`. A new start is 409 `GIVING_NOT_TAKING_GIFTS`.
  - `giving-ledger.test.mjs`: the foundation's `a direct gift still books nothing …` test becomes `a direct gift books its organisation's payable once`.
  - Worker `giving-gifts.test.mjs`: `the worker reads a gift back with its own fee`. The provider double records the expectation it was given.
  - `gift-checkout-api.test.mjs`: replace the sandbox test's direct-route 503 expectation with `a sandbox copy charges a direct gift on the organisation's account`. Use the stubbed `fetch`: one `POST /v1/checkout-sessions` with the account header and `platform_fee` `"300.00"`. A live copy still answers 503 `GIVING_COLLECTION_NOT_CHOSEN`.
- [ ] **Step 2: Run Domain, Worker unit, then IT on each file.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them again, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): direct gifts charged on the organisation's account and booked to its payable`

---

### Task 6: Webhooks: refresh an organisation's merchant account; direct gift events

**Files:**

- Modify: `apps/api/src/webhooks/webhook.service.ts` (shared; slice 2's two places).
  - **`refreshBachsAccount`:** replace the foundation's `SEAM(slice 2)` `'ignored'`. When `known.organisationId` is set and the reference is that organisation's merchant reference (from `organisationPaymentAccounts`), call `refreshDirectAccount` with the adapter. Then `revalidator.revalidateGiving(slug)` and answer `'giving_account_refreshed'`. A receive-only reference stays `'ignored'` (F8).
  - **The connected-account dispatch** (after `event.kind === 'account'`): for `payment` and `reversal` events with an `accountReference`, look the reference up first (S18).
    - **Organisation, payment:** `applyDirectGift`.
    - **Organisation, reversal:** `storeGiftEvent` when `matchDirectGift` finds a gift (S15); else `unmatchedBachs`.
    - **A person's or business's reference, or none:** the existing tip path, unchanged.
  - `applyDirectGift` mirrors `applyCollectGift`. It adopts the event's reference only when it is account-scoped to that organisation's merchant reference and no other gift holds it. It reads back via `giftCollections.direct.verify`, then calls `confirmGift`. It is never reached on a `live` adapter.
- Modify: `packages/database/src/operations/issues.ts` and `provider-split.ts`. Only the foundation's `SEAM(slice 2)` comments change, to: `// Slice 2 (S4): an organisation's account is retried on its owner's next press; no person's issue.`
- Test: `tests/integration/bachs-account-webhooks.test.mjs`, `tests/integration/giving-direct-webhooks.test.mjs` (new)

**Interfaces:**

- Consumes: `refreshDirectAccount` (Task 4), `matchDirectGift` and `directGiftCollection` (Task 5), `findPaymentAccountByReference` (foundation).
- The webhook answers gain `'giving_account_refreshed'` and the `gift_*` outcomes `confirmGift` already returns.

- [ ] **Step 1: Write the failing tests**
  - `bachs-account-webhooks.test.mjs`:
    - The foundation's `an organisation's account event is ignored …` becomes `an organisation's merchant account event re-reads it and tells the page`.
      - The stubbed `getRecipientAccount` answers active with both capabilities. The row becomes ACTIVE, `manual_payouts_at` is set, and the page is revalidated once.
      - A receive-only reference is still `'ignored'`, with no read.
    - `a person's account event is handled exactly as before`: the existing assertions are kept, and no organisation lookup changes its outcome.
  - `giving-direct-webhooks.test.mjs` (Bachs adapter with stubbed `fetch`, sandbox):
    - `a direct gift's payment event books it once`: two deliveries give one `gift_payment` and one receipt.
    - `a direct gift whose start answer was lost is recorded from the payment event, once, and never from another account's checkout`.
    - `a refund on an organisation's account is kept for staff and books nothing`.
    - `an event naming an organisation's account on a live adapter goes on as before (parked)`.
- [ ] **Step 2: Run IT on both files.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run IT on both files, IT on `tests/integration/bachs-webhooks.test.mjs` (the tip paths), then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): partner events for organisation accounts and direct gifts`

---

### Task 7: The default route is a staff setting (P2-2)

**Files:**

- Modify: `packages/database/src/operations/giving-settings.ts` (slice 2's).
- Modify: `packages/database/src/operations/giving-organisations.ts`. In `registerOrganisation`, the route becomes `collectOn ? settings.defaultRoute : 'direct'`, and the `TODO(slice 2)` is removed.
- Create: `apps/api/src/ops/giving-route.controller.ts` (`OpsGivingRouteController`). This task adds its default-route endpoints; Task 8 adds the rest. Register it in `apps/api/src/ops/ops.module.ts`, after the last Giving line.
- Create: `apps/web/src/app/ops/giving/settings/default-route-card.tsx`. Modify `apps/web/src/app/ops/giving/settings/page.tsx` to mount it under the existing form.
- Create: `apps/web/src/lib/giving/giving-route-api.ts` (ops and owner fetchers for this slice).
- Test: `packages/database/test/integration/giving-settings.test.mjs`, `tests/integration/giving-route-ops-api.test.mjs` (new)

**Interfaces:**

- `GivingSettingsInForce` gains `defaultRoute: GivingRoute`. Its default is `GIVING_DEFAULT_ROUTE` (`collect`).
- `setGivingSettings` carries the `defaultRoute` in force forward, unchanged.
- New:
  ```ts
  export function setGivingDefaultRoute(
    db: Database,
    input: {
      route: GivingRoute;
      staffUserId: string;
      reason: string;
      now?: Date;
    },
  ): Promise<void>;
  // New append-only row carrying grace days, largest gift and documents forward; staff audit 'giving_settings.default_route',
  // permission 'giving.route'. INVALID_INPUT on an unknown route or empty reason. Not a serious action (S13).
  export function givingDefaultRouteHistory(
    db: Database | Tx,
    limit?: number,
  ): Promise<
    {
      route: GivingRoute;
      effectiveFrom: Date;
      reason: string;
      setBy: string | null;
    }[]
  >;
  ```
- `GET /v1/ops/giving/default-route` (`giving.manage`) → `OpsGivingDefaultRoute`. `collectOn` comes from `readFeatureSwitch('giving_collect')`.
- `POST /v1/ops/giving/default-route` (`@FreshCode`, `giving.route`, body `opsGivingDefaultRouteSchema`) → the same.
- The card shows:
  - the route in force;
  - when `collectOn` is false, "You collect is switched off, so new organisations start on the direct route.";
  - a two-option radio, a reason, a Save button;
  - the history.
  - Staff words stay inline (ops pages do).

- [ ] **Step 1: Write the failing tests**
  - `giving-settings.test.mjs`:
    - `the default route is You collect until staff change it`;
    - `changing the default keeps the grace days and largest gift, and a grace change keeps the default`;
    - `an unknown route or an empty reason is refused`.
  - `giving-route-ops-api.test.mjs`:
    - `a new organisation starts on the default route while giving_collect is on, and on direct while it is off`. Set the default to `direct` and register: `direct`. Set it to `collect`: `collect`. Switch off: `direct`.
    - `only giving.route changes the default`: staff with `giving.manage` alone get 403.
- [ ] **Step 2: Run IT on both.** Expected: FAIL.
- [ ] **Step 3: Implement.** Regenerate OpenAPI and docs.
- [ ] **Step 4: Run IT on both, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): the default route for new organisations is a staff setting`
- UI: the PR body needs phone and desktop screenshots of the default-route card (Screenshots 1).

---

### Task 8: Switching an organisation's route (`giving_route.switch`), and the organisation told

**Files:**

- Create: `packages/database/src/operations/giving-route-switch.ts`. Export it from index, after Task 3's line.
- Modify: `packages/contracts/src/giving-route-copy.ts`. Set `GIVING_ROUTE_SERIOUS_ACTIONS = ['giving_route.switch']`, with words `'Switch a Giving organisation between the direct route and You collect'` and permission `'giving.route'`.
- Modify: `packages/database/src/operations/serious-actions-giving-route.ts` (the foundation's empty `registerGivingRouteActions`).
- Modify: `tests/integration/serious-gating-giving-route.mjs` (the foundation's `givingRouteWired`).
- Create: `packages/mail/src/templates/types/giving-route.ts` (`givingRouteSwitched`, id `giving_route_switched`). Modify `packages/mail/src/templates/registry.ts`: one import and one entry, right after `givingWeeklySummary` (collision note C-5).
- Modify: `apps/api/src/ops/giving-route.controller.ts` (Task 7's file). Add the panel, the switch and the open-account endpoints.
- Test: `packages/database/test/integration/giving-route-switch.test.mjs` (new), `tests/integration/giving-route-ops-api.test.mjs`, `tests/integration/ops-serious-gating.test.mjs`, `packages/mail/test/giving-route.test.mjs` (new)

**Interfaces:**

- Produces (`@tipme/database`):

  ```ts
  export interface GivingRouteSwitchPayload {
    organisationId: string;
    to: GivingRoute;
    /** The copy's recorded provider for `to` (collections[to].name), read by the route before asking. */
    provider: string;
  }
  export function givingRouteFacts(
    tx: Tx,
    organisationId: string,
  ): Promise<{ route: GivingRoute; lastSwitchId: string | null }>; // `current` pin
  export function describeGivingRouteSwitch(
    tx: Tx,
    p: GivingRouteSwitchPayload,
  ): Promise<string>; // "Move Grace Assembly (grace-…) from You collect to the direct route"
  /** The serious action's work, in its transaction. Refusals, in this order:
   *  GIVING_ORGANISATION_NOT_FOUND; GIVING_ROUTE_UNCHANGED (to = current);
   *  GIVING_ROUTE_UNAVAILABLE (to collect with giving_collect off);
   *  GIVING_ROUTE_NOT_READY (not verified, or !routeAccountReady(tx, { organisationId, route: to, provider }));
   *  GIVING_ROUTE_SWITCH_PENDING (another pending approval_requests row for giving_route.switch on this organisation, id ≠ requestId). */
  export function switchGivingRoute(
    tx: Tx,
    input: GivingRouteSwitchPayload & {
      staffUserId: string;
      approverId: string | null;
      requestId: string | null;
      reason: string;
      now: Date;
      sealing: MailSealing;
    },
  ): Promise<{ slug: string; switchId: string; revalidateGiving: string }>;
  export function givingRouteSwitchHistory(
    db: Database | Tx,
    organisationId: string,
    limit?: number,
  ): Promise<GivingRouteSwitchRow[]>;
  export function pendingGivingRouteSwitch(
    db: Database | Tx,
    organisationId: string,
  ): Promise<{
    requestId: string;
    to: GivingRoute;
    createdAt: Date;
  } | null>;
  ```

  - **On success, in the same transaction:**
    - lock the organisation `FOR UPDATE`;
    - update `giving_route`;
    - insert the `giving_route_switches` row;
    - write Giving audit `route.switched` (actor null, subject the switch id);
    - write the owner's in-app `giving_route_switched` notice (key `giving_route_switched.<switchId>`, words from `GIVING_ROUTE_COPY.notices`);
    - queue `mailOwner` `giving_route_switched` with `{ organisationName, route: to }`, dedupe `giving_route_switched.<switchId>`.
  - Nothing moves money (F1: slice 3's due rule reads the new route).

- Registration (`registerGivingRouteActions`) uses the foundation's `acting` (FC-1):
  - `name: 'giving_route.switch'`, `permission: 'giving.route'`;
  - `subjects`: `givingOrganisationPeople`;
  - `target`: the organisation id;
  - `current`: `givingRouteFacts`;
  - `describe`: `describeGivingRouteSwitch`;
  - `act` → `switchGivingRoute` with `context.approverId` and `context.requestId`.
- Mail `giving_route_switched`:
  - `category 'account'`, `sender 'notifications'`, `preference null`;
  - schema `{ organisationName: 1..80, route: 'direct' | 'collect' }`, strict;
  - subject is `GIVING_ROUTE_COPY.notices.switchedTitle`, body `switchedBody`;
  - a link to `/dashboard/giving`.
- Ops endpoints (`OpsGivingRouteController`):
  - `GET /v1/ops/giving/organisations/:id/route` (`giving.manage`) → `OpsGivingRoutePanel`. `ready[r]` is `wired[r] && (r !== 'collect' || collectOn) && routeAccountReady(…)`.
  - `POST /v1/ops/giving/organisations/:id/route/switch` (`@FreshCode`, `giving.route`, `opsGivingRouteSwitchSchema`).
    - Refuses 409 `GIVING_ROUTE_UNAVAILABLE` before asking when `collections[to]` is unchosen.
    - Otherwise `requestSeriousAction({ name: 'giving_route.switch', payload: { organisationId, to, provider: collections[to].name } })` through `pendingOr`.
    - When it ran, `GivingPageRefresher.refreshSlug`. The approvals controller already revalidates `revalidateGiving` after a second person's approval.
  - `POST /v1/ops/giving/organisations/:id/route/direct-account` (`@FreshCode`, `giving.route`, `opsReasonSchema`, S14).
    - Calls `GivingDirectAccountService.open` with the dashboard return path.
    - Staff audit `giving_direct_account.open` with the reason.
    - Tells the owner via `tellOwnerDirectAccount` (key `giving_direct_account_action_needed.open.<accountId>`).
    - Answers the panel. The ops module imports what it needs from `GivingModule` (export the service there).

- [ ] **Step 1: Write the failing tests**
  - `giving-route-switch.test.mjs` (database; `routeAccountReady` real, fixtures seeding accounts):
    - `a switch changes the route, records one row, tells the owner and audits it`: Grace Assembly collect → direct. `giving_route = 'direct'`; one row with from, to, reason, requester, and approver null when alone; one `route.switched` audit; one notification; one queued `giving_route_switched` mail.
    - `switching back and forth keeps each switch`: direct → collect → direct gives three rows. Each pin `lastSwitchId` differs.
    - The refusal table, each leaving no row, no notice and no mail:
      - unchanged → `GIVING_ROUTE_UNCHANGED`;
      - collect with the switch off → `GIVING_ROUTE_UNAVAILABLE`;
      - direct without a ready merchant account → `GIVING_ROUTE_NOT_READY`;
      - a pending organisation → `GIVING_ROUTE_NOT_READY`.
    - `a gift started before a switch finishes and is booked on the route it started on`. Start a collect gift, switch to direct, confirm it. One `gift_payment` with `held_for_recipients(org)` and no `provider_clearing` line. A gift started after is `route 'direct'`.
  - `giving-route-ops-api.test.mjs` (two staff holding `giving.route`: the owner, plus a second test staff granted it directly):
    - `a switch waits for a second person, and their approval switches it`: 202 pending, then approval, then the route is changed and the giving page revalidated.
    - `a second switch for the same organisation is refused while one waits`: 409 `GIVING_ROUTE_SWITCH_PENDING`.
    - `an approval whose new route is no longer ready changes nothing`: ask for direct, set the merchant row `RESTRICTED`, approve. The request is closed stale and the route unchanged.
    - `a lone holder of giving.route switches alone, with the alert` (S12).
    - `staff can open an organisation's own account from ops`: on the mock, `merchant.status 'ONBOARDING'`, and the owner has one `giving_direct_account_action_needed` notice.
    - `staff without giving.route can see the panel but not switch`: GET 200, POST 403.
  - `ops-serious-gating.test.mjs` via `givingRouteWired`: payload from a seeded verified organisation with a ready merchant account; `happened` reads `giving_route = 'direct'`.
  - `giving-route.test.mjs` (mail): `the switch email names no partner and claims nothing`. Render the sample for both routes and run the ban regex over subject, text and HTML.
- [ ] **Step 2: Run Mail, then IT on each file.** Expected: FAIL.
- [ ] **Step 3: Implement.** Regenerate OpenAPI and docs.
- [ ] **Step 4: Run Mail, API unit, IT on each file, then the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): staff switch an organisation's route with a second person; the organisation is told`

---

### Task 9: Ops: the organisation's route panel

**Files:**

- Create: `apps/web/src/app/ops/giving/organisations/[organisationId]/org-route-panel.tsx` (`OrgRoutePanel`).
- Modify: `apps/web/src/app/ops/giving/organisations/[organisationId]/page.tsx`. Mount `<OrgRoutePanel organisationId={…} />` after the facts section (split). No change to `OpsGivingOrganisationDetail`.
- Modify: `apps/web/src/lib/giving/giving-route-api.ts`.
- Test: `apps/web/test/giving-route-panel.test.mjs` (new; pure helpers), `tests/e2e/giving-route-ops.spec.ts` (new)

**Interfaces:**

- Pure helpers in `apps/web/src/lib/giving/giving-route-panel.ts`:
  ```ts
  export function switchChoice(panel: OpsGivingRoutePanel): {
    to: 'direct' | 'collect';
    disabledReason: string | null;
  };
  ```
  `disabledReason` is, in priority order:
  - `'A switch is waiting for a second person'`;
  - `'You collect is switched off'` (to collect while it is off);
  - `'The direct route’s account isn’t ready'` / `'You collect isn’t ready for this organisation'`;
  - otherwise `null`.
- The panel shows:
  - "Gift route" (`You collect` / `Direct`) and taking gifts;
  - each account in its own row (§6 Ops): status, takes payments, TipMe-controlled payouts, requirements due count;
  - "Open its own account" when there is no merchant row;
  - the switch form: target fixed to the other route, reason, a fresh code via the existing ops code prompt, and the refusal words from `refusalWords`;
  - the pending line and the history table.
  - Staff words stay inline.

- [ ] **Step 1: Write the failing tests**
  - `giving-route-panel.test.mjs`: the `switchChoice` table, one row per reason, plus the free case.
  - `giving-route-ops.spec.ts` (local: lint and typecheck only):
    - `staff open an organisation's own account and switch it to direct`. Seed Grace Assembly on collect with `merchantAccount: false`, and use two staff. Open the account, finish the pretend onboarding through `/mock-onboarding`, then switch. The second person approves in Ops → Approvals. The panel shows `Direct` and one history row.
    - Assertions are scoped to `main` and to the panel region.
- [ ] **Step 2: Run Web unit.** Expected: FAIL. E2E is lint and typecheck only.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run Web unit, E2E spec, and the Task gate.** Expected: `# fail 0`, exit 0. The spec runs on GitHub's `e2e-burn-in`.
- [ ] **Step 5: Commit** `feat(giving): ops route panel with accounts, switching and history`
- UI: the PR body needs phone and desktop screenshots of the panel in two states, You collect with no account, and Direct with history (Screenshots 2–3).

---

### Task 10: The organisation's dashboard: how gifts reach you, the account card, notice links

**Files:**

- Create: `apps/web/src/app/dashboard/giving/sections/route.tsx` (`RouteSection`).
- Create: `apps/web/src/lib/giving/giving-route-card.ts` (pure).
- Modify: `apps/web/src/app/dashboard/giving/giving-shell.tsx`.
  - Add one `SECTIONS` entry `{ id: 'route', Card: RouteSection, shows: (o) => givingMay(o.role, 'edit_profile') && o.status === 'verified' }`, directly before `settings` (split: "mounts next to Settings").
  - Add `const SECTION_TITLES = { ...COPY.sections, route: GIVING_ROUTE_COPY.dashboard.title } as const`, declared after `COPY`. The heading reads `SECTION_TITLES[id]`, and the entry type's `id` becomes `keyof typeof SECTION_TITLES` (C-3).
- Modify: `apps/web/src/lib/notification-link.ts`. Add three `case`s right after `giving_more_needed`, each to `/dashboard/giving?org=<id>#route`.
- Modify: `apps/web/src/lib/giving/giving-route-api.ts`.
- Test: `apps/web/test/giving-route-card.test.mjs` (new), `apps/web/test/notification-link.test.mjs`, `tests/e2e/giving-direct.spec.ts` (new)

**Interfaces:**

- ```ts
  export function routeCard(
    view: GivingRouteView,
    role: GivingRole,
  ): {
    line: string; // GIVING_ROUTE_COPY.dashboard.line[view.route]
    account: null | {
      text: string;
      action: 'set_up' | 'continue' | 'check_again' | null;
    };
  };
  ```
  - `account` is null when `view.directAccount` is null.
  - The text is `account[state]` in camelCase (`setting_up` → `settingUp`).
  - The action:
    - `none` → `set_up`;
    - `setting_up` or `needs_action` → `continue` (owner) or `check_again` (others);
    - `ready` and `unavailable` → none.
    - A non-owner never gets `set_up` or `continue`, and their text adds `ownerOnly`.
- `RouteSection` loads `GET …/route`.
  - On `?direct-account=return` it first calls `POST …/direct-account/refresh` and removes the parameter (`history.replaceState`).
  - Set up and Continue call `POST …/direct-account`, then `window.location.assign(onboardingUrl)`.
  - It always shows `setByTipme` under the line (§11: the organisation can't change it).
  - Status uses `StateLine`; errors use `refusalOf`.

- [ ] **Step 1: Write the failing tests**
  - `giving-route-card.test.mjs`: the table over route × state × role (owner, hq_admin), asserting text and action. Both lines equal the spec sentences.
  - `notification-link.test.mjs`: each new kind links to `#route` for its organisation, and to nothing without one.
  - `giving-direct.spec.ts` (lint and typecheck locally):
    - `an owner sets up the organisation's account and a giver gives on the direct route`:
      1. Seed a verified direct Grace Assembly with `merchantAccount: false`.
      2. The giving page says it isn't taking gifts yet.
      3. The owner's dashboard shows "How gifts reach you" with the direct line, then Set up account, then the pretend page's Finish set-up, then back with "ready".
      4. The giver gives ₦10,000 by card and sees the successful receipt.
    - The organisation's gift list shows the gift.
    - Scoped to `main`, never page-wide text.
- [ ] **Step 2: Run Web unit.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run Web unit, E2E spec, and the Task gate.** Expected: `# fail 0`, exit 0.
- [ ] **Step 5: Commit** `feat(giving): dashboard says how gifts reach the organisation, with its account set-up`
- UI: the PR body needs phone and desktop screenshots of the route section in three states (direct not set up; setting up; You collect line only), plus the pretend onboarding page (Screenshots 4–7).

---

### Task 11: The journey end to end (API), with the ledger

**Files:**

- Create: `tests/integration/giving-direct-journey.test.mjs`
- Test: that file

- [ ] **Step 1: Write the test** `an organisation moves to the direct route and a gift lands in its own account's payable` (mock; `giving` and `giving_collect` on). It is the API-level twin of Tasks 9 and 10's browser specs, and the guard that the wiring holds.
  1. Register Grace Assembly as Ada Okafor. It is on `collect`, the default.
  2. Verify it with the serious action (lone admin).
  3. Staff open its account. The owner finishes the pretend onboarding and refreshes: `ready`.
  4. Staff switch to direct: the panel shows `Direct`, and the owner has a `giving_route_switched` notice and a queued mail.
  5. A giver starts ₦10,000. The pretend checkout stores the organisation's account reference and a platform fee of `30_000`.
  6. Pay `succeed` by card: the receipt is `successful`, `route 'direct'`.
  7. The ledger has one `gift_payment`: `organisation_payable(org)` credit `970_000n`, `platform_fee_revenue` `30_000n`, and no `held_for_recipients` line.
- [ ] **Step 2: Prove it guards the wiring.** Temporarily put `direct: unchosenGiftCollection('mock')` back in `giftCollectionsFor` and run IT on the file. Expected: FAIL at step 5. Restore the line.
- [ ] **Step 3: Fix only what the journey exposes**, in the owning task's file, with its own test.
- [ ] **Step 4: Run IT on the file.** Expected: `# fail 0`.
- [ ] **Step 5: Commit** `test(giving): direct route journey through the API`

---

### Task 12: The owner's sandbox check, runbooks

The owner checks the direct route on staging. Agents only run the tests against a fake partner and the `--dry-run`. The script follows `scripts/giving-collect-sandbox.mjs`:

- `sandboxOnlyFetch` and `SANDBOX_ORIGIN`;
- an `sk_sandbox_` key only;
- it refuses `NODE_ENV=production`, `RELEASE_KIND=live`, `PAYMENT_PROVIDER=bachs-live`, `PAYMENTS_LIVE_ENABLED=true` and `NODE_TLS_REJECT_UNAUTHORIZED=0`;
- no redirects, 15 s per request;
- it never prints the key, a name, an email or a bank number;
- it writes its result to `tipme-notes` (`--out-dir=`).

**Files:**

- Create: `scripts/giving-direct-sandbox.mjs`, `scripts/giving-direct-sandbox.test.mjs` and `docs/runbooks/giving-direct-sandbox-check.md`.
- Modify: `package.json`. Add `"sandbox:giving-direct-check": "pnpm exec turbo run build --filter=@tipme/payments && node --env-file-if-exists=.env scripts/giving-direct-sandbox.mjs --sandbox"`.
- Modify: `docs/runbooks/settings-and-switches.md`.
  - Add a "Giving routes" subsection at the split's insertion point. It covers the default route, switching, the refusals, a lone holder acting alone with the alert (S12, owner decision 11 Dec), and that money held for an organisation is released by slice 3's rule.
  - In "Giving: turning it on and off", in its production checklist (the launch gates still open), add this line: "**Name a second holder of `giving.route`** (a second staff member) before `giving` or `giving_collect` goes on in production, so a route switch always has a second approver (owner, 11 Dec 2026)."
  - These are the only places this line goes. It goes in none of the protected files: `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md` or `docs/design/redesign/README.md`.
- Modify: `docs/runbooks/admin-roles.md`. In the `giving.route` row, the words "switch routes, set the default route, open an organisation's own account".

**What the script checks** (verdicts PASS, FAIL, INCOMPLETE and NOT TESTABLE):

- **D1:** `createRecipientAccount` (`company`, made-up display name, key `tipme-org-acct-check-<runId>`) is created. The same key again gives the same account.
- **D2:** `createOnboardingLink` answers a partner-hosted URL. It is an `onboarding` link, not `payout_destination`.
- **D3:** after the owner completes onboarding by hand, `organisationMerchantReadiness(getRecipientAccount)` is `ACTIVE`. Card and bank transfer are both `active`, and the fee collector is `platform`.
- **D4:** `setManualPayouts` succeeds.
- **D5:** a ₦10,000 checkout on that account with `tipmeShareMinor 30_000n` (`platform_fee "300.00"`) is created. The same key gives the same checkout.
- **D6:** after the owner pays D5 by card, `verifyTransaction(ref, { platformFeeMinor: 30_000n })` is `succeeded` with `amountMinor 1_000_000n`, `platformFeeMinor 30_000n` and `feePaidBy 'platform'`.

**The runbook:**

- **Part A:** the script, `--dry-run` first.
- **Part B:** the staging click-through:
  1. Open an organisation's own account from Ops.
  2. Finish the partner's hosted set-up.
  3. See "ready" on the dashboard.
  4. Switch the organisation to direct with a second person.
  5. Give ₦10,000 by test card.
  6. See the receipt, the gift on the dashboard, Ops showing `Direct`, and the history row.
- **Part C:** switching back to You collect.

The runbook says plainly that nothing here is a regulatory approval and production stays off.

- [ ] **Step 1: Write the failing tests** (`giving-direct-sandbox.test.mjs`, a fake partner via mocked `fetch`):
  - `refuses a live key, a production environment and TLS checks off`;
  - `--dry-run prints every request and sends none`;
  - `D1 and D5 replay under the same key`;
  - `D6 fails when the platform fee differs`;
  - `never prints the key`;
  - `writes ids, statuses and amounts only`.
- [ ] **Step 2: Run Scripts.** Expected: FAIL (module not found).
- [ ] **Step 3: Implement**, and write the runbooks.
- [ ] **Step 4: Run Scripts, then `pnpm sandbox:giving-direct-check --dry-run`.** Expected: `# fail 0`, and the dry run exits 0 with "sent nothing".
- [ ] **Step 5: Commit** `docs(giving): direct route sandbox check, runbook and dry-run script`

---

## After Task 12

- The controller runs the whole gate once: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
- It confirms that `git grep -n "SEAM(slice 2"` lists nothing.
- It takes the screenshots, then opens one PR into `dev` once the owner says so.
- **The both-slices tests are not this slice's** (split §4). If slice 3 has already merged when this PR is ready, this slice adds them. If not, slice 3 adds them. They live in `tests/integration/giving-route-settlement.test.mjs`, one test each, driving the real `giving_route.switch`:
  1. a switch to You collect refused by a real `collectAccountReady`;
  2. a switch to direct releasing held money through slice 3's due rule;
  3. a withdrawal spanning a real merchant account.

## Screenshots (the controller, once, after Task 12)

Phone (390) and desktop (1440), test data only, on `pr-assets` under `pr-<n>/`:

1. Ops → Giving → Settings, the default-route card (with You collect switched off, showing the note).
2. Ops → Giving → organisation, the route panel: You collect, no own account.
3. The same panel on Direct, with history and both accounts.
4. Dashboard → How gifts reach you, direct route, not set up (owner).
5. The same, setting up (HQ admin: "owner sets this up").
6. The same on You collect: the line only.
7. The pretend onboarding page.

## Calls made (Claude's, where the spec left a choice)

| #   | Call                                                                                                                                                                                                                                          | What it costs if wrong                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | **The pretend provider models merchant accounts, and direct readiness needs one on `mock` too** (unlike direct tips on `mock`, which need none). Fixtures seed a ready pretend account for verified organisations by default.                 | Any test that seeds a verified direct organisation some other way stops taking gifts until it seeds an account. Grep shows only `giving-ops-api.test.mjs` does.                                         |
| S2  | **Ready to take direct gifts** = the existing tip rule (ACTIVE, card active, fee collector `platform`), plus NGN bank transfer `active` (bank transfer is always offered, P2-11), plus payouts set to TipMe-controlled (`manual_payouts_at`). | An organisation whose card is live but whose bank transfer is still under the partner's review waits for both. Dropping the bank rule would show givers a method that fails.                            |
| S3  | **The partner account's contact** is the owner's verified TipMe email. Display name: the organisation's name; `company`, the organisation's country. Key `tipme-org-acct-<rowId>`.                                                            | Partner emails reach the owner, not the office contact. Changing it later needs the partner's own update flow.                                                                                          |
| S4  | **An unknown or stuck creation is retried on the next press, under the same key.** No sweep and no staff issue.                                                                                                                               | An abandoned unknown creation sits until someone presses again. Ops shows its status.                                                                                                                   |
| S5  | **Only the owner sets up the account** (`manage_verification_plan`). HQ admins see it, and can "Check again".                                                                                                                                 | Owners who delegate can't hand this over. That is one rule to widen.                                                                                                                                    |
| S6  | **A live copy offers neither set-up nor direct gifts** (`GIVING_ROUTE_UNAVAILABLE`, unchosen collection).                                                                                                                                     | None while production stays off. Opening live is a later, gated change.                                                                                                                                 |
| S7  | **Account readiness notices are in-app only.** The route switch is in-app and email (§6).                                                                                                                                                     | An owner who doesn't sign in misses "ready". One mail type to add.                                                                                                                                      |
| S8  | **The read-back looks up the gift's fee snapshot by reference** (`giftReadBack`) to give the partner's platform-fee check, rather than widening `GiftCollection.verify`.                                                                      | One extra indexed read per read-back. Widening the interface later touches the foundation's file.                                                                                                       |
| S9  | **Direct gift posting:** debit `provider_clearing` A−P, debit `provider_fee_expense` P, credit `platform_fee_revenue` F, credit `organisation_payable(org)` O. Illustrative pending finance sign-off (ADR-0006), as slice 1's are.            | Finance may want the organisation's share as a balance held at the partner rather than a TipMe payable. That is one posting function, before any real money.                                            |
| S10 | **A direct checkout is treated as expiring 30 minutes after start** (the partner sets none on connected checkouts; sandbox evidence of 30 minutes). Late payments are still caught by C8's 24-hour re-read.                                   | A slow giver past 30 minutes shows as not paid until the re-read finds the payment.                                                                                                                     |
| S11 | **Switch refusals and their order:** unchanged, unavailable, not ready (not verified, or the new route's account check fails), pending. All 409. A pending organisation can't be switched.                                                    | Staff can't pre-set a pending organisation's route. They switch it after verifying.                                                                                                                     |
| S12 | **The serious-action framework's lone rule stands** (owner decision, 11 Dec): with `giving.route` held by the owner role only, a lone holder switches alone, with the existing alert.                                                         | **Owner decision, 11 Dec 2026 (option A):** kept as is on staging. A second staff member must hold `giving.route` before `giving` or `giving_collect` goes on in production (Task 12's checklist line). |
| S13 | **The default route is changed by one person** with `giving.route`, a fresh code and a reason, audited. It is not a serious action: it moves no money and touches only new organisations.                                                     | If the owner wants two people, it becomes a serious action (one registration).                                                                                                                          |
| S14 | **Staff can open an organisation's own account from Ops**, so a You collect organisation can get ready before a switch. On You collect, the owner's card appears only once that account exists.                                               | An extra staff button. Without it, a You collect organisation (the default) could never become ready for direct.                                                                                        |
| S15 | **Refund and dispute events on an organisation's account are kept for staff** as gift events and book nothing (slice 4 handles them).                                                                                                         | Until slice 4, staff act on them by hand, as slice 1 does for You collect gifts.                                                                                                                        |
| S16 | **"How gifts reach you" is its own dashboard section**, before Settings, for owners and HQ admins of verified organisations.                                                                                                                  | If the owner wants it inside Settings, it moves inside `settings.tsx` (slice 2's).                                                                                                                      |
| S17 | **No new issue kinds in slice 2.** A failed payout set-up shows as "not ready" and in the Ops panel.                                                                                                                                          | Staff aren't paged for it. An issue kind needs FC-2 first.                                                                                                                                              |
| S18 | **Connected-account events are matched to an owner by account reference first.** An organisation's go to Giving; everyone else's take the tip path unchanged.                                                                                 | One indexed lookup per connected-account event.                                                                                                                                                         |

## Foundation changes needed (before slices 2 and 3 start)

- **FC-1: `acting`, `dryRun` and `servicesOf` must be importable by the slice files.**
  - Today they are private to `serious-actions-registered.ts`, which imports the slice files, so importing back would be a cycle.
  - The foundation's Task 1 should move them to a new `packages/database/src/operations/serious-actions-acting.ts` and import them back into `serious-actions-registered.ts`.
  - Both slices need this. Without it, each would duplicate the dry-run helper or edit the shared file.
- **FC-2: per-slice issue severity.**
  - `ISSUE_KINDS` gains the slice spreads, but `issues.ts` keeps `SEVERITY: Record<IssueKind, IssueSeverity>`. Any slice issue kind then fails typecheck unless someone edits that shared record.
  - Add `GIVING_ROUTE_ISSUE_SEVERITY` / `GIVING_SETTLEMENT_ISSUE_SEVERITY`, both `{}`, to the `-copy.ts` files, spread into `SEVERITY`.
  - Slice 2 adds no kinds (S17), so this matters for slice 3.
- **FC-3: fixtures seed a ready merchant account.**
  - `seedOrganisation` in `packages/database/test/integration/giving-fixtures.mjs` and `tests/e2e/giving-fixtures.ts` should gain `merchantAccount = status === 'verified'`. It seeds a `mock` / `sandbox` merchant row that is ACTIVE, takes payments, has fee collector `platform` and has `manual_payouts_at` set.
  - `seedOrganisationAccount` should gain `manualPayouts = !receiveOnly`.
  - Without this, Task 3 edits both shared fixtures, and slice 3 will want the same function for its receive-only default.
- **FC-4: `'account_not_ready'` must reach the ops contract.**
  - Foundation Task 4 adds the reason to the domain, and `giving-ops.ts` passes it through to `OpsGivingOrganisationDetail.notTakingReason` (contracts `giving.ts`). That union, and `NOT_TAKING_WORDS` in the ops organisation page, need `'account_not_ready'` (words: "Its account for this route isn't ready"). Otherwise the foundation's own typecheck fails.

## Collision risk with slice 3

- **C-1. `schema.ts`, `packages/database/src/index.ts`, `ops.module.ts`, `giving.module.ts`, the three error files, `notification-link.ts`, the ops organisation page and the runbooks.** Edited only at the split's insertion points. Resolve by keeping both sides.
- **C-2. `webhook.service.ts`.** Slice 2 changes `refreshBachsAccount` and the connected-account dispatch. If slice 3 adds organisation payout or transfer matching, it must stay in `applyBachsPayout` or the platform branch.
- **C-3. `giving-shell.tsx`.**
  - Slice 2 adds a `SECTION_TITLES` constant and one `SECTIONS` entry before `settings`.
  - Slice 3's bank section should add its title to the end of `SECTION_TITLES`, and its entry next to `plan`, rather than changing the heading line again.
  - Tell slice 3's builder.
- **C-4. Fixtures** (if FC-3 isn't taken): slice 2 edits `seedOrganisation` in both fixture files. Slice 3 must add its receive-only and bank defaults after slice 2's lines.
- **C-5. `packages/mail/src/templates/registry.ts`.** This file is not in the split. Slice 2 adds one import and one entry after `givingWeeklySummary`. Slice 3's mail types should go at the end of the Giving group.
- **C-6. `mock-provider.ts`.** It is slice 2's. Slice 3 appends any new pretend call at the end of the object, as the split says.
- **C-7. `apps/worker/src/handlers/giving-gifts.ts` and `apps/api/src/checkout/mock-checkout.module.ts`.** Neither is in the split. Slice 2 edits one line in each. Slice 3 has no stated need for them.
- **C-8. Migration `0155`.** Both slices start there. The second to merge renumbers (split §3).

## Owner decision (11 Dec 2026, option A)

- **S12:** route switches stay as the serious-action framework allows. A lone holder of `giving.route` can switch alone, with the existing alert, on staging.
- **Before `giving` or `giving_collect` goes on in production, a second staff member must hold `giving.route`.** Task 12 adds this line to the production checklist in `docs/runbooks/settings-and-switches.md`, under "Giving: turning it on and off".
