# Public API step 3 (Live checkouts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Live keys (`tm_live_*`) get `POST /v1/checkouts` and `GET /v1/checkouts/{id}`. A live checkout is a TipMe-hosted pending checkout: it records the page, amount, optional supporter name and message, return URL and metadata, expires after 60 minutes and holds no quote, intent or money. The supporter opens its TipMe page (`/checkout/<id>` on usetipme.xyz); only when they press **Pay** does TipMe make the quote and the intent, through today's checkout service, unchanged, from the supporter's own browser and address. After payment the supporter sees TipMe's receipt with a "Back to <site>" link. Everything stays behind `developer_api`, off by default.

**Architecture:** A new table `api_checkouts` (live pending checkouts) and `api_events` (live events; `checkout.expired` only in this step) in `packages/database`, with their operations in `operations/api-checkouts.ts`. The public app's checkouts controller sends live keys to a new `LiveCheckoutsService` (same shapes, same `withIdempotency`, same request schema, return URL rule and open-checkouts cap as test mode); the sweep expires live checkouts too. The app API gets `GET /v1/hosted-checkouts/:id` and `POST /v1/hosted-checkouts/:id/pay` (cross-origin from the web origin, never credentialed), which call `CheckoutService.quote` and `CheckoutService.createIntent` exactly as `/v1/tip-quotes` and `/v1/tip-intents` do. The web app gets `/checkout/[id]`.

**Tech Stack:** NestJS 12, Drizzle/Postgres, ioredis, zod 4, Next.js App Router, node:test.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Checkouts: hosted pending checkout", "Checkout through the API: rules that apply unchanged", "Abuse and security", "Limits by plan", "Build order" 3). Steps 1 and 2: `docs/superpowers/plans/2026-12-16-public-api-step1-foundations.md`, `…-step2-test-mode.md`.

## Global Constraints

