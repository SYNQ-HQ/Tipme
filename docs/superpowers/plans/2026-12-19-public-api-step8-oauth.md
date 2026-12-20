# Public API step 8 (OAuth: Connect with TipMe) Implementation Plan

**Approval:** owner approved the boards (artifact WuaZC9HXBo6ezBisVDKGG3 v1797708113-e55b) with all defaults on 20 Dec 2026 ("approved with defaults, build").

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A developer registers an app in Dashboard → Developers → Apps and sends TipMe users to `usetipme.xyz/oauth/authorize`; the user sees exactly who asks and for what, presses Allow or Cancel, and the app swaps the code (with PKCE) for tokens at `open.usetipme.xyz/oauth/token`. With those tokens the app calls the same public API routes an API key can, limited to the scopes the user allowed, and its webhook URL gets each connected account's events, cut down to those scopes. Users see and revoke apps in Settings → Connected apps; staff review, reject, suspend and restore apps in Ops. Everything sits behind the new `oauth_apps` switch, off by default.

**Approval:** NOT YET APPROVED. Boards: artifact `WuaZC9HXBo6ezBisVDKGG3`, route `#/apps` (A1–A8), version `1797708113-e55b`, with 12 owner questions and Claude's defaults on the board. This plan follows those defaults; if the owner changes one, change the matching decision below before building.

**Architecture:** Three new tables carry apps, grants and tokens; one carries authorization codes. The public API's guard stops being "an API key" and becomes "a caller": an API key or an OAuth access token, each resolving to `{ userId, mode, scopes, kind, keyId | grantId, appId? }`. Every controller that reads `request.apiKey` today reads `request.caller` instead, and every table that stores `key_id` for a public call (request log, idempotency, API checkouts, test checkouts) gains a nullable `grant_id` with a "one of the two" check. The token, refresh and revoke endpoints live on the public Nest app (`open.usetipme.xyz/oauth/*`); the authorize decision (validate the request, show the consent data, record Allow) lives on the main API behind the session and CSRF guards, and the consent page is a server-rendered web page at `/oauth/authorize`. Webhook fan-out gains a second pass: for every app endpoint of the event's mode, if the event's account has a live (or test) grant to that app with the scope the event needs, a delivery is queued whose body is rendered for that grant's scopes. Staff decisions are audited Ops actions (one person, with a reason and a hold), not serious actions.

**Tech Stack:** NestJS 12 (main API + public app), Drizzle/Postgres (one migration), `@tipme/contracts` (zod 4), Next.js 16 App Router (consent page, dashboard, Ops), node:test, Playwright (lane 8).

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("OAuth: Connect with TipMe", "Limits by plan" (apps owned 1/5/10; app limits by review state), "Webhooks" (step 8 rule on scope-filtered bodies), "Developer dashboard screens" 6, 8, 9, "Ops screens and permissions", "App fee mechanics" (only what the consent screen must leave room for), build order 8). Previous plans: `2026-12-16-public-api-step1-foundations.md` (key format, `PublicAccess`, guards, rate limits), `2026-12-17-public-api-step4-reads.md` (reads, events), `2026-12-17-public-api-step5-webhooks.md` (endpoints, fan-out, signing), `2026-12-18-public-api-step6a-dashboard-api.md` and `6b` (Developers frame, reveal-once sheet), `2026-12-19-public-api-step7-button-links.md`. Step 10 (`2026-12-19-public-api-step10-ops-secret-scanning.md`) merges after this one and builds on its permissions and Ops place.

## What the code does today (checked 19 Dec 2026 on `dev`, e8712be91)

