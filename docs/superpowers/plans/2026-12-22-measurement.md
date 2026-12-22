# Measurement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record how paid tips are paid, chosen and reached, and who shares their page, and leave staff pages out of totals, without changing design, prices or payment behaviour.

**Architecture:** The payment method is a nullable column on `payment_attempts`, taken from the partner's own read-back. Amount choice, channel and device sit in a new `tip_measures` table beside the tip for 90 days, then only as daily totals. Shares reuse the existing event endpoint with the page's handle. One shared SQL fragment defines a staff page.

**Tech Stack:** TypeScript, zod contracts, NestJS API, BullMQ worker, Drizzle/Postgres 16, Next.js, node:test, Playwright.

**Spec:** the owner's request of 22 Dec 2026, copied in full:

> Add measurement only. No design, price or payment behaviour changes.
>
> 1. Save the payment method used, if the partner tells us.
> 2. Record whether the amount was preselected, tapped or typed.
> 3. Link each paid tip to its visit's channel and device, without identifying the supporter.
> 4. Record when a receiver shares their link or downloads their QR, per profile.
> 5. Leave staff pages out of every total by default.
>    Check this against our privacy page and tell me if its wording must change.
>    Show me the plan first, add tests, and don't deploy without my yes.

## Global Constraints

- Written against `origin/dev` `7fcde629b`. Work on `feat/measurement`; PRs go to `dev`. Never deploy without the owner's yes.
- A measurement never refuses, delays, reprices or fails a tip. Missing, unknown or malformed means "not recorded".
- None of the new fields enters the request fingerprint, the quote, the ledger or a partner call.
- Nothing links a tip to a visit: no flow id, IP address, user agent or referrer address is stored on or beside a tip.
- With Global Privacy Control, Do Not Track or the `analytics` switch off: no `tip_measures` row and no share event. The payment method is a payment record, so it is kept either way.
- Never shown to creators, businesses, the public API or exports.
- No new screen, layout or style. The only visible text changes are the privacy page and the two Ops lines in Task 6.
- Migration `0179_measurement`, additive only, journal `when` later than `1797800000000`. If another PR takes 0179 first, renumber and re-timestamp.
- Release order: PR 1 (server, Tasks 1-4) must be live before PR 2 (web, Tasks 5-6) is released. The tip request is a `.strict()` schema, so an older API refuses a tip that carries `measure`. For the same reason, roll back the web before the API.
- Every task: failing test first, then code, then commit. Commit trailer `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- A failed `tip_measures` insert: the tip is still created (Task 2).
- The same tip sent twice with one idempotency key but a different `measure`: same tip, first measure kept, no conflict (Task 2).
- A supporter types an amount, goes back and taps a preset, or types a value equal to a preset: the last action wins; the equal value counts as typed (Task 5).
- A receiver shares, then opens another person's page in the same tab: the two events cannot be joined (Task 5).
- A staff member renamed their page or has since left the team: still left out (Task 4).

---

### Task 1: Payment method on the attempt

**Files:**

- Modify: `packages/database/src/schema.ts` (`paymentAttempts`), `packages/database/drizzle/` (0179)
- Modify: `packages/payments/src/bachs/provider.ts` (direct branch of `verifyTransaction`)
- Modify: `packages/database/src/operations/provider-events.ts`, `reconcile.ts`, `expire.ts`; `apps/api/src/ops/actions.controller.ts` (two calls); `apps/api/src/webhooks/webhook.service.ts` where the event is built from a verified read
- Test: `packages/payments/test/bachs.test.mjs`, `bachs-collect.test.mjs`; `packages/database/test/integration/reconcile.test.mjs`, `expire.test.mjs`

**Interfaces:**

- Consumes: `paymentMethodOf(payment): 'NGN_CARD' | 'NGN_BANK_TRANSFER' | undefined` (exists)
- Produces: `PaymentEvent.method?: 'NGN_CARD' | 'NGN_BANK_TRANSFER'`; column `payment_attempts.method text NULL CHECK (method IN ('card','bank_transfer'))`

- [ ] **Step 1: Write failing tests**
  - Adapter: `direct payment read-back names its method`: a direct read-back with card details returns `method: 'NGN_CARD'`; one naming no method has no `method` key; every other returned field is unchanged.
  - Reconcile and expiry: `a booked tip keeps the method`: after success `method === 'bank_transfer'`; with no method, the outcome is `applied`, `method` is null, and the ledger postings are identical to the run with a method.
  - A failed payment stores no method; a duplicate event does not overwrite one.
- [ ] **Step 2: Run them.** `pnpm --filter @tipme/payments test` and `pnpm test:integration`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Add the column. Return `method` from the direct branch. Pass `answer.method` through every caller. In `recordProviderEvent`, write it in the same update that marks the attempt succeeded.
- [ ] **Step 4: Run the same commands.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(payments): keep the payment method the partner reports`