- No real payments. Never call the payment partner's hosts. Tests use the mock provider and the existing fakes. Never name the payment partner in code comments, copy or docs added here: "payment partner".
- Money logic is not forked: the hosted page's Pay runs `CheckoutService.quote` then `CheckoutService.createIntent` (the same calls as `/v1/tip-quotes` and `/v1/tip-intents`), so the live payments hold, the config gate, plan fees, fee waivers, quote expiry, the minimum, You collect routing and its trust limits, `UNFINISHED_INTENTS_PER_ADDRESS`, business shares and success-only-from-signed-events all apply unchanged.
- A live checkout row holds no money: no amount is posted, no intent exists until Pay. The tip is found through the claimed quote (`payment_intents.quote_id`, unique: a quote funds exactly one tip).
- Live keys never read test tables; test keys never read live checkouts. Static test both ways.
- Return URLs: exact match against the key's registered list; `https` only; `http://localhost` only on test keys (step 2's `returnUrlProblem`, unchanged).
- `Idempotency-Key` required on every POST; per API key (step 2's `withIdempotency`, unchanged).
- Ids: `chk_`, `tip_`, `evt_` + 24 base62. No UUID in any public body or the hosted page's view.
- Migration `0165_developer_live_checkouts`, journal `when` > 1797427706889. Never edit 0162–0164.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`, `docs/design/redesign/README.md`. Nothing here implies partner, legal or regulatory approval: the live side stays off until the owner turns `developer_api` on.

## Decisions this plan makes (spec left open)

1. **Live tables, not a mode column**, as test mode: `api_checkouts` and `api_events`, named only by the schema and `operations/api-checkouts.ts`. Live checkouts and events are kept (no purge here): they lead to tips, which are financial records. Retention for `api_events` is step 4's (`GET /v1/events`, 30 days).
2. **Stored statuses** are `pending`, `paying`, `expired`. `paid` and `failed` are read from the tip (SUCCEEDED → `paid`; FAILED or CANCELLED → `failed`; otherwise `paying`), so no webhook or payment code changes. `failed` is final for the checkout: the developer makes a new one.
3. **Pay claims the checkout once.** The hosted route makes a quote, then claims the checkout (`UPDATE … SET status='paying', quote_id=… WHERE status='pending' AND expires_at > now AND quote_id IS NULL`). The loser of a race, and any later press, uses the claimed quote. The intent's idempotency key is a UUIDv5 of the checkout and the claimed quote, so a second press replays the same tip and partner checkout. If `createIntent` fails and no intent exists for the claimed quote, the claim is released (back to `pending`), so the supporter can press Pay again; an expired quote is retried once at once with a fresh one. A claim left by a crash (no intent after 15 minutes) is released by the sweep.
4. **The tip's public id** (`tip_…`) is made when the checkout is claimed and stored on the checkout; `GET /v1/checkouts/{id}` shows it once paid (as test mode). Step 4 may map other tips.
5. **Card testing (spec "Abuse and security").** Per key, admin-settable in `developer_limits`:
   - `checkouts_per_hour` (Free 60, Pro 600, Business Pro 1,200; spec table) → `429 RATE_LIMITED` with `Retry-After`.
   - `failed_payments_per_hour` (Free 10, Pro 25, Business Pro 50; Claude's proposal, the spec has no number): failed tips from the key's checkouts whose Pay was pressed in the last hour. At or over it, the key is paused for 24 hours (`api_keys.paused_until`) and a `developer_key_paused` issue (severity `account`) is opened for staff, once per key per pause. Checked when a live checkout is made and when Pay is pressed. A paused key's `POST /v1/checkouts` → `403 KEY_PAUSED`; Pay on its checkouts → `409 TIPPING_NOT_OPEN`. Reads still work. Ops' unpause screen is step 10; the pause ends by itself.
   - Per-page and per-supporter-address limits are today's, applied at Pay (`@RateLimit('intents')` on the Pay route, and `createIntent`'s address key).
6. **Open-pending cap** (Free 100, Pro 1,000, Business Pro 2,000; `open_checkouts`) counts live `pending`, unexpired checkouts per key under the same advisory-lock pattern as test mode, with the limit read in the transaction. Over it → `429 TOO_MANY_OPEN_CHECKOUTS`. `paying` checkouts don't count: they are tips under today's limits.
7. **The page** must be the key owner's own live, active, public page (as test mode). Its minimum applies when the checkout is made; the quote's own checks apply again at Pay.
8. **The hosted page** (`/checkout/[id]`, not indexed, `no-referrer`) shows the recipient's name, the amount ("You pay"; TipMe's fee comes out of the tip, as on the tip page), the supporter's name, never the message or metadata, and a Pay button. It never shows a UUID. `paying` offers "Continue to payment" (the same press, replayed). Expired, paid and failed show their state and the return link. The page stores the receipt token in the tab (`sessionStorage`) as the tip form does, then goes to the payment partner's page.
9. **Receipt return link.** `TipStatusView.returnUrl` (optional) carries the checkout's return URL with `checkout_id=chk_…` once the tip is final; the receipt (both looks) shows "Back to <host>". The partner's success URL stays `/tip/<id>`, unchanged.
10. **Switch.** Live checkout routes and the hosted page's routes answer only while `developer_api` is on (hosted routes: `404` when off). The live payments hold closes Pay with `TIPPING_NOT_OPEN`, as the tip page.
11. **New public error code:** `KEY_PAUSED` 403.

## Review Focus

- Pay is the tip page's path: the hosted controller calls `CheckoutService.quote` and `createIntent` and imports nothing else that moves money (static test).
- Two Pay presses at once → one quote claimed, one tip (integration test).
- The hold refuses Pay before any claim (`quote` answers `TIPPING_NOT_OPEN`) and a press after it lifts pays; a claim whose quote expired before its intent is released and paid with a fresh quote (integration tests). Release never happens once an intent uses the claimed quote (database test).
- A test key's `GET` of a live checkout and a live key's `GET` of a test checkout → 404 (integration test).
- A paused key can't make checkouts, and its pending checkout can't be paid.

---

### Task 1: Contracts — live checkout view, limits, error, issue kind

**Files:**

- Modify: `packages/contracts/src/public-api/checkouts.ts` (`HostedCheckoutView`, `HostedCheckoutPayment`), `public-api/limits.ts` (`checkouts_per_hour`, `failed_payments_per_hour`), `public-api/errors.ts` (`KEY_PAUSED`), `checkout.ts` (`TipStatusView.returnUrl?`), `ops.ts` (`developer_key_paused`)
- Test: `packages/contracts/test/public-api.test.mjs`

**Interfaces (produces):**

- `HostedCheckoutView = { status: PublicCheckoutStatus; amountMinor; currency; recipientDisplayName; supporterName: string|null; returnUrl: string|null; returnHost: string|null; expiresAt }`.
- `HostedCheckoutPayment = TipIntentCreated` (`{ tipId, statusToken, checkoutUrl }`).
- `DEVELOPER_LIMIT_DEFAULTS[plan].checkouts_per_hour` 60/600/1200; `.failed_payments_per_hour` 10/25/50.

- [ ] **Step 1:** Failing tests: the new limits per plan; `KEY_PAUSED` is 403 with a message naming no partner.
- [ ] **Step 2:** build contracts, run → FAIL; implement; → PASS.
- [ ] **Step 3:** Commit `feat(contracts): live checkout view, card-testing limits and KEY_PAUSED`.

### Task 2: Tables and operations

**Files:**

- Modify: `packages/database/src/schema.ts` (`apiCheckouts`, `apiEvents`, `apiKeys.pausedUntil`, `developer_limits_name` widened; `issues_kind` follows `ISSUE_KINDS`)
- Create: `packages/database/drizzle/0165_developer_live_checkouts.sql`, journal (`when` > 1797427706889), snapshot (prevId = 0164's id)
- Create: `packages/database/src/operations/api-checkouts.ts`; export it
- Modify: `packages/database/src/operations/api-keys.ts` (`developerLimits` reads the new names; `ApiKeyRecord.pausedUntil`)
- Test: `packages/database/test/integration/api-checkouts.test.mjs`

**Schema:** `api_checkouts` (id uuid pk, public_id unique, user_id → users, key_id → api_keys, profile_id → profiles, amount_minor > 0, currency 'NGN', supporter_name, message, return_url, metadata jsonb, status check in ('pending','paying','expired'), quote_id → tip_quotes unique, tip_public_id unique, pay_started_at, expires_at, decided_at, created_at; `paying` ⇔ quote set; indexes: (user_id, created_at desc), due partial (expires_at) where pending, key open partial where pending, (key_id, created_at), (key_id, pay_started_at) where quote set). `api_events` (id, public_id unique, user_id → users, checkout_id → api_checkouts, type check in ('checkout.expired'), object_id, created_at; unique (type, object_id); (user_id, created_at desc); created_at).

**Interfaces (produces):**

- `apiCheckoutPage(db, userId, handleLower): Promise<{ profileId; handle; displayName; minMinor: bigint } | null>`.
- `createApiCheckout(db, input: { userId; keyUuid; profileId; amountMinor; supporterName; message; returnUrl; metadata; now }): Promise<ApiCheckoutRecord>`.
- `findApiCheckout(db, publicId, { userId?; now? }): Promise<ApiCheckoutRecord | null>` (expires it first if due).
- `expireApiCheckouts(db, now, { publicId?; limit? }): Promise<number>`; `releaseStaleApiCheckoutClaims(db, now): Promise<number>`.
- `openApiCheckoutsOf(tx, keyUuid, now): Promise<number>`; `apiCheckoutsMadeSince(tx, keyUuid, since): Promise<{ count: number; oldest: Date | null }>`.
- `claimApiCheckout(db, publicId, quoteId, now): Promise<{ claimed: boolean; record: ApiCheckoutRecord | null }>`; `releaseApiCheckoutClaim(db, publicId, quoteId): Promise<boolean>` (only when no intent uses the quote).
- `apiCheckoutIntentKey(record): string` (UUIDv5 of checkout and quote).
- `cardTestingPause(db, keyUuid, now): Promise<boolean>` — true when paused (pausing and opening the issue when over the limit).
- `apiCheckoutReturnLink(db, tipId): Promise<string | null>` — for the receipt, once the tip is final.
- `ApiCheckoutRecord = { uuid; publicId; userId; keyUuid; handle; displayName; amountMinor; currency; supporterName; message; returnUrl; metadata; status: PublicCheckoutStatus; quoteId: string|null; tipPublicId: string|null (only when paid); expiresAt; createdAt }`.

- [ ] **Step 1:** Failing tests: create → pending, 60 minutes; read by another user → null; expire twice → one `checkout.expired`; claim → paying; a second claim with another quote → not claimed, first quote kept; claim after expiry → not claimed, expired; release only without an intent; status follows the tip (SUCCEEDED → paid with `tip_…`, FAILED → failed); open count ignores paying and expired; card-testing pause after N failed tips, one issue, pause ends after 24 h; `developerLimits` reads the new rows; return link only when final, with `checkout_id`; stale claim released after 15 minutes.
- [ ] **Step 2:** build database, `TIPME_TEST_DATABASE=… node --test packages/database/test/integration/api-checkouts.test.mjs` → FAIL; implement; → PASS.
- [ ] **Step 3:** Commit `feat(database): live API checkouts, events and card-testing pause`.

### Task 3: Public app — live checkouts

**Files:**

- Create: `apps/api/src/public/live-checkouts.service.ts`
- Modify: `apps/api/src/public/checkouts.controller.ts` (live keys → the service), `test-mode-sweep.service.ts` (expires live checkouts and releases stale claims too), `public-api.module.ts`
- Test: `tests/integration/public-api-live-checkouts.test.mjs`; `apps/api/test/public-test-isolation.test.mjs` (live files never name test operations and vice versa)

- [ ] **Step 1:** Failing tests: live POST → `chk_`, `mode:'live'`, `url` = `${WEB}/checkout/<id>`, nothing written to tips, quotes, intents, ledger, outbox; `developer_api` off → 503 `API_CLOSED`; idempotency replay and conflict; another page → 403; below minimum → 400; `http://localhost` return URL can't be registered on a live key; unregistered return URL → 400; open cap → 429 `TOO_MANY_OPEN_CHECKOUTS`; hourly cap → 429 `RATE_LIMITED` with `Retry-After`; paused key → 403 `KEY_PAUSED`; live GET by same account → checkout, by another → 404; test key GET of a live checkout → 404 and live key GET of a test one → 404; past expiry reads `expired`; sweep records `checkout.expired`; no body has a UUID, `email` or `phone`.
- [ ] **Step 2:** build, run → FAIL; implement; → PASS.
- [ ] **Step 3:** Commit `feat(api): live checkouts on the public API`.

### Task 4: Hosted page routes (app API), receipt link and the web page

**Files:**

- Create: `apps/api/src/api-checkout/hosted-checkout.controller.ts` + module (imports `CheckoutModule`), in `AppModule`; `app.factory.ts` (`/v1/hosted-checkouts/` cross-origin)
- Modify: `apps/api/src/checkout/status.controller.ts` (`returnUrl`), `checkout/rate-limit.guard.ts` (`hosted_checkouts`)
- Create: `apps/web/src/app/checkout/[id]/page.tsx`, `hosted-checkout-view.tsx`, `components/developer-return-link.tsx`; modify `apps/web/src/lib/api-client.ts`, `apps/web/src/lib/seo.ts`, the two receipt views, `apps/web/test/pay-path.test.mjs` (the hosted page's one way to pay); reserve `checkout` in `packages/domain/src/handles.ts`
- Test: `tests/integration/hosted-checkout.test.mjs` (app stack, mock provider)

**Interfaces:** `GET /v1/hosted-checkouts/:id` → `{ data: HostedCheckoutView }`; `POST /v1/hosted-checkouts/:id/pay` (no body) → `{ data: HostedCheckoutPayment }`.

- [ ] **Step 1:** Failing tests: switch off → 404; unknown id → 404; view hides the message; Pay → a quote and an intent through today's routes' rules (`tip_quotes`, `tips` rows for the page, `checkoutUrl` to the pretend partner page), checkout reads `paying`; Pay again → same tip; two Pays at once → one tip; pretend success → `GET /v1/checkouts` reads `paid` with `tip_…`; pretend failure → `failed`; hold on → `409 TIPPING_NOT_OPEN`, checkout still pending, Pay after the hold lifts works; a claimed quote that expired before its intent → released and paid with a fresh quote; expired → `409 TIP_NOT_PAYABLE`; paused key → `409 TIPPING_NOT_OPEN`; the receipt's `returnUrl` carries `checkout_id` once paid; static: the controller's money imports are `CheckoutService` only.
- [ ] **Step 2:** build, run → FAIL; implement; → PASS. Regenerate `pnpm api:openapi` and `pnpm api:public-openapi`; words in `apps/docs/lib/public-document.mjs`.
- [ ] **Step 3:** Commit `feat: hosted live checkout page and receipt return link`.

### Task 5: Checks and PR

- [ ] Types, lint, unit tests of touched packages, the new and changed integration files once, `pnpm api:openapi --check`, `pnpm api:public-openapi --check`, format check. Push, draft PR to `dev`, ready at the end, watch CI.
