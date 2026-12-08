# Referral Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Referral links and codes for every account and for BRMs: a locked code at sign-up remembered by cookie and
(behind a switch) device recognition, stages to "qualified", cheating flags, a dashboard Referrals area and an /ops
Referrals page. No rewards.

**Architecture:** New tables and operations in `packages/database`; the referral is attached inside the same
transaction that creates the user at `/v1/auth/verify`. Stages and flags are advanced by one operation run from the
daily job and before `/v1/referrals/me` and the ops referrer and BRM reads. The API owns the `tipme_ref` cookie and
the device HMAC (keys derived from the existing `AUTH_CODE_SECRET`); the web learns the switches from
`GET /v1/referrals/config` and computes device signals only when `referral_device_match` is on.

**Tech Stack:** Next.js (apps/web), NestJS (apps/api), Drizzle + Postgres (packages/database), zod
(packages/contracts), node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-referral-links-design.md` (approved 8 Dec 2026). Conventions file the
plan cites: the line references below were taken from origin/dev 7797985e; re-find them by name if they moved.

## Global Constraints

- No rewards and no commission maths anywhere (spec §1, §2). `qualified_at` is only a timestamp.
- Code alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, length 7; custom BRM codes 4–20 of `[A-Za-z0-9-]`; matched without
  case; a code never repeats, even switched off (spec §4).
- Link `https://usetipme.xyz/r/<CODE>`; unknown or switched-off code records nothing and still redirects (spec §4).
- First code wins for 30 days, both layers (spec §5). Cookie `tipme_ref`: httpOnly, Secure (unless local http, as
  `setDeviceCookie`), SameSite=Lax, 30 days, HMAC-signed.
- Device hash = HMAC of the canonical signal set; raw signals never stored; the IP address is never a signal.
- A device hash that matches two different codes' live marks gives no device-basis referral (spec §5).
- The referral is fixed when the account is created at `/v1/auth/verify`, from any start (sign-up, business, sign-in).
  Priority: cookie → device mark → typed code. A typed code is never trusted when a cookie or mark exists (spec §5).
- Page live = `profiles.first_published_at` set, or an owned business `verified`; first time wins (spec §6).
- Qualified = within 90 days of sign-up, ≥ 2 tips with status `SUCCEEDED`, total `gross_minor` ≥ 200000 (₦2,000), none
  with a non-`FAILED` `tip_refunds` row or any `disputes` row. Defaults 2 / 200000 / 90, staff-settable (spec §6).
- Stages never go back. An excluded referral stops counting everywhere (spec §6).
- Flags never block: `same_browser`, `same_device`, `same_bank`, `burst` (> 5 sign-ups on one code from one device or
  browser hash in 24 h), `device_collision` (spec §7), plus `refunded_after_qualify` and `mark_reused` (see Rulings).
- Device script runs and `sessions.device_fingerprint` is written only while `referral_device_match` is on (spec §7).
- Permissions `referrals.view` (not sensitive) and `referrals.manage` (sensitive), group `people`. Serious actions
  (second person) only for excluding a referral and changing its referrer (spec §8).
- BRMs see handle or business name, kind, stage dates. Never amounts, never flags (spec §8).
- Switches `referrals` and `referral_device_match`, `default: false`, `money: false` (spec §9).
- Keys: cookie and device HMAC keys are derived with HKDF-SHA256 from `AUTH_CODE_SECRET` (labels `'tipme-ref-cookie'`,
  `'tipme-ref-device'`). No new secret, so no deploy env change.
- `next` redirect targets: a path starting with one `/`, with no `//`, no `\\` and no control characters; anything
  else → `/`. One shared function `safeNextPath` (contracts) used by the API GET and the web `/r` page.
- A referral error never fails sign-in: `attachReferral` runs in a savepoint; on error it logs and returns `'none'`.
- "Owned business" = a `business_managers` row with `role = 'owner'` and `removed_at IS NULL`, everywhere.
- When `referrals` is off: `/v1/referrals/*` routes return 404 (the `/r` GET still redirects); the /ops referral
  routes keep working so staff can set up BRMs first.
- Device marks deleted after 30 days by the daily job, which runs whatever the switches say (spec §10).
- Repo rules: no provider names in user copy; TipMe logo-only header on public pages; use "they" for people; repo is
  public, so no secrets or server addresses; never `--no-verify`; e2e and DB lanes 3–8 only; never edit
  `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`, `docs/design/DECISION-LOG.md`,
  `docs/design/redesign/README.md`; deployed migrations are never edited (AGENTS.md:28).

## Rulings made while planning

- `device_collision` is raised only when the referral attached on another basis (cookie or typed): a flag needs a
  referral to hang on. When a collision leaves the account with no referral, nothing is recorded. Cost if wrong: one
  extra table for unattached collisions.
- The phone sign-in path (`sign-in.ts`) gets no referral wiring: phone codes are deferred (D-11). Cost if wrong: one
  extra call when phone sign-in ships.
