# Bank-name check on You collect: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When someone adds a bank on You collect, TipMe itself compares the bank's account-holder name with the typed
legal name.

- A match passes.
- A partial match is held for a staff decision, and withdrawals wait.
- No words in common is refused, and nothing is saved.

Existing You collect banks get the same check once.

**Architecture:**

- A pure matcher in `packages/domain` decides `match | partial | none`.
- `add()` resolves the account server-side before spending the email code, and compares after spending it.
- Saving a bank carries a `name_check` value. A `partial` result also opens, in the same transaction, a sealed review
  row, a `collect_bank_name` issue and a `bank_name` withdrawal hold, and sets the rows to `pending_review`.
- The partner's status refresh never lifts a row under name review.
- Staff approve (a second person) or refuse (one person) from a new Ops tab behind `bank_names.review`.
- A paced backfill inside the existing payout-setup job reads each stored destination's `account_name` from the
  partner. It sits behind the switch `bank_name_backfill`.

**Tech Stack:** TypeScript. NestJS API (`apps/api`), Drizzle with raw SQL on Postgres (`packages/database`), Zod
contracts (`packages/contracts`), the Bachs adapter and pretend provider (`packages/payments`), the BullMQ worker
(`apps/worker`), Next.js (`apps/web`). Tests use `node --test` and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-bank-name-check-design.md` (approved by the owner 9 Dec 2026; its §5
lists the builder's calls). Line references below are from origin/dev `087c71b2`. If a line drifted, find it by the
function name.

## Global Constraints

- **TDD for every task.** Write the failing test, run it and see it fail for the stated reason, implement, then run it
  and see it pass. No production code without a failing test first.
- **Integration tests run on test lanes 3–8 only.** Never use lane 9, and avoid 6. One file at a time:
  `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane$LANE node --test --test-concurrency=1 <file>`,
  with `LANE` one of 3, 4, 5, 7 or 8. E2E: `E2E_LANE=$LANE node scripts/build-e2e.mjs && E2E_LANE=$LANE node scripts/prepare-e2e-database.mjs && E2E_LANE=$LANE pnpm exec playwright test <spec> --retries=0`.
- **Mac load:** at most 2 heavy builds or suites at once. Run single files while working. Full suites run only in
  Task 13, one at a time.
- **The repo is public.** No IP addresses, secrets, account ids, real people's names or real account numbers in code,
  tests, fixtures or docs. Use made-up names (Tobi Adeyemi, Ada Okafor, Grace Nwosu, Chidinma Okonkwo-Eze) and
  made-up numbers (`0123456789`).
- **Users never see the payment provider's name.** Say "our payment partner" if needed. No copy claims "verified
  identity", "KYC", a licence or any regulatory approval (D-03, D-04, D-06, D-07 and D-11 are open).
- **Tests never call `api.bachs.io` or `sandbox-api.bachs.io`.** Adapter tests use the mocked `fetch` in
  `packages/payments/test/bachs-payouts.test.mjs` (`fake(...)`). API and database tests use stand-in providers.
- **Never log or audit** a legal name, a bank account name, an account number, last four digits or a partner
  account reference. Worker logs carry no profile ids.
- **Every terminal path wipes the bank's name.** The sealed bank account name lives only in
  `collect_bank_name_reviews.bank_name_sealed` while `status = 'open'`, and a CHECK enforces it.
- **The partner's own refusal still wins.** A `rejected` from the partner refuses, whatever TipMe's check said.
- **UI changes need screenshots.** The PR body shows phone (390 px) and desktop (1440 px) screenshots of every
  changed screen. Images go on the `pr-assets` branch.
- **Never edit** `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`,
  `docs/design/DECISION-LOG.md` or `docs/design/redesign/README.md`. Deployed migrations are never edited.
- **Migration number:** the next free number at build time (`ls packages/database/drizzle/*.sql | tail -1`). 0147
  is the latest on dev `087c71b2`. Below it is written `<NNNN>`.
- **Git:** never `--no-verify`, never a bare `git stash`. Commits end with
  `Co-Authored-By: <model name> <noreply@anthropic.com>`.

## Review Focus

1. **The partner's refresh lifting a TipMe review.** `settlePendingPayoutDestination` must not move a row with
   `name_check = 'review'`, or the 15-minute sweep silently undoes the review. Test: Task 3,
   `a partner read never lifts a TipMe name review`.
2. **Verification on an unchecked or reviewed bank.** `markVerified` and `finishNameRecheck` must require
   `name_check IN ('matched','approved')`. Test: Task 6, `markVerified refuses an unchecked bank`.
3. **A "none" outcome touching the partner.** No account create, rename or destination add may happen. Test:
   Task 6, `no words in common is refused with nothing saved and no partner write`.
4. **A staff decision racing a re-add.** The decision runs under the profile row lock and is refused when the review
   is no longer open or the destination changed. Test: Task 7,
   `a decision on a superseded review is refused`.
5. **Names leaking.** Logs, audit rows and issue notes must carry no names or numbers. Tests: Task 6
   `logs carry no name or number`, Task 9 `nothing about names reaches the log`.
6. **The backfill pausing everyone if the partner's read lacks `account_name`.** It stays behind the switch, and a
   null name falls back to resolving the returned number. Test: Task 9,
   `a missing name falls back to resolving the returned number`.

---

### Task 1: The matcher, `compareBankName`

**Files:**

- Create: `packages/domain/src/bank-name-match.ts`; export it from `packages/domain/src/index.ts`
- Test: `packages/domain/test/bank-name-match.test.mjs` (new)

**Interfaces:**

- Produces:
  - `export type BankNameMatch = 'match' | 'partial' | 'none';`
  - `export const NAME_TITLES: readonly string[]` holds the lower-case, dot-free list `mr, mrs, ms, miss, mx, dr, chief,
alhaji, alhaja, alh, hajia, hajiya, pastor, pst, engr, eng, prof, rev, revd, sir, hon, barr, arc, deacon,
deaconess, evang, apostle, bishop, prince, princess, oba, otunba, mallam, malam, hrh`.
  - `export function nameWords(text: string): string[]` does the following, in order: NFKD, strip `\p{M}`, lower-case
    (`en`), delete `'`, `’` and `` ` ``, replace every run of characters other than `[a-z0-9]` with one space, then
    split on spaces and drop empty strings.
  - `export function compareBankName(legal: { first: string; last: string }, bankName: string): BankNameMatch`.
- Rules (spec BC-3):
  - Titles are dropped from the bank's words unless the typed name contains that word. A typed part that is made only
    of titles keeps them.
  - A typed part (first or last) is **found** if:
    - any of its words of length ≥ 2 equals a bank word; or
    - its words joined together equal a bank word; or
    - its words joined together equal two adjacent bank words joined, each of length ≥ 2.
  - A single-letter word on either side never makes a part found.
  - **match:** both parts are found.
  - **partial:** not a match, and something is in common: a found part, a shared word of length ≥ 2, or a
    single-letter bank word equal to the first letter of a typed word.
  - **none:** nothing in common. A bank name with no words after normalising is also `none`.

- [ ] **Step 1: Write the failing test.** Each case asserts `compareBankName(legal, bank)` strictly equals the value:

  | Test name                            | legal                  | bank                       | expected    |
  | ------------------------------------ | ---------------------- | -------------------------- | ----------- |
  | `same order`                         | Tobi / Adeyemi         | `TOBI ADEYEMI`             | `'match'`   |
  | `surname first with a middle name`   | Tobi / Adeyemi         | `ADEYEMI TOBI OLUWASEUN`   | `'match'`   |
  | `case and punctuation`               | Tobi / Adeyemi         | `adeyemi, tobi.`           | `'match'`   |
  | `a title on the bank side`           | Tobi / Adeyemi         | `MR. ADEYEMI TOBI`         | `'match'`   |
  | `a Nigerian honorific`               | Tobi / Adeyemi         | `ALHAJI TOBI ADEYEMI`      | `'match'`   |
  | `a title word that is the real name` | Prince / Adeyemi       | `PRINCE ADEYEMI`           | `'match'`   |
  | `accents`                            | Zoë / Adébáyọ̀          | `ZOE ADEBAYO`              | `'match'`   |
  | `apostrophe`                         | Ngozi / O'Brien        | `NGOZI OBRIEN`             | `'match'`   |
  | `hyphenated, one half at the bank`   | Chidinma / Okonkwo-Eze | `OKONKWO CHIDINMA`         | `'match'`   |
  | `hyphenated, joined at the bank`     | Chidinma / Okonkwo-Eze | `CHIDINMA OKONKWOEZE`      | `'match'`   |
  | `split at the bank`                  | Oluwaseun / Bello      | `OLUWA SEUN BELLO`         | `'match'`   |
  | `extra words never block`            | Tobi / Adeyemi         | `TOBI ADEYEMI ENTERPRISES` | `'match'`   |
  | `married name, maiden at the bank`   | Ada / Eze              | `ADA OKAFOR`               | `'partial'` |
  | `one name in common`                 | Tobi / Adeyemi         | `TOBI NWOSU`               | `'partial'` |
  | `an initial never passes`            | Tobi / Adeyemi         | `T. ADEYEMI`               | `'partial'` |
  | `a typed initial never passes`       | T / Adeyemi            | `TOBI ADEYEMI`             | `'partial'` |
  | `initials only`                      | Tobi / Adeyemi         | `T A`                      | `'partial'` |
  | `a typo goes to review`              | Tobi / Adeyemi         | `TOBI ADEYEMMI`            | `'partial'` |
  | `nothing in common`                  | Tobi / Adeyemi         | `GRACE NWOSU`              | `'none'`    |
  | `titles only`                        | Tobi / Adeyemi         | `CHIEF DR`                 | `'none'`    |
  | `empty`                              | Tobi / Adeyemi         | `''`                       | `'none'`    |

  Also add `nameWords('Mr. ADÉBÁYỌ̀-O’Brien')` deep-equals `['mr', 'adebayo', 'obrien']`.

- [ ] **Step 2: Run** `pnpm --filter @tipme/domain build && node --test packages/domain/test/bank-name-match.test.mjs`.
      Expected: FAIL with `SyntaxError: The requested module '../dist/index.js' does not provide an export named
'compareBankName'`.
- [ ] **Step 3: Implement** `bank-name-match.ts` as in Interfaces. It is pure, with no imports from other packages.
- [ ] **Step 4: Run** the Step 2 command. Expected: `# pass 22`, `# fail 0`. Then run `pnpm --filter @tipme/domain test`
      and expect `# fail 0`.
- [ ] **Step 5: Commit** `feat(domain): bank-name matcher for You collect`

### Task 2: Migration, schema and catalogue

**Files:**

- Create: `packages/database/drizzle/<NNNN>_bank_name_check.sql`, plus its `_journal.json` entry and snapshot,
  generated as the repo does (`pnpm --filter @tipme/database generate`, then rename the file and its tag)
- Modify: `packages/database/src/schema.ts`:
  - `payoutDestinations` (~1674): add `nameCheck` and `nameCheckTries`.
  - New table `collectBankNameReviews`.
  - `withdrawal_holds_reason` (~1738): add `'bank_name'`.
  - `issues_kind`: add `'collect_bank_name'`.
  - `notifications_kind` (~1006): add `'collect_bank_review'`, `'collect_bank_approved'` and `'collect_bank_refused'`.
- Modify: `packages/contracts/src/ops-catalogue.ts`:
  - `OPS_PERMISSIONS` gets `'bank_names.review'`.
  - `OPS_CATALOGUE['bank_names.review']`: `group: 'money'`, `sensitive: true`, description `See the bank names that
need a staff decision on You collect, and approve or refuse them`.
  - The serious-action map gets `'collect_bank_name.approve': 'bank_names.review'`.
- Modify: `packages/contracts/src/switches.ts`: `bank_name_backfill` with label `Check existing You collect bank
names`, `money: false`, `default: false`, `env: onOff('BANK_NAME_BACKFILL')`, and a description saying what turns
  on.
- Modify: `packages/database/src/operations/payouts.ts:314-320`: the `holdWithdrawals` reason union gets `'bank_name'`.
- Modify: `docs/runbooks/admin-roles.md`: a permission row and a serious-action row. `packages/contracts/test/
ops-catalogue.test.mjs` reads this file.
- Test: `tests/integration/collect-schema.test.mjs`, `tests/integration/ops-roles.test.mjs`,
  `packages/contracts/test/ops-catalogue.test.mjs`, the switches catalogue test in `packages/contracts/test/`

**Interfaces:**

- Produces:
  - `payout_destinations.name_check text NULL CHECK (name_check IN ('matched','review','approved'))`.
  - `payout_destinations.name_check_tries smallint NOT NULL DEFAULT 0 CHECK (name_check_tries >= 0)`.
  - Table `collect_bank_name_reviews`:
    - `id uuid PK`
    - `profile_id uuid NOT NULL → profiles`
    - `issue_id uuid NOT NULL → issues`
    - `destination_reference text NOT NULL`
    - `source text CHECK IN ('add','backfill')`
    - `outcome text CHECK IN ('partial','none','unavailable')`
    - `legal_name_digest text NOT NULL CHECK (~ '^[0-9a-f]{64}$')`
    - `bank_name_sealed text NULL`
    - `status text NOT NULL DEFAULT 'open' CHECK IN ('open','approved','refused','superseded')`
    - `decided_by uuid NULL`, `decided_at timestamptz NULL`, `created_at`
    - `CHECK (status = 'open' OR bank_name_sealed IS NULL)`
    - `CHECK ((status = 'open') = (decided_at IS NULL))`
    - unique index `collect_bank_name_reviews_one_open ON (profile_id) WHERE status = 'open'`
  - The role and override permission CHECKs include `'bank_names.review'`.
  - An owner grant is hand-appended to the migration, following `0146_referrals.sql:92-100`.

- [ ] **Step 1: Write the failing tests.**
  - `collect-schema`:
    - `name_check accepts matched, review and approved only`: `'other'` fails with code `23514`.
    - `name_check_tries defaults to 0`.
    - `a decided review cannot keep the bank name`: an UPDATE to `status='approved', decided_at=now()` that leaves
      `bank_name_sealed='v1.x.y.z'` fails with `23514`.
    - `one open review per profile`: a second open row fails with `23505`.
    - `a bank_name hold inserts`.
    - `a collect_bank_name issue inserts`.
    - `the three notice kinds insert`.
  - `ops-roles`: the existing `owner holds every permission` assertion (`:271`) now includes `'bank_names.review'`.
    Add `a role can be given bank_names.review`.
  - `ops-catalogue`: the existing doc-sync test fails until `admin-roles.md` lists the permission and the serious
    action.
  - switches: `bank_name_backfill` exists with `default: false` and `money: false`.
- [ ] **Step 2: Run** `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 tests/integration/collect-schema.test.mjs`.
      Expected: FAIL (`column "name_check" does not exist`). Run `pnpm --filter @tipme/contracts build && node --test
packages/contracts/test/ops-catalogue.test.mjs` and expect FAIL.
- [ ] **Step 3: Implement** the schema, the migration, the catalogue, the switch, the reason union and the
      `admin-roles.md` rows.
- [ ] **Step 4: Run** the Step 2 commands, plus `tests/integration/ops-roles.test.mjs` on the same lane. Expected:
      `# fail 0` in each.
- [ ] **Step 5: Commit** `feat(db): bank-name review table, name_check, bank_names.review`

### Task 3: Guard. A name review can't be lifted by the partner's status refresh

**Files:**

- Modify: `packages/database/src/operations/payout-destinations.ts`, `settlePendingPayoutDestination` (:464-485).
  Add `AND name_check IS DISTINCT FROM 'review'` to its WHERE.
- Modify: `getPayoutDestination` (:427-462) also returns `nameCheck: 'matched' | 'review' | 'approved' | null`.
- Test: `packages/database/test/integration/bank-name-guards.test.mjs` (new; seed as
  `packages/database/test/integration/collect-trust.test.mjs` does)

**Interfaces:**

- Consumes: Task 2 columns.
- Produces: the same signatures, plus `nameCheck` on `getPayoutDestination`'s row. The verification guard
  (`markVerified`, `finishNameRecheck`) lands in Task 6, once `add()` writes `name_check`, so no suite fails in
  between.

- [ ] **Step 1: Write the failing tests.**
  - `a partner read never lifts a TipMe name review`: seed a row `status='pending_review', name_check='review'`.
    `settlePendingPayoutDestination(db, { id, status: 'usable' })` returns `false`, and the row's status is still
    `'pending_review'`. `refreshPendingDestination` with a provider answering `'usable'` returns `false` too.
  - `a partner read still settles a row not under name review`: the same with `name_check='matched'` returns `true`,
    and status becomes `'usable'`. With `name_check IS NULL`, it also returns `true`, as today.
  - `the current row reports its name check`: `getPayoutDestination(...).nameCheck === 'review'`.
- [ ] **Step 2: Run** `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 packages/database/test/integration/bank-name-guards.test.mjs`.
      Expected: FAIL. The first test gets `true`.
- [ ] **Step 3: Implement** the guard and the extra field.
- [ ] **Step 4: Run** the Step 2 command, then `tests/integration/payout-destination-api.test.mjs`. Expected:
      `# fail 0`.
- [ ] **Step 5: Commit** `fix(collect): the partner's status refresh can't lift a TipMe name review`

### Task 4: Saving a bank with its name check and opening a review

**Files:**

- Modify: `packages/database/src/operations/payout-destinations.ts`, `setPayoutDestination` (:188-425): new input
  fields; the write runs inside its existing transaction, after the profile lock.
- Create: `packages/database/src/operations/bank-name-reviews.ts`, exported from `packages/database/src/index.ts`.
- Test: `packages/database/test/integration/bank-name-review.test.mjs` (new)

**Interfaces:**

- Produces:
  - `setPayoutDestination` input gains:
    - `nameCheck?: 'matched' | 'review'` (You collect profiles only; `INVALID_INPUT` for a business), and
    - `nameReview?: { outcome: 'partial'; legalNameDigest: string; bankAccountName: string }`, required when
      `nameCheck === 'review'` and refused otherwise (`INVALID_INPUT`).
    - With `'review'`, the row is written with `status = 'pending_review'` whatever `status` says.
  - `sealBankName(sealing: MailSealing, name: string): string` and
    `openBankName(sealing: MailSealing, sealed: string): string`. The key is
    `hkdfSync('sha256', sealing.key, '', 'collect-bank-name', 32)`, using `sealSecret` and `openSecret` from
    `secret-box.ts`.
  - `openBankNameReviewIn(tx: Tx, input: { profileId: string; destinationRef: string; source: 'add' | 'backfill';
outcome: 'partial' | 'none' | 'unavailable'; legalNameDigest: string; sealedBankName: string | null; now: Date }):
Promise<{ reviewId: string; issueId: string }>`. It does the following, in order:
    1. Supersede any open review (`supersedeBankNameReviewIn`).
    2. Set every current row of the profile to `name_check='review'` and `status='pending_review'`.
    3. Open the `collect_bank_name` issue, with dedupe key `collect_bank_name.<profileId>.<destinationRef>`, subject
       `{ profileId }` and note `Bank account name and legal name need a staff decision (<source>, <outcome>).`
    4. Insert the review row.
    5. `holdWithdrawals(tx, { profileId, reason: 'bank_name', issueId })`.
    6. `recordAudit` action `collect_bank_name.review_opened`, metadata `{ source, outcome }`.
  - `supersedeBankNameReviewIn(tx: Tx, input: { profileId: string; now: Date }): Promise<boolean>`: the open review
    becomes `superseded` with `bank_name_sealed = NULL` and `decided_at = now`; its issue is resolved by the system;
    its `bank_name` hold is released. `setPayoutDestination` calls it on every save of a profile row (every
    `nameCheck`), before writing.

- [ ] **Step 1: Write the failing tests.** Use made-up names. Bank account name `'TOBI NWOSU'`, legal name Tobi
      Adeyemi.
  - `a review-checked save is pending, held and queued`, after `setPayoutDestination({ …, status: 'usable',
nameCheck: 'review', nameReview: { outcome: 'partial', legalNameDigest, bankAccountName: 'TOBI NWOSU' } })`:
    - The row has `status = 'pending_review'` and `name_check = 'review'`.
    - Exactly 1 review row: `status = 'open'`, `source = 'add'`, `outcome = 'partial'`, and
      `openBankName(sealing, bank_name_sealed) === 'TOBI NWOSU'`.
    - 1 issue with `kind = 'collect_bank_name'` and `status = 'open'`.
    - 1 `withdrawal_holds` row with `reason = 'bank_name'` and `released_at IS NULL`.
    - 1 audit row with action `collect_bank_name.review_opened` and metadata `{ source: 'add', outcome: 'partial' }`.
    - `JSON.stringify` of every audit row, issue and issue note contains neither `'NWOSU'` nor `'Adeyemi'`.
  - `a matched save opens nothing`: `nameCheck: 'matched'` gives a row with `status = 'usable'` and
    `name_check = 'matched'`, 0 reviews and 0 holds.
  - `adding again supersedes the open review`: after the review save, a `matched` save of another account leaves the
    first review with `status = 'superseded'`, `bank_name_sealed IS NULL` and `decided_at` set. Its issue is
    `resolved`, its hold has `released_at` set, and the new row is `usable`/`matched`.
  - `review without its details is refused`: `nameCheck: 'review'` with no `nameReview` rejects with `OperationError`
    code `'INVALID_INPUT'`. A `nameReview` with `nameCheck: 'matched'` is refused the same way.
  - `a business save refuses a name check`: `INVALID_INPUT`.
  - `the same-bank check still runs`: a review save of an account hash another page holds also gets its existing
    `collect_same_bank` hold, so two holds exist with reasons `same_bank` and `bank_name`.
- [ ] **Step 2: Run** `… TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 packages/database/test/integration/bank-name-review.test.mjs`.
      Expected: FAIL (`sealBankName` is not exported).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 command, plus `packages/database/test/integration/collect-trust.test.mjs` and
      `tests/integration/collect-transfers.test.mjs`. Expected: `# fail 0`.
- [ ] **Step 5: Commit** `feat(collect): save a bank with its name check; open a sealed staff review`

### Task 5: The partner port reads a destination's name; the pretend partner scripts names

**Files:**

- Modify: `packages/payments/src/provider.ts` (`PayoutPort`, ~:374-430)
- Modify: `packages/payments/src/bachs/payouts.ts`: a new schema `destinationDetailsSchema` (extends
  `destinationSchema` :121 with `account_name` and `account_number`, both `z.string().nullable().optional()`), and a
  method beside `payoutDestinationStatus` (:670)
- Modify: `packages/payments/src/mock/mock-provider.ts`:
  - `resolveBankAccount` (:591) reads a scripted name.
  - `addPayoutDestination` (:597) remembers the resolved name for its destination.
  - New `payoutDestinationDetails`.
  - New `markResolvedName(accountNumber, name | null)` on the mock's test controls (beside `markCollectAnswer`, :214).
- Test: `packages/payments/test/bachs-payouts.test.mjs`, `packages/payments/test/integration/mock-provider.test.mjs`

**Interfaces:**

- Produces:
  - `payoutDestinationDetails(accountRef: string, destinationRef: string): Promise<{ status: 'usable' |
'pending_review' | 'rejected'; accountName: string | null; accountNumber: string | null }>`. It calls GET
    `/v1/payouts/destinations/{id}` with `X-Account-Id`. Status uses the same `destinationStatus` mapping. A blank or
    whitespace-only `account_name` becomes `null`. A 404 throws, as `payoutDestinationStatus` does. JSDoc: "The
    number is for an in-memory check only: never stored, logged or returned to a browser."
  - Mock: Redis key `mockprovider:<prefix>:resolved-name:<accountNumber>`. When unset, the answer is
    `'PRETEND ACCOUNT HOLDER'`, as today. Numbers ending `0000` still give `null`.

- [ ] **Step 1: Write the failing tests.**
  - `reading a destination's details keeps the bank's name and number`: `fake(jsonResponse({ id: 'pd_1', status:
'approved', is_usable: true, account_name: 'TOBI ADEYEMI', account_number: '0123456789', bank_code: '058' }))`
    gives `{ status: 'usable', accountName: 'TOBI ADEYEMI', accountNumber: '0123456789' }`. Check `calls[0].method ===
'GET'`, `calls[0].path === '/v1/payouts/destinations/pd_1'` and `calls[0].headers['X-Account-Id'] === ACCOUNT`.
  - `details missing from the answer read as null`: `{ id: 'pd_1', status: 'pending_review', is_usable: false }` gives
    `{ status: 'pending_review', accountName: null, accountNumber: null }`.
  - `a blank name reads as null`: `account_name: '   '` gives `accountName: null`.
  - `a not-found details read throws`: a 404 rejects.
  - Mock:
    - `the pretend partner resolves a scripted name`: after `markResolvedName('0123456789', 'ADA OKAFOR')`, resolve
      gives `{ accountName: 'ADA OKAFOR' }`.
    - `'0123455555'` gives `{ accountName: 'PRETEND ACCOUNT HOLDER' }`, and `'0123450000'` gives `null`.
    - After an add of `'0123456789'`, `payoutDestinationDetails` gives `accountName: 'ADA OKAFOR'` and
      `accountNumber: '0123456789'`.
- [ ] **Step 2: Run** `pnpm --filter @tipme/payments build && node --test packages/payments/test/bachs-payouts.test.mjs`.
      Expected: FAIL (`provider.payoutDestinationDetails is not a function`). Then run
      `… TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 packages/payments/test/integration/mock-provider.test.mjs`
      and expect FAIL.
- [ ] **Step 3: Implement.** Every other `PayoutPort` implementer or stand-in that fails typecheck gets the method.
      Run `pnpm turbo run typecheck --filter='!@tipme/web'` to find them.
- [ ] **Step 4: Run** both Step 2 commands, then `pnpm --filter @tipme/payments test`. Expected: `# fail 0`.
- [ ] **Step 5: Commit** `feat(payments): read a destination's bank name; pretend partner scripts names`

### Task 6: `add()` resolves and compares on the server

**Files:**

- Modify: `apps/api/src/profiles/collect-bank.controller.ts`, `add()` (:232-372)
- Modify: `packages/database/src/operations/collect-verification.ts`. In `markVerified` (~:520-597) and
  `finishNameRecheck` (~:776-830), select `payoutDestinations.nameCheck` and require `'matched'` or `'approved'`.
- Modify: raw `INSERT INTO payout_destinations` seeds that expect a verified recipient. Add
  `name_check = 'matched'` in `tests/integration/you-collect-switch-off.test.mjs` (:286, :410),
  `collect-transfers.test.mjs` (:69, :1203), `collect-reserve.test.mjs` (:627) and `ops-users.test.mjs` (:88).
  Find the rest with `rg -n "INSERT INTO payout_destinations" tests packages/database/test`.
- Modify: `tests/integration/collect-bank-api.test.mjs`: the stand-in `partner()` (:142) gets
  `state.bankNames: Map<accountNumber, name>`, default `'TOBI ADEYEMI'`; `resolveBankAccount` reads it and records
  `['resolve', accountNumber.slice(-4)]`. Existing Ada cases set their numbers to `'ADA OKAFOR'`.
- Test: `tests/integration/collect-bank-api.test.mjs`

**Interfaces:**

- Consumes: `compareBankName` (Task 1), `setPayoutDestination`'s `nameCheck`/`nameReview` (Task 4),
  `legalNameDigest`.
- Produces: the same route and responses. New outcomes:
  - Resolve throws → `503 PAYOUT_PROVIDER_UNAVAILABLE` (through `calling('resolve', …)`), code unspent.
  - Resolve gives `null` or no words → `422 BANK_NAME_UNKNOWN`, code unspent.
  - `none` → `422 NAME_MISMATCH`, code spent.
  - `partial` → `200 { state: 'manual_review' }`.
- Order (spec §3.1): existing refusals → resolve → `spendCode` → compare → `personAccount` → `registerBankEverywhere`.
  `save()` passes `nameCheck`, and for the **active** provider only, `nameReview` (`bankAccountName` = the resolved
  name). The other providers' rows are set by `openBankNameReviewIn` step 2.
- Log: `this.logger.warn({ event: 'collect_bank.name_check', outcome, source: 'add' })` once per add.

- [ ] **Step 1: Write the failing tests.**
  - In `packages/database/test/integration/bank-name-guards.test.mjs` (Task 3's file):
    - `markVerified refuses an unchecked bank`: seed a collect profile with a legal name and a `usable` row whose
      digest matches and `name_check IS NULL`. `settleCollectVerification` with a stand-in provider (capability
      `active`) returns `'checking'`, and `collect_verified_at` stays null.
    - `markVerified verifies a matched bank`: `name_check='matched'` returns `'verified'`.
    - `markVerified verifies a staff-approved bank`: `name_check='approved'` returns `'verified'`.
    - `markVerified refuses a bank under review`: `name_check='review'` with status forced to `usable` returns
      `'checking'`.
    - `a support name change is not finished by an unchecked bank`: seed `collect_name_recheck_at` set and a `usable`
      row under the new digest with `name_check IS NULL`. The call returns `'checking'`, and
      `collect_name_recheck_at` stays set.
  - `the server resolves the bank name itself on add`: add as Tobi with `'0123456789'` gives
    `200 { data: { state: 'verified' } }`. In `state.calls`, the index of `['resolve', '6789']` is less than the index
    of the first `'add'` call, and the row has `name_check = 'matched'`.
  - `no words in common is refused with nothing saved and no partner write`: with `bankNames.set('0123456789', 'GRACE
NWOSU')`:
    - The add gives `422` with code `'NAME_MISMATCH'`.
    - `destinations(TOBI)` deep-equals `[]`.
    - `state.calls` filtered to `create`, `name`, `hold` and `add` deep-equals `[]`.
    - `collect_legal_name IS NULL`.
    - Re-using the same email code gives `400 CODE_INVALID`.
  - `some words in common is saved for staff review`, with `'TOBI NWOSU'`:
    - `200 { data: { state: 'manual_review' } }`.
    - The row has `status = 'pending_review'` and `name_check = 'review'`.
    - One open review with `outcome = 'partial'` and `source = 'add'`.
    - A `bank_name` hold.
    - After `GET /v1/me/collect` with capability `active`, `collect_verified_at IS NULL` and `data.bank.state ===
'manual_review'`.
  - `the partner's refusal still refuses a matched name`: with `state.next = ['rejected']`, the add gives
    `422 NAME_MISMATCH` and the rows are `[]`.
  - `a partner outage at resolve saves nothing and keeps the code`: resolve throws `new BachsApiError(…, 500)` (build
    it as the file's other error cases do), giving `503` with code `'PAYOUT_PROVIDER_UNAVAILABLE'` and rows `[]`. Then
    the resolve works again and the **same** code gives `200`.
  - `an unresolved account is refused before the code is spent`: `'9912345678'` gives `422 BANK_NAME_UNKNOWN`, and the
    same code then works for `'0123456789'`.
  - `a name sent by the browser is refused`: a body with an extra `accountName: 'TOBI ADEYEMI'` gives
    `400 VALIDATION_FAILED`. The strict schema keeps it out.
  - `logs carry no name or number`: capture the logger. With the partial case,
    `JSON.stringify(entries)` contains none of `'NWOSU'`, `'Adeyemi'`, `'0123456789'` and `'6789'`, and one entry
    deep-equals `{ event: 'collect_bank.name_check', outcome: 'partial', source: 'add' }`.
- [ ] **Step 2: Run** `… TIPME_TEST_DATABASE=tipme_test_lane5 node --test --test-concurrency=1 tests/integration/collect-bank-api.test.mjs`
      and the guards file on the same lane. Expected: FAIL. The none case gives 200; the order case finds no `resolve`
      call; the unchecked bank verifies.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 commands, then `tests/integration/you-collect-journey.test.mjs`,
      `collect-guards.test.mjs`, `you-collect-switch-off.test.mjs`, `collect-transfers.test.mjs`,
      `collect-reserve.test.mjs` and `ops-users.test.mjs` on the same lane, one at a time. Expected: `# fail 0`. Fix
      their stand-in partners to resolve the typed name where they add banks.
- [ ] **Step 5: Commit** `feat(collect): TipMe checks the bank's name against the legal name on add`

### Task 7: Staff decisions: approve (second person) and refuse (one person)

**Files:**

- Modify: `packages/database/src/operations/bank-name-reviews.ts`
- Modify: `packages/database/src/operations/serious-actions-registered.ts`: register `collect_bank_name.approve`
  next to `collectSameBankClear` (:1463)
- Modify: `packages/database/src/operations/issues.ts`: `:256` and the close guard at `:1117`. Refuse a
  `collect_bank_name` close with `OperationError('INVALID_INPUT', 'use_bank_name_decide')`.
- Modify: `apps/api/src/http/api-exception.filter.ts` (~:148, :801): map it to `409 ISSUE_BANK_NAME_DECIDE`; add
  the code to `packages/contracts/src/errors.ts`.
- Create: `packages/mail/src/templates/types/collect-bank-refused.ts` and `collect-bank-review.ts` (pattern:
  `collect-name-recheck.ts`); register them as that one is
- Modify: `packages/contracts/src/copy.ts`: `COLLECT_BANK_NAME_NOTICES` (exact copy below)
- Test: `packages/database/test/integration/bank-name-decide.test.mjs` (new), `packages/mail/test/` (template
  snapshot, as the existing templates' tests do), `apps/web/test/collect-copy.test.mjs`

**Interfaces:**

- Produces:
  - `approveBankNameReview(tx: Tx, input: { reviewId: string; staffUserId: string; reason: string; now: Date }):
Promise<void>`. Under the profile lock:
    1. Refuse (`OperationError('COLLECT_ACTION_REFUSED')`) unless the review is open, its `destination_reference` is
       the profile's current active row, and `legal_name_digest` equals the digest of `profiles.collect_legal_name`.
    2. Set the current rows to `name_check='approved'`; status stays as it is.
    3. Set the review to `approved`, wipe the seal, set `decided_by` and `decided_at`.
    4. Resolve the issue with a note `Approved by staff.`
    5. Release the `bank_name` hold of that issue.
    6. Send the in-app notice `collect_bank_approved`.
  - `refuseBankNameReview(db: Database, input: { reviewId: string; staffUserId: string; reason: string; sealing?:
MailSealing; now: Date }): Promise<boolean>`. It returns `false` when stale. In one transaction under the profile
    lock:
    1. Set the current rows to `status='rejected'` and `replaced_at=now`.
    2. Unless the person is verified, set `collect_legal_name = NULL`.
    3. Set the review to `refused`, wipe the seal, set `decided_by` and `decided_at`.
    4. Resolve the issue.
    5. Release the hold.
    6. Send the notice `collect_bank_refused` in-app and by email (`mailOwner`, dedupe `collect_bank_refused.<reviewId>`).
    7. Audit `collect_bank_name.refused`, metadata `{ reviewId, profileId }`.
  - Serious action `collect_bank_name.approve`, built like `collectSameBankClear`:
    - permission `bank_names.review`
    - `subjects`: `pageOwner`
    - `target`: `reviewId`
    - `current`: `{ status, destinationRef }` of the review
    - `describe`: `Approve the bank account on @<handle> although its name only partly matches the legal name: its
withdrawals start again`
    - `act`: `approveBankNameReview`.
  - Copy, `COLLECT_BANK_NAME_NOTICES`:
    - `review`: title `We're checking your bank details`, body `We're checking your bank details by hand.
Withdrawals wait until we're done. We'll tell you when it's done.`
    - `approved`: title `Your bank details are checked`, body `Your bank details are checked. You can withdraw
again.`
    - `refused`: title `Add a bank account in your name`, body `We couldn't match this bank account to your name, so
we removed it. Add an account in your name to withdraw.`

- [ ] **Step 1: Write the failing tests.** Seed an open `partial` review through `setPayoutDestination` (Task 4).
  - `approve lifts the review and lets the partner's answer stand`:
    - After the serious action is approved by a second staff member, the row has `name_check = 'approved'` and
      `status = 'pending_review'`.
    - The review has `status = 'approved'`, `bank_name_sealed IS NULL` and `decided_by` = the acting staff id.
    - The issue is `resolved`; the hold has `released_at` set; 1 notification with `kind = 'collect_bank_approved'`.
    - `refreshPendingDestination` with a provider answering `'usable'` returns `true`, and the row becomes `usable`.
  - `after approval the partner's refusal still refuses`: the same, with the provider answering `'rejected'`, gives
    status `'rejected'`.
  - `refuse removes the bank and tells the person`:
    - `refuseBankNameReview` returns `true`.
    - Every current row has `status = 'rejected'` and `replaced_at` set.
    - The review is `refused` with the seal wiped.
    - 1 notification `collect_bank_refused`, 1 queued mail of type `collect_bank_refused`, 1 audit row
      `collect_bank_name.refused`.
    - For an unverified profile, `collect_legal_name IS NULL`.
  - `refusing a verified person keeps their locked name`: `collect_legal_name` is unchanged, and
    `collect_verified_at` is unchanged.
  - `a decision on a superseded review is refused`: after a re-add supersedes it, approve throws code
    `'COLLECT_ACTION_REFUSED'` and refuse returns `false`.
  - `a stale approval is refused`: approval requested, then the person re-adds, then the second person approves. The
    request is answered stale, as the framework answers other stale actions.
  - `the generic close refuses a bank-name issue`: `resolveIssue` on it rejects with `detail = 'use_bank_name_decide'`.
  - `notice copy names no provider`: in `collect-copy.test.mjs`, every `COLLECT_BANK_NAME_NOTICES` string matches
    none of `/bachs/i`, `/kyc/i`, `/verified identity/i` or `/licen[cs]e/i`.
- [ ] **Step 2: Run** `… TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 packages/database/test/integration/bank-name-decide.test.mjs`.
      Expected: FAIL (`approveBankNameReview` is not exported). Then run `pnpm --filter @tipme/contracts build && node --test
apps/web/test/collect-copy.test.mjs`, and expect FAIL (`COLLECT_BANK_NAME_NOTICES` is undefined).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 commands, `tests/integration/ops-serious-gating.test.mjs`, and
      `pnpm --filter @tipme/mail test`. Expected: `# fail 0`.
- [ ] **Step 5: Commit** `feat(collect): staff approve or refuse a bank whose name only partly matches`

### Task 8: Ops API for the queue

**Files:**

- Modify: `apps/api/src/ops/collect.controller.ts`: three routes beside `same-bank` (:187, :258)
- Modify: `packages/database/src/operations/bank-name-reviews.ts`: the list read
- Modify: `packages/contracts/src/collect.ts`: `OpsCollectBankName`
- Modify: `docs/api/openapi.json` (`pnpm api:openapi`)
- Test: `tests/integration/ops-bank-names-api.test.mjs` (new; pattern `tests/integration/collect-ops-api.test.mjs`)

**Interfaces:**

- Produces:
  - `GET /v1/ops/collect/bank-names`: `@RateLimit('ops_read')`, `@OpsPermission('bank_names.review')`,
    `@Header('Cache-Control', 'no-store')`. Returns `ApiDataResponse<OpsCollectBankName[]>`, oldest first. Each read
    writes the audit `collect_bank_name.viewed`, metadata `{ count }`.
  - `OpsCollectBankName = { reviewId: string; profileId: string; handle: string; legalName: { first: string; last:
string } | null; bankAccountName: string | null; bankName: string; last4: string; source: 'add' | 'backfill';
outcome: 'partial' | 'none' | 'unavailable'; openedAt: string; withdrawalsHeld: boolean }`.
    `bankAccountName` is opened from the seal; `null` for `unavailable`.
  - `bankNameReviewsForStaff(db: Database, input: { sealing: MailSealing }): Promise<OpsCollectBankName[]>`.
  - `POST /v1/ops/collect/bank-names/:reviewId/approve`: `@FreshCode()`, `@OpsPermission('bank_names.review')`,
    `@RateLimit('ops_request')`, body `opsReasonSchema`. It goes through `this.ask(…, 'collect_bank_name.approve',
{ reviewId }, …)`.
  - `POST /v1/ops/collect/bank-names/:reviewId/refuse`: the same guards. `refuseBankNameReview` answers
    `200 { done: true }`, or `409 COLLECT_ACTION_REFUSED` when stale.
  - A bad id → `404 NOT_FOUND` (`this.id`).

- [ ] **Step 1: Write the failing tests.**
  - `the queue needs bank_names.review`: staff with only `collect.view` get `403`; with `bank_names.review`, `200`.
  - `the queue shows both names side by side`: `data` deep-equals `[{ reviewId, profileId, handle: 'tobi',
legalName: { first: 'Tobi', last: 'Adeyemi' }, bankAccountName: 'TOBI NWOSU', bankName: 'Pretend Guaranty Bank',
last4: '6789', source: 'add', outcome: 'partial', openedAt: <iso of the review>, withdrawalsHeld: true }]`. The
    `cache-control` header equals `'no-store'`. One audit row `collect_bank_name.viewed` has metadata `{ count: 1 }`.
  - `approve asks a second person`: the first staff member's POST answers as `collect_same_bank.clear` does (pending
    approval). After the second approves, the review is `approved`.
  - `refuse acts at once with a fresh code and a reason`: `200 { data: { done: true } }`. Without a reason,
    `400 VALIDATION_FAILED`. Without a fresh code, the existing fresh-code refusal.
  - `refusing twice is refused`: the second POST gives `409 COLLECT_ACTION_REFUSED`.
  - `a bad id is 404`: `/bank-names/not-a-uuid/refuse` gives `404 NOT_FOUND`.
- [ ] **Step 2: Run** `… TIPME_TEST_DATABASE=tipme_test_lane7 node --test --test-concurrency=1 tests/integration/ops-bank-names-api.test.mjs`.
      Expected: FAIL (404 on the route).
- [ ] **Step 3: Implement**, then run `pnpm api:openapi` and commit the regenerated `docs/api/openapi.json`.
- [ ] **Step 4: Run** the Step 2 command and `tests/integration/collect-ops-api.test.mjs`. Expected: `# fail 0`.
- [ ] **Step 5: Commit** `feat(ops): bank-name review queue with approve and refuse`

### Task 9: The one-off check of existing You collect banks

**Files:**

- Modify: `packages/database/src/operations/bank-name-reviews.ts`
- Modify: `apps/worker/src/job-worker.ts`: the `PAYOUT_SETUP_JOB` branch (:1214-1245) runs it after
  `sweepPayoutSetup`, inside the same `runUnlessRunning` lock, only while `bank_name_backfill` is on (read the
  switch as the worker's other switch reads do)
- Test: `packages/database/test/integration/bank-name-backfill.test.mjs` (new), `apps/worker/test/` (a new file
  `bank-name-backfill-job.test.mjs` with the handler's stand-ins, as `live-signals.test.mjs` builds them)

**Interfaces:**

- Produces: `checkExistingBankNames(db: Database, input: { provider: { name: string; payoutDestinationDetails:
PayoutPort['payoutDestinationDetails']; resolveBankAccount: PayoutPort['resolveBankAccount'] }; sealing:
MailSealing; now: Date; maxReads?: number; log: PayoutSetupLog }): Promise<{ checked: number; matched: number;
review: number; failed: number; left: number }>`.
  - `maxReads` defaults to `BANK_NAME_BACKFILL_MAX_READS = 50`.
  - Candidates: current profile rows on the provider's recorded name, with `name_check IS NULL` and the profile's
    `collection_mode = 'collect'`, in random order (as the sweep picks). The account reference comes from
    `collectAccountReference`.
  - For each candidate:
    1. Read the details.
    2. If the name is null and a number is present, call `resolveBankAccount({ accountNumber, bankCode: row.bankCode
})`.
    3. If the returned number's last four digits differ from `account_last4`, or there is no name, or no legal name
       is stored, the outcome is `unavailable`.
    4. Otherwise the outcome is `compareBankName`.
    5. A match sets `name_check='matched'` on every current row of the profile.
    6. Anything else calls `openBankNameReviewIn(… source: 'backfill' …)` and sends the in-app and email notice
       `collect_bank_review`.
  - A thrown read adds 1 to `name_check_tries`. At 5, a review opens as `unavailable` with `sealedBankName: null`.
  - It stops after 3 rate-limited (429) reads in a row (`PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW`).
  - It logs only `{ event: 'collect_bank.name_check', outcome, source: 'backfill' }` per row and the totals.

- [ ] **Step 1: Write the failing tests** (stand-in provider; legal name Tobi Adeyemi; `account_last4 = '6789'`):
  - `a clean match is marked and nothing else changes`: name `'TOBI ADEYEMI'`, number `'0123456789'` gives
    `{ checked: 1, matched: 1, review: 0, failed: 0, left: 0 }`. The row is `usable`/`matched`; 0 holds, 0 reviews,
    0 notifications; `collect_verified_at` is unchanged.
  - `a partial match pauses withdrawals for staff`: `'TOBI NWOSU'` gives:
    - The row is `pending_review`/`review`.
    - A review with `source = 'backfill'` and `outcome = 'partial'`.
    - A `bank_name` hold.
    - A notification `collect_bank_review` and a mail `collect_bank_review`.
  - `no words in common goes to staff, never refused automatically`: `'GRACE NWOSU'` gives a review with
    `outcome = 'none'`, and the row keeps `replaced_at IS NULL`.
  - `a missing name falls back to resolving the returned number`: details `{ status: 'usable', accountName: null,
accountNumber: '0123456789' }` lead to `resolveBankAccount` called exactly once with `{ accountNumber:
'0123456789', bankCode: '058' }`, and the row becomes `matched`.
  - `last four that don't line up go to staff`: `accountNumber: '0123450000'` gives a review with
    `outcome = 'unavailable'` and `bank_name_sealed IS NULL`.
  - `a failed read is retried, then sent to staff after five`: the provider throws. After run 4, `name_check_tries = 4`
    and there are 0 reviews. After run 5, there is 1 review with `outcome = 'unavailable'`.
  - `at most maxReads partner reads per run`: 3 candidates with `maxReads: 2` give 2 reads and `left: 1`.
  - `checked, replaced, direct and business rows are never read`: 0 reads.
  - `three rate-limited reads in a row stop the run`.
  - `nothing about names reaches the log`: the log JSON contains none of `'NWOSU'`, `'Adeyemi'`, `'0123456789'`,
    `'6789'` or the profile id.
  - Worker: `the payout-setup run checks bank names only while bank_name_backfill is on`: with the switch off,
    `checkExistingBankNames` is not called; with it on, it is called once after `sweepPayoutSetup`.
- [ ] **Step 2: Run** `… TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 packages/database/test/integration/bank-name-backfill.test.mjs`.
      Expected: FAIL (`checkExistingBankNames` is not exported).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 command, `pnpm --filter @tipme/worker build && node --test
apps/worker/test/bank-name-backfill-job.test.mjs`, and `tests/integration/payout-destination-api.test.mjs`.
      Expected: `# fail 0`.
- [ ] **Step 5: Commit** `feat(collect): one-off bank-name check of existing You collect banks, behind a switch`

### Task 10: An account reset closes an open review

**Files:**

- Modify: `packages/database/src/operations/account-reset.ts`: where the reset archives payout destinations (near
  :1060-1080), call `supersedeBankNameReviewIn`
- Test: `packages/database/test/integration/account-reset.test.mjs`

**Interfaces:** Consumes `supersedeBankNameReviewIn` (Task 4).

- [ ] **Step 1: Write the failing test** `a reset closes an open bank-name review and wipes the bank's name`. After the
      reset, the review is `superseded` with `bank_name_sealed IS NULL`, its issue is `resolved`, and its hold is
      released.
- [ ] **Step 2: Run** `… TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 packages/database/test/integration/account-reset.test.mjs`.
      Expected: FAIL (the review is still `open`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 command and `account-reset-races.test.mjs`. Expected: `# fail 0`.
- [ ] **Step 5: Commit** `fix(reset): a reset closes an open bank-name review`

### Task 11: Ops screen, You collect → Bank names

**Files:**

- Create: `apps/web/src/app/ops/collect/bank-names/page.tsx`
- Modify: `apps/web/src/lib/collect-ops-words.ts`: `COLLECT_TABS` gets `{ href: '/ops/collect/bank-names', label:
'Bank names', needs: 'bank_names.review' }`
- Modify: `apps/web/src/lib/ops-audit-words.ts`: words for the three audit actions and the serious action
- Test: `apps/web/test/collect-ops-bank-names.test.mjs` (new; pattern `collect-settings-fields.test.mjs`)

**Interfaces:**

- Consumes: `GET`/`POST` from Task 8 and `OpsCollectBankName`.
- Screen:
  - One card per review with two rows, labelled `Legal name` and `Name at the bank`, set in the same type so the two
    read side by side. Then the bank (`Pretend Guaranty Bank ••6789`), `Partly matches` / `Doesn't match` /
    `Couldn't read the bank's name`, `Found when adding` / `Found in the one-off check`, and when it was opened.
  - Buttons `Approve` (asks for a second person) and `Refuse`. Each asks for a reason and the fresh code, as the
    same-bank clear does.
  - Empty state: `No bank names waiting.`
  - The screen follows the existing ops style and passes the design gate (contrast, visibility, smoothness).

- [ ] **Step 1: Write the failing tests:**
  - `the Bank names tab shows only with bank_names.review`.
  - `outcome words`: `partial` → `Partly matches`, `none` → `Doesn't match`, `unavailable` → `Couldn't read the bank's
name`.
  - `audit words name no provider`.
- [ ] **Step 2: Run** `pnpm --filter @tipme/web test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @tipme/web test` and `pnpm --filter @tipme/web typecheck`. Expected: pass.
      Screenshot the queue with one partial and one unavailable review, and the empty state, at 390 and 1440. Push them to
      `pr-assets`.
- [ ] **Step 5: Commit** `feat(ops): You collect bank-name review screen`

### Task 12: The person's side, and e2e

**Files:**

- Modify: wherever the dashboard lists notifications by kind (find with `grep -rn "collect_name_recheck"
apps/web/src`), so the three new kinds render with Task 7's copy
- Modify: `tests/e2e/you-collect.spec.ts`, `tests/e2e/you-collect-journey.spec.ts`, `tests/e2e/get-paid.spec.ts`.
  Before each You collect bank add, script the pretend partner's name to match the typed legal name. Use a helper
  `bankNameIs(accountNumber, name)` beside `partnerAnswers` (:94), writing
  `mockprovider:${LANE.queuePrefix}:resolved-name:<number>`.
- Test: `tests/e2e/you-collect.spec.ts`

**Interfaces:** Consumes the mock's scripted names (Task 5) and the copy (Task 7).

- [ ] **Step 1: Write the failing e2e tests** in `you-collect.spec.ts`:
  - `a bank in someone else's name is refused at the account number`: with the name `GRACE NWOSU`, the add shows
    `This account isn’t in your name. Use one that is.` at the account number field. No bank is shown.
  - `a partly matching bank waits for staff`: with `TOBI NWOSU`, the Withdraw screen shows the slip
    `We’re checking this by hand. We’ll tell you when it’s done.`, and the Withdraw button is not offered.
  - `a refused review tells the person`: seed an open review, then refuse it through the ops API as staff. The
    dashboard notification shows `Add a bank account in your name`.
- [ ] **Step 2: Run** `E2E_LANE=8 node scripts/build-e2e.mjs && E2E_LANE=8 node scripts/prepare-e2e-database.mjs && E2E_LANE=8 pnpm exec playwright test tests/e2e/you-collect.spec.ts --retries=0`.
      Expected: the three new tests FAIL, and the existing adds may also fail until `bankNameIs` is used.
- [ ] **Step 3: Implement** the notification rendering and the helper calls.
- [ ] **Step 4: Run** the Step 2 command for each of the three specs, one at a time. Expected: `0 failed`.
      Screenshot the refused-bank field error, the review slip and the refusal notice at 390 and 1440.
- [ ] **Step 5: Commit** `feat(collect): tell the person about a bank-name review; e2e`

### Task 13: Runbook and final verification

**Files:**

- Create: `docs/runbooks/bank-name-check.md`. It covers:
  - What the check does.
  - The queue and how to decide.
  - **Before turning on `bank_name_backfill`:** one read-only sandbox read of a test destination
    (`GET /v1/payouts/destinations/{id}`, done by hand by staff, never from tests), confirming `account_name` comes
    back filled in. If it doesn't, leave the switch off and tell the owner (spec §4 fallback).
  - How to watch the `payout_setup.swept` and `collect_bank.name_check` totals.
  - That nothing here is a regulatory approval.
- Modify: `docs/runbooks/admin-roles.md`: the screens table row for `/ops/collect` mentions Bank names.

- [ ] **Step 1: Run everything, one suite at a time:**
  - `node --test scripts/*.test.mjs`
  - `pnpm turbo run lint typecheck --filter='!@tipme/web'`
  - `pnpm --filter @tipme/web lint && pnpm --filter @tipme/web typecheck && pnpm --filter @tipme/web test`
  - `pnpm turbo run test --filter='!@tipme/web'`
  - `TEST_CONCURRENCY=2 pnpm test:integration`

  Expected: 0 failures. Record each command and its pass/fail/skip counts in the PR body.

- [ ] **Step 2:** `rg -n "bachs" apps/web/src packages/contracts/src/copy.ts packages/mail/src/templates` finds
      nothing new in user-facing strings.
- [ ] **Step 3:** `git diff origin/dev --stat` touches none of the never-edit files in Global Constraints.
- [ ] **Step 4: Commit** `docs(runbooks): bank-name check and the one-off backfill`
- [ ] **Step 5:** Open the PR to `dev`. The body includes:
  - the screenshots (Tasks 11 and 12, 390 and 1440);
  - the migration number used;
  - the switch, which stays off;
  - spec §7's open owner questions.