- **Public API lives in `apps/api/src/public/`** (not `apps/public-api`), its own Nest app (`public-app.factory.ts`, `main.ts`) behind `open.usetipme.xyz`. Guard order in `public-api.module.ts`: `DeveloperApiOpenGuard` → `ApiKeyGuard` (sets `request.apiKey`) → `PublicPermissionGuard` (scopes and key kinds from `access.ts` `PublicAccess`). `request.apiKey` is read in `me`, `pages`, `checkouts`, `tips`, `balance`, `payouts`, `events` controllers, `rate-limit.ts` and `request-log.service.ts`.
- **Rate limits** (`rate-limit.ts` `PublicLimits`, keys in `rate-keys.ts`): Redis windows per account, mode and kind, limits from `developer_limits` rows over `DEVELOPER_LIMIT_DEFAULTS` (cached 60 s per process).
- **Scopes:** seven, in `packages/contracts/src/public-api/scopes.ts` (`pages:read`, `checkouts:write`, `tips:read`, `tips.messages:read`, `balance:read`, `payouts:read`, `events:read`).
- **Limits:** `DEVELOPER_LIMIT_NAMES` (8) in `packages/contracts/src/public-api/limits.ts`; table `developer_limits` has a check constraint `developer_limits_name` listing the names, so a new name needs a migration.
- **Events:** `PUBLIC_API_EVENT_TYPES` in `public-api/reads.ts` (7; its comment already says step 8 adds `app.authorization.revoked`).
- **Webhooks:** `webhook_endpoints` (per user and mode, `events` array, sealed secret, roll, `disabled_at`, `failing_since`). `fanOutWebhookEvents` (`packages/database/src/operations/webhooks.ts`) reads unfanned events per mode, matches endpoints by `userId`, mode and event name, renders each body once with the event renderer (no messages) and inserts deliveries.
- **Tables keyed to a key:** `api_request_log`, `api_idempotency_keys`, `api_checkouts`, `dev_test_checkouts` all have `key_id NOT NULL`.
- **Switches:** `FEATURE_SWITCHES` and the catalogue in `packages/contracts/src/switches.ts` (`developer_api`, `developer_test_mode` exist; no `oauth_apps`).
- **Ops:** `packages/contracts/src/ops-catalogue.ts` has no `developers.*` permission. Ops nav groups in `apps/web/src/lib/ops-poster.ts` (`GROUP_OF`, scene map). Poster parts in `apps/web/src/components/ops/ops-poster-parts`.
- **Web:** `apps/web/src/lib/safe-next.ts` only lets sign-in return to `/dashboard…` and `/ops…`. Developers sub-nav `TABS` in `components/dashboard-poster/developers/parts.tsx` (d1–d5, b1); `useRevealHold` there is the owner's 19 Dec "stays open until copied" rule. Settings sections in `apps/web/src/app/dashboard/settings/` (`settings-view.tsx`, `sections/section.tsx`).
- **Main API auth:** `SessionGuard` + `CsrfGuard` (`apps/api/src/auth/`), as `developer-dashboard/api-keys.controller.ts` uses with `DeveloperOpenGuard`.
- **Latest migration:** `0173_tip_link_tags` (journal `when` 1797683960931). This plan takes `0174`; step 10 takes `0175`.

## Global Constraints

