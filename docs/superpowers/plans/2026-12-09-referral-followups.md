# Referral links follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every item PR #401 parked as "Left for later", except the two that wait on decisions: rewards (the owner's) and the device-match legal check (D-07).

**Architecture:** Each change stays in the files it fixes:

- the database operations for the device lock and the currency guard;
- the API rate guard and OpenAPI generator for limits and docs;
- the web referral screens for polish;
- the existing e2e spec for staff actions.

Two tidy-up tasks come last and are pure moves, guarded by the tests the earlier tasks add.

**Tech Stack:** Postgres via Drizzle (`packages/database`), NestJS (`apps/api`), Next.js (`apps/web`), node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-referral-links-design.md`, with `-collisions.md`. The parked list is PR #401's "Left for later" section. The owner asked to "build the rest" on 9 Dec 2026.

## Global Constraints

- **No rewards.** No reward, payout, commission or money wording on any referral screen. `qualified_at` stays a timestamp (owner, 8 Dec 2026).
- **Switches.** `referrals` and `referral_device_match` stay default off. Nothing here turns either on.
- **Provisional privacy wording.** Device matching is personal data. Privacy-register and privacy-page wording stays provisional while D-07 is open, and no copy implies legal approval.
- **Public repo.** No secrets, server IPs, account ids or real people's data in code, tests or docs.
- **Partner.** Never call api.bachs.io or sandbox-api.bachs.io; referrals don't touch the partner. No provider names in copy.
- **Qualified rule.** At least `minTips` completed tips totalling at least `minTotalMinor`, within `windowDays` of sign-up, none refunded or disputed (`referral_settings`; defaults 2, 200000, 90).
- **Lagos dates.** Every referral date is a Lagos calendar date (`Africa/Lagos`, UTC+1, no daylight saving).
- **Tests and lanes.** Integration tests run on the builder's assigned lane (3–8, never 6 or 9). Local e2e runs only the referral spec, with `--workers=1`; the full e2e suite runs on GitHub.
- **Commits** end with the builder's own `Co-Authored-By` trailer. Never `--no-verify`.

## Review Focus

1. **Parallel sign-ups on one code from one browser.** Two or more sign-ups at the same instant, sharing a `browser_hash` (or a `device_hash`), must still raise `burst` from the 6th and `mark_reused` from the 2nd. Pinned in Task 1.
2. **A non-NGN tip.** It must never count toward the ₦ total or the tip count. Pinned in Task 2.
3. **A BRM drive on one carrier address.** About 100 people open the sign-up form within one minute; none may be refused the remembered code. Pinned in Task 3.
4. **"Make again" for a past BRM whose account no longer exists or is closed.** Staff get a clear refusal, not a crash or a BRM on the wrong account. Pinned in Task 5.
5. **A switched-off link.** It must not look clickable or offer Copy, Share or QR. Pinned in Task 6.

---

### Task 1: Per-device lock when a referral attaches

**Files:**

- Modify: `packages/database/src/operations/referrals.ts`: `attachIn`, called by `attachReferral` (~:236)
- Test: `packages/database/test/integration/referrals.test.mjs`

**Interfaces:**

- Consumes: `attachReferral(tx, { userId, referral, now }): Promise<'attached' | 'none'>`, unchanged.
- Produces: nothing new for other tasks.

**Decision (Ruling, plan):** before inserting the attribution, `attachIn` takes `pg_advisory_xact_lock(hashtext('referral_attach:' || <codeId>))` on the outer transaction.

- Locking per code serializes every sign-up on one code, so the `burst` count and the `mark_reused` lookup see each other's rows. It is one lock, so it can't deadlock with `recordDeviceMark`'s `referral_mark:` lock.
- A BRM drive is far below one sign-up per few milliseconds per code, so the wait is invisible.

- [ ] **Step 1: Write the failing tests.** Each opens separate pool clients, so the transactions really are concurrent.
  - `parallel sign-ups on one code from one browser still raise burst from the sixth`: start 7 sign-up transactions that each call `attachReferral` with the same code and `browserHash`. Hold all 7 open until all have called it, then commit. Expect exactly 2 rows with a `burst` flag, the 6th and 7th by `created_at`.
  - `two parallel sign-ups on one device mark raise mark_reused on the later one`: 2 concurrent `basis: 'device'` attachments with the same `deviceHash` and code. Expect 1 `mark_reused` flag.
- [ ] **Step 2: Run and see them fail.** Run on a fresh template, using the same pattern as `pnpm test:integration` but for this one file:
  - `node --input-type=module -e "const m=await import('./packages/database/dist/test-support.js'); await m.prepareTestTemplate('tipme_ref_t1');"`
  - `TIPME_TEST_TEMPLATE=tipme_ref_t1 node --test packages/database/test/integration/referrals.test.mjs`
  - Expected: the two new tests FAIL. Burst flags are fewer than 2, and there are 0 `mark_reused`.
- [ ] **Step 3: Add the lock in `attachIn`.** It is the first statement after the chosen code is known, before the insert. Use the same `sql` style as `recordDeviceMark` (`referrals.ts:131`).
- [ ] **Step 4: Run the file again.** All tests PASS, old and new. Then drop the template with `dropTestDatabases('tipme_ref_t1')`.
- [ ] **Step 5: Commit** with the message `fix(referrals): one sign-up at a time per code, so parallel sign-ups can't dodge burst and mark_reused`.