### Task 2: Amount choice, channel and device beside the tip

**Files:**

- Modify: `packages/contracts/src/checkout.ts`, `packages/contracts/src/analytics.ts`, `packages/database/src/schema.ts` (same 0179)
- Create: `packages/database/src/operations/tip-measures.ts`, `apps/api/src/analytics/visitor.ts`
- Modify: `packages/database/src/operations/intents.ts`, `page-erase.ts`; `apps/api/src/analytics/events.controller.ts`, `apps/api/src/checkout/checkout.controller.ts`, `checkout.service.ts`
- Test: `tests/integration/checkout-api.test.mjs`, `packages/database/test/integration/intents.test.mjs`, `page-erase.test.mjs`

**Interfaces:**

- Produces:
  - `AMOUNT_CHOICES = ['preselected', 'tapped', 'typed'] as const`, `type AmountChoice`
  - `tipIntentRequestSchema.measure?: { amountChoice?: AmountChoice; channel?: AnalyticsChannel }`, parsed leniently like `campaign`: each bad part is dropped, never refused
  - `tip_measures(tip_id uuid PK, amount_choice text NULL, channel text NULL, device text NOT NULL, created_at timestamptz NOT NULL)`, with CHECKs on the allowed values and an index on `created_at`; no foreign key to `tips` (adding one could deadlock with a tip being created while migrations run)
  - `recordTipMeasure(tx: Tx, input: { tipId: string; amountChoice?: AmountChoice; channel?: AnalyticsChannel; device: 'mobile' | 'desktop' }): Promise<void>`
  - `deviceOf(userAgent?: string): 'mobile' | 'desktop'` and `mayMeasure(headers: { gpc?: string; dnt?: string }): boolean` in `visitor.ts`, used by both controllers
  - `createIntent(request, idempotencyKey, ip?, visitor?: { device: 'mobile' | 'desktop' })`; `visitor` is absent when the headers say no

- [ ] **Step 1: Write failing tests**
  - `a tip keeps its choice, channel and device`: a phone user agent with `{ amountChoice: 'typed', channel: 'qr' }` stores `typed`, `qr`, `mobile`.
  - `privacy signals store nothing`: `sec-gpc: 1`, `dnt: 1` and the `analytics` switch off each give no row and the same 201 body shape.
  - `a bad measure never refuses a tip`: `measure: 'x'`, `{ amountChoice: 'other' }` and `{ channel: 5, extra: 1 }` all give 201.
  - `an older page still works`: no `measure` gives 201 and no row.
  - `a replay keeps the first measure`: same key, different `measure`, gives the same `tipId` and one unchanged row.
  - `a measure that cannot be saved leaves the tip`: with an insert forced to fail, the intent is still created.
  - `erasing a page removes its measures`.
- [ ] **Step 2: Run them.** `pnpm test:integration`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Write the row inside `createPaymentIntent`'s transaction under its own savepoint, swallowing only that failure. Do not write it on a replay. Hosted API checkouts and team tips send nothing and store nothing.
- [ ] **Step 4: Run `pnpm test:integration` and `pnpm api:openapi`, then `pnpm api:openapi --check`.** Expected: pass, no drift.
- [ ] **Step 5: Commit** `feat(analytics): keep amount choice, channel and device beside a tip`

### Task 3: Daily totals and the 90-day limit

**Files:**

- Modify: `packages/database/src/operations/analytics.ts` (`rollupAnalytics`, `purgeAnalytics`)
- Test: `tests/integration/analytics.test.mjs`

**Interfaces:**