- Copy the boards exactly (A1–A8): words, order, sizes, colours. Where the board is silent, the smallest call, listed in the PR body.
- No real payments. Never call the payment partner's APIs in tests or checks. Never name the payment partner in code comments that reach a screen, copy, logs or docs ("payment partner"). Nothing here implies partner, legal or regulatory approval; production stays off until the owner turns `oauth_apps` on.
- Secrets: client secrets `tm_cs_…`, access tokens `tm_oat_…`, refresh tokens `tm_ort_…` and codes are stored only as SHA-256 hashes (as API keys); the client secret and the app webhook secret show once. No token, secret or code in logs, request log rows, Sentry breadcrumbs or error bodies.
- An app can never do more than an API key with the same scopes: no withdrawals, no bank or settings changes, no messages without `tips.messages:read`, never a supporter's email or phone (the board's "can never" line is a promise).
- Test and live are separate: test grants and tokens see only test data, live only live (spec). A test token on a live route (or the reverse) is `MODE_MISMATCH`, as keys.
- App fees are step 9: no `app_fee` column, field, quote line or ledger account here. The board's "Coming later" placeholders render with no number and no button.
- Migration `0174_oauth_apps` (renumbered `0175_oauth_apps` on 20 Dec after #557 landed `0174_changelog_developer_text`), journal `when` later than every existing entry (a migration with an older `when` is silently skipped). If another branch lands `0174` first, renumber AND re-timestamp at merge, and tell step 10 (it expects `0175`). Never edit 0001–0173.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`.
- Checks once each: touched unit and integration tests, web and API typecheck, lint, the new e2e specs on lane 8, `pnpm api:openapi --check` and the public OpenAPI check before pushing.

## Decisions this plan makes (board defaults; the owner may change them)

1. **Where Apps lives (Q1).** A seventh Developers tab "Apps" before "Button & links", shown only while `oauth_apps` is on and Developers shows. One app holds test and live; no Test/Live switch on Apps.
2. **Kind of app (Q2).** `kind: 'server' | 'public'`. Server apps get a client secret and must send it (HTTP Basic or `client_secret` in the form) at the token endpoint; public apps get none. PKCE S256 is required for both; `plain` is refused.
3. **Unreviewed apps (Q3).** Test mode: any TipMe account may connect it (test data only). Live: only the app owner's own account. Anyone else gets the "isn't open to other accounts yet" page (A6 `blocked`), whose button returns `error=access_denied` to the app.
4. **Verified website (Q4).** "Verified" means staff approved the app (no DNS check). Unreviewed apps show the website with "(not checked yet)" and the badge "Not yet reviewed by TipMe".
5. **Changes after review (Q5).** Name, logo, website, privacy policy, redirect URIs, checkout return URLs and scopes are "reviewed fields": after approval, edits are stored as a pending revision (`oauth_app_revisions`) and the reviewed values stay in force until staff approve it; webhook URLs and description save at once.
6. **Allow and Cancel (Q6).** Same size and shape, side by side, Allow first (purple), Cancel black (white in dark); sticky at the bottom on phones. Cancel redirects with `error=access_denied&state=…`.
7. **Already connected (Q7).** Same or fewer scopes than the active grant: no screen, a new code at once. New scopes: the screen lists all, marks only the new ones "New" and the rest "Already allowed"; Allow replaces the grant's scopes.
8. **Not reviewed, someone else's account; suspended (Q8).** Not reviewed: the A6 `blocked` page with "Back to {app}" (access_denied). Suspended: the A6 `suspended` page with no way back. Bad requests (unknown `client_id`, an unregistered `redirect_uri`, missing or non-S256 `code_challenge`, unknown `response_type`): the A6 `bad` page and NO redirect. Every other error after the redirect URI is proven (bad scope, missing `state`) redirects with the OAuth error code.
9. **Giant words (Q9).** A4 shows "Waiting.", "Not yet.", "Reviewed.", "Stopped." as on the board.
10. **Connected apps (Q10).** A Settings section after Security, for every account, while `oauth_apps` is on, with the empty state.
11. **Suspend (Q11).** Approve, reject, suspend and restore are one-person Ops actions with a hold and (except approve) a required reason, audited (`audit_events`), needing `developers.manage`. Not serious actions.
12. **Ops place (Q12).** `/ops/developers/apps` in the Platform group under Developers (aligned with step 10, which adds Overview, Key lookup, Limits and Leak alerts as tabs beside it).
13. **Limits.** New developer limit `oauth_apps` (apps owned, deleted not counted): Free 1, Pro 5, Business Pro 10, admin-settable like the others. App call limits by review state (spec): unreviewed 60 a minute, reviewed 600 a minute, counted per app across all its grants (Redis key per app, mode and minute); the connected account's own per-minute limit is not charged for app calls. Test mode: 60 a minute for every app.
14. **Token rules (spec).** Code: 10 minutes, single use; a second use revokes every token issued from it. Access token 1 hour. Refresh token 90 days, rotated on every use; presenting an already-used refresh token revokes the whole grant (and sends `app.authorization.revoked`). One active grant per (user, app, mode).
15. **Redirect and return URIs.** Up to 10 each, exact string match, `https` only, no fragment, no userinfo; `http://localhost` and `http://127.0.0.1` (any port) only for test-mode grants. Same validator as API key return URLs, extended.
16. **App webhook.** One URL per mode, optional, `https` only (localhost refused even in test, as endpoints today), stored as a `webhook_endpoints` row with `app_id` set and `user_id` = the app owner, its own sealed secret shown once. It receives every event type the scopes allow; it is not shown in the owner's Webhooks tab.
17. **What revoking does.** User revoke, app revoke (`POST /oauth/revoke`), refresh reuse, app delete and app suspend end every token of the grant at once; the first four also queue `app.authorization.revoked` (`{ grant: 'grant_…', account: 'acct_…', reason: 'user' | 'app' | 'reuse' | 'deleted' }`) to the app's endpoint of that mode. Suspension sends nothing (the app is stopped). API checkouts made by a revoked or suspended grant: open ones are expired at once (`checkout.expired` as today); paid ones stay.

## Review Focus

1. A token can never reach data outside its grant: wrong account, wrong mode, missing scope, revoked grant, suspended app, unreviewed app on someone else's live account (Task 5 guard tests, one per case).
2. Codes and refresh tokens: single use, PKCE checked with constant-time compare, reuse revokes; nothing secret is stored or logged in the clear (Task 4 tests; a log-scan test over the request log rows).
3. The authorize endpoint never redirects to an unregistered URI and never redirects on a bad `client_id` (Task 6 tests, including `redirect_uri` with an extra slash, a query, a fragment, a different port).
4. App webhook bodies match what the grant's token would read: no tip events without `tips:read`, no supporter name without it, no payout events without `payouts:read`, never a message (Task 8 tests).
5. Every table that held `key_id NOT NULL` keeps exactly one of `key_id`, `grant_id` (migration test), and every reader that joined on `key_id` still returns key rows unchanged (existing tests stay green).

---

### Task 1: Contracts (switch, permissions, limit, event, schemas)

**Files:**

- Create: `packages/contracts/src/public-api/oauth.ts` (export from `public-api/index.ts`)
- Modify: `packages/contracts/src/switches.ts` (`oauth_apps`: label "Connect with TipMe (OAuth apps)", description, `money: false`, default off, env both), `packages/contracts/src/ops-catalogue.ts` (`developers.view` "See developer apps and their details", `developers.manage` "Approve, reject, suspend and restore developer apps", group with the other platform permissions, `sensitive: true` for manage), `packages/contracts/src/public-api/limits.ts` (`oauth_apps` 1/5/10), `packages/contracts/src/public-api/reads.ts` (`app.authorization.revoked` in `PUBLIC_API_EVENT_TYPES`, its object schema), `packages/contracts/src/public-api/scopes.ts` (plain words per scope, the board's A6 text, exported as `SCOPE_WORDS`)
- Test: `packages/contracts/test/public-api-oauth.test.mjs`

**Interfaces (produced):** `OAUTH_CLIENT_ID` (`app_` + 24 base62), `OAUTH_TOKEN_PREFIX = { access: 'tm_oat_', refresh: 'tm_ort_', secret: 'tm_cs_' }`; `oauthAppInputSchema` (name ≤ 40, logo upload id or null, kind, website, privacyUrl, redirectUris ≤ 10, returnUrls ≤ 10, scopes ≥ 1, webhookUrlTest, webhookUrlLive, description ≤ 1,000); `validateRedirectUri(uri, { allowLocalhost })` returning a board error word (https, localhost-only-test, fragment, userinfo); `authorizeQuerySchema` (`response_type=code`, `client_id`, `redirect_uri`, `scope` space-separated, `state` 1–500, `code_challenge` 43–128 base64url, `code_challenge_method=S256`, `mode=test|live`); `tokenRequestSchema` (discriminated on `grant_type`: `authorization_code` with `code`, `redirect_uri`, `code_verifier`; `refresh_token` with `refresh_token`); `tokenResponseSchema` (RFC 6749: `access_token`, `token_type: 'Bearer'`, `expires_in: 3600`, `refresh_token`, `scope`, plus `account: 'acct_…'`, `mode`); `OAUTH_ERRORS` (RFC codes) and the public API codes `APP_SUSPENDED`, `APP_NOT_REVIEWED`, `GRANT_REVOKED`, `APP_LIMIT_REACHED`; `appReviewState: 'draft'|'under'|'rejected'|'reviewed'|'suspended'`.

- [ ] Failing tests: every board A2 error case gives the board's words (`http://books.example.com` → https; `http://localhost:4000/hooks` on live → localhost-only-test; `#done` → fragment); 11 redirect URIs refused; `code_challenge_method=plain` refused; `scope` with an unknown name refused; `OPS_PERMISSIONS` has both new permissions; `FEATURE_SWITCHES` has `oauth_apps` default off; limits defaults 1/5/10; `PUBLIC_API_EVENT_TYPES` has 8 entries.
- [ ] Implement; pass; commit.

### Task 2: Migration `0174_oauth_apps` and schema

**Files:**

- Create: `packages/database/drizzle/0174_oauth_apps.sql` + journal entry (fresh `when` > 1797683960931)
- Modify: `packages/database/src/schema.ts`
- Test: `packages/database/test/integration/migration-0174.test.mjs`

Tables (all `uuid` ids, `public_id` unique, `created_at`):

- `oauth_apps`: `client_id` unique, `owner_user_id → users`, `name`, `logo_upload_id` null, `kind` (`server|public`), `website`, `privacy_url`, `redirect_uris text[]`, `return_urls text[]`, `scopes text[]`, `description`, `client_secret_hash` null (null for public apps), `previous_secret_hash` null, `previous_secret_until` null, `review_state` (check: the five states), `review_note` (developer's note), `review_reason` (staff's last reason), `reviewed_at`, `reviewed_by → users` null, `suspended_at`, `deleted_at`. Check: `kind = 'public'` ⇒ `client_secret_hash IS NULL`.
- `oauth_app_revisions`: `app_id`, the reviewed fields as proposed, `sent_at`, `decided_at`, `decision` (`approved|rejected`) null, `decided_by` null, `reason` null. At most one undecided revision per app (partial unique index).
- `oauth_grants`: `app_id`, `user_id`, `mode` (`test|live`), `scopes text[]`, `created_at`, `last_used_at`, `revoked_at`, `revoked_reason` (`user|app|reuse|deleted|suspended`). Partial unique `(app_id, user_id, mode) WHERE revoked_at IS NULL`.
- `oauth_codes`: `code_hash` unique, `grant_id`, `redirect_uri`, `code_challenge`, `scopes text[]`, `expires_at` (10 min), `used_at`.
- `oauth_tokens`: `grant_id`, `kind` (`access|refresh`), `token_hash` unique, `expires_at`, `used_at` (refresh only: set on rotation), `replaced_by` null, `revoked_at`. Index `(grant_id) WHERE revoked_at IS NULL`.
- `developer_limits`: drop and re-add the `developer_limits_name` check with `oauth_apps`.
- `api_request_log`, `api_idempotency_keys`, `api_checkouts`, `dev_test_checkouts`: `key_id` → nullable, add `grant_id uuid null → oauth_grants`, check `num_nonnulls(key_id, grant_id) = 1`; indexes on `grant_id` where the `key_id` ones exist. `api_idempotency_keys` uniqueness: keep `(key_id, idem_key)`, add `(grant_id, idem_key)`.
- `webhook_endpoints`: add `app_id uuid null → oauth_apps`; unique `(app_id, mode) WHERE app_id IS NOT NULL AND deleted_at IS NULL`.

- [ ] Failing migration test: create an app, grant, code, tokens; a second active grant for the same (app, user, mode) refused; a row with both or neither of `key_id`/`grant_id` refused; `developer_limits` accepts `oauth_apps`; a public app with a secret hash refused; existing rows (key-only) still valid after the migration (load a fixture before, read after).
- [ ] Implement; check the migration runs on lane DB (`drizzle-migration-timestamps` rule: journal order); commit.

### Task 3: Database operations

**Files:**

- Create: `packages/database/src/operations/oauth-apps.ts`, `packages/database/src/operations/oauth-grants.ts`
- Modify: `packages/database/src/operations/webhooks.ts` (app endpoints, Task 8), `packages/database/src/index.ts`
- Test: `packages/database/test/integration/oauth-apps.test.mjs`, `oauth-grants.test.mjs`

**Interfaces:** `createOAuthApp(db, ownerId, input, plan)` (counts against `oauth_apps`, `APP_LIMIT_REACHED`; returns the secret once for server apps), `updateOAuthApp` (reviewed fields → revision when reviewed, else in place), `rollOAuthAppSecret(db, appId, { keepOldFor: '24h' | 'now' })`, `deleteOAuthApp` (revokes grants with `deleted`, queues revoked events, soft delete), `sendForReview`, `decideReview(db, { appId, staffId, decision, reason })`, `suspendApp` / `restoreApp`, `listOwnerApps`, `listReviewQueue(filter)`, `findAppByClientId`; `startGrant(db, { app, userId, mode, scopes })` (reuse or widen), `issueCode`, `redeemCode(db, { code, redirectUri, verifier, clientId })`, `refresh(db, { token, clientId })`, `findAccessToken(db, hash)` → `{ grant, app }`, `revokeGrant(db, grantId, reason)`, `listUserGrants(db, userId)`, `touchGrant(db, grantId, now)` (last use, at most once a minute).

- [ ] Failing tests: limit counts only undeleted apps; reviewed-field edit on a reviewed app creates a revision and leaves the live values; approving the revision copies it; code redeemed twice → second fails AND the first redemption's tokens are revoked; wrong verifier fails without using the code; refresh rotates, old refresh reused → grant revoked, `app.authorization.revoked` queued with `reuse`; suspended app's tokens not found; revoke queues one event per grant; widening scopes keeps the grant id.
- [ ] Implement; pass; commit.

### Task 4: Token and revoke endpoints (public app)

**Files:**

- Create: `apps/api/src/public/oauth.controller.ts` (`POST /oauth/token`, `POST /oauth/revoke`), `apps/api/src/public/oauth-client.ts` (client authentication)
- Modify: `apps/api/src/public/public-api.module.ts`, `apps/api/src/public/openapi.ts` (document both)
- Test: `apps/api/test/public/oauth-token.test.mjs`

Form-encoded bodies (RFC 6749), JSON answers, `Cache-Control: no-store`. Both answer 404 while `oauth_apps` is off. Server apps must authenticate (Basic or form `client_secret`, constant-time hash compare, the previous secret accepted until `previous_secret_until`); public apps must not send a secret. Rate limit: 60 a minute per client id and per address. Errors are RFC shapes (`invalid_grant`, `invalid_client`, `unsupported_grant_type`, `invalid_request`), never TipMe's error envelope, so OAuth libraries work.

- [ ] Failing tests: the full code → token → refresh → refresh-reuse story; wrong `redirect_uri` on exchange → `invalid_grant`; expired code; secret on a public app → `invalid_client`; revoke with an access or refresh token ends the grant and answers 200 even for unknown tokens (RFC 7009); switch off → 404.
- [ ] Implement; pass; commit.

### Task 5: Caller guard (keys and tokens), scopes, limits, request log

**Files:**

- Create: `apps/api/src/public/caller.ts` (`PublicCaller` type and `callerOf(request)`)
- Modify: `apps/api/src/public/guards.ts` (`ApiKeyGuard` → `PublicCallerGuard`: `Bearer tm_oat_…` resolves a token, anything else the key path as today), `access.ts` (rules read `caller.scopes`, `caller.kind`: OAuth callers count as secret-kind with their scopes), `rate-limit.ts` + `rate-keys.ts` (app windows, decision 13), `request-log.service.ts` (`grant_id`), `idempotency.ts`, every controller listed above (`request.apiKey` → `request.caller`), `live-checkouts.service.ts` (`grant_id` on checkouts, return URLs from the app's list), `apps/api/src/public/errors.ts` (new codes)
- Test: `apps/api/test/public/caller-guard.test.mjs` plus the existing public API tests unchanged

Token checks in order: switch `oauth_apps` on (else `UNAUTHORIZED` as an unknown key would), token found and unexpired, grant not revoked (`GRANT_REVOKED`), app not suspended (`APP_SUSPENDED`), app not deleted, unreviewed app and grant user ≠ owner in live (`APP_NOT_REVIEWED`; cannot normally happen since authorize refuses it, but approval can be withdrawn), mode matches the host route. Then `touchGrant`.

- [ ] Failing tests: one per Review Focus 1 case; a token for user A reads A's tips and never B's; a token without `tips.messages:read` gets no messages (same as a key); API checkouts made by a token carry `grant_id` and the app's return URLs; the request log row shows the app's client id where it showed the key; app limit 60/600 enforced per app across grants; every existing key test passes untouched.
- [ ] Implement; pass; commit.

### Task 6: Authorize API (main API) and the consent page (web)

**Files:**

- Create: `apps/api/src/developer-apps/oauth-authorize.controller.ts` (`GET /v1/oauth/authorize/check` and `POST /v1/oauth/authorize/decide`, `SessionGuard` + `CsrfGuard` on decide, an `OAuthAppsOpenGuard` reading the switch), `apps/web/src/app/oauth/authorize/page.tsx` + `consent-view.tsx`
- Modify: `apps/web/src/lib/safe-next.ts` (allow `/oauth/authorize` with its query), `apps/web/src/lib/security-headers.ts` (no change expected: the consent page keeps `frame-ancestors 'none'`; a test proves it)
- Test: `apps/api/test/oauth-authorize.test.mjs`, `apps/web/test/safe-next.test.mjs`, `tests/e2e/oauth-consent.spec.ts`

`check` takes the raw query and answers one of: `{ view: 'bad' }` (decision 8, no redirect data), `{ view: 'signin' }`, `{ view: 'blocked' | 'suspended', back?: url }`, `{ view: 'auto', redirect }` (decision 7), `{ view: 'ask', app: { name, logo, website, verified, reviewed }, scopes: [{ id, isNew }], mode, own }`. `decide` (`allow | cancel`) re-runs the check (nothing trusted from the page), then issues the code or the `access_denied` redirect, and answers `{ redirect }`; the page navigates with `location.assign`. The page is TipMe-owned public poster style (A6): logo-only header, footer pinned, Allow/Cancel equal and sticky on phones, every state on the board including loading.

- [ ] Failing tests: each board A6 state from its query; `redirect_uri` variants (trailing slash, extra query, fragment, port, case) are `bad`; signed-out → sign-in link whose `next` is the exact request and `safeNext` keeps it; `safeNext('/oauth/authorize?client_id=…')` kept, `//evil.example/oauth/authorize` refused; Cancel → `error=access_denied&state=…`; decide without CSRF → 403; a decision for an app suspended between check and decide → `suspended`; e2e: 390 px no sideways scroll, axe clean, buttons visible without scrolling on a phone.
- [ ] Implement; pass; commit.

### Task 7: Developers → Apps screens (A1–A4) and dashboard API

**Files:**

- Create: `apps/api/src/developer-apps/apps.controller.ts` (`/v1/me/developer/apps` CRUD, roll secret, send for review, webhook secrets; `DeveloperOpenGuard` (`apps/api/src/developer-webhooks/developer-open.guard.ts`), `OAuthAppsOpenGuard`, `SessionGuard`, `CsrfGuard` on writes), `apps/web/src/components/dashboard-poster/developers/apps/{apps-list.tsx,app-settings.tsx,app-credentials.tsx,app-review.tsx,app-head.tsx}`, `apps/web/src/app/dashboard/developers/apps/{page.tsx,new/page.tsx,[appId]/page.tsx}`, logo upload via the existing upload path (square, ≥ 256 px, ≤ 1 MB, PNG/JPG/WebP)
- Modify: `components/dashboard-poster/developers/parts.tsx` (`TABS` gains `a1` "Apps" before `b1`, hidden while `oauth_apps` is off), the overview answer (`oauthApps: boolean`)
- Test: `apps/api/test/developer-apps.test.mjs`, `tests/e2e/dashboard-developers-apps.spec.ts`

Board states: A1 one/many/empty/limit Free, Pro, Business Pro/loading/error; A2 edit/new/fields marked/browser-or-phone/saved (to review)/delete confirm (type the name); A3 server/reveal once with `useRevealHold` (copy before close, "Close without copying?")/copied/ask/roll (keep 24 h or stop now)/public app; A4 draft/send (note ≤ 1,000)/under/rejected with reason/reviewed/changes waiting/suspended. App earnings tab and App fee field are the board's "Coming later" only.

- [ ] Failing tests: limit reached → `APP_LIMIT_REACHED` and the board's slip; secret shown once (second read has only last 4); a reviewed app's scope change shows "Changes waiting for review" and the live scopes are unchanged; delete needs the typed name; e2e per screen: words match the board, 390 px no sideways scroll, axe clean, footer pinned on short pages.
- [ ] Implement; pass; commit.

### Task 8: App webhooks (scope-filtered) and `app.authorization.revoked`

**Files:**

- Modify: `packages/database/src/operations/webhooks.ts` (`fanOutWebhookEvents`: after user endpoints, app endpoints of the mode whose app has an active grant for the event's user; per event type the needed scope: `tip.*` → `tips:read`, `payout.*` → `payouts:read`, `checkout.*` → `checkouts:write` and only checkouts made by that grant, `app.authorization.revoked` → always, to that app only; body rendered per grant with the grant's scopes and `withMessages: false`, frozen at fan-out as today), the event renderer (`account: 'acct_…'` in every app body), `apps/api/src/developer-webhooks` sender (unchanged signing, the app endpoint's secret)
- Test: `packages/database/test/integration/webhooks-apps.test.mjs`

- [ ] Failing tests: a `tip.paid` for a user whose grant lacks `tips:read` queues nothing to the app; with `tips:read` the body has `supporter_name` and no message; `payout.paid` needs `payouts:read`; a checkout made by a key does not go to the app; a revoked grant stops deliveries for events after the revoke; `app.authorization.revoked` goes only to that app; the owner's own endpoints get exactly what they got before (snapshot of an existing test).
- [ ] Implement; pass; commit.

### Task 9: Settings → Connected apps (A5)

**Files:**

- Create: `apps/api/src/developer-apps/connected-apps.controller.ts` (`GET /v1/me/connected-apps`, `POST /v1/me/connected-apps/{grant}/revoke`; session + CSRF; only while `oauth_apps` is on), `apps/web/src/app/dashboard/settings/sections/connected-apps.tsx`
- Modify: settings section list (after Security)
- Test: `apps/api/test/connected-apps.test.mjs`, `tests/e2e/settings-connected-apps.spec.ts`

Board states: list (live and test, Test tag)/revoke confirm/revoked/suspended app (Remove)/empty/loading/error. Permissions in the consent screen's words, private ones with the lock.

- [ ] Failing tests: a user sees only their grants; revoke ends tokens (the next API call answers `GRANT_REVOKED`) and queues the event; Remove on a suspended app hides it; e2e: words, 390 px, axe, footer pinned on empty.
- [ ] Implement; pass; commit.

### Task 10: Ops App review (A7–A8)

**Files:**

- Create: `apps/api/src/ops/developer-apps.controller.ts` (`GET /ops/developers/apps?state=&q=`, `GET /ops/developers/apps/{id}`, `POST …/{id}/approve|reject|suspend|restore`; `developers.view` to read, `developers.manage` to act, `@FreshCode()` as other Ops writes, audited in `audit_events` with staff id and reason), a server-side check that the website and privacy URLs answer (one fetch each, webhook safety rules: no private addresses, no redirects, 10 s) and that each redirect URI's registrable domain matches the website's, shown as tags; `apps/web/src/app/ops/developers/apps/{page.tsx,poster-apps.tsx}`, `apps/web/src/components/ops/developers-tabs.tsx` (one tab now; step 10 adds four)
- Modify: `apps/web/src/lib/ops-poster.ts` (`['/ops/developers', 'Platform']` before `/ops/switches`, scene colour), mail templates (rejected, suspended, approved: plain words, the reason word for word)
- Test: `apps/api/test/ops-developer-apps.test.mjs`, `tests/e2e/ops-developer-apps.spec.ts`

Board states: A7 waiting/empty/suspended filter/view-only/loading/error; A8 detail/holding/reject reason/reviewed/suspend reason/restore reason/view-only. Owner shown as handle and plan, never email. Restoring brings grants back only if they were cut by the suspension (`revoked_reason = 'suspended'` → clear; tokens that expired stay expired).

- [ ] Failing tests: view-only staff can read and gets 403 on every action; reject and suspend need a reason (≤ 500); suspend revokes every token at once and expires open checkouts; approve sets `reviewed`, `reviewed_by`, `reviewed_at`; each action writes one audit row and one email (stubbed mail); e2e: Platform → Developers → Apps, hold-to-act with keyboard, 390 px, axe.
- [ ] Implement; pass; commit.

### Task 11: Docs, OpenAPI, sandbox check, PR

- [ ] Docs site: update the existing `apps/docs/content/docs/guides/connect-with-tipme.mdx` (today a "Coming soon" page) to match what was built (register, authorize URL, PKCE, token, refresh rotation, revoke, scopes in plain words, test vs live, review, webhook bodies follow scopes, errors), behind a "Not open yet" callout until the owner turns `oauth_apps` on; API reference gains `/oauth/token`, `/oauth/revoke` and the bearer-token security scheme.
- [ ] `pnpm api:openapi --check` and the public OpenAPI check pass after regenerating.
- [ ] On staging with `developer_api`, `developer_test_mode` and `oauth_apps` on: register a test app, connect a second account in test mode, read its test tips, receive a test webhook, revoke from Settings, see `app.authorization.revoked` arrive. No live payment; no call to the payment partner.
- [ ] Touched unit/integration tests, web and API typecheck, lint, the new e2e specs on lane 8 once each; record commands and results. Search the build output for the payment partner's name (none).
- [ ] Draft PR to `dev`: decisions 1–17 and which board defaults the owner confirmed, screenshots (phone + desktop) per the PR screenshot rule, the migration number, the note for step 10.

## Left to the builder

- Whether the consent page renders on the server with the `check` answer (preferred: no flash of the wrong state) or as a client fetch with the board's loading state.
- The exact Redis key names for app windows (follow `rate-keys.ts`).
- Logo storage path (follow the existing cover/photo upload; no new bucket).
- How the request log shows a token call (client id and app name where the key name shows), as long as no token text is stored.
- Whether `app.authorization.revoked` is written to the events table (and so visible in `GET /v1/events` for the app) or queued straight to the app endpoint; either way only that app ever sees it.