### Task 2: Only naira tips count toward qualifying

**Files:**

- Modify: `packages/database/src/operations/referral-stages.ts`: the `qualified` CTE chain in `advanceReferralStages`, and `tipsOf` (~:58)
- Test: `packages/database/test/integration/referral-stages.test.mjs`

**Decision (Ruling, plan):** a tip counts only when `t.currency = 'NGN'`. The thresholds (`minTotalMinor`) are in kobo, so a tip in another currency can't be compared, and it doesn't count toward the number of tips either.

- [ ] **Step 1: Write the failing test.** `a tip in another currency counts toward neither the number nor the total`:
  - Seed one NGN tip of 150000 kobo, and one USD tip with `gross_minor` 100000 and `currency: 'USD'`. Both are SUCCEEDED and inside the window.
  - Run `advanceReferralStages`.
  - Expect `qualified_at` to be null.
  - Then add a second NGN tip of 60000. Expect `qualified_at` to equal that tip's `completed_at`.
- [ ] **Step 2: Run** the file on a fresh template, as in Task 1, using `tipme_ref_t2`. Expect FAIL: `qualified_at` is set after the USD tip.
- [ ] **Step 3: Add `AND t.currency = 'NGN'`** where tips enter the pool, so both the count and the sum exclude other currencies.
- [ ] **Step 4: Run.** All `referral-stages.test.mjs` tests PASS. Drop the template.
- [ ] **Step 5: Commit** with the message `fix(referrals): only naira tips count toward qualifying`.

### Task 3: Rate limit for the remembered code, and the privacy-register lines

**Files:**

- Modify: `apps/api/src/checkout/rate-limit.guard.ts`: route union, constants (~:66-87), bucket table (~:287)
- Modify: `apps/api/src/referrals/referrals.controller.ts`: `POST /v1/referrals/pending` (~:134)
- Modify: `docs/security/privacy-register.md`: "## Referrals" (:46-75)
- Test: `tests/integration/referrals-shared-address.test.mjs`
- Regenerate: `docs/api/openapi.json` and `docs/security/access-control.md`. Build the API, then run `pnpm api:openapi` and `pnpm docs:generate`; `scripts/generate-docs.test.mjs` checks the output.

**Decision (Ruling, plan):**

