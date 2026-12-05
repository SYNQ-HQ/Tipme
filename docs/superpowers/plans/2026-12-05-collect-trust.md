# You collect trust limits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new You collect account gets its first ₦50,000 of tips with no wait, then a wait that halves per clean tip day; the ₦200,000 daily limit holds until KYC; and the same-bank check covers direct pages, holding the newer account's withdrawals until staff clear it.

**Architecture:** A new `collect-trust.ts` module answers "how long must a tip arriving now wait?" from two reads under the profile row lock taken in `scheduleCollectTransfer` (tip → profile order): the recipient's running total of collect tips and its clean Lagos days since its latest bad event. The daily-limit "young" window is removed. Direct bank saves are hashed and run the same-bank check, which now picks the newer account and, for a direct page, places a `same_bank` withdrawal hold that only the two-person clear releases.

**Tech Stack:** TypeScript, NestJS API (`apps/api`), Drizzle + raw SQL on Postgres (`packages/database`), Zod contracts (`packages/contracts`), Next.js web (`apps/web`), `node --test` integration tests, Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-05-collect-trust-design.md` (owner-approved 5 Dec 2026). Code facts with file:line references: the spec's companion facts are summarised in each task below; where a line number has drifted, trust the named function.

## Global Constraints

- Money is integer kobo (`bigint`/`BigInt`), never floats. ₦50,000 = `5000000n`, ₦200,000 = `20000000n`, ₦500,000 = `50000000n`.
- A "day" is a Lagos day: `lagosDayStart` from `packages/domain/src/fees.ts:345`.
- `collect_settings` is append-only (triggers `collect_settings_append_only`, `collect_settings_no_truncate`); never UPDATE it. New columns get a DEFAULT.
- Lock order is tip → profile. Never lock a tip after a profile.
- The `delayForDays` and `newDailyLimitDays` columns stay in the table; new rows write the value in force; no code reads them.
- Users never see the payment provider's name ("our payment partner"). No words claim "verified identity" or "KYC done".
- No regulatory approval is implied anywhere (D-04, D-06, D-07, D-11 open). Do not edit `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`.
- The repo is public: no IPs or secrets in code, tests or docs.
- Never `--no-verify`; never bare `git stash`; commits end with `Co-Authored-By: <model name> <noreply@anthropic.com>`.
- E2E only on lanes 3–8 (never 9). Run: `E2E_LANE=5 node scripts/build-e2e.mjs && node scripts/prepare-e2e-database.mjs`, then `pnpm exec playwright test <spec> --retries=0`.
- One integration file: `node /private/tmp/claude-502/-Users-dev-Workspace-SynqHQ-Tipme/579273e2-08df-4bbd-a0e2-911e1324953c/scratchpad/run-one-it.mjs <repo> <file>` (prepares the template DB, then `node --test`).
- Exact copy (owner may change it later, keep it in one place in `packages/contracts/src/copy.ts`):
  - Wait line: `Your first {allowance} in tips arrives straight away. After that, tips arrive {hours} after they're received while your account is new.`
  - Daily line: `You can withdraw up to {amount} a day.`
  - Ops daily-limit field hint: `New-account daily limit (₦), per Lagos day, until ID checks exist`
  - Same-bank list label: `Bank account shared by two pages`

## Review Focus

1. **A tip settling while its recipient's profile row is locked by a withdrawal request** — must wait for the lock, never deadlock (both paths take tip → profile or profile only). Test: Task 3 Step 1 `concurrent withdrawal and settle do not deadlock`.
2. **A recipient with tips but every day "today"** (brand-new account, many tips on day 1) — zero clean days, full wait after the allowance. Test: Task 2 `today never counts`.
3. **A bad event on the same Lagos day as tips, after them** — that day is not clean, and the count restarts the day after. Test: Task 2 `bad event late in a tip day spoils that day`.
4. **A direct page whose bank matches two other pages** — each match is judged separately; the newer of each pair is held, and a page is never held twice for the same pair. Test: Task 6 `three pages, one bank`.
5. **Staff clearing a same-bank hold on a direct page that also has an `account_takeover` freeze** — only the `same_bank` hold is released; the freeze stays. Test: Task 6 `clear leaves other holds`.

---

### Task 1: Migration 0142 and the `allowanceMinor` setting; retire two fields

**Files:**