- `GET /v1/referrals/me` creates the code on first call (idempotent). Cost if wrong: a split into GET + POST.
- After the plan review: no new `REFERRAL_SECRET`; keys come from `AUTH_CODE_SECRET` via HKDF (spec §11 is met: never
  in the repo, different per environment). Cost if wrong: rotating `AUTH_CODE_SECRET` also resets referral cookies and
  device marks.
- Added flag `mark_reused`: a device-basis referral whose mark already credited another account (stops someone
  pre-claiming look-alike phones by posting invented signals). Added flag `refunded_after_qualify` (Review Focus 4).
- BRM periods: `referral_brms` holds one row per period (3-month renewable contracts); at most one open period per
  account. Ending a BRM period does NOT switch their code off (the spec doesn't say so; their ordinary link keeps
  working). Cost if wrong: one extra staff click to switch the code off.
- Switch state reaches the web through `GET /v1/referrals/config` (404 when `referrals` is off), not the
  `/health/release` flags: those are parsed as off unless `business` is on and are only provided in the dashboard.
- `visit`/`pending` are protected by `CsrfGuard`; the `Sec-Fetch-*` rule applies to the GET link only (a `fetch()`
  POST always sends `cors`/`empty`).

## Review Focus

1. **Cookie stuffing:** a third-party page embedding `<img src=".../v1/referrals/r/CODE">` must not plant a code. The
   GET redirect sets `tipme_ref` only when `Sec-Fetch-Mode: navigate` and `Sec-Fetch-Dest: document` (absent headers
   → set, for old browsers). Test in Task 6.
2. **Sign-in must not fail because of referrals:** a bad cookie signature, an unknown typed code, a switched-off code,
   or the `referrals` switch off all still create the account, with no referral. Test in Tasks 3 and 5.
3. **Two codes on one device inside 30 days:** the second link changes nothing (cookie and mark). After 30 days the
   next link replaces both. Test in Tasks 3 and 6.
4. **Refund or dispute after qualifying:** the stage stays; a `refunded_after_qualify` flag is raised for staff. Test
   in Task 4.
5. **BRM list leaks:** the dashboard response for a BRM never contains `gross_minor`, flags, emails, or excluded
   referrals. Test in Task 7.

---

### Task 1: Contracts: codes, switches, permissions, request schemas

**Files:**

- Create: `packages/contracts/src/referrals.ts`, `packages/contracts/test/referrals.test.mjs`
- Modify: `packages/contracts/src/index.ts`, `packages/contracts/src/switches.ts`,
  `packages/contracts/src/ops-catalogue.ts`, `packages/contracts/src/auth.ts` (`signInVerifySchema`)
- Modify tests: `packages/contracts/test/switches.test.mjs`, `packages/contracts/test/ops-catalogue.test.mjs`

**Interfaces:**

- Produces (all from `@tipme/contracts`):
  - `REFERRAL_CODE_ALPHABET`, `REFERRAL_CODE_LENGTH = 7`, `REFERRAL_WINDOW_DAYS = 30`
  - `safeNextPath(next: string | null | undefined): string` (rules in Global Constraints)
  - `normaliseReferralCode(input: string): string | null` (upper-cases, trims; null if neither a standard nor a
    custom code shape)
  - `deviceSignalsSchema` (zod object; every field optional string/number, total JSON ≤ 4 KB) and type `DeviceSignals`
  - `referralVisitSchema = { code: string, signals?: DeviceSignals }`, `referralPendingSchema = { signals?: DeviceSignals }`,
    `referralCheckSchema = { code: string }`
  - `signInVerifySchema` gains optional `referralCode?: string` and `deviceSignals?: DeviceSignals`
  - `REFERRAL_STAGES = ['signed_up','page_live','qualified']`, `REFERRAL_BASES = ['cookie','device','typed']`,
    `REFERRAL_FLAG_KINDS = ['same_browser','same_device','same_bank','burst','device_collision','refunded_after_qualify','mark_reused']`
  - `ReferralConfig = { deviceMatch: boolean }`
  - Response types `MyReferrals` (people[].name is `string | null`: null when the account has no page or business yet), `OpsBrmSummary`, `OpsReferralRow`, `OpsReferralFlag`, `ReferralSettings`
    (`{ minTips: number; minTotalMinor: number; windowDays: number }`)
  - Switches `'referrals'`, `'referral_device_match'` (env `REFERRALS`, `REFERRAL_DEVICE_MATCH` via `onOff`)
  - Permissions `'referrals.view'`, `'referrals.manage'` (the serious actions are added in Task 4, with their
    implementation, so the "every serious action wired" test never sees a name without a handler)