- `POST /v1/referrals/pending` moves to its own bucket, `referral_pending`, at **600/min per address**. It only returns the caller's own remembered code (cookie, then device mark), so it reveals nothing about other codes. The web calls it every time a sign-up form opens, so a drive on one carrier address can hit it more than 120 times a minute.
- `POST /v1/referrals/check` stays in `referrals` at 120/min. It answers whether a code exists, which is a guessing oracle, and it is called only when someone types a code.

- [ ] **Step 1: Write the failing tests** in `referrals-shared-address.test.mjs`:
  - `a hundred and fifty sign-up forms opening on one address in a minute all get their remembered code`: 150 `pending` calls from one IP, each 200.
  - `code checks from one address are still capped at 120 a minute`: the 121st `check` gets 429.
- [ ] **Step 2: Run** the file on a fresh template, as in Task 1. Expect the first test to FAIL with a 429 at the 121st call.
- [ ] **Step 3: Add the `referral_pending` route** with constant `REFERRAL_PENDING_PER_MIN = 600`, and a comment saying why (as above). Point `pending` at it with `@RateLimit('referral_pending')`.
- [ ] **Step 4: Update the privacy register** (`docs/security/privacy-register.md`):
  - The IP-counters bullet lists `referral_pending`.
  - The Device marks row gains: "Provisional while D-07 is open: anyone who can reproduce a device's browser signals can learn which referral code that device opened; device matching stays off until the legal check."
- [ ] **Step 5: Regenerate the docs.** Run the integration file and `node --test scripts/*.test.mjs`. All PASS. Drop the template.
- [ ] **Step 6: Commit** with the message `fix(referrals): the remembered-code read gets its own 600/min limit for shared carrier addresses; privacy register lines`.

### Task 4: OpenAPI shows the link's redirect

**Files:**

- Create: `apps/api/src/openapi/redirect.ts`: a decorator `OpenApiRedirect(description: string)` that sets metadata `OPENAPI_REDIRECT`, alongside `event-stream.ts` and `image.ts`
- Modify: `apps/api/src/openapi/document.ts`: emit a `302` response with a `Location` header and the description, in place of "Success."
- Modify: `apps/api/src/referrals/referrals.controller.ts`: `ReferralLinkController.link` (~:185); document the `next` query parameter
- Regenerate: `docs/api/openapi.json` (`pnpm api:openapi` after building the API, then `pnpm docs:generate`)
- Test: `apps/api/test/openapi-redirect.test.mjs` (new), plus `scripts/generate-docs.test.mjs`

- [ ] **Step 1: Write the failing test.** `the referral link is documented as a 302 with a Location header and its next parameter`:
  - Build the document the way the generator does.
  - Assert `paths['/v1/referrals/r/{code}'].get.responses['302']` exists, with a `Location` header.
  - Assert there is no `200`.
  - Assert a query parameter `next` that is optional and of type string.
  - Assert `x-tipme-rate-limit` is still `'referral_visits (page loads only)'`.
- [ ] **Step 2: Run** `pnpm --filter @tipme/api test`. Expect FAIL.
- [ ] **Step 3: Implement** the decorator and the generator branch. Apply the decorator to the link with the description `"Plants the referral cookie and redirects to next (a path on this site) or the home page."`. Declare `next` with Nest's `@ApiQuery`-style metadata, or whatever the generator reads (follow `document.ts`).
- [ ] **Step 4: Regenerate** `docs/api/openapi.json`. Run `pnpm --filter @tipme/api test` and `node --test scripts/*.test.mjs`. Both PASS.
- [ ] **Step 5: Commit** with the message `docs(api): the referral link is documented as a 302 with its next parameter`.

### Task 5: "Make again" re-makes the same account

**Files:**