- Create: `packages/database/drizzle/0142_collect_trust.sql` (+ `_journal.json` entry, snapshot as the repo does for migrations)
- Modify: `packages/database/src/schema.ts` (`collect_settings` ~4745-4800; `withdrawal_holds_reason` CHECK ~1718-1721; `issues` index)
- Modify: `packages/database/src/operations/collect-settings.ts` (`CollectSettings` type :19-41, `COLLECT_DEFAULTS` :44-56, `collectSettingsInForce` :69-104, `SETTING_KEYS` :113-124, `collectSettingsPayload` :133-148, `checkedCollectSettings` :167-216, `SETTING_NAMES`/`SETTING_WORDS` :232-258)
- Modify: `packages/contracts/src/collect.ts` (:58 comment, :93-114 schemas)
- Modify: `apps/web/src/app/ops/collect/settings/page.tsx` (`FIELDS` :44-91), `apps/web/src/lib/ops-audit-words.ts` (`COLLECT_SETTING_WORDS` :147-187), `docs/api/openapi.json` (~16454-16492)
- Test: `tests/integration/collect-schema.test.mjs`, `tests/integration/collect-settings-api.test.mjs`, raw positional INSERTs in `tests/integration/collect-guards.test.mjs` (~:222) and `tests/integration/collect-transfers.test.mjs` (~:795), `packages/contracts/test/` (schema), `apps/web/test/` (ops screen fields, if a test lists them)

**Interfaces:**

- Produces: `CollectSettings.allowanceMinor: bigint` (default `5000000n`); `COLLECT_DEFAULTS.allowanceMinor`; `withdrawal_holds.reason` accepts `'same_bank'`; partial index `issues_same_bank_profile` on `issues ((subject->>'profileId'), opened_at) WHERE kind = 'collect_same_bank'`.
- Ruling for the builder (spec §9): **drop** `delayForDays` and `newDailyLimitDays` from `opsCollectSettingsChangeSchema` (it is `.strict()`; the ops screen is the only client and ships in the same deploy). `setCollectSettings` writes the in-force values of both retired columns into the new row. The GET payload stops returning them.

- [ ] **Step 1: Write failing tests**
  - `collect-schema`: `COLLECT_DEFAULTS` deep-equals today's object plus `allowanceMinor: 5000000n`, without `delayForDays`/`newDailyLimitDays` in the payload view; inserting a `collect_settings` row with `allowance_minor = 50000001` or `-1` fails the CHECK; an old row inserted without `allowance_minor` reads `5000000`; a `withdrawal_holds` row with reason `'same_bank'` inserts.
  - `collect-settings-api`: GET returns `allowanceMinor: "5000000"`; POST with `allowanceMinor: "0"` and `"50000000"` succeeds through the serious action; `"50000001"` → `400 INVALID_INPUT`; a body still carrying `delayForDays` → `400 INVALID_INPUT`; the approver words include `Allowance with no wait: ₦50,000 to ₦0`.
  - Web: the ops settings screen lists "Allowance with no wait (₦)" and no longer lists "Delay applies for" or "Daily limit applies for".
  - Fix the raw positional INSERTs to name columns.
- [ ] **Step 2: Run** each file with `run-one-it.mjs`. Expected: FAIL (no column / no key).
- [ ] **Step 3: Write the migration and thread `allowanceMinor` through every place listed in Files.** Ops screen: add field "Allowance with no wait (₦)" hint "0 to ₦500,000. 0 turns it off."; remove "Delay applies for" and "Daily limit applies for"; daily-limit hint becomes the exact Global Constraints text. Contract comment at :58 says "until ID checks exist", not "after sign-up".
- [ ] **Step 4: Run** the Step 1 files plus `tests/integration/ops-serious-gating.test.mjs` and `pnpm --filter @tipme/web test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(collect): allowance setting, same_bank hold reason, retire two day fields`

### Task 2: `collect-trust.ts` — clean days and the wait

**Files:**

- Create: `packages/database/src/operations/collect-trust.ts`
- Test: `packages/database/test/integration/collect-trust.test.mjs` (new), unit `packages/database/test/collect-trust-wait.test.mjs` (new, pure)

**Interfaces:**

