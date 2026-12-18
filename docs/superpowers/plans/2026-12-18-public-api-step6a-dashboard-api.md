# Public API step 6a (Developer dashboard: the API) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything the developer dashboard (step 6) needs from the server, and nothing on screen yet: the dashboard's key routes (list, make, roll, revoke) with an emailed code before a live key is made, "Send a test event" for test webhook endpoints, an email to the owner when a secret key is used from a browser, and the reads that the approved boards D1 (Developers home), D4 (Request log) and D5 (Usage and limits) draw from. Screens are step 6b: all five boards, D1 to D5 (the owner approved D2 and D3 on 18 Dec too).

**Architecture:** Signed-in app API routes under `/v1/me/developer/…` (session, CSRF on writes), in a new `DeveloperDashboardModule` beside step 5's `DeveloperWebhooksModule`, behind the same `DeveloperOpenGuard` (both developer switches off: 404, as an unknown path). Each mode answers only while its switch is on (test: `developer_test_mode`, live: `developer_api`), exactly as the webhook routes do. One migration, `0168_developer_dashboard`: an `expires_at` column on `api_keys` (a rolled-out key's end), a new email-code purpose, and a request-log index by account, mode and time. The browser-use email is sent from the public app's permission guard through the mail queue, at most once a day per key. No public API route, scope or response shape changes.

