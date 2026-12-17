# Public API step 4 (Reads) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Secret keys read their own account: `GET /v1/tips`, `GET /v1/tips/{id}` (`tips:read`; messages only with `tips.messages:read`), `GET /v1/balance` (`balance:read`), `GET /v1/payouts` (`payouts:read`) and `GET /v1/events`, `GET /v1/events/{id}` (`events:read`). Live keys read live data only; test keys read the test tables only. TipMe records the spec's events in `api_events` (live) and `dev_test_events` (test) at the points where today's code makes the money state final, so step 5 can deliver them. Everything stays behind `developer_api` / `developer_test_mode`, off by default.

**Architecture:** Contracts gain the read shapes (`publicApiTipSchema`, `publicApiBalanceSchema`, `publicApiPayoutSchema`, `publicApiEventSchema`, a list query and the event types). The database gains `api_tip_ids` and `api_payout_ids` (public `tip_…` / `po_…` ids for any tip or payout, made when first needed), widens `api_events` (nullable `checkout_id`, new `tip_id` and `payout_id`, more types) and `dev_test_events` (`checkout.paid`), in migration `0166_developer_reads`. `operations/api-events.ts` records live events inside the caller's transaction, in a savepoint that can never fail the money work; `operations/api-reads.ts` reads live tips, balance, payouts and events; `operations/developer-test.ts` gains the test reads. The public app gets `TipsController`, `BalanceController`, `PayoutsController`, `EventsController`; the sweep deletes live events older than 30 days.

**Tech Stack:** NestJS 12, Drizzle/Postgres, zod 4, node:test.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("First public routes", "Conventions", "Keys" (scopes), "Test and live isolation", "Limits by plan", "Webhooks" (event names), "Build order" 4). Steps 1–3: `docs/superpowers/plans/2026-12-16-public-api-step1-foundations.md`, `…-step2-test-mode.md`, `2026-12-17-public-api-step3-live-checkouts.md`.

## Global Constraints