- [ ] **Step 1: Write failing tests** in `referrals.test.mjs`:
      `normaliseReferralCode(' ab2cd3e ') === 'AB2CD3E'`; `normaliseReferralCode('ab0cd3e') === 'AB0CD3E'` (outside the
      standard alphabet but a valid custom shape);
      `normaliseReferralCode('a') === null`; `normaliseReferralCode('x'.repeat(21)) === null`;
      `normaliseReferralCode('bad code') === null`; `deviceSignalsSchema` rejects a 5 KB payload;
      `signInVerifySchema` accepts `{email,code,deviceLabel,referralCode:'AB2CD3E'}`; `safeNextPath('/pro')
    === '/pro'`, and `'//evil.example'`, `'/\\evil.example'`, `'https://x'`, `'/a\nb'`, `''`, `undefined` all → `'/'`.
      In `switches.test.mjs` add both switches to the sorted list and assert neither is a money switch nor default on.
      In `ops-catalogue.test.mjs` bump the permission count by 2 and assert both entries' group `people`, sensitivity
      (view false, manage true).
- [ ] **Step 2: Run** `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test` → FAIL on the new
      assertions.
- [ ] **Step 3: Implement** the Produces list. Catalogue descriptions: view "See referral links, BRMs and their
      numbers, and the flag queue"; manage "Make and end BRMs, switch codes off, clear flags, change referral settings;
      exclude or move a referral with a second person".
- [ ] **Step 4: Run** the Step 2 command → PASS. Then `pnpm typecheck` → no errors.
- [ ] **Step 5: Commit** `feat(contracts): referral codes, switches, permissions and schemas`.

### Task 2: Database: tables, migration, owner grant

**Files:**

- Modify: `packages/database/src/schema.ts`
- Create (generated, then hand-appended): `packages/database/drizzle/0146_referrals.sql` + `meta/0146_snapshot.json`
  - `meta/_journal.json`
- Test: `packages/database/test/integration/referrals-schema.test.mjs`; update `tests/integration/ops-catalogue.test.mjs`
  only if it fails on the new permissions

**Interfaces:**

- Produces tables (Drizzle names in brackets):
  - `referral_codes` [`referralCodes`]: `id uuid pk`, `code text` (unique on `upper(code)`), `user_id → users`,
    `custom boolean default false`, `switched_off_at timestamptz null`, `created_at`. Partial unique: one row per
    `user_id` where `switched_off_at IS NULL`.
  - `referral_brms` [`referralBrms`]: `id uuid pk`, `user_id → users`, `display_name text`, `starts_on date`,
    `ends_on date null`, `created_by → users`, `created_at`; partial unique on `user_id` where `ends_on IS NULL`.
  - `referral_device_marks` [`referralDeviceMarks`]: `id`, `device_hash text`, `code_id → referral_codes`,
    `first_seen_at`, `expires_at`; index `(device_hash, expires_at)`.
  - `referral_attributions` [`referralAttributions`]: `id`, `user_id unique → users`, `code_id`, `referrer_user_id`,
    `basis text` check in `REFERRAL_BASES`, `browser_hash text null`, `device_hash text null`, `created_at`,
    `page_live_at null`, `qualified_at null`, `excluded_at null`, `excluded_reason null`; index `(referrer_user_id,
created_at)`, `(code_id, created_at)`.
  - `referral_flags` [`referralFlags`]: `id`, `attribution_id → referral_attributions`, `kind` check in
    `REFERRAL_FLAG_KINDS`, `detail text null` (no personal data), `created_at`, `resolved_at null`,
    `resolution text null` check in `('cleared','excluded')`, `resolved_by null → users`; unique
    `(attribution_id, kind)`.
  - `referral_settings` [`referralSettings`]: `id smallint pk check id = 1`, `min_tips int default 2`,
    `min_total_minor bigint default 200000`, `window_days int default 90`, `updated_at`, `updated_by null`.
  - `sessions.device_fingerprint text null`.

- [ ] **Step 1: Write failing test** `referrals-schema.test.mjs` (pattern: `account-reset-mail.test.mjs`): inserting two
      codes `'ab2cd3e'` and `'AB2CD3E'` violates uniqueness; a second live code for one user violates the partial unique;
      a switched-off code plus a new live code for that user succeeds; a second attribution for one user fails; a flag
      kind `'other'` fails; two open BRM periods for one user fail, an ended one plus an open one succeed;
      `referral_settings` holds exactly one row `(2, 200000, 90)` after migrate; the owner role has
      both new permissions.
- [ ] **Step 2: Run** `pnpm test:integration` filtered to the file (see conventions §1; lane `TIPME_TEST_DATABASE=
tipme_test_lane4`) → FAIL (relations missing).
- [ ] **Step 3: Implement** the tables in `schema.ts`, run `pnpm --filter @tipme/database generate`, rename the
      generated file to `0146_referrals.sql` (and its journal tag), then hand-append the owner grant for both permissions
      (pattern `0109_owner_announcements_permission.sql`) and `INSERT INTO referral_settings (id) VALUES (1) ON CONFLICT
DO NOTHING;`. `test-support.ts` `reset()` truncates every table (`test-support.ts:~208`), so re-seed the settings
      row there unconditionally, beside the fee-waiver seeding.
- [ ] **Step 4: Run** the Step 2 command → PASS; then the whole `pnpm test:integration` → no new failures.
- [ ] **Step 5: Commit** `feat(database): referral tables and permissions`.

