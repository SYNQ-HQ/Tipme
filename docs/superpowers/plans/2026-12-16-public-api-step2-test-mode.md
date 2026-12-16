# Public API step 2 (Test mode) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Test keys get a simulator of their own: `POST /v1/checkouts` and `GET /v1/checkouts/{id}` make and read test checkouts in test-only tables, a pretend pay page on usetipme.xyz decides them ("Pay (test)" / "Fail (test)"), unpaid ones expire with a `checkout.expired` event, and nothing a test key does reads or writes live money, the ledger, the payment partner or the mock provider. Test mode has its own switch, `developer_test_mode`, off everywhere: staff turn it on in staging; production waits for the owner.

**Architecture:** Test tables (`dev_test_checkouts`, `dev_test_tips`, `dev_test_events`) and a shared idempotency table (`api_idempotency_keys`, keyed by the API key) in `packages/database`, with their operations in `operations/developer-test.ts` and `operations/api-idempotency.ts`. The public app gets a checkouts controller and a sweep service (expiry and retention). The app API gets two small routes for the pay page (`/v1/test-checkouts/:id`), as the pretend provider's page has today, but reading only the test tables. The web app gets `/test-checkout/[id]`, styled like `/mock-checkout`.

**Tech Stack:** NestJS 12, Drizzle/Postgres, ioredis, zod 4, Next.js App Router, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Test and live isolation", "Checkouts: hosted pending checkout", "Conventions", "Webhooks", "Build order" 2–3, "Left to the builder"). Step 1: `docs/superpowers/plans/2026-12-16-public-api-step1-foundations.md` (decisions 2 and 11 are settled here).

## Global Constraints