- No real payments; never call the payment partner. Never name it in code, copy or docs added here: "payment partner".
- Money logic is not changed. Event recording is one added call after the state change, in the same transaction, inside a savepoint whose failure is swallowed: an event can never stop a payment, payout or reversal from being booked.
- Events only once money is final: `tip.paid` where a tip moves to SUCCEEDED (only ever from the partner's verified event), `tip.refunded` / `tip.reversed` where a refund or chargeback reversal is posted to the ledger, `payout.paid` where a payout moves to PAID on the partner's verified event, `payout.failed` where a payout's failure is final and its money released.
- Live keys never read test tables; test keys never read live ones (static and integration tests both ways).
- Ids `tip_`, `po_`, `evt_`, `chk_`, `key_` + 24 base62; no UUID in any public body or cursor. Money in minor units as strings, `NGN`.
- Never expose supporter emails or phones, internal ids, ledger lines or operation keys, bank account numbers or names, or another account's data.
- Pagination: `?limit=` (1–100, default 20), `?cursor=` (the last item's id); `{ "data": [...], "next_cursor": … | null }`.
- Migration `0166_developer_reads`, journal `when` > 1797483049447. Never edit 0162–0165. Step 5 takes 0167.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`, `docs/design/redesign/README.md`.

## Decisions this plan makes (spec left open)

1. **Whose data:** the key owner's own creator page only (one page per account). Business and organisation balances, payouts and team tips are not in v1 reads (spec non-goals: business management; Giving).
2. **Which tips:** paid tips only (SUCCEEDED), newest first by when they were made. A paid tip later refunded or charged back stays listed with `status` `refunded` or `reversed` (a chargeback wins over a refund). Unpaid, failed and still-confirming tips are not listed.
3. **Tip amounts:** `amount` (the tip), `fee` (TipMe's fee, processing included: tip − quoted net), `business_share` (a business's share, "0" when none) and `net` (what the recipient receives), so `amount = fee + business_share + net`. A fee waiver shows as its lower fee. Test tips: the test tip's own fee and net, share "0".
4. **Supporter and message:** `supporter_name` is the name the supporter chose to show (null when anonymous). `message` is present only for keys with `tips.messages:read`, and null when there is none or it is hidden or reported (as the dashboard).
5. **Source:** `source` is `api_key` with `key` and `checkout` ids for a tip paid through a hosted checkout, else `tipme` (tip page, link, QR, button). `app` arrives with OAuth (step 8).
6. **Public tip and payout ids:** a mapping table each (`api_tip_ids`, `api_payout_ids`), filled when an event is recorded or a list is read. A tip paid through a checkout keeps the `tip_…` its checkout already shows. The tables never touch `tips` or `payouts`.
7. **Balance:** `available` (may be negative after a reversal: `-?digits`), `waiting` (being confirmed by the payment partner, plus You collect money on its way to the account), `held` (You collect money kept until bank details are added, plus money held while a refund settles). From today's `balanceOf`, unchanged. Test balance: the sum of the account's test tips' net as `available`, 0 waiting and held.
8. **Payouts:** one per payout row (a request split across providers is its parts), with `status` `requested | processing | paid | failed | reversed`, `amount` (sent), `fee` (the withdrawal fee the account paid), times. No bank details. No `GET /v1/payouts/{id}` (not in the spec). Test mode has no payouts: an empty list.
9. **Event catalogue (v1, recorded now):** `checkout.expired`, `checkout.paid` (a hosted checkout's tip was paid; the caller asked for it, and v1 allows new events), `tip.paid`, `tip.refunded`, `tip.reversed`, `payout.paid`, `payout.failed`. Test mode records `checkout.expired`, `checkout.paid`, `tip.paid`. `ping` and `app.authorization.revoked` are steps 5 and 8. One of each type per object (unique type + object id): a second partial refund records no second `tip.refunded`; each event's body is the object's current state.
10. **Who gets live events:** an account with an unrevoked live key, plus any tip paid through a hosted checkout. Other accounts' tips and payouts record nothing (no growth of `api_events` for people who don't use the API).
11. **Event body:** `{ object:'event', id, mode, type, created_at, data: { object } }`, the object drawn at read time (spec "each event carries the object's current status").
12. **Events and scopes:** `events:read` lists only events whose object the key may read: `tip.*` needs `tips:read`, `payout.*` `payouts:read`, `checkout.*` `checkouts:write`. Messages inside event objects follow decision 4; a checkout's message too.
13. **Retention:** live events older than 30 days are deleted by the public sweep (every 10 minutes, batches), and `GET /v1/events` never shows older ones. Test events go with their test checkouts (30 days, step 2).
14. **Failed payouts:** `payout.failed` covers the partner's failure and a staff failure (both release the money back to the balance; final either way).
15. **Recording failures:** rolled back to a savepoint so the money work always commits, and logged with `console.warn('[api-events] not recorded', { type, objectId, code })` (the database package already logs with console.warn, as in referral-notices.ts and page-images.ts); no error message, so no personal data. Integration tests cover every hook and the logged failure.
16. **Public id mapping tables have no foreign keys:** a first read inserting into `api_tip_ids` / `api_payout_ids` would need KEY SHARE on a tip or payout row that a money transaction may hold FOR UPDATE while inserting the same id for its event, a deadlock that loses the event. Tips and payouts are never deleted, so no orphans arise. Their unique constraints stay.
17. **Migration 0166 lock timeout:** it starts with `SET LOCAL lock_timeout = '10s'` and sets it back to default at its end, so adding the api_events foreign keys can't queue tip and payout writes behind a long transaction; a timeout fails the deploy cleanly for a retry.
18. **Live secret key cap (owner, 17 Dec):** Free 2, Pro 10, Business Pro 20, admin-settable as `live_secret_keys`; `createApiKey` refuses with `KEY_LIMIT_REACHED`. Its HTTP mapping comes with step 6 (dashboard key creation).

## Review Focus

- A test key never reads live tips, payouts, balance or events; a live key never reads test ones (integration both ways, static test on files).
- An event is recorded in the same transaction as the money change, and a failure to record it never fails that change (database test forcing a failure).
- No public body or cursor holds a UUID, `email`, `phone`, an operation key or bank details.
- Another account's tip, event or cursor answers 404 / 400, never its data.

---

### Task 1: Contracts — read shapes, list query, event types

**Files:** `packages/contracts/src/public-api/reads.ts` (new), `public-api/index.ts`; test `packages/contracts/test/public-api.test.mjs`.

**Interfaces:** `PUBLIC_API_EVENT_TYPES`, `PUBLIC_TIP_STATUSES`, `PUBLIC_PAYOUT_STATUSES`, `publicApiListQuerySchema` (`limit` `^\d{1,3}$` 1–100, `cursor` ≤ 40), `publicApiTipSchema`, `publicApiBalanceSchema`, `publicApiPayoutSchema`, `publicApiEventSchema`, `PublicApiList<T>`, `listLimitOf(query)`.

- [ ] Failing tests: event types are the seven; a tip parses with and without `message`; `available` may be negative, `waiting` may not; list query refuses `limit=0`, `101`, unknown fields.
- [ ] Build contracts, run → FAIL; implement; → PASS. Commit.

### Task 2: Migration and operations

**Files:** `packages/database/src/schema.ts`, `drizzle/0166_developer_reads.sql` + journal + snapshot, `operations/api-events.ts`, `operations/api-reads.ts`, `operations/developer-test.ts` (test reads; `checkout.paid`), hooks in `operations/provider-events.ts`, `payouts.ts`, `reversals.ts`, `tip-refunds.ts`, `disputes.ts`; `operations/api-checkouts.ts` (checkouts by id for event bodies; `purgeApiEvents`). Tests: `packages/database/test/integration/api-reads.test.mjs`.

- [ ] Failing tests: a verified payment on a developer's page records one `tip.paid` (and `checkout.paid` through a hosted checkout, with the checkout's `tip_…`); none for an account without a live key; a repeat event records nothing new; payout paid / failed record theirs; a refund reversal records `tip.refunded`, a chargeback `tip.reversed`; a forced recording failure still books the payment; tips list newest first with cursor, never another account's; status follows reversals; balance matches `balanceOf`; payouts list; events list honours types, 30 days and cursor; purge deletes only old events; test reads see only test rows.
- [ ] Build, run → FAIL; implement; → PASS. Commit.

### Task 3: Public routes

**Files:** `apps/api/src/public/reads.ts` (public objects), `tips.controller.ts`, `balance.controller.ts`, `payouts.controller.ts`, `events.controller.ts`, `access.ts` (list responses), `openapi.ts`, `public-api.module.ts`, `test-mode-sweep.service.ts` (event retention). Tests: `tests/integration/public-api-reads.test.mjs`, `apps/api/test/public-test-isolation.test.mjs`, `tests/integration/public-openapi.test.mjs` if it pins routes.

- [ ] Failing tests: scopes (403 `INSUFFICIENT_SCOPE`), publishable key 403, live/test isolation both ways, messages only with the scope, pagination and bad cursor 400, another account's ids 404, no UUID/email/phone in bodies, `developer_api` off → 503.
- [ ] Build, run → FAIL; implement; regenerate `pnpm api:public-openapi`; words in `apps/docs/lib/public-document.mjs`; webhooks guide mentions polling `GET /v1/events` and `checkout.paid`. → PASS. Commit.

### Task 4: Checks and PR

- [ ] Typecheck and lint touched packages, unit tests, the new and touched integration files once (lane 7), `pnpm api:openapi --check`, `pnpm api:public-openapi --check`, `pnpm format:check`. Push, draft PR to `dev`.