### Task 3: Database: codes, device marks, pending code, attach at account creation

**Files:**

- Create: `packages/database/src/operations/referrals.ts`; export in `packages/database/src/index.ts`
- Modify: `packages/database/src/operations/email-sign-in.ts` (input type and the transaction at the user insert)
- Test: `packages/database/test/integration/referrals.test.mjs`

**Interfaces:**

- Consumes: Task 1 constants and `normaliseReferralCode`; Task 2 tables.
- Produces:
  - `ensureReferralCode(db, userId: string): Promise<{ id: string; code: string }>` (creates a random standard code on
    first call; idempotent under concurrency)
  - `findLiveCode(db | tx, code: string): Promise<{ id: string; userId: string } | null>`
  - `recordDeviceMark(db, { deviceHash: string; codeId: string; hadValidCookie: boolean; now: Date }):
Promise<'recorded' | 'kept'>` — with a valid `tipme_ref` (same browser) an existing live mark is kept; with no
    cookie and a live mark for a different code, the second mark is inserted too, so `pendingCodeFor` returns null for
    that hash (look-alike phones). A live mark for the same code is kept.
  - `pendingCodeFor(db, { cookieCode: string | null; deviceHash: string | null; now: Date }):
Promise<{ code: string; basis: 'cookie' | 'device' } | null>` (device answer is null when live marks for the hash
    name two different codes)
  - `ReferralAtCreation = { cookieCode: string | null; deviceHash: string | null; typedCode: string | null;
browserHash: string | null }`
  - `attachReferral(tx, { userId: string; referral: ReferralAtCreation; now: Date }): Promise<'attached' | 'none'>`
    (priority cookie → device → typed; skips switched-off codes and a code owned by `userId`; raises `same_browser`,
    `same_device`, `burst`, `device_collision` when the device layer was skipped for a collision but another basis
    attached, and `mark_reused` when a device-basis mark already credited another account). Runs inside
    `tx.transaction(...)` (a savepoint); any error is caught, logged, and returns `'none'`.
  - `verifyEmailSignInCode` input gains `referral?: ReferralAtCreation`; it calls `attachReferral` in the same
    transaction only when `created` is true.

- [ ] **Step 1: Write failing tests** in `referrals.test.mjs` (fixed `NOW`, `daysAgo` helper):
      `ensureReferralCode` twice returns the same code, 7 chars from the alphabet; two parallel calls create one row;
      `recordDeviceMark` for hash H with code A, then code B with `hadValidCookie: true` → `'kept'` and `pendingCodeFor`
      gives A; code A, then code B with `hadValidCookie: false` (through `recordDeviceMark`, not direct inserts) →
      `pendingCodeFor({deviceHash:H})` is null; after 31 days a new code replaces an expired mark; a second account
      attached by device from a mark that already credited one raises `mark_reused`; forcing a referral insert error
      (e.g. a code row deleted mid-test via a trigger or a stubbed `tx`) still gives `created: true` and no attribution; cookie beats device; a new account through `verifyEmailSignInCode` with `referral.typedCode` of a live code
      is attached with basis `typed`; with cookie and a different typed code → basis `cookie` with the cookie's code; an
      existing account signing in with a cookie gets no attribution; a switched-off code gives `'none'` and the account is
      still created; browser hash equal to one of the referrer's `sessions.device_hash` raises `same_browser`; the sixth
      sign-up within 24 h from one hash on one code raises `burst` on that sixth attribution.
- [ ] **Step 2: Run** the file → FAIL (functions missing).
- [ ] **Step 3: Implement** in `referrals.ts` (pattern `page-erase.ts`, `guarded`, `newId`). Random codes use
      `crypto.randomInt` over the alphabet; retry on unique violation up to 5 times.
- [ ] **Step 4: Run** the file → PASS; then `pnpm test:integration` → no new failures (sign-in tests unchanged).
- [ ] **Step 5: Commit** `feat(database): referral codes, device marks and attach at sign-up`.

### Task 4: Database: stages, flags, settings, BRMs, staff actions, retention

**Files:**

- Create: `packages/database/src/operations/referral-stages.ts`, `packages/database/src/operations/referral-admin.ts`;
  export both
- Modify: `packages/database/src/operations/serious-actions-registered.ts` (two `acting(...)` actions + register),
  `packages/contracts/src/ops-catalogue.ts` + `packages/contracts/test/ops-catalogue.test.mjs` (serious action names)
- Modify: `apps/worker/src/job-worker.ts` (daily block, beside `purgeProfileReports`)
- Test: `packages/database/test/integration/referral-stages.test.mjs`,
  `packages/database/test/integration/referral-admin.test.mjs`; add both actions to
  `tests/integration/ops-serious-gating.test.mjs`; worker source assertion in `apps/worker/test/referral-daily.test.mjs`

**Interfaces:**