- Modify: `packages/contracts/src/referrals.ts`: `opsMakeBrmSchema` (:227) accepts exactly one of `email` or `accountId`
- Modify: `apps/api/src/ops/referrals-ops.controller.ts`: `POST brms` (:193)
- Modify: `packages/database/src/operations/referral-admin.ts`: `makeBrm` takes `{ accountId }` as well as `{ email }`
- Modify: `apps/web/src/app/ops/referrals/page.tsx`: `MakeBrm` (:269) and the `onAgain` in `BrmRow` (~:245, :475)
- Test: `tests/integration/referrals-ops-api.test.mjs`, `packages/contracts/test/referrals.test.mjs`, `apps/web/test/` (a new `ops-referrals-make-again.test.mjs`)

**Decision (Ruling, plan):** "Make again…" sends the past BRM's `accountId` instead of an email.

- The form shows the person's display name as fixed text, "Making @… a BRM again", with no email field.
- Staff never see or retype an email, and the list needs no email (`OpsBrmSummary` stays email-free).

- [ ] **Step 1: Write the failing tests.**
  - Contracts: `opsMakeBrmSchema` accepts `{accountId, displayName, startsOn}`, and rejects both `email` and `accountId` together, or neither.
  - Integration:
    - `making a past BRM again by account keeps their code and starts a new period`: end a BRM, then `POST brms` with their `accountId`. Expect 201 and the same `code` in `GET brms`.
    - `making again an account that no longer exists is refused`: an unknown `accountId` gets 404 with code `BRM_ACCOUNT_NOT_FOUND`.
  - Web (source test, matching the existing web tests): `MakeBrm` in again mode renders no "Their email address" field and posts `accountId`.
- [ ] **Step 2: Run** the contracts test, the integration file (fresh template) and `pnpm --filter @tipme/web test`. Expect FAIL.
- [ ] **Step 3: Implement** the schema `z.union` (or a refine), `makeBrm` by account, the controller's 404, and the again mode in `MakeBrm`. Add `BRM_ACCOUNT_NOT_FOUND` to the errors and to the web's ops answers (`ops-answers.ts` REFUSALS) as "That account no longer exists, so it can't be made a BRM again."
- [ ] **Step 4: Run all three.** All PASS. Regenerate the docs if the contract change touches OpenAPI, and run `node --test scripts/*.test.mjs`.
- [ ] **Step 5: Commit** with the message `fix(ops): Make again re-makes the same account, with no email to retype`.

### Task 6: Dashboard polish: switched-off link, the notice's edge, one "no page yet"

**Files:**

- Modify: `apps/web/src/app/dashboard/referrals/referrals-panel.tsx`: :21, :26, :62-73
- Modify: `apps/web/src/app/dashboard/dashboard.css`: `.referrals__url` (:11151), plus the spacing between `.referrals__head` and the slip
- Modify: `apps/web/src/app/ops/referrals/page.tsx`: `personName` (:70)
- Test: `apps/web/test/referrals-dashboard.test.mjs`, `tests/e2e/referrals.spec.ts`

**Decisions (Ruling, plan):**

- A switched-off link renders with class `referrals__url referrals__url--off`, styled with `color: var(--ink-muted)` (use the token the dashboard already uses for muted text) and no bold. Copy, Share and the QR are not shown when `codeActive` is false.
- The slip gets `margin-block-start: var(--space-3)` inside `.referrals`, so its perforated top edge (`top:-5px`) clears the header.
- A person with no page shows **"No page yet"** on both the BRM's page and the ops page, replacing "Not set up yet". The audit wording "an account with no page yet" stays.

- [ ] **Step 1: Write the failing tests.**
  - Web: `a switched-off link is muted and offers no Copy, Share or QR`.
  - Web: `a person with no page reads "No page yet" on both screens`.
  - e2e, extending the existing switched-off assertions in the `referrals.manage` test (:728): after "Switch off", the BRM's dashboard link has class `referrals__url--off`, and there are no buttons named Copy or Share.