- Consumes: `tip_measures` (Task 2)
- Produces: `analytics_daily` metrics `paid_tips_by_choice`, `paid_tips_by_channel`, `paid_tips_by_device`; the dimension is the value, or `unknown`

- [ ] **Step 1: Write failing tests**
  - `paid tips are totalled by choice, channel and device`: only `SUCCEEDED` tips, on the Lagos day of `completed_at`; tips with no row count as `unknown`, so each metric adds up to that day's paid tips; rehearsal pages are out; a rerun gives the same totals.
  - `measures go after 90 days`: a row dated before `before` is deleted, a newer one stays, and the tip and earlier daily totals are untouched.
- [ ] **Step 2: Run `pnpm test:integration`.** Expected: the new tests fail.
- [ ] **Step 3: Implement** inside the two existing functions; the worker job does not change.
- [ ] **Step 4: Run `pnpm test:integration`.** Expected: pass.
- [ ] **Step 5: Commit** `feat(analytics): daily totals of paid tips by choice, channel and device`

### Task 4: Staff pages out of totals

**Files:**

- Create: `packages/database/src/operations/staff-pages.ts`
- Modify: `packages/database/src/operations/ops-metrics.ts`, `analytics.ts`; `apps/api/src/ops/metrics.controller.ts`
- Test: `packages/database/test/integration/ops-metrics.test.mjs`, `tests/integration/analytics.test.mjs`

**Interfaces:**

- Produces:
  - `staffUserIds: SQL` (everyone ever in `staff`, revoked or not) and `staffHandles: SQL` (their `profiles.handle_lower` plus their `handle_aliases.handle_lower`)
  - `healthMetrics(db, { now, includeStaff?: boolean })`, `visibilityMetrics(db, { now, days?, includeStaff?: boolean })`; default false
  - `GET health` and `GET visibility` accept `?staff=include`; any other value means left out

| Leaves staff out                                                                                              | Keeps staff                                                        |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Ops Health: tips, amounts, fees, reward cost, declined rate, confirm time, sign-ups, pages, receivers, funnel | Stuck payments, open issues, payment reserve, switches             |
| Ops Visibility: visits, channels, top pages, sharing, celebration tips                                        | Ledger, reconciliation, payouts, refunds                           |
| `analytics_daily`, including Task 3's totals                                                                  | `campaign_visits`, `visitsToday` and every creator's own dashboard |

Daily totals written before this ships are left as they are; no screen reads them, and Ops works from the raw events, so its numbers are clean at once. Site speed carries no page name, so it cannot be split. Giving, Referrals and Developers screens show programme records and are unchanged.

- [ ] **Step 1: Write failing tests**
  - `staff pages are left out by default`: one staff and one ordinary page, each with a visit, a share and a paid tip; Health, Visibility and the daily totals show only the ordinary one.
  - The same for a revoked staff member, and for events under a staff page's old username.
  - `includeStaff` returns both.
  - `safety counts keep staff`: a stuck tip and an open issue on a staff page still count.
  - `a staff creator still sees their own campaign visits`.
  - Events with no handle, such as `landing_viewed`, still count.
- [ ] **Step 2: Run `pnpm test:integration`.** Expected: the new tests fail.
- [ ] **Step 3: Implement** with the shared fragments only; no second definition of staff.
- [ ] **Step 4: Run `pnpm test:integration` and `pnpm api:openapi --check`.** Expected: pass.
- [ ] **Step 5: Commit** `feat(ops): leave staff pages out of totals by default`

### Task 5: The web sends choice, channel and per-profile shares

**Files:**

- Modify: `apps/web/src/lib/analytics.ts`, `apps/web/src/components/appreciation-form.tsx`
- Modify, existing events: `app/dashboard/home-view.tsx`, `components/dashboard-poster/use-share-link.ts`, `components/dashboard-poster/lower/index.tsx`, `app/dashboard/qr/use-qr.ts`, `app/dashboard/campaigns/[id]/campaign-view.tsx`, `app/dashboard/qr/print/print-view.tsx`
- Modify, copy buttons that record nothing today: `poster-qr.tsx`, `components/dashboard-poster/campaigns/poster-campaigns.tsx`, `campaign-view.tsx`, `app/dashboard/welcome/use-welcome.ts`
- Test: `apps/web/test/analytics-client.test.mjs`, `tests/e2e/profile-page.spec.ts`