- Produces:
  - `waitHoursFor(delayHours: number, cleanDays: number): number` — pure: `Math.floor(delayHours / 2 ** cleanDays)`, `< 1` → `0`.
  - `cleanDaysNeeded(delayHours: number): number` — smallest n with `waitHoursFor(delayHours, n) === 0` (24 → 5, 72 → 7, 0 → 0).
  - `latestBadEventAt(tx, profileId: string, before: Date): Promise<Date | null>` — latest time of any spec §4.3 event for the profile at or before `before`.
  - `cleanTipDays(tx, profileId: string, now: Date, cap: number): Promise<number>` — count of completed Lagos days (`< lagosDayStart(now)`), starting from the later of `profiles.created_at`'s Lagos day and the Lagos day **after** `latestBadEventAt`'s day, on which the profile had ≥ 1 tip with `completed_at` that day (status `SUCCEEDED`, direct or collect) and no bad event; stops counting at `cap`.
  - `tipWaitHours(tx, profileId: string, now: Date, settings: CollectSettings): Promise<number>` — `waitHoursFor(settings.delayHours, await cleanTipDays(tx, profileId, now, cleanDaysNeeded(settings.delayHours)))`.
- Bad-event sources (exact, spec §4.3): `disputes.created_at` (JOIN tips on `tip_id`, `tips.profile_id`); `issues.opened_at` where `kind = 'payment_reversed'`, via `subject->>'attemptId'` → `payment_attempts.tip_id` → `tips.profile_id`; `tip_refunds.created_at` where `status <> 'FAILED'`; `audit_events` action `page.suspended` for the profile (time of the event); `withdrawal_holds.created_at` where `reason = 'account_takeover'`; `audit_events` action `collect_transfer.held` whose transfer's `profile_id` matches; `issues.opened_at` where `kind = 'collect_same_bank' AND subject->>'profileId' = profileId`. Builder chooses one query or several (spec §9); each must use an index — add one in a migration only if `EXPLAIN` shows a sequential scan on a large table, and say so in the report.

- [ ] **Step 1: Write failing unit tests:** `waitHoursFor(24, n)` for n = 0..5 is `[24, 12, 6, 3, 1, 0]`; `waitHoursFor(72, n)` for n = 0..7 is `[72, 36, 18, 9, 4, 2, 1, 0]`; `waitHoursFor(0, 0) === 0`; `cleanDaysNeeded(24) === 5`, `(72) === 7`, `(0) === 0`.
- [ ] **Step 2: Write failing integration tests** (seed tips with `completed_at` on chosen Lagos days; `now` passed in):
  - `five clean tip days give 0` (24 → 0 ladder via `tipWaitHours` at each day boundary).
  - `a day with no tips does not count`; `today never counts`.
  - One test per bad event source (7 tests), each named `<source> resets clean days`; the dispute test resolves the dispute in the recipient's favour and still sees the reset (D11).
  - `bad event late in a tip day spoils that day` (Review Focus 3).
  - `an anonymous report alone does not reset` (a `profile_reports` row and its `profile_reported` issue, no staff action).
  - `with delayHours 72 the ladder takes seven clean days`.
  - `counting starts at created_at, unchanged by an account reset` (use the reset operation from `account-reset.ts` if cheap; otherwise assert on `created_at` directly and say so).
- [ ] **Step 3: Run** both files. Expected: FAIL (module missing).
- [ ] **Step 4: Implement `collect-trust.ts`.**
- [ ] **Step 5: Run.** Expected: PASS. Paste `EXPLAIN` of the bad-event and clean-day queries into the report.
- [ ] **Step 6: Commit** `feat(collect): clean tip days and the halving wait`

### Task 3: `scheduleCollectTransfer` uses the allowance and clean days

**Files:**

- Modify: `packages/database/src/operations/collect-transfers.ts:65-111`
- Test: `tests/integration/collect-transfers.test.mjs` (update ~:289), new `packages/database/test/integration/collect-allowance-races.test.mjs` (pattern: `packages/database/test/integration/account-reset-races.test.mjs`)

**Interfaces:**

- Consumes: `tipWaitHours` (Task 2); `CollectSettings.allowanceMinor` (Task 1).
- Produces: `collectAllowanceUsedMinor(tx, profileId: string): Promise<bigint>` exported from `collect-trust.ts` — `SUM(tips.amount_minor)` over tips that have a `collect_transfers` row with `kind = 'share'` for this profile, every status.
- Rule inside `scheduleCollectTransfer`, after the existing tip lock: `SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE`; `hours = await tipWaitHours(...)`; if `hours > 0` and `usedBefore + thisTip.amount_minor <= allowanceMinor` then `hours = 0` (the crossing tip — `usedBefore < allowance < usedBefore + amount` — waits in full); `release_after = settledAt + hours`. `usedBefore` is read before this tip's share row is inserted. `delayForDays` is no longer read. Share rows, `collect_transfers_one_share` and `tipme-collect-<tipId>` unchanged.