- [ ] **Step 2: Run** `pnpm --filter @tipme/web test`. Expect FAIL.
- [ ] **Step 3: Implement** the class, the CSS (muted colour and the slip spacing) and the wording.
- [ ] **Step 4: Run** the web tests. They PASS. Run the referral e2e spec locally, once, on the lane with `--workers=1`. It PASSES.
- [ ] **Step 5: Screenshots.** Take 390 and 1440 shots of the switched-off dashboard (test data only) for the PR. Save them in `/Users/dev/Workspace/SynqHQ/tipme-notes/referral-followups/`.
- [ ] **Step 6: Commit** with the message `fix(web): a switched-off referral link looks switched off; the notice clears the header; one "No page yet"`.

### Task 7: The sign-up referral field doesn't jump

**Files:**

- Modify: `apps/web/src/components/account/referral-field.tsx`, `referral-field-view.tsx`
- Modify: `packages/ui/src/components.css`, only if a read-only input style is needed for equal height
- Test: `apps/web/test/referral-field.test.mjs`, `tests/e2e/referrals.spec.ts`

**Decision (Ruling, plan):**

- While the referral config or the pending code is loading, `ReferralField` renders the field's frame at its final size, as a read-only empty input with the hint "Checking for a referral link…", instead of `null`.
- When the code settles, only the value and hint text change. Both hints are one line.
- With the feature off, the frame is removed before first paint for the e2e page (config is read on mount). If that removal itself shifts the form, render nothing until config resolves **and** reserve no space. The e2e test decides which by measuring.

- [ ] **Step 1: Write the failing e2e test.** `the referral field holds its place while the remembered code arrives`:
  - Open a referral link and go to sign-up.
  - Record the field's box (`top` and `height`) as soon as the "Referral code" field exists, then again once it is locked.
  - Expect equal values, within 1px.
  - Also expect the summed layout-shift entries whose sources lie in the sign-up form to be 0. Reuse the `PerformanceObserver` pattern from `tests/e2e/studio-templates.spec.ts` (typing test, `startTime` cutoff after `document.fonts.ready`).
- [ ] **Step 2: Run the referral e2e spec locally, once.** Expect FAIL on the new test.
- [ ] **Step 3: Implement the loading frame.** Add a web source test: `ReferralField never returns null while the config loads`.
- [ ] **Step 4: Run** the web tests and the referral e2e spec, once each. Both PASS.
- [ ] **Step 5: Commit** with the message `fix(web): the sign-up referral field holds its place while the remembered code arrives`.

### Task 8: e2e for the staff actions

**Files:**

- Modify: `tests/e2e/referrals.spec.ts`
- Modify: `tests/e2e/ops-helpers.ts`: add the shared `approveInApprovals(page, person, text)` helper. Move the copy from `ops-changelog.spec.ts:122` here, and point that spec at it.

**Interfaces:**

- Produces: `approveInApprovals(page: Page, person: { email: string; secret: string }, match: number | string | RegExp): Promise<void>`. It is today's helper from `ops-changelog.spec.ts:122`, which matches by request number, widened to match by text too. It does `goto('/ops/approvals')`, then the matching article, then "Approve…", then "Authenticator code", then "Approve and run".

- [ ] **Step 1: Write the tests**, all using test users only.
  - `staff with referrals.manage end a BRM, give a custom code and change the rule`:
    - "End…" with "Last day" set to today and a reason: the row shows its end date.
    - "Custom code…" with "New code" `E2E-BRM-<worker>`: the row and the BRM's dashboard show the new code.
    - "Change the rule…" with 3 tips and ₦3,000: the rule shows "3 tips" and "₦3,000". Change it back in the test's cleanup.
  - `excluding a referral and changing its referrer each need a second person`:
    - "Exclude…" then "Ask to exclude", then the second owner approves. The referral leaves the BRM's counts.
    - "Change referrer…" then "Ask to change" to a second BRM, then approve. The referral moves to that BRM's list.