- Never name the payment partner in code, errors, docs or copy added here. Never call it. No real payments.
- A test key never reads or writes: tips, intents, quotes, attempts, ledger postings, balances, payouts, the outbox, the mock provider, live checkouts. Test tables hold no ledger link.
- Live keys never read test tables (`GET /v1/checkouts/{id}` with a live key never queries them).
- Money: integer minor units as strings plus `"NGN"`. Ids opaque: `chk_`, `tip_`, `evt_` + 24 base62. No UUID in any public body.
- Pending checkout expiry: 60 minutes. Return URL: must exactly match one registered on the key; `https` only, `http://localhost` / `http://127.0.0.1` only on test keys.
- `Idempotency-Key` required on every POST, printable, up to 255 characters; stored 24 h per API key (the key's id) with a body hash; same key and body → first answer again; different body → `409 IDEMPOTENCY_CONFLICT`.
- Test mode: 60 requests per minute (step 1, unchanged). Test webhooks are step 5.
- `developer_test_mode`: non-money switch, default off, no environment variable.
- New migration `0163_developer_test_mode`, journal `when` > 1797414049635.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`, `docs/design/redesign/README.md`.

## Decisions this plan makes (spec left open, or step 1 left to step 2)

1. **Two switches, one per mode.** `developer_api` now opens the live side only; the new `developer_test_mode` opens test keys. The mode is read from the key's prefix before any database read: a test key needs `developer_test_mode`, a live key `developer_api`; a request with no usable key passes the switch guard when either is on (then 401) and answers `API_CLOSED` when both are off. So test mode can open in production while the live side stays closed (spec "Must be confirmed before launch"). The switch has no environment variable: staff turn it on in staging at /ops/switches; in production only when the owner says so. (Settles step 1's decision 2.)
2. **What a test key may read (settles step 1's decision 11).** Test keys read only test tables for every money object. Two reads are the account itself, not live data, and stay as they are in test mode:
   - `GET /v1/me`: the key, the account's handle and plan, and test limits. That is who the key belongs to (the same in both modes); it holds no money.
   - `GET /v1/pages/{handle}`: the page's public details (name, photo, address, preset amounts, minimum), which anyone sees on usetipme.xyz without a key. Only `tipping_open` differs: in test mode it is `true` for the key's own page and is never computed from live state (payout account readiness, the live checkout list, the live payments hold), because a test checkout depends on none of them. The readiness reads (`tipReadiness`) are not made with a test key.
3. **Test tables, not a mode column.** Each test object lives in a `dev_test_*` table that only test keys reach, so "the mode is part of every query" holds by construction: test routes call only `developer-test.ts` operations; no live operation names those tables. Static tests (`apps/api/test/public-test-isolation.test.mjs`), each shown to fail on a deliberately bad fixture: only the schema and `developer-test.ts` name the test tables; the checkouts controller, the pay page's controller and the sweep import from `@tipme/database` only an allowed list of test mode operations, import no checkout, ledger, payments, webhooks, outbox or payout module, and name none of the live write operations (`createQuote`, `createPaymentIntent`, `claimAttemptStart`, `markAttemptInitiated`, `postLedgerTransaction`, `enqueueOutbox`, `createPayout`, `requestWithdrawal`, `startPayout`, `recordPayoutOutcome`, `askTipRefund`; a test checks each is a real export, so the list can't rot); `developer-test.ts` imports from the schema only the test tables and `profiles`, from other operations only ids, plan fee rates and `tipAmountsOf`, and its raw SQL names no live table; the pages route's test branch skips `tipReadiness` and answers open.
4. **Live keys on checkout routes in step 2.** Live checkouts are step 3: `POST /v1/checkouts` with a live key answers `503 API_CLOSED`; `GET /v1/checkouts/{id}` answers `404 NOT_FOUND`, without reading the test tables.
5. **Who may call the checkout routes.** `POST /v1/checkouts`: `checkouts:write`, secret or publishable (publishable only from its listed origins, step 1's guard). `GET /v1/checkouts/{id}`: secret keys with `checkouts:write`, any key of the same account and mode as the creator; another account's checkout is `404`, never `403`, so ids can't be probed.
6. **Return URLs live on the key** (`api_keys.return_urls`, up to 10, each up to 2,048 characters, no fragment, no user info). `return_url` is optional on a checkout; when given it must equal one of the key's exactly (`RETURN_URL_NOT_ALLOWED`). The pay page's "Back to <host>" link adds `checkout_id=chk_…` to it, so one registered URL serves every checkout.
7. **Test checkout statuses:** `pending` → `paid` | `failed` | `expired`. `paying` is in the public enum for step 3 but never set in test (the pretend page decides at once). `failed` is final in test. Deciding is first-wins (`UPDATE … WHERE status = 'pending' AND expires_at > now`): a second press, a double tap or a race returns the decided state.
8. **Events are recorded, not yet delivered.** `dev_test_events` gets `tip.paid` (on Pay) and `checkout.expired` (on expiry), unique per (type, object), holding the type and object id only; the body is drawn from the object when delivered (spec: "each event carries the object's current status"). Delivery and signing are step 5; `GET /v1/events` is step 4.
9. **Expiry** runs in two places: lazily on every read or decision of one checkout (so a reader never sees a stale `pending`), and in a sweep in each public process every 60 s (`unref`), 500 rows a batch, so `checkout.expired` is recorded even when nobody reads. The unique event key makes concurrent sweeps (two production colours) safe.
10. **Retention:** test checkouts, tips and events older than 30 days, and idempotency rows older than 24 hours, are deleted by the same sweep, in batches.
11. **Test tip amounts:** a test tip records the tip, TipMe's fee at the page's plan rate in force (`planFeeRatesInForce`, read-only settings) and the net, via `priceTip`. Fee waivers and staff deals are not simulated in test (documented for step 4's reads).
12. **Idempotency is built here, for all POSTs.** `withIdempotency` stores the first answer in the same transaction as the work, so a refusal (validation, return URL, page, minimum) stores nothing and a retry runs again. Concurrent requests with the same key wait on the row lock and replay the winner. Stored per API key (its id; review of #522): a publishable key is public, so its holder must not be able to send a key first and claim the answer the owner's server would get for the same key. Different keys of one account, and test and live, never share an entry; a deleted key's entries go with it (cascade). Step 3 reuses it.
13. **Amount rules in test:** at least the page's own minimum (`tipAmountsOf(...).minMinor`, the same floor the tip page uses) → else `400 AMOUNT_BELOW_MINIMUM`; at most 12 digits (today's input bound). `supporter_name` ≤ 60, `message` ≤ 280 (the tip page's), `metadata` ≤ 20 keys, key `^[A-Za-z0-9_.-]{1,40}$`, value ≤ 500 characters, and at most 4,096 characters as JSON in all (`METADATA_MAX_CHARACTERS`).
14. **New public error codes:** `IDEMPOTENCY_KEY_REQUIRED` 400, `RETURN_URL_NOT_ALLOWED` 400, `AMOUNT_BELOW_MINIMUM` 400, `IDEMPOTENCY_CONFLICT` 409, `TOO_MANY_OPEN_CHECKOUTS` 429.
15. **The pay page's routes are on the app API** (`GET`/`POST /v1/test-checkouts/:id`, cross-origin from the web origin, no credentials), as step 3's hosted page will be, and as the pretend provider's page is today. They read and decide only test checkouts and answer `404` while `developer_test_mode` is off. The 24-character id is the capability, as a hosted checkout link is.
16. **The pretend page** is `/test-checkout/[id]` on the web app, not indexed (`PRIVATE_PATHS`), not counted in web vitals, styled with the existing `mock-provider` classes, labelled "Test payment page · no real money", with "Pay (test)" and "Fail (test)". It shows the page name, the amount and the supporter name only; never the message. On staging it is behind the preview password like every page.
17. **Open checkouts cap, built now for test mode too (review of #522).** A key may hold at most its plan's pending, unexpired checkouts: Free 100, Pro 1,000, Business Pro 2,000 (spec), admin-settable as `open_checkouts` in `developer_limits`. Counted per key under a transaction advisory lock on the key (`openTestCheckoutsOf`), with the limit read in the same transaction (not the 60 s limits cache), so two racing POSTs can't both take the last slot and a lowered limit applies at once. Over it → `429 TOO_MANY_OPEN_CHECKOUTS`. An expired checkout frees its slot even before the sweep marks it.
18. **Foreign keys (review of #522).** Every test table's links to `users`, `api_keys` and `profiles` are `ON DELETE CASCADE`, so deleting an account, a key or a page takes its test data with it. `dev_test_events` gains `user_id` → users and `checkout_id` → `dev_test_checkouts` (both cascade): every event today is about a checkout (`checkout.expired`, or `tip.paid` for its tip), so an event never outlives its checkout and the purge deletes checkouts only. `object_id` stays the public id the event names. `api_idempotency_keys.key_id` → `api_keys` cascade. These changes ship as migration `0164_developer_test_review`, since 0163 was already merged (and may be applied): it recreates the idempotency table empty (entries only replay for 24 hours), backfills `dev_test_events.checkout_id` and `user_id` from the checkout (`checkout.expired` by the checkout's public id, `tip.paid` through the tip's), deletes events whose checkout or tip can't be found, then sets the column NOT NULL, re-adds the links with cascade and widens the `developer_limits` name check. `packages/database/test/integration/developer-test-upgrade.test.mjs` applies 0163, writes rows in its shape (orphans included) and upgrades.
19. **The sweep runs once at a time (review of #522).** A run is skipped while this process's previous run is still going, and while another copy holds the Redis lock `<QUEUE_PREFIX>:public:test-mode-sweep` (`SET NX PX`, 5 minutes, released only while still this run's token), so two copies never run the batched expiry and deletes at once. `run(now)` answers false when skipped.

## Known follow-ups (not built here)

- **Step 7 (button and links):** the per-address limit (1,200 calls a minute across all accounts, before any key lookup) could answer 429 to many supporters behind one mobile carrier address once publishable keys are used from browsers. Step 7 should key browser (publishable) traffic per address and key, or exempt it.
- **Step 3:** live pending checkouts reuse `withIdempotency` (per API key), the request schema, the return URL rule, the statuses and the open-checkouts limit (count live pending checkouts per key the same way).
- **Step 4/5:** `GET /v1/events` and webhook delivery read `dev_test_events` for test keys; "Send a test event" is step 6.

## Review Focus

- A test key must never reach a live table: a static test lists the files allowed to name `dev_test_*` and asserts the checkouts controller imports no live checkout, ledger, quote or payment code (Task 3).
- A live key's `GET /v1/checkouts/{test id}` → 404, and a test key's `GET` of another account's test checkout → 404 (Task 3).
- Two concurrent POSTs with the same `Idempotency-Key` make one checkout and both answer it (Task 2 and Task 3).
- Pressing Pay after expiry (`expires_at` past, sweep not yet run) → expired, no tip, one `checkout.expired` event; Pay twice → one tip, one `tip.paid` (Task 2).
- A `return_url` that differs only by a trailing slash or case from the registered one is refused (Task 3).

---

### Task 1: Contracts — switch, errors, checkout shapes, return URL rule

**Files:**

- Create: `packages/contracts/src/public-api/checkouts.ts`; export from `public-api/index.ts`
- Modify: `packages/contracts/src/public-api/errors.ts` (four codes), `packages/contracts/src/switches.ts` (`developer_test_mode`; `developer_api`'s description says live side), `packages/contracts/src/checkout.ts` or a new `test-checkout.ts` (the pay page's `TestCheckoutView`)
- Test: `packages/contracts/test/public-api.test.mjs`, `packages/contracts/test/switches.test.mjs`, `packages/database/test/integration/feature-switches.test.mjs` (26 → 27)

**Interfaces (produces):**

- `PUBLIC_CHECKOUT_STATUSES = ['pending','paying','paid','failed','expired']`, `CHECKOUT_TTL_MS = 3_600_000`.
- `publicApiCreateCheckoutSchema` (strict): `{ page: handle string 1..60, amount: /^\d{1,12}$/, currency: 'NGN', supporter_name?: ≤60, message?: ≤280, return_url?: string ≤2048, metadata?: record ≤20 keys }`.
- `publicApiCheckoutSchema`: `{ object:'checkout', id: /^chk_[0-9A-Za-z]{24}$/, mode, status, page, amount, currency:'NGN', supporter_name|null, message|null, return_url|null, metadata, url, expires_at, created_at, tip: /^tip_…$/|null }`.
- `returnUrlProblem(url: string, mode: ApiKeyMode): string | null` — null when allowed on a key of that mode.
- `TestCheckoutView = { status: 'pending'|'paid'|'failed'|'expired'; amountMinor; currency; recipientDisplayName; supporterName: string|null; returnUrl: string|null; expiresAt }`.

- [ ] **Step 1:** Failing tests: `developer_test_mode` is off, not money, `env: null`; the four codes have statuses 400/400/400/409 and messages naming no partner; `returnUrlProblem('https://shop.example.com/done','live')` null, `http://localhost:3000/x` null in test and refused in live, `http://shop.example.com` refused, `https://u:p@x.com` refused, `https://x.com/#a` refused; the create schema refuses an unknown field and a 13-digit amount.
- [ ] **Step 2:** `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test` → FAIL; implement; → PASS.
- [ ] **Step 3:** Commit `feat(contracts): test mode switch, checkout shapes and return URL rule`.

### Task 2: Tables and operations

**Files:**

- Modify: `packages/database/src/schema.ts` (`apiKeys.returnUrls`; tables `devTestCheckouts`, `devTestTips`, `devTestEvents`, `apiIdempotencyKeys`)
- Create: `packages/database/drizzle/0163_developer_test_mode.sql`, journal entry (`when` > 1797414049635), snapshot
- Create: `packages/database/src/operations/developer-test.ts`, `packages/database/src/operations/api-idempotency.ts`; export both
- Modify: `packages/database/src/operations/api-keys.ts` (`returnUrls` in `createApiKey` and `ApiKeyRecord`)
- Test: `packages/database/test/integration/developer-test.test.mjs`

**Schema:** `dev_test_checkouts` (id uuid pk, public_id unique, user_id → users, key_id → api_keys, profile_id → profiles, amount_minor bigint > 0, currency = 'NGN', supporter_name, message, return_url, metadata jsonb, status check, expires_at, decided_at, created_at; index (user_id, created_at desc), partial index expires_at where pending, index created_at). `dev_test_tips` (id, public_id unique, checkout_id unique → dev_test_checkouts on delete cascade, user_id, profile_id, amount/fee/net minor, currency, created_at). `dev_test_events` (id, public_id unique, user_id → users cascade, checkout_id → dev_test_checkouts cascade, type check in ('checkout.expired','tip.paid'), object_id, created_at; unique (type, object_id); index (user_id, created_at desc), index created_at). `api_idempotency_keys` (pk (key_id → api_keys cascade, key), request_hash bytea 32, response_status int, response_body jsonb, created_at; index created_at).

**Interfaces (produces):**

- `testCheckoutPage(db, userId, handleLower): Promise<{ profileId; handle; displayName; minMinor: bigint; plan: 'free'|'pro' } | null>` — the account's own live, active page only.
- `createTestCheckout(db, input: { userId; keyUuid; profileId; amountMinor: bigint; supporterName: string|null; message: string|null; returnUrl: string|null; metadata: Record<string,string>; now: Date }): Promise<TestCheckoutRecord>`.
- `findTestCheckout(db, publicId, { userId?: string; now?: Date }): Promise<TestCheckoutRecord | null>` (expires it first if due).
- `decideTestCheckout(db, publicId, outcome: 'pay'|'fail', now): Promise<TestCheckoutRecord | null>` — pay: tip + `tip.paid` event in one transaction.
- `expireTestCheckouts(db, now, { publicId?: string; limit?: number }): Promise<number>`; `purgeDeveloperTestData(db, before): Promise<number>`.
- `TestCheckoutRecord = { uuid; publicId; userId; handle; displayName; amountMinor: bigint; currency; supporterName; message; returnUrl; metadata; status; expiresAt; decidedAt; createdAt; tipPublicId: string|null }`.
- `withIdempotency<T>(db, { keyId; key; requestHash: Buffer; now }, run: (tx) => Promise<{ status: number; body: T }>): Promise<{ status; body: T; replayed: boolean }>` — throws `OperationError('IDEMPOTENCY_CONFLICT')`; `purgeIdempotencyKeys(db, before)`.

- [ ] **Step 1:** Failing tests: pay → one tip with fee at the Free rate and net = amount − fee, one `tip.paid`; pay twice → still one; fail then pay → `failed`, no tip; pay after `expires_at` → `expired`, no tip, one `checkout.expired`; `expireTestCheckouts` twice → one event; `findTestCheckout` with another user → null; `testCheckoutPage` refuses someone else's page; `withIdempotency` replays with `replayed: true`, conflicts on a different hash, stores nothing when `run` throws, two concurrent calls run `run` once; an idempotency row older than 24 h is ignored; purge removes only old rows; `createApiKey` refuses an `http://` return URL on a live key and stores allowed ones.
- [ ] **Step 2:** build database, `TIPME_TEST_DATABASE=tipme_step2 node --test packages/database/test/integration/developer-test.test.mjs` → FAIL; implement; → PASS.
- [ ] **Step 3:** Commit `feat(database): developer test mode tables, operations and idempotency`.

### Task 3: Public app — switch per mode, checkouts, pages in test mode, sweep

**Files:**

- Modify: `apps/api/src/public/guards.ts` (`DeveloperApiOpenGuard` per mode), `pages.controller.ts` (test mode), `public-api.module.ts`
- Create: `apps/api/src/public/checkouts.controller.ts`, `apps/api/src/public/idempotency.ts`, `apps/api/src/public/test-mode-sweep.service.ts`
- Test: `tests/integration/public-api-test-mode.test.mjs`; `tests/integration/public-api.test.mjs` (step 1's switch test now says live side); a static isolation test in `apps/api/test/public-test-isolation.test.mjs`

**Interfaces:** `idempotencyKeyOf(request): string` (throws `IDEMPOTENCY_KEY_REQUIRED`), `requestHash(method, route, body): Buffer` (SHA-256 of method, route and the body with keys sorted). `TestModeSweepService.run(now)`.

- [ ] **Step 1:** Failing tests: test key with `developer_test_mode` off → 503 `API_CLOSED`, on with `developer_api` off → works; live key with only test mode on → `API_CLOSED`; POST creates a `chk_` checkout (`mode:'test'`, `status:'pending'`, `url` = `${WEB}/test-checkout/<id>`, `expires_at` 60 min on) and writes nothing to `tips`, `tip_intents`, `tip_quotes`, `ledger_*`, `outbox` (row counts unchanged); missing `Idempotency-Key` → 400 `IDEMPOTENCY_KEY_REQUIRED`; same key and body → same id, different body → 409; another page → 403 `PAGE_NOT_YOURS`; below minimum → 400 `AMOUNT_BELOW_MINIMUM`; unregistered or trailing-slash return URL → 400 `RETURN_URL_NOT_ALLOWED`; unknown field → 400 `VALIDATION_FAILED`; publishable key from its origin → 201; GET by a secret key of the same account → the checkout; GET from another account, or with a live key → 404; publishable key GET → 403 `KEY_KIND_NOT_ALLOWED`; live key POST → 503 `API_CLOSED`; a checkout past `expires_at` reads `expired`; `GET /v1/pages/<own>` with a test key → `tipping_open: true` with `live_payments` off; no body contains a UUID, `email` or `phone`. Static test: only the allowed files name `dev_test_`; `checkouts.controller.ts` imports nothing from `checkout/`, `ledger`, `@tipme/payments`.
- [ ] **Step 2:** build, run both files → FAIL; implement; → PASS.
- [ ] **Step 3:** Commit `feat(api): test checkouts on the public API, test mode switch and sweep`.

### Task 4: Pay page routes (app API) and the web page

**Files:**

- Create: `apps/api/src/developer-test/test-checkout.controller.ts` + module, imported by `AppModule`; `apps/api/src/app.factory.ts` (`/v1/test-checkouts/` in `CROSS_ORIGIN_PATHS`)
- Create: `apps/web/src/app/test-checkout/[id]/page.tsx`, `test-checkout-view.tsx`; modify `apps/web/src/lib/api-client.ts`, `apps/web/src/lib/seo.ts` (`/test-checkout`)
- Test: `tests/integration/test-checkout-page.test.mjs` (app stack), `tests/e2e/developer-test-checkout.spec.ts`

**Interfaces:** `GET /v1/test-checkouts/:id` → `{ data: TestCheckoutView }`; `POST /v1/test-checkouts/:id` body `{ outcome: 'pay'|'fail' }` → `{ data: TestCheckoutView }`. `returnUrl` in the view carries `checkout_id`, and only after a decision or expiry.

- [ ] **Step 1:** Failing tests (integration): switch off → 404; unknown or malformed id → 404; view hides the message; pay → `paid`, `returnUrl` has `checkout_id`; second pay → same; fail → `failed`; expired → `expired`, POST refused 409 `TIP_NOT_PAYABLE`. (e2e, lane 2): Pay (test) shows "Test payment made" and a "Back to shop.example.com" link with `checkout_id`; Fail (test) shows "Test payment failed"; an expired one shows the expired message; page passes `expectAccessible`.
- [ ] **Step 2:** build, run → FAIL; implement; → PASS. Regenerate `pnpm api:openapi` and `pnpm api:public-openapi`.
- [ ] **Step 3:** Commit `feat: pretend pay page for test checkouts`.

### Task 5: Checks and PR

- [ ] Types, lint, unit tests of touched packages, the new and changed integration files once, the new e2e spec once (lane 2), `pnpm api:openapi --check`, `pnpm api:public-openapi --check`, format check. Push, draft PR to `dev` ("Merge after #519"), ready at the end, watch CI.