- [ ] **Step 1: Write failing tests:** `under the allowance: no wait` (tips totalling ₦49,999 → `release_after = settledAt`); `the crossing tip waits in full` (₦40,000 then ₦20,000 → second share `release_after = settledAt + 24h`); `after the line the wait applies`; `refunded shares still count` (refund a ₦40,000 tip, then ₦20,000 waits); `allowance 0 turns it off`; `delayHours 0 means no wait`; `a waiting tip keeps its time when a clean day passes` (fixed at arrival, D5); race file: `two tips settling at once cannot both slip under the line` (barrier: two transactions each settling ₦30,000 with ₦0 used; exactly one waits) and `concurrent withdrawal and settle do not deadlock` (Review Focus 1).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the two files plus `tests/integration/collect-payment.test.mjs`, `tests/integration/collect-direct-cases.mjs` (via its runner), `packages/database/test/integration/withdrawals-split.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(collect): first ₦50,000 with no wait, then clean-day halving`

### Task 4: The daily limit holds until KYC

**Files:**

- Modify: `packages/database/src/operations/collect-guards.ts` (`collectStatus` :127-180, young check :150-153, delay fields :73-74, :182-193)
- Test: `tests/integration/collect-guards.test.mjs` (:868, :915, :942, :957, :1030, :1071)

**Interfaces:**

- Consumes: `tipWaitHours`, `collectAllowanceUsedMinor` (Tasks 2–3).
- Produces: `collectStatus(...)` returns `dailyLimitMinor` always for a collect recipient; its delay part becomes `{ hours: number }` = the wait a tip arriving now would get (0 inside the allowance), plus `allowanceLeftMinor: bigint` = `max(0, allowanceMinor − used)`. `until` removed.

- [ ] **Step 1: Rewrite/add tests:** `:942` → `the daily limit still applies 60 days after verification` (₦200,000); `the fee counts toward the daily limit` (₦199,950 + ₦50 fee allowed, next ₦1 refused with `WITHDRAWAL_DAILY_LIMIT`); `:957` keeps first cap and daily limit; `the first withdrawal cap still applies`; `:1030`/`:1071` assert `hours` from clean days and `allowanceLeftMinor`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `collect-guards.test.mjs` and `tests/integration/public-readiness-api.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(collect): daily limit applies until ID checks exist`

### Task 5: Status API and the Withdraw screen words

**Files:**

- Modify: `apps/api/src/profiles/collect-bank.controller.ts:179-186`, `packages/contracts/src/collect.ts:25-45`, `packages/contracts/src/copy.ts` (`COLLECT_WITHDRAW_WORDS` :72-77), `apps/web/src/lib/withdraw-state.ts:323-327`, `apps/web/src/app/dashboard/withdraw/withdraw-view.tsx:641-653`, `docs/api/openapi.json`
- Test: `tests/integration/collect-bank-api.test.mjs` (~:1682), `apps/web/test/withdraw-state.test.mjs` (:648-721), `apps/web/test/collect-copy.test.mjs`, `tests/integration/you-collect-journey.test.mjs`, `tests/e2e/you-collect-journey.spec.ts` (~:237)

**Interfaces:**