**Interfaces:**

- Consumes: `tipIntentRequestSchema.measure` (Task 2)
- Produces:
  - `visitChannel(handle: string): AnalyticsChannel | undefined`: the channel `profileViewed` worked out, held in memory; undefined for another handle or when `shouldTrack` is false
  - `trackOwnPage(name: 'recipient_shared_link' | 'qr_downloaded' | 'qr_printed', input: { handle: string; surface?: AnalyticsSurface }): void`: a new random flow id on every call

- [ ] **Step 1: Write failing tests**
  - `the channel survives removing ?src=qr`: after `profileViewed('ada')` on `?src=qr`, `visitChannel('ada') === 'qr'` and `visitChannel('bola') === undefined`.
  - `a share cannot be joined to a visit`: two `trackOwnPage` calls and one `track` call use three different flow ids; the share carries the handle.
  - `Do Not Track sends neither`.
  - End to end, on the intent request body: untouched gives `preselected`; tap gives `tapped`; type gives `typed`; type then tap gives `tapped`; typing a preset's value gives `typed`. The amount sent is the same as before this change.
- [ ] **Step 2: Run `pnpm --filter @tipme/web test`.** Expected: the new tests fail.
- [ ] **Step 3: Implement.** Hold the choice in a ref set beside each existing `choseAmount.current = true`. Leave `measure` out entirely when tracking is not allowed. Copy buttons record only after the copy succeeds. Share buttons keep today's trigger. Business and Giving codes send no handle.
- [ ] **Step 4: Run `pnpm --filter @tipme/web test`, `pnpm typecheck`, `pnpm lint`.** Expected: pass.
- [ ] **Step 5: Commit** `feat(web): record amount choice, visit channel and per-page sharing`

### Task 6: Privacy page, Ops wording and records

**Files:**

- Modify: `apps/web/src/app/legal/privacy/page.tsx`, `apps/web/src/app/ops/visibility/page.tsx`, `poster-visibility.tsx`
- Modify: ADR-0010, `docs/00-DECISIONS.md`, `docs/07-OBSERVABILITY-AND-SEO.md`, `docs/security/threat-model.md` (P5), `ACTIVE_TASK.md`, `HANDOFF.md`
- Test: the existing legal-page and Ops visibility tests

- [ ] **Step 1: Write a failing test** that the privacy page has the headings "When you tip" and "When you share your page".
- [ ] **Step 2: Replace the last `covers` line** with: `Visit counts: what is counted, what is never stored, and how Global Privacy Control or Do Not Track stops it`
- [ ] **Step 3: Add two sections**, with exactly this text:

> **When you tip**
>
> We keep whether a tip was paid by card or bank transfer, when our payment partner tells us. This is part of the payment record. We don’t receive your full card number.
>
> For 90 days we also keep three things beside the tip: whether the amount was already selected, tapped or typed; how you reached the page, such as a QR code or Instagram; and whether you used a phone or a computer. We use them to improve TipMe. The person you tip doesn’t see them. We don’t keep your IP address, browser details or a visit number with them. After 90 days only daily totals remain.
>
> If your browser sends Global Privacy Control or Do Not Track, we don’t keep these three things.
>
> **When you share your page**
>
> When you share or copy your link, or download or print your QR code, we record that it happened and for which page. We don’t record where you shared it or who you shared it with. These records are kept for 90 days, then only totals remain. Global Privacy Control or Do Not Track stops this too.
>
> This section and the one above are provisional until D-07 and a legal check.

- [ ] **Step 4: Check the card-number sentence** against the partner's read-back fields and the pay page before publishing; remove it if it cannot be shown to be true.
- [ ] **Step 5: Replace the Ops Visibility line** with: `No names, numbers or ids that link visits together. Staff pages are left out.`
- [ ] **Step 6: Run** `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm api:openapi --check`. Expected: all pass.
- [ ] **Step 7: Commit** `docs(privacy): say what is kept with a tip and when you share`

---

After both PRs: one fresh review of each, then stop. Merging to `dev` and any deployment wait for the owner's yes.