- Consumes: Tasks 2–3.
- Produces:
  - `advanceReferralStages(db, { now: Date; referrerUserId?: string }): Promise<{ pageLive: number; qualified: number;
flagged: number }>` — sets `page_live_at` (earliest of `first_published_at` and an owned business's `verified_at`,
    only when null), `qualified_at` (the `completed_at` of the tip at which both thresholds were first met, counting
    `DISTINCT tips.id` where `profile_id` is one of the referred user's profiles OR `business_location_id` /
    `team_location_id` is a location of an owned business, within `window_days` of `created_at`, excluding
    refunded/disputed tips), and raises `same_bank` (`payout_destinations.account_hash` joined through `profiles.user_id`
    and owned businesses, for both sides) and `refunded_after_qualify`. Skips excluded rows. "Owned business" as in
    Global Constraints, for page live too.
  - `purgeExpiredDeviceMarks(db, { now: Date }): Promise<{ deleted: number }>` (batches of 1000)
  - `getReferralSettings(db)` (falls back to 2 / 200000 / 90 if the row is missing), `setReferralSettings(db, { actorId, settings: ReferralSettings, reason })` (audited
    `referral.settings_changed`; validates 1 ≤ minTips ≤ 50, 0 ≤ minTotalMinor ≤ 100_000_000, 1 ≤ windowDays ≤ 365)
  - `makeBrm(db, { actorId, email, displayName, startsOn })` (exact verified-email match; error `ACCOUNT_NOT_FOUND`;
    `ALREADY_BRM` when a period is open; a past BRM gets a new period), `endBrm(db, { actorId, userId, endsOn,
reason })` (closes the open period; the code stays live), `setCustomCode(db,
{ actorId, userId, code })` (switches the old live code off; `CODE_TAKEN` on clash), `switchCodeOff(db, { actorId,
codeId, reason })`, `clearFlag(db, { actorId, flagId, reason })`. Audit actions, exactly: `referral.brm_made`,
    `referral.brm_ended`, `referral.code_set`, `referral.code_off`, `referral.flag_cleared`,
    `referral.settings_changed`, `referral.excluded`, `referral.reassigned` (Task 7 adds `referral.exported`).
  - In `packages/contracts/src/ops-catalogue.ts`: add `'referral.exclude'` and `'referral.reassign'` to
    `SERIOUS_ACTIONS`, `SERIOUS_ACTION_WORDS` ("Exclude a referral from the counts", "Change who a referral is credited
    to") and `SERIOUS_ACTION_PERMISSIONS` (→ `'referrals.manage'`), with a test in `ops-catalogue.test.mjs`.
  - Serious actions `referral.exclude` (`{ attributionId, reason }` → sets `excluded_at`, `excluded_reason`, resolves
    open flags `excluded`) and `referral.reassign` (`{ attributionId, toCode }` → moves `code_id` and
    `referrer_user_id`, keeps `basis`, audits old and new referrer)
  - Read models: `myReferrals(db, userId, now)` → `MyReferrals`; `opsBrmSummaries(db, { from, to })`;
    `opsReferralRows(db, { referrerUserId })`; `opsOpenFlags(db, { limit })`; `brmExportRows(db, { userId })`
  - Worker: daily block calls `purgeExpiredDeviceMarks` then `advanceReferralStages` with no switch read.

- [ ] **Step 1: Write failing tests.** Stages: profile published → `page_live_at` = `first_published_at`; one tip of
      ₦2,000 → not qualified; two tips ₦1,000 + ₦999.99 → not qualified; ₦1,000 + ₦1,000 → `qualified_at` = second tip's
      `completed_at`; a qualifying pair where one has a `PAID` refund → not qualified; a tip on day 91 does not count;
      after qualifying, a dispute on one tip leaves `qualified_at` and raises `refunded_after_qualify`; changed settings
      (3 tips) apply only to rows not yet qualified; excluded rows never advance; same `account_hash` raises `same_bank`; a team tip (`profile_id` NULL,
      `team_location_id` of an owned business) counts; one tip matched by both profile and location counts once.
      Admin: `makeBrm` by unknown email → `ACCOUNT_NOT_FOUND`; open period → `ALREADY_BRM`; end then make again → two
      periods; `setCustomCode` clash → `CODE_TAKEN`; `endBrm` keeps the code live and keeps attributions; each action writes one audit row; settings out of range rejected. Purge: marks past
      `expires_at` deleted, live ones kept, repeat run deletes 0. Serious gating: both actions need a second person and
      `referrals.manage`. Worker: the daily block source contains `purgeExpiredDeviceMarks` and `advanceReferralStages`
      and no `featureOn` near them.
- [ ] **Step 2: Run** the files → FAIL.
- [ ] **Step 3: Implement.** Qualifying query follows `collect-trust.ts` (tips by `(profile_id, completed_at)`,
      refunds via `tip_refunds_one_per_tip`, disputes via `disputes_tip`).
- [ ] **Step 4: Run** → PASS; `pnpm test:integration` and `pnpm --filter @tipme/worker test` → no new failures.
- [ ] **Step 5: Commit** `feat(database): referral stages, flags, BRMs and staff actions`.

### Task 5: API: keys, cookie, device hash, verify wiring

**Files:**

- Create: `apps/api/src/referrals/referral-tokens.ts`, `apps/api/src/referrals/referrals.module.ts`
- Modify: `apps/api/src/auth/cookies.ts` (`REFERRAL_COOKIE = 'tipme_ref'`, `setReferralCookie`),
  `apps/api/src/auth/auth.controller.ts` (`verify()`), `packages/database/src/operations/sessions.ts` (`createSession`
  input gains `deviceFingerprint?: string | null`; the session is created after the sign-in transaction,
  `auth.controller.ts:~162`), `docs/runbooks/settings-and-switches.md` (both switches, env `REFERRALS`,
  `REFERRAL_DEVICE_MATCH`)
- Test: `apps/api/test/referral-tokens.test.mjs`, `tests/integration/referrals-signup-api.test.mjs`

**Interfaces:**

- Consumes: Task 3 `attachReferral` via `verifyEmailSignInCode({ ..., referral })`, `ReferralAtCreation`.
- Produces:
  - `referralKeys(authCodeSecret: string): { cookieKey: Buffer; deviceKey: Buffer }` (HKDF-SHA256, labels in Global
    Constraints)
  - `signReferralCookie(cookieKey, { code, firstSeenMs }): string` / `readReferralCookie(cookieKey, value, now):
{ code: string; firstSeenMs: number } | null` (null when the signature fails or older than 30 days; HMAC-SHA256,
    `timingSafeEqual`)
  - `deviceHashOf(deviceKey, signals: DeviceSignals): string` (canonical JSON with sorted keys, HMAC-SHA256, hex)
  - `verify()` builds `ReferralAtCreation` only when switch `referrals` is on: cookie from `tipme_ref`; device hash only
    when `referral_device_match` is on and `deviceSignals` sent; `typedCode` from `referralCode`; `browserHash` = the
    existing device-cookie SHA-256. When `referral_device_match` is on, the new session row gets `device_fingerprint`.

- [ ] **Step 1: Write failing tests.** Unit: round-trip sign/read; tampered value → null; 31-day-old → null; same
      signals in different key order → same hash; different `AUTH_CODE_SECRET` → different keys; cookie and device keys
      differ. Integration (`apiEnv
{REFERRALS:'on'}`): sign-up with a valid `tipme_ref` cookie attaches basis `cookie`; with a forged cookie and no typed
      code → account created, no attribution; with `REFERRALS` off and a valid cookie → no attribution; with
      `REFERRAL_DEVICE_MATCH` off, `deviceSignals` sent → no `device_fingerprint` stored; with it on → stored on the
      session.
- [ ] **Step 2: Run** `pnpm --filter @tipme/api test` and the integration file → FAIL.
- [ ] **Step 3: Implement.** No new secret or env var beyond the two switch seeds.
- [ ] **Step 4: Run** → PASS; `pnpm test:integration` → no new failures; `pnpm api:openapi` and commit the regenerated
      `docs/api/openapi.json`.
- [ ] **Step 5: Commit** `feat(api): referral cookie, device hash and attach at verify`.

### Task 6: API: public referral routes

**Files:**

- Create: `apps/api/src/referrals/referrals.controller.ts`, `apps/api/src/referrals/referrals-enabled.guard.ts`
  (pattern `giving-enabled.guard.ts`)
- Test: `tests/integration/referrals-public-api.test.mjs`

**Interfaces:**

- Produces (all 404 when `referrals` is off, except the redirect, which then just redirects):
  - A new rate-limit bucket `referrals` in `apps/api/src/.../rate-limit.guard.ts` (per IP, Redis counter only; the IP
    is never stored) on all five routes, plus at most 20 device marks per IP per day.
  - `GET /v1/referrals/config` → `{ data: ReferralConfig }` (404 when `referrals` is off).
  - `GET /v1/referrals/r/:code?next=` — sets `tipme_ref` (if none valid) only when `Sec-Fetch-Mode` is `navigate` and
    `Sec-Fetch-Dest` is `document`, or both headers are absent; 302 to `WEB_ORIGIN` + `safeNextPath(next)`.
  - `POST /v1/referrals/visit` (CsrfGuard; no `Sec-Fetch` rule) body `referralVisitSchema` → sets the cookie (if none
    valid); records a device mark via `recordDeviceMark({ hadValidCookie })` when `referral_device_match` is on and
    signals sent; `{ data: { ok: true } }` whatever the code (no code oracle).
  - `POST /v1/referrals/pending` (CSRF) body `referralPendingSchema` → `{ data: { code: string | null } }` from
    `pendingCodeFor`.
  - `POST /v1/referrals/check` (CSRF) body `referralCheckSchema` →
    `{ data: { valid: boolean } }`.

- [ ] **Step 1: Write failing tests:** `config` returns `deviceMatch` per the switch, 404 when off; redirect with `Sec-Fetch-Dest: image` sets no cookie (Review Focus 1); redirect
      with navigate/document sets it; `next=//evil.example` redirects to `WEB_ORIGIN/`; `visit` via a credentialed POST
      with `Sec-Fetch-Mode: cors` and the CSRF header sets the cookie; `visit` without the CSRF header → refused; the
      21st device mark from one IP in a day is not recorded; a second visit with another code
      keeps the first cookie; `visit` with an unknown code returns `ok` and records nothing; `pending` returns the cookie
      code; `check` true for a live code, false for switched-off; all five behave as specified with the switch off.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; regenerate openapi; `pnpm test:integration` → no new failures.
- [ ] **Step 5: Commit** `feat(api): referral link, visit, pending and check routes`.

### Task 7: API: my referrals and /ops referrals

**Files:**

- Create: `apps/api/src/referrals/my-referrals.controller.ts`, `apps/api/src/ops/referrals-ops.controller.ts`
- Modify: `docs/runbooks/admin-roles.md`, `docs/security/access-control.md`
- Test: `tests/integration/referrals-me-api.test.mjs`, `tests/integration/referrals-ops-api.test.mjs`

**Interfaces:**

- Consumes: Task 4 read models and admin operations.
- Produces:
  - `GET /v1/referrals/me` (signed in) → `MyReferrals = { code, link, counts: { signedUp, pageLive, qualified },
brm: null | { people: Array<{ name: string; kind: 'person' | 'business'; signedUpAt; pageLiveAt; qualifiedAt }> } }`.
    `name` is the handle or business name, or null with no page or business yet. 404 when `referrals` is off. Calls
    `advanceReferralStages({ referrerUserId })` first. Creates the code on first call.
  - Ops, `referrals.view`: `GET /v1/ops/referrals/brms?from&to`, `GET /v1/ops/referrals/referrers/:userId`,
    `GET /v1/ops/referrals/flags`, `GET /v1/ops/referrals/settings` (the BRM and referrer reads call
    `advanceReferralStages` first), `GET /v1/ops/referrals/brms/:userId/export.csv`
    (`@FreshCode()`, audited `referral.exported`, `cell()/csv()` pattern from `email-console.controller.ts`).
  - Ops, `referrals.manage`: `POST /v1/ops/referrals/brms`, `POST .../brms/:userId/end`, `POST .../brms/:userId/code`,
    `POST .../codes/:codeId/off`, `POST .../flags/:flagId/clear`, `POST .../settings`; serious requests
    `POST .../attributions/:id/exclude` and `POST .../attributions/:id/reassign` via `requestSeriousAction`. Every
    `referrals.manage` route carries `@FreshCode()` (placed after `@OpsPermission`, pattern
    `fee-waivers.controller.ts:~258`). No `OPS_FRESH_CODE_EXEMPT` entries are added.

- [ ] **Step 1: Write failing tests:** `/me` for a normal user has `brm: null` and counts without excluded rows; for a
      BRM, `people` has names and stage dates and the serialised body contains none of `gross`, `Minor`, `flag`, `@`
      (Review Focus 5); `/me` without a session → 401. Ops: each route 403 without its permission and 404 with no grant;
      CSV export needs a fresh code and writes one audit row; exclude/reassign create approval requests, not changes;
      `tests/integration/ops-serious-actions.test.mjs` passes unchanged.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; regenerate openapi; `pnpm test:integration` → no new failures.
- [ ] **Step 5: Commit** `feat(api): my referrals and ops referral routes`.

### Task 8: Web: /r/[code] page, device signals, sign-up field

**Files:**

- Create: `apps/web/src/app/r/[code]/page.tsx` (+ client part), `apps/web/src/lib/device-signals.ts`,
  `apps/web/src/components/account/referral-field.tsx`
- Modify: `apps/web/src/components/account/email-code-form.tsx` (verify body), `apps/web/src/app/sign-up/sign-up-flow.tsx`
  (email step shows `ReferralField`), `apps/web/src/app/sign-in/` form (sends `deviceSignals` when on)
- Test: `apps/web/test/device-signals.test.mjs`, `apps/web/test/referral-field.test.mjs`,
  `tests/e2e/referrals.spec.ts`

**Interfaces:**

- Consumes: Task 6 routes (`config`, `visit`, `pending`, `check`); `safeNextPath`.
- Produces:
  - `collectDeviceSignals(): Promise<DeviceSignals>` (spec §5 list; never throws, missing APIs → field omitted)
  - `useReferralConfig(): ReferralConfig | null` (GET `/v1/referrals/config`; 404 → null = off)
  - `/r/[code]`: TipMe-logo-only page; with JS: read config; if off → `location.replace(safeNextPath(next))`; else
    `POST /v1/referrals/visit` (signals only when `deviceMatch`) then `location.replace(safeNextPath(next))`;
    `<noscript>` meta refresh to `API_ORIGIN/v1/referrals/r/<code>?next=`.
  - `ReferralField`: on mount `POST /v1/referrals/pending`; a code → read-only input, label "Referral code", note "From
    a referral link"; none → optional editable input validated by `/v1/referrals/check` on blur ("We couldn't find that
    code" when invalid; sign-up still continues). The verify body adds `referralCode` (typed only) and
    `deviceSignals` (only when `deviceMatch`). Config null → no field, no signals. Sign-in page: no field, but sends
    `deviceSignals` when `deviceMatch`.

- [ ] **Step 1: Write failing tests:** signals module returns only schema keys and survives a missing `WebGL`; field
      renders read-only with a pending code and editable without; e2e (lane 5, `REFERRALS: 'on'`): open `/r/<code>` →
      homepage; go to `/sign-up` → field shows the code, read-only; finish sign-up → `GET /v1/referrals/me` of the
      referrer shows `signedUp: 1`; a second link before sign-up leaves the first code showing; `/r/<code>?next=//evil.example`
      lands on `/`.
- [ ] **Step 2: Run** `pnpm --filter @tipme/web test` and `E2E_LANE=5 pnpm test:e2e tests/e2e/referrals.spec.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Measure device collisions (spec §5).** With `REFERRAL_DEVICE_MATCH` on in a local stack, open one
      `/r/` link on each device available (at minimum: two phones of the same model if available, an iPhone in Safari,
      Chrome on Android, desktop Chrome, Safari and Firefox; BrowserStack-style remote devices are fine) and record each
      device's hash prefix and whether any two collide, in `docs/superpowers/specs/2026-12-08-referral-links-collisions.md`.
      Devices not available are listed as not tested; nothing is claimed for them.
- [ ] **Step 6: Commit** `feat(web): referral link page and locked sign-up field`.

### Task 9: Web: dashboard Referrals and /ops Referrals

**Files:**

- Create: `apps/web/src/app/dashboard/referrals/page.tsx` + `referrals-view.tsx`, `apps/web/src/app/ops/referrals/page.tsx`
- Modify: `apps/web/src/app/dashboard/dashboard-shell.tsx` (`links()`; hidden when `useReferralConfig()` is null),
  `apps/web/src/lib/ops-menu.ts` (link `needs: ['referrals.view']`, group with Users), `apps/web/src/lib/ops-audit-words.ts`
  (words for each audit action listed in Task 4, plus `referral.exported`, and both switches)
- Test: `apps/web/test/ops-menu.test.mjs`, `apps/web/test/ops-audit-words.test.mjs`, extend `tests/e2e/referrals.spec.ts`

**Interfaces:**

- Consumes: Task 7 routes; QR via `apps/web/src/lib/qr-render.ts`.
- Produces: dashboard page — link, Copy, Share (Web Share API, falls back to Copy), QR (download PNG), three counts;
  BRM table (name, or "Not set up yet" when null; kind, signed up, page live, qualified; empty state "No one yet"). Ops page — BRM list with a date
  range and counts, a referrer's rows (basis, stages, flags), the open-flag queue with Clear and Exclude (exclude opens
  the second-person request), Make BRM form (email, display name, start date), End, Make again for a past BRM, custom code, switch code off,
  settings form, CSV download via `opsDownload` (handles `FRESH_CODE_REQUIRED`). Controls without `referrals.manage`
  are hidden (`can(access, 'referrals.manage')`).

- [ ] **Step 1: Write failing tests:** menu shows Referrals only with `referrals.view`; audit words exist for every new
      action; e2e: referrer opens `/dashboard/referrals` and sees their link and counts at 390 and 1440 widths; staff with
      `referrals.view` only see no Make BRM button.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** in the existing dashboard and ops styles (no new visual style; text sizes and colours from
      tokens).
- [ ] **Step 4: Run** → PASS, then the full pre-push set: `pnpm format:check && pnpm lint && pnpm typecheck &&
node --test scripts/*.test.mjs && pnpm turbo run test --filter='!@tipme/web' && pnpm --filter @tipme/web test`.
- [ ] **Step 5: Commit** `feat(web): dashboard and ops referral pages`.

### Task 10: Privacy entries and runbook

**Files:**

- Modify: `docs/security/privacy-register.md` (new "Referrals" section, Giving's format: referral cookie, device marks,
  session device hash, attributions, flags, BRM records, settings), `apps/web/src/app/legal/privacy/page.tsx` (a plain
  paragraph on referral links and, marked for when the switch is turned on, device recognition),
  `docs/runbooks/settings-and-switches.md` (turning referrals on; device match stays off in production until the
  owner and a legal check say yes)
- Test: `apps/web/test/privacy-referrals.test.mjs` (pattern `privacy-business.test.mjs`)

- [ ] **Step 1: Write failing test:** the privacy page text mentions referral links and the 30-day device-mark
      deletion, and names no provider.
- [ ] **Step 2: Run** `pnpm --filter @tipme/web test` → FAIL.
- [ ] **Step 3: Write** the entries; every entry says "Provisional until D-07 and a legal check"; nothing says lawful
      or approved.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `docs(referrals): privacy register, privacy page and runbook`.