- [ ] **Step 2: Run the referral spec locally, once, on the lane** with `--workers=1`. Both PASS: these cover existing behaviour, so there's no RED. If either fails, the failure is a real bug and becomes its own fix inside this task.
- [ ] **Step 3: Run `ops-changelog.spec.ts` once** to show the helper move kept it passing.
- [ ] **Step 4: Commit** with the message `test(e2e): staff end a BRM, set a custom code, change the rule, exclude and change referrer`.

### Task 9: Tidy-up, server side

**Files:**

- Split `packages/database/src/operations/referral-admin.ts` (891 lines) into `referral-settings.ts` (:70-160), `referral-brms.ts` (:163-440), `referral-decisions.ts` (:441-580) and `referral-read-models.ts` (:583-891). `referral-admin.ts` becomes a re-export of all four, so no import changes elsewhere.
- Replace `lagosDay` in `referral-admin.ts:45` with `lagosDateOf` from `@tipme/domain` (`packages/domain/src/business.ts:155`), after confirming both give `YYYY-MM-DD`.
- In `referrals-ops.controller.ts:67-78`, base `lagosMidnight` and `lagosToday` on `lagosDateOf`, with one `+01:00` constant named `LAGOS_OFFSET`.
- `DAY_MS`: export it once from `packages/contracts/src/referrals.ts`, and import it in `referrals.ts`, `referrals-ops.controller.ts` and `referral-ops-words.ts`.
- 30 days: `REFERRAL_COOKIE_MS` becomes `REFERRAL_WINDOW_DAYS * DAY_MS`. The ops default range gets its own name, `OPS_DEFAULT_RANGE_DAYS = 30`, because it is a different 30.
- Delete the unused `staff()` in `packages/database/test/integration/referral-fixtures.mjs` (~:268).

- [ ] **Step 1: Before moving anything,** run the four referral integration files in `packages/database/test/integration/`, plus `tests/integration/referrals-*.test.mjs`, on a fresh template. Record the counts.
- [ ] **Step 2: Make the moves and replacements.** No behaviour change. Add one unit test: `lagosDateOf gives the same day as the old lagosDay at 23:30 and 00:30 Lagos time`.
- [ ] **Step 3: Run** the same files, `pnpm typecheck` and `pnpm lint`. The counts are identical, all PASS.
- [ ] **Step 4: Commit** with the message `refactor(referrals): split referral-admin by job; one Lagos date, one DAY_MS, named 30-day windows`.

### Task 10: Tidy-up, ops page

**Files:**

- Split `apps/web/src/app/ops/referrals/page.tsx` (1156 lines) into `apps/web/src/app/ops/referrals/`:
  - `brms.tsx`: `Brms`, `MakeBrm`, `BrmRow`, `SwitchCodeOff`;
  - `referrer-card.tsx`: `ReferrerCard`, `FlagList`, `Exclude`, `Reassign`;
  - `flags.tsx`: `Flags`;
  - `rule.tsx`: `Rule`;
  - `ops-referrals-helpers.ts`: helpers :45-96.

  `page.tsx` keeps `ReferralsOpsPage`.

- Create `apps/web/src/lib/referral-dates.ts` with `stageDay(iso: string | null): string` ("Not yet" when null; `en-GB` Lagos date) and `plainDay(day: string): string`. Use it in `referrals-panel.tsx:13` and the ops page, replacing `day`, `stageDay` and the second `day`.
- Update the web source tests that read `page.tsx` by path, so they read the new files.

- [ ] **Step 1:** run `pnpm --filter @tipme/web test` and record the count.
- [ ] **Step 2:** move the code and use the shared helper. Add a test: `stageDay says "Not yet" for null and a Lagos date for an instant at 23:30 UTC`.
- [ ] **Step 3:** run the web tests (same count plus the new one, all PASS), the web typecheck and lint, and the referral e2e spec once with `--workers=1` (PASS).
- [ ] **Step 4: Commit** with the message `refactor(web): split the ops Referrals page by section; one referral date helper`.