- Consumes: `collectStatus` output (Task 4).
- Produces: status body `{ firstWithdrawalCapMinor, dailyLimitMinor (always, collect), allowanceLeftMinor, newAccountDelay: { hours } }` (amounts as the contract's existing string/number convention).

- [ ] **Step 1: Write failing tests:** API returns `allowanceLeftMinor` and no `until`; `withdraw-state`: no wait line while `hours === 0`; with `hours: 12` and allowance ₦50,000 the line equals the exact Global Constraints wait text with `₦50,000` and `12 hours`; the daily line `You can withdraw up to ₦200,000 a day.` shows for every collect account; first-cap line unchanged; nothing shown for a direct page.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Hours formatting reuses today's helper used by `newAccountDelay`.
- [ ] **Step 4: Run** the files above and the e2e spec on lane 5. Expected: PASS.
- [ ] **Step 5: Screenshots** of the Withdraw screen (waiting state and daily line) at 390 and 1440 px, saved for the PR (controller uploads to `pr-assets`). Check the four design tests (contrast, visibility, smoothness, fluidity) and note results in the report.
- [ ] **Step 6: Commit** `feat(collect): show the allowance, the wait and the daily limit on Withdraw`

### Task 6: Same-bank on direct pages; the newer account is held

**Files:**

- Modify: `apps/api/src/profiles/payout-destination.controller.ts:254-266` (pass `accountHash: bankAccountHash(bankCode, accountNumber)`), `packages/database/src/operations/collect-verification.ts` (`flagSharedBankIn` :254-284), `packages/database/src/operations/payouts.ts` (`holdWithdrawals` type :310-314, `activeHold` :1691-1705), `packages/database/src/operations/collect-ops.ts` (`clearSameBankHold` :476-545), `packages/database/src/operations/issues.ts` (`resolveIssue` :1060-1125), same-bank list query behind `GET /v1/ops/collect/same-bank`, `apps/web/src/app/ops/collect/transfers/page.tsx:54, 144-156`, `apps/web/src/lib/ops-client.ts:119`
- Test: `tests/integration/collect-bank-api.test.mjs` (:688, :1117, :1646), new `tests/integration/same-bank-direct.test.mjs`, web test for the list label

**Interfaces:**

- Consumes: `withdrawal_holds.reason 'same_bank'` (Task 1).
- Produces: `flagSharedBankIn(tx, savingProfileId, hash)` — for each other profile with the hash (replaced rows included, business rows excluded), held = the one with the later `profiles.created_at` (tie → the saving profile). For the held profile: open/dedupe `collect_same_bank` with subject `{ profileId: held, otherProfileId: other }`; if held is on You collect → move unsent shares to `review/same_bank` (today); else → `holdWithdrawals(tx, held, 'same_bank', issueId)`. A pair whose issue staff already closed is not reopened (today). `clearSameBankHold` additionally releases active `same_bank` holds for the profile (only that reason). `resolveIssue` on `kind = 'collect_same_bank'` throws `INVALID_INPUT` (detail `use_same_bank_clear`). List rows carry `kind: 'direct' | 'collect'`.

- [ ] **Step 1: Write failing tests:** `direct save with a matching bank holds withdrawals` (request → `WITHDRAWALS_PAUSED`); `a payout already requested is held at start` (`payout-start` opens `payout_held`, sends nothing); `staff clear releases the same_bank hold`; `clear leaves other holds` (Review Focus 5); `a collect match behaves as today`; `the newer account is held when the older page saves second` (D10, for direct and for collect); `three pages, one bank` (Review Focus 4); `generic resolve is refused for collect_same_bank`; `a business bank save is never hashed`; list label `Bank account shared by two pages` and each row shows Direct or You collect.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** The direct controller still refuses collect recipients; the hash is computed only from the number in the request body and never stored beyond `account_hash`.
- [ ] **Step 4: Run** the files above plus `tests/integration/collect-bank-api.test.mjs` whole and `tests/integration/ops-serious-gating.test.mjs`. Expected: PASS.
- [ ] **Step 5: Screenshot** the Ops → You collect → Transfers same-bank list at 390 and 1440 px for the PR; design tests noted.
- [ ] **Step 6: Commit** `feat(collect): same-bank check covers direct pages and holds the newer account`

### Task 7: Docs and the full gate

**Files:**

- Modify: `docs/superpowers/specs/2026-11-19-you-collect-design.md` §8–9 (a note pointing to the new spec), `docs/adr/ADR-0016-you-collect-for-new-recipients.md:68`, `docs/runbooks/payment-stuck-unknown.md:55`, `docs/runbooks/settings-and-switches.md:57, 92`, `docs/runbooks/admin-roles.md:90, 98`, `docs/security/threat-model.md` (You collect section: allowance, clean days, direct same-bank hold, hash-key rotation risk), `docs/api/openapi.json` (final check)

- [ ] **Step 1: Update the docs.** State rules, not approvals.
- [ ] **Step 2: Full gate:** `pnpm turbo run build typecheck lint`, Prettier check, `pnpm --filter @tipme/web test`, contracts tests, every collect integration file, and e2e `tests/e2e/you-collect-journey.spec.ts` on lane 5. Expected: all PASS; report counts.
- [ ] **Step 3: Commit** `docs(collect): trust limits in the runbooks, ADR and threat model`