**Tech Stack:** NestJS 12, Drizzle/Postgres, Redis (read-only use of the public app's rate counters), zod 4, node:test.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Keys", "Test and live isolation", "Limits by plan", "Webhooks (outgoing, new)", "Developer dashboard screens" 1–5, "Abuse and security", build order 6). Earlier steps: `docs/superpowers/plans/2026-12-16-public-api-step1-foundations.md`, `…-step2-test-mode.md`, `2026-12-17-public-api-step3-live-checkouts.md`, `2026-12-17-public-api-step4-reads.md`, `2026-12-17-public-api-step5-webhooks.md`. Boards: artifact `WuaZC9HXBo6ezBisVDKGG3`, route `#/developers` (D1 to D5 all approved 18 Dec).

## Owner's calls this plan builds (18 Dec 2026, approved defaults)

1. **"Send a test event":** added, for test endpoints only.
2. **Key roll:** a new key comes in and the old one keeps working for 24 hours (or stops now, the board's second choice). Built as drawn (D2.10).
3. **An emailed code before a live key is made:** kept (D2.7). Test keys need no code.
4. **No key editing:** nothing to build. To change a key, make a new one and revoke the old.
5. Developers sits in More and the account menu while the API is open: web only (6b). The overview route says which modes are open.
6. **A secret key used from a browser:** email the owner. No new screen.
7. and 8. are design calls (the "Soon." word, 1440 × 900 frames): nothing here.

## Global Constraints

- No real payments; nothing here moves money. Never call the payment partner's hosts. Never name the payment partner ("payment partner"). Nothing here implies partner, legal or regulatory approval.
- Every new route sits behind `DeveloperOpenGuard`, and each mode behind its own switch, as step 5. Both switches stay off by default everywhere. The browser-use email can only happen on the public host, which answers only while a mode's switch is on.
- Secrets are answered once: a new key in the answer that made it (create or roll), never again, never logged.
- Migration `0168_developer_dashboard`: a higher number and a later journal `when` than every existing one (0167 is `1797493386221`). Never edit 0162–0167.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`, `docs/design/redesign/README.md`.
- `pnpm api:openapi --check`, `pnpm api:public-openapi --check` and `pnpm docs:generate --check` before every push.

## What already exists (checked on `origin/dev` at 19b6548c3)

- `createApiKey`, `revokeApiKey`, `findApiKeyByHash`, `touchApiKey`, `recordApiRequest`, `developerLimits`, `developerPlanOf` (`packages/database/src/operations/api-keys.ts`). **No route makes, lists, rolls or revokes keys**: the file says step 6 will call them.
- Webhook endpoint routes, delivery log and Resend (`apps/api/src/developer-webhooks/webhook-endpoints.controller.ts`). **No "Send a test event"**: step 5 left the `ping` event to step 6 (its decision 15; `PUBLIC_API_EVENT_TYPES`' comment names `ping`).
- The request log table, written by the public app (`apps/api/src/public/request-log.service.ts`), 30 days, sampled refusals. **No read route.**
- Rate counters in Redis per account, mode and kind of key, per minute and (live) per UTC day (`apps/api/src/public/rate-limit.ts`). **No read route.**
- `SECRET_KEY_IN_BROWSER` is refused and logged (`apps/api/src/public/guards.ts`). **No email.**
- Email codes with a purpose (`issueEmailCode`, `checkEmailCode`; examples `payout_destination`, `giving_withdrawal`).

## Decisions this plan makes (spec or boards silent)

1. **Where keys are managed.** Signed-in app API routes, as webhook endpoints (spec "Stays internal": keys are managed only in the dashboard in v1):
   - `GET /v1/me/developer/keys?mode=` (the mode's keys, newest first, revoked ones included for the board's "Revoked" card, at most 100),
   - `POST /v1/me/developer/keys/code` (live only: sends the code),
   - `POST /v1/me/developer/keys` (make; live needs `emailCode`),
   - `POST /v1/me/developer/keys/:id/roll` (`{ old: "keep_24h" | "stop_now" }`; live needs `emailCode`),
   - `DELETE /v1/me/developer/keys/:id` (revoke at once).
2. **A key's view** never holds the secret or its hash: `id` (`key_…`), name, mode, kind, `prefix` (`tm_live_sk_`), `last4`, scopes, allowed origins, return URLs, `createdAt`, `lastUsedAt`, `pausedUntil` (only while in the future), `expiresAt` (a rolled-out key still working), `revokedAt` (revoked, or a rolled-out key whose 24 hours ended: its end time), and `status`: `active`, `expiring` or `revoked`.
3. **Rolling.** One transaction under the account's key lock: a new key with the old one's name, mode, kind, scopes, origins, return URLs **and card-testing pause** (so a roll never lifts a pause), then the old key either expires in 24 hours (`expires_at`) or is revoked now. A key that is revoked, expired or already expiring can't be rolled (404 `API_KEY_NOT_FOUND`: only a working key is offered Roll). The new key is answered once with the old key's view beside it. **Fix round 1 (review of #542, I1):** the new key records `rolled_from` (the old key); only one key per account, mode and kind may be in its 24 hours at a time (a `keep_24h` roll while one runs is 409 `API_KEY_ROLL_RUNNING`; `stop_now` still rolls), so rolls never multiply working keys (at most the plan's cap plus one).
4. **An expiring key** works until `expires_at`, then answers exactly as a revoked key everywhere: the key guard (401), its checkouts' Pay (`apiCheckoutKeyRevoked`), "holds a live key" for live events (`hasLiveApiKey`). It can still be revoked now. It does not count towards the live key limits, so a Free account at its 2 keys can roll. **Fix round 1 (I1):** live publishable keys have their own cap with the same numbers (Free 2, Pro 10, Business Pro 20; `live_publishable_keys` in `developer_limits`, admin-settable), counted apart from secret keys. A roll chain shares its card-testing count (a pause pauses every key in the chain) and its open-checkout count (locked on the chain's first key); checkouts per hour count the whole account (the spec's row isn't per key), under a lock on the account.
5. **The live key code** is its own purpose, `developer_live_key`, with its own email ("Confirm your new live API key"), sent to the account's own verified address, the same limits as every email code (3 an hour, lockout after 5 wrong). Rolling a live key also needs it: a roll makes a new live key (spec "Making a live key … needs a code"). The board's roll sheet (D2.10) has no code field: 6c adds the D2.7 code step to a live roll. ~~The 72-hour bank-change hold after an email change is not applied.~~ **Fix round 1 (I2, M3, M8):** the hold is applied (`emailChangedAt + BANK_CHANGE_HOLD_MS`): during it `POST keys/code`, a live make and a live roll answer 409 `LIVE_KEY_HELD` with `availableFrom`; revoke never needs a code and is never held. Order, in one transaction under the account's key lock: the hold, the plan's limit for the key's kind (a full account keeps its code), the code (a wrong one is committed towards the lockout, then refused), the key, and a "new live key" notice email (`developer_live_key_made`: the key's name and last four, never the key) on every live make and roll. The code email's wording covers making and rolling.
6. **"Send a test event".** `POST /v1/me/developer/webhook-endpoints/:id/test-event`: test endpoints only (a live endpoint: 409 `WEBHOOK_TEST_ONLY`), enabled ones only (409 `WEBHOOK_ENDPOINT_DISABLED`). It queues one delivery to that endpoint alone, due now, whatever events the endpoint chose: `{ "id": "evt_…", "object": "event", "type": "ping", "mode": "test", "created_at": "…", "data": { "object_id": "we_…" } }` (the endpoint's own id, so the body keeps the shape every event has). It is signed and logged like any delivery and Resend works on it, but **fix round 1 (M6):** a ping is tried once, never retried, and an account sends at most 200 a UTC day (429 `WEBHOOK_TEST_LIMIT`). It is not written to `dev_test_events`, so `GET /v1/events` never lists it. Rate: 10 a minute per person (`developer_test_events`, a bucket shared with Resend of any delivery since fix round 2).
7. **The browser-use email** (`api_key_used_in_browser`, security mail): sent when a secret key is refused as `SECRET_KEY_IN_BROWSER`, to the key owner's verified address, at most once a day per key (a Redis mark, then the mail queue's dedupe key per key and UTC day, so a Redis outage still sends at most one). It names the key's name, mode and last four, never the key, the origin or the address it came from. A failure to queue never changes the refusal. **Fix round 1 (M5):** the Redis mark is set only after the mail is queued.
8. **Overview (D1).** `GET /v1/me/developer/overview`: which modes are open (`test`, `live`), and the five getting-started steps from real data: a test key was ever made; a test key was ever used (its `last_used_at`, which outlives the 30-day log); a test checkout was paid; a test webhook endpoint exists (not deleted); a live key is held (not revoked or expired). Answers while either switch is on.
9. **Request log (D4).** `GET /v1/me/developer/requests?mode=&key=&status=&route=&window=&requestId=&cursor=&limit=`: the mode's rows, newest first, `limit` 1–100 (default 50). **Fix round 1 (I3):** ordered by `(at DESC, id DESC)`, the cursor is the last row's time in microseconds and its id (`<us>_<id>`), so rows at the same moment are neither skipped nor repeated. Filters: `key` (a `key_…` id of the account's), `status` (`2xx`, `4xx`, `5xx`), `route` (one of the public routes, `PUBLIC_API_LOGGED_ROUTES`, kept equal to the public OpenAPI file by a test), `window` (`today` = the UTC day, from 1:00 am Lagos, the day the daily limit counts (fix round 1, M1); `7d`, `30d`; default `7d`), `requestId` (exact). Each row: time, method, route pattern, status, request id, time taken, and the key's id, name, kind and last four. `GET /v1/me/developer/requests/summary?mode=`: the last 30 days' calls, 4xx and 5xx counts (the board's stamps). New index `api_request_log_user_mode_at (user_id, mode, at DESC, id DESC, status)` replaces `api_request_log_user_at` (no read uses it alone). The swap isn't `CONCURRENTLY` (fine while the switches are off and the log is near empty; commented in 0168, M11).
10. **Usage (D5).** `GET /v1/me/developer/usage?mode=`: the plan (`developerPlanOf`), its limits and every plan's (the board's table, stored rows winning), the counts the public app keeps in Redis (this minute and, live, today per kind of key, with when today's count starts again), the account's live checkouts in the last hour (`checkoutsThisHour`, fix round 1), live secret and publishable keys held (`liveSecretKeys`, `livePublishableKeys`; revoked and expiring not counted), webhook endpoints in the mode, and this month's calls from the request log (UTC month; the log keeps 30 days, so on the 31st the first day is gone, and refusals are sampled: the board says "calls in your request log"). Test mode: the test minute limit (60) and the test endpoint limit (5), no day count. A Redis failure answers the counts as `null`, never an error.
11. **Rate counter keys** move to one pure helper (`apps/api/src/public/rate-keys.ts`) used by the guard that writes them and the usage route that reads them, so the two can't drift.
12. **New error codes (app API):** `API_KEY_NOT_FOUND` 404, `API_KEY_LIMIT` 409 (from `KEY_LIMIT_REACHED`), `WEBHOOK_TEST_ONLY` 409; fix round 1: `API_KEY_ROLL_RUNNING` 409, `LIVE_KEY_HELD` 409 (with `availableFrom`), `WEBHOOK_TEST_LIMIT` 429, and a locked live key code answers `SIGN_IN_LOCKED` 429. Existing: `CODE_INVALID` 400, `TOO_MANY_CODES` 429, `SIGN_IN_LOCKED` 429, `EMAIL_VERIFICATION_REQUIRED` 409.
13. **Docs site:** the keys guide gains the emailed code, roll and the browser email (fix round 1: the notice email, the 72-hour hold, the publishable cap, one key in its 24 hours at a time, shared limits after a roll, and that an `Idempotency-Key` belongs to the key that sent it (M10)); the webhooks guide gains `ping` and "Send a test event" (tried once, 200 a day). Both pages keep their "Coming soon" callouts.

## Review Focus

- A rolled-out key stops at `expires_at` everywhere a revoked key stops (guard, Pay, live events), and a roll copies the pause.
- No answer except create and roll holds a key; no log line holds a key or a code.
- A live key (make or roll) can't be made without a fresh code for this purpose; a code of another purpose never works.
- Request log reads are the caller's own rows in the asked mode only.
- The test event reaches only the one test endpoint and never the events table.

---

### Task 1: Contracts

**Files:** Create `packages/contracts/src/public-api/dashboard.ts`; modify `public-api/index.ts`, `public-api/webhooks.ts` (`WEBHOOK_TEST_EVENT_TYPE = 'ping'`), `errors.ts` (three codes). Test: `packages/contracts/test/public-api-dashboard.test.mjs`.

- [ ] Failing tests: create schema needs `emailCode` (6 digits) for live and refuses it for test; publishable keys only `pages:read`/`checkouts:write`; name 1–60; roll schema `old` default `keep_24h`; request log query defaults (`window=7d`, `limit=50`), refuses an unknown status, route or window, a bad cursor; `PUBLIC_API_LOGGED_ROUTES` equals the paths of `docs/api/public-openapi.json` (`{x}` as `:x`).
- [ ] Implement; build contracts; pass. Commit.

### Task 2: Migration and key operations

**Files:** `packages/database/src/schema.ts` (`apiKeys.expiresAt`, request-log index, email-code purpose check), `drizzle/0168_developer_dashboard.sql`, journal, snapshot; `src/operations/api-keys.ts` (`listApiKeys`, `rollApiKey`, `liveSecretKeysHeld`, expiry in `findApiKeyByHash`, limit count skips expiring keys); `api-checkouts.ts` (`apiCheckoutKeyRevoked` honours expiry); `api-reads.ts` (`hasLiveApiKey` honours expiry); new `src/operations/developer-key-codes.ts`; `email-sign-in.ts` (purpose). Mail: `packages/mail/src/templates/types/developer-live-key-code.ts`, `api-key-used-in-browser.ts`, registry; `mail-failover.ts` code list. Test: `packages/database/test/integration/api-keys.test.mjs`, `packages/mail/test/templates.test.mjs`.

- [ ] Failing tests: list by mode, newest first, never a hash; roll keep → new key works, old works until `expires_at`, then `findApiKeyByHash` reports it expired; roll stop → old revoked now; roll copies scopes, origins, return URLs and `paused_until`; rolling an expiring, revoked or other account's key → `API_KEY_NOT_FOUND`; at the Free limit (2 live secret keys) a roll works and a new key is refused; expiring keys don't count; `hasLiveApiKey` false once only an expired key is left; `apiCheckoutKeyRevoked` true after expiry; live key code: sent to the verified address, `ok` once, wrong purpose refused.
- [ ] Implement; generate; rename to `0168_developer_dashboard`; set the journal `when` after 0167's; pass. Commit.

### Task 3: Reads for D1, D4, D5

**Files:** new `packages/database/src/operations/developer-dashboard.ts` (`developerOverview`, `listApiRequests`, `apiRequestSummary`, `developerUsageCounts`); index export. Test: `packages/database/test/integration/developer-dashboard.test.mjs`.

- [ ] Failing tests: overview steps tick from data (test key made, test key used, test checkout paid, test endpoint, live key held) and untick the live step after revoke; request log only the account's and mode's rows, newest first, cursor pages, each filter, Lagos `today`, 30-day edge; summary counts; usage counts (live secret keys without expiring, endpoints per mode, busiest key's checkouts in the hour, this month's rows).
- [ ] Implement; pass. Commit.

### Task 4: App API routes

**Files:** new `apps/api/src/developer-dashboard/` (`developer-dashboard.module.ts`, `api-keys.controller.ts`, `developer-reads.controller.ts`); `app.module.ts`; `developer-webhooks/webhook-endpoints.controller.ts` (test event); `apps/api/src/public/rate-keys.ts` (shared), `rate-limit.ts` uses it; `checkout/rate-limit.guard.ts` (`developer_test_events`); `http/api-exception.filter.ts` (codes, messages, `KEY_LIMIT_REACHED` mapping); `packages/database/src/operations/webhooks.ts` (`sendWebhookTestEvent`). Regenerate `docs/api/openapi.json` and `docs/security/access-control.md`. Tests: `tests/integration/developer-dashboard-api.test.mjs`, `tests/integration/webhook-endpoints-api.test.mjs` (test event), `packages/database/test/integration/webhooks.test.mjs` (ping delivery).

- [ ] Failing tests: both switches off → 404 on every new route; live routes 404 while `developer_api` is off and test routes while `developer_test_mode` is off; overview answers modes; signed out 401, writes without CSRF 403; make a test key: 201, `no-store`, key once, list never holds it; a live key without a code → 400, with a wrong code → `CODE_INVALID`, with the emailed code → 201; at the limit → 409 `API_KEY_LIMIT` before the code is spent; roll keep/stop; revoke; another person's key → 404; request log and summary; usage live and test; test event on a test endpoint queues one `ping` delivery to it alone, live endpoint → 409 `WEBHOOK_TEST_ONLY`, turned-off endpoint → 409.
- [ ] Implement; build; pass; regenerate OpenAPI and access-control docs. Commit.

### Task 5: Browser-use email

**Files:** new `apps/api/src/public/key-leak-alerts.ts`; `public/guards.ts` (await the alert, keep the refusal); `public/public-api.module.ts` (provider, mail sealing); `packages/database/src/operations/api-keys.ts` (`queueSecretKeyInBrowserMail`). Test: `tests/integration/public-api.test.mjs`.

- [ ] Failing test: a secret key sent with an `Origin` → 403 `SECRET_KEY_IN_BROWSER` and one `api_key_used_in_browser` mail to the owner; a second call the same day queues no second mail; the mail holds the key's name and last four, never the key.
- [ ] Implement; pass. Commit.

### Task 6: Docs site and checks

**Files:** `apps/docs/content/docs/guides/api-keys.mdx`, `webhooks.mdx`.

- [ ] Keys guide: emailed code for live keys, roll (24 hours or now), the browser email. Webhooks guide: `ping` and "Send a test event" (test endpoints, not in `GET /v1/events`).
- [ ] Checks once: touched unit and integration tests (lane DB), api and web typecheck, lint, `pnpm api:openapi --check`, `pnpm api:public-openapi --check`, `pnpm docs:generate --check`. Commit, push, draft PR to `dev`.

## What 6b needs from this (all five boards)

- **D1 Developers home:** `GET overview` (modes and the five steps). "Live API not open yet" is `modes.live === false`; the "Soon." page is a 404 from `overview` (both switches off).
- **D2 API keys:** `GET keys?mode=` (list; `status` active / expiring / revoked for the "Revoked" card; `pausedUntil` for the paused row and banner), `POST keys/code` then `POST keys` (create; the key is answered once), `POST keys/:id/roll` (`old: keep_24h | stop_now`), `DELETE keys/:id` (revoke; open whatever the switches say, fix round 1 M7). The list shows every working key first, then the newest 50 ended ones (M2). Limit: `409 API_KEY_LIMIT` (secret and publishable each), and the stamps ("Live secret keys 1 of 2, Free plan") come from `GET usage?mode=live` (`liveSecretKeys`, `livePublishableKeys`, `plans[plan].live_secret_keys`, `plans[plan].live_publishable_keys`). New refusals to draw: `409 API_KEY_ROLL_RUNNING` on a 24-hour roll, `409 LIVE_KEY_HELD` with `availableFrom` on the code, make and live roll. Field errors: `400 VALIDATION_FAILED` with `fields`. **A live roll needs the D2.7 code step, which the D2.10 sheet does not draw** (decision 5).
- **D3 Webhooks:** step 5's routes (`/v1/me/developer/webhook-endpoints…`: add with `422 WEBHOOK_URL_REFUSED` reasons, secret once, roll with 24-hour overlap, delivery log, Resend, `disabledReason: 'failing'` for the auto-off, `409 WEBHOOK_ENDPOINT_LIMIT`), plus `POST webhook-endpoints/:id/test-event` (test endpoints only). Stamps: `GET usage` (`webhookEndpoints`, `plans[plan].webhook_endpoints`, `testWebhookEndpoints`). "No live key" banner: `overview.steps.liveKey`. The board does not draw the "Send a test event" button yet.
- **D4 Request log:** `GET requests` (filters as decision 9; the route list is `PUBLIC_API_LOGGED_ROUTES`) and `GET requests/summary` (stamps).
- **D5 Usage and limits:** `GET usage`. "This month" is the request log's count (sampled refusals, 30 days kept).

## Fix round 2 (re-review of #542)

- **m1:** `failed_payments_per_hour` is counted over the whole account's live checkouts, so revoking and making a key gives no fresh count; a pause pauses every working live key of the account. Open checkouts stay per roll chain.
- **m2:** the key list's working part is capped at 500 (newest first), then the newest 50 ended keys.
- **m3:** the roll-chain walk keeps only keys that worked within the last hour (a checkout lives 60 minutes, so an older key can hold none open).
- **m4:** `spendDeveloperLiveKeyCode` removed (no caller); 0168 drops `api_checkouts_key_created` (the hourly count is per account now).
- **Note:** `POST …/deliveries/:deliveryId/resend` shares the `developer_test_events` bucket (10 a minute per person), and a resent test ping counts towards the 200 test sends a UTC day, kept in a new per-account, per-day counter table `webhook_test_sends` (0168).

## Fix round 3 (re-review 2 of #542)

- **I:** a live key made or rolled while the account's card-testing pause runs starts paused until it ends: it takes the latest future `paused_until` of any of the account's live keys, revoked ones included.
- **m-a:** the webhook delivery purge also deletes `webhook_test_sends` rows older than two days.
- **m-b:** the `developer_test_events` bucket's comments and docs say it covers "Send a test event" and Resend; the name is kept.
