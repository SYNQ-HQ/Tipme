# Public API step 10 (Ops screens and secret scanning) Implementation Plan

**Approval:** owner approved the boards (artifact WuaZC9HXBo6ezBisVDKGG3 v1797708113-e55b) with all defaults on 20 Dec 2026 ("approved with defaults, build").

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can see the public API's health in Ops (Developers overview), find any key by its start and last four and revoke it with a reason (Key lookup), change a plan's API limits with a second person (Limits, serious action `developer_limits.change`), and see every leaked key (Leak alerts); and a GitHub secret scanning partner endpoint on the public host revokes a leaked live secret key the moment GitHub reports it and emails its owner.

**Approval:** board `#/ops-developers` (O1–O4) in artifact WuaZC9HXBo6ezBisVDKGG3, version 1797707586-a911, proposed 19 Dec 2026, **not yet approved**. Build only after the owner approves the board and answers (or accepts the defaults of) its 14 questions. Each question's default is written into the tasks below; a different answer changes the named task only.

**Architecture:** Three pieces. (1) A GitHub endpoint on the public Nest app (`open.usetipme.xyz`): raw body, ECDSA P-256 signature checked against GitHub's published keys (fetched and cached), each reported token checked by shape and checksum before any database read, then by hash; a found live secret key is revoked in the same transaction that records the alert and queues the owner's email. (2) Ops API routes under `v1/ops/developers` in the app API, reading the request log, live checkouts, webhook endpoints and the new alerts table; Key lookup's revoke is a one-person audited action with a fresh code; Limits changes go through `requestSeriousAction` exactly like `plan_fees.change`. (3) Four Ops poster pages under `/ops/developers`, drawn as O1–O4.

**Tech Stack:** NestJS (app API and public app), Drizzle/Postgres (one migration), `@tipme/contracts` (zod 4), `node:crypto` (`verify` with `sha256` on DER ECDSA signatures, no new package), Next.js 16 Ops poster pages, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Ops screens and permissions", "Abuse and security" key leaks, "Limits by plan", build order 10). Board: route `#/ops-developers`. Previous plans: `2026-12-16-public-api-step1-foundations.md` (key format, `PublicAccess`, guards), `2026-12-18-public-api-step6a-dashboard-api.md` (request log reads, roll chains), the step 8 OAuth plan (owns `developers.view`, `developers.manage`, the `oauth_apps` switch, App review; this plan merges after it).

## What the code does today (checked 19 Dec 2026 on `dev`, e8712be91)

- **Keys** (`packages/contracts/src/public-api/keys.ts`): `tm_{test|live}_{sk|pk}_` + 43 base62 + 6-character CRC-32 checksum; `parseApiKey(text)` returns `{ mode, kind, last4 }` or null with no database read. `api_keys` stores `secret_hash` (SHA-256, unique), `last4`, `public_id` (`key_` + 24 base62), `revoked_at`, `expires_at` (roll overlap), `paused_until` (card testing). `hashApiKey`, `findApiKeyByHash`, `revokeApiKey(db, publicId, userId)` (owner only) in `packages/database/src/operations/api-keys.ts`.
- **Browser leak mail:** `KeyLeakAlerts.secretKeyInBrowser` (`apps/api/src/public/key-leak-alerts.ts`) queues `api_key_used_in_browser` once a day per key (Redis mark + mail dedupe key). Nothing is recorded for staff.
- **Limits:** table `developer_limits (plan, name, value, reason, changed_at, changed_by)`, check bounds 1–1,000,000, names = `DEVELOPER_LIMIT_NAMES` (8). `developerLimits(db, plan)` merges stored rows over `DEVELOPER_LIMIT_DEFAULTS`. `PublicLimits` (`apps/api/src/public/rate-limit.ts`) caches an account's limits 60 s per process. No Ops screen or action exists.
- **Request log:** `api_request_log (at, key_id, user_id, mode, method, route, status, request_id, duration_ms)`, 30 days; indexes `(user_id, mode, at desc, id desc, status)` and `(at)`.
- **Webhook endpoints:** `failing_since`, `disabled_at`, `disabled_reason` on `webhook_endpoints`.
- **Serious actions:** `acting<…>({ name, permission, target, current, describe, act })` in `packages/database/src/operations/serious-actions-registered.ts`; `requestSeriousAction` + `pendingOr` + `@FreshCode()` in `apps/api/src/ops/plan-fees.controller.ts`. Giving adds its actions from its own copy file (`giving-route-copy.ts`) spread into `SERIOUS_ACTIONS` in `ops-catalogue.ts`.
- **Public app:** `bodyParser: false`, then `app.useBodyParser('json', { limit: '16kb' })` (`apps/api/src/public/public-app.factory.ts`); every controller must carry `PublicAccess` or be `HealthController` (`accessRuleOf` in `public/guards.ts`, fail closed).
- **Ops nav:** `GROUP_OF` in `apps/web/src/lib/ops-poster.ts` (`/ops/switches` etc. under `Platform`).
- Latest migration on dev: `0173_tip_link_tags`. Step 8 takes `0174`. (20 Dec 2026: dev now ends at `0175_oauth_apps`, after step 13's `0174_changelog_developer_text`; this plan's migration is `0176`.)

## Global Constraints

- Copy the O1–O4 boards exactly (words, order, scenes: O1 ink, O2 purple, O3 lilac, O4 base). Where the board is silent, the smallest call, listed in the PR body.
- Never log, store, echo or email a whole key. The GitHub feedback uses `token_hash` (SHA-256 hex of the token), never `token_raw`. Ops never receives a whole key: the browser refuses to send one.
- Never name the payment partner. Nothing here implies partner, legal or regulatory approval.
- Permissions `developers.view` and `developers.manage` come from step 8; this plan adds none. New serious action: `developer_limits.change` only (`developer_app_rate.change`, `app_fee_cap.change` belong to step 9).
- Migration `0176_developer_key_alerts` with a journal `when` later than 0175's (1797737897045; updated 20 Dec 2026: step 13 took 0174 and step 8 took 0175). Numbers are re-chained at merge time if another branch lands first (renumber AND re-timestamp). Never edit 0001–0175.
- The GitHub endpoint works whatever the `developer_api` and `developer_test_mode` switches say: a leaked key must stop even while the API is closed.
- Checks once each: touched unit and integration tests, API and web typecheck, lint, the new e2e spec, `pnpm api:openapi --check` and the public OpenAPI check (the GitHub route is excluded from the public document).
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`.

## Decisions this plan makes (board defaults)

1. Ops place: Platform → Developers (`/ops/developers`, `/keys`, `/limits`, `/alerts`; step 8's `/apps` is the fifth tab).
2. `developers.view` reads every page here; revoking and limit changes need `developers.manage`.
3. Staff revoke: one person, reason required (`leaked` | `abuse` | `other` + text 1–500), `@FreshCode()`, audited (`api_key.staff_revoke`), not a serious action. The owner is always emailed (`api_key_revoked_by_staff`, reason text included).
4. Lookup: `{ start: 'tm_live_sk_' | 'tm_live_pk_' | 'tm_test_sk_' | 'tm_test_pk_', last4: /^[0-9A-Za-z]{4}$/ }` or `{ keyId: /^key_[0-9A-Za-z]{24}$/ }`; at most 20 matches. The page clears any input containing `tm_(test|live)_(sk|pk)_` followed by 10 or more characters and does not send it.
5. `developer_limits.change`: payload `{ plan, name, value: number | null, confirmLargeChange?: true }`, `null` = back to the default (delete the row); permission `developers.manage`; pinned on the value in force (stale if it changed while waiting); a new value below half of the current one needs `confirmLargeChange`.
6. GitHub: only `tm_live_sk_` and `tm_test_sk_` patterns are enrolled. Found live secret key (working or in its roll overlap) → revoked now; found test secret key → kept; both emailed (`api_key_leaked`) and recorded. Publishable or unknown tokens: no action.
7. Feedback per token: `true_positive` when it matches a key TipMe made (any state), else `false_positive`.
8. Browser refusals also become alerts (kind `browser`), at most one per key per UTC day.
9. Alerts kept one year (purged by the public app's existing daily sweep); "Mark handled" is one person, audited, optional note ≤ 500.
10. Overview: windows `24h` | `7d`, mode `live` | `test`; counted again at most once a minute (Redis, 60 s).

## Review Focus

1. A GitHub batch with the same token twice, or GitHub sending the same batch again, records one alert and one email per key and location (Task 3: replay test).
2. A request whose body was re-serialised, or signed with a key id GitHub no longer lists, is refused 401 without any database read (Task 2: re-serialised body fails; unknown id refetches once, then 401).
3. A token that fails the checksum, or a publishable key, never reaches `findApiKeyByHash` (Task 3: spy on the lookup).
4. Two staff changing the same limit: the second request goes stale when the first is approved (Task 5: stale test).
5. A 7-day overview on a busy request log stays one indexed range scan (Task 4: `EXPLAIN` asserts the `(at)` index and the 60 s cache is hit on the second call).

---

### Task 1: Contracts and migration

**Files:**

- Create: `packages/contracts/src/developer-ops.ts` (export from `index.ts`), `packages/contracts/src/developer-ops-copy.ts` (serious action list, words, permission, as `giving-route-copy.ts`), `packages/database/drizzle/0176_developer_key_alerts.sql` + journal entry
- Modify: `packages/contracts/src/ops-catalogue.ts` (spread `DEVELOPER_OPS_SERIOUS_ACTIONS`, `…_WORDS`, `…_PERMISSIONS`), `packages/database/src/schema.ts` (`developerKeyAlerts`; `api_keys.revoked_by uuid null → users.id`, `api_keys.revoked_reason text null`)
- Test: `packages/contracts/test/developer-ops.test.mjs`, `packages/database/test/integration/migration-0176.test.mjs`

**Interfaces (produced):**

- `KEY_LOOKUP_STARTS`, `opsKeyLookupQuerySchema` (decision 4), `looksLikeWholeKey(text: string): boolean`
- `opsKeyRevokeSchema = { reason: 'leaked'|'abuse'|'other', note: string(1..500) }`
- `opsDeveloperOverviewQuerySchema = { window: '24h'|'7d', mode: 'live'|'test' }`, type `OpsDeveloperOverview` = `{ calls, errors, errorRateBps, liveKeysWorking, topKeys: OpsKeyRow[] (≤10), topApps: OpsAppRow[] (≤10, [] until step 8's tables exist), failingEndpoints: OpsEndpointRow[] (≤10), alerts: { notHandled, last30Days }, countedAt }`
- `OpsKeyRow = { keyId, name, start, last4, mode, kind, ownerHandle | null, calls, errors, checkouts, paid, paused: boolean, state: 'working'|'paused'|'revoked'|'expired', madeAt, lastUsedAt }`
- `opsDeveloperLimitsChangeSchema` (decision 5), `OpsDeveloperLimits = { plans: Record<DeveloperPlan, { name, value, default, changed: boolean }[]>, history: {...}[], waitingRequestId }`
- `KEY_ALERT_KINDS = ['github','browser']`, `KEY_ALERT_OUTCOMES = ['revoked','kept_test','already_revoked','refused_browser']`, `OpsKeyAlert`
- `DEVELOPER_LIMITS_CHANGE = 'developer_limits.change'` with words "Change an API limit for a plan" and permission `developers.manage`
- Table `developer_key_alerts`: `id uuid pk`, `key_id uuid not null → api_keys.id`, `kind text` (check in kinds), `outcome text` (check), `source text null` (GitHub's `source`, ≤ 40), `url text null` (≤ 2,048, https only, check), `dedupe text not null`, `owner_emailed boolean not null`, `found_at timestamptz not null default now()`, `handled_at`, `handled_by → users.id`, `handled_note text null (≤ 500)`; unique `(key_id, dedupe)`; index `(found_at desc)`; partial index `(found_at) where handled_at is null`.

- [ ] Failing tests: lookup schema accepts `{ start: 'tm_live_sk_', last4: 'x9Qa' }` and `{ keyId: 'key_' + 24 base62 }`, refuses `last4: 'x9Q'`, `'x9Q!'`, both forms at once; `looksLikeWholeKey` true for a `formatApiKey` result and for a key with a broken checksum, false for `'tm_live_sk_'` and `'x9Qa'`; limits change schema refuses `value: 0`, `1_000_001`, an unknown name or plan, and accepts `value: null`; `SERIOUS_ACTION_PERMISSIONS['developer_limits.change'] === 'developers.manage'`; the migration test creates and reads an alert row, refuses a second `(key_id, dedupe)`, refuses `url: 'http://…'`.
- [ ] Implement; `pnpm --filter @tipme/database db:generate` only to check the journal (hand-written SQL, as 0173); pass; commit.

### Task 2: GitHub signature check

**Files:**

- Create: `apps/api/src/public/github-keys.ts` (`GithubScanningKeys`), `apps/api/src/public/github-signature.ts`
- Modify: `apps/api/src/config.ts` (`GITHUB_SECRET_SCANNING_KEYS_URL`, default `https://api.github.com/meta/public_keys/secret_scanning`; optional `GITHUB_SECRET_SCANNING_TOKEN`, sent as `Authorization: Bearer` only to that URL to avoid GitHub's rate limit)
- Test: `apps/api/test/github-signature.test.mjs`

**Interfaces (produced):** `verifyGithubSignature(rawBody: Buffer, signatureB64: string, publicKeyPem: string): boolean` (`crypto.verify('sha256', rawBody, { key: pem, dsaEncoding: 'der' }, Buffer.from(sig, 'base64'))`, false on any throw); `GithubScanningKeys.keyFor(id: string): Promise<string | null>` — fetched list `{ public_keys: [{ key_identifier, key, is_current }] }` cached 24 h in process; an unknown id refetches at most once a minute; fetch timeout 5 s.

- [ ] Failing tests (an EC P-256 pair made with `generateKeyPairSync('ec', { namedCurve: 'prime256v1' })`): a good signature over the exact bytes passes; the same JSON re-serialised with other spacing fails; a signature from another key fails; garbage base64 fails without throwing; `keyFor` with a stub fetch caches (one fetch for two calls), refetches once for an unknown id, and returns null when the second fetch still lacks it; a fetch error returns null.
- [ ] Implement; pass; commit.

### Task 3: The partner endpoint

**Files:**

- Create: `apps/api/src/public/github-secret-scanning.controller.ts` (`POST /github/secret-scanning`), `packages/database/src/operations/key-leaks.ts`, mail type `packages/mail/src/templates/types/api-key-leaked.ts` (+ registry)
- Modify: `apps/api/src/public/public-app.factory.ts` (mount `express.raw({ type: '*/*', limit: '1mb' })` on that path **before** the JSON parser), `apps/api/src/public/guards.ts` (`accessRuleOf` returns null for this controller as for `HealthController`; no key guard, no switch), `apps/api/src/public/public-api.module.ts`, `apps/api/src/public/openapi.ts` (exclude the route)
- Test: `apps/api/test/integration/github-secret-scanning.test.mjs`, `packages/database/test/integration/key-leaks.test.mjs`

**Interfaces:**

- Consumes: Task 1 table and kinds; Task 2 `verifyGithubSignature`, `GithubScanningKeys`.
- Produces: `recordGithubLeak(db, sealing, { token: string, source: string | null, url: string | null, now }): Promise<'true_positive' | 'false_positive'>`; mail `api_key_leaked` data `{ name, mode, last4, revoked: boolean, url: string | null }` (owner's verified address only, dedupe `api_key_leaked:<key uuid>:<dedupe>`).

Flow: missing headers → 401; `keyFor(id)` null or bad signature → 401 (nothing read); body not a JSON array of objects with string `token`, or > 1,000 items → 400; for each item: `parseApiKey(token)` null or kind `publishable` → `false_positive`/no action (publishable that parses: `true_positive` only if found, still no action); else `hashApiKey` → `findApiKeyByHash`; none → `false_positive`; found → one transaction: insert alert `ON CONFLICT (key_id, dedupe) DO NOTHING` (dedupe = `github:` + SHA-256 hex of `url ?? ''`), and only when inserted: live and working or in roll overlap → `revoked_at = now`, `revoked_reason = 'github'`, outcome `revoked`; live already revoked/expired → `already_revoked`, no mail; test → `kept_test`; queue mail unless `already_revoked`. Answer 200 `[{ token_hash, token_type, label }]` (`token_type` echoes GitHub's `type`). Logs carry only key public ids and counts.

- [ ] Failing tests: signed fixture with a working live key → key revoked, one alert `revoked`, one mail, label `true_positive`; same batch again → still one alert, one mail; a test key → not revoked, alert `kept_test`, mail; rolled-out key in overlap → revoked; a checksum-broken token and a random string → `false_positive` and `findApiKeyByHash` never called (spy); unsigned or wrongly signed → 401 and zero queries; works with `developer_api` and `developer_test_mode` both off; a 600 KB body is accepted, 1.1 MB → 413; the response and logs never contain the raw token; the public OpenAPI document has no `/github` path.
- [ ] Implement; pass; commit.

### Task 4: Browser refusals become alerts; overview reads

**Files:**

- Modify: `apps/api/src/public/key-leak-alerts.ts` (after the mail is queued, `recordBrowserLeak`), `packages/database/src/operations/key-leaks.ts`
- Create: `packages/database/src/operations/developer-ops.ts`, `apps/api/src/ops/developers.controller.ts` (`GET v1/ops/developers/overview`, `GET v1/ops/developers/alerts`, `POST v1/ops/developers/alerts/:id/handled`), register in `ops.module.ts`
- Test: `packages/database/test/integration/developer-ops.test.mjs`, `apps/api/test/integration/ops-developers.test.mjs`

**Interfaces (produced):** `recordBrowserLeak(db, { keyUuid, now })` (dedupe `browser:<UTC date>`, outcome `refused_browser`, `owner_emailed: true`); `developerOverview(db, { window, mode, now }): Promise<OpsDeveloperOverview>`; `listKeyAlerts(db, { handled?: boolean, before?: string, limit: 50 })`; `markKeyAlertHandled(db, { id, staffUserId, note, now })` (audit `api_key_alert.handled`).

- [ ] Failing tests: overview counts only the asked mode and window (rows at the edges), error = status ≥ 400, top keys ordered by calls with owner handle, checkouts and paid from `api_checkouts` (test mode: `dev_test_checkouts`), paused flag from `paused_until > now`, failing endpoints = `failing_since` or `disabled_at` set (newest 10); `topApps` is `[]` when step 8's app table is empty; a second call within 60 s hits the Redis cache; `EXPLAIN` of the window scan uses `api_request_log_at`; routes refuse without `developers.view` (403) and handle-marking without `developers.manage`; a browser refusal twice in a day → one alert.
- [ ] Implement; pass; commit.

### Task 5: Key lookup, staff revoke, `developer_limits.change`

**Files:**

- Modify: `packages/database/src/operations/api-keys.ts` (`findKeysForStaff`, `staffRevokeApiKey`), `packages/database/src/operations/serious-actions-registered.ts` (`developerLimitsChange`, registered), `apps/api/src/ops/developers.controller.ts` (`GET keys`, `POST keys/:keyId/revoke`, `GET limits`, `POST limits`); mail `api-key-revoked-by-staff.ts`; `apps/api/src/public/rate-limit.ts` unchanged (60 s cache is the documented delay)
- Create: `packages/database/src/operations/developer-limits.ts` (`setDeveloperLimit`, `developerLimitHistory` from the audit log)
- Test: `packages/database/test/integration/developer-limits.test.mjs`, `apps/api/test/integration/ops-developers.test.mjs` (extend)

**Interfaces:**

- Produces: `findKeysForStaff(db, query): Promise<OpsKeyRow[]>` (≤ 20, newest first); `staffRevokeApiKey(db, sealing, { keyId, staffUserId, reason, note, now }): Promise<'revoked' | 'already'>` (sets `revoked_at`, `revoked_by`, `revoked_reason`, audit `api_key.staff_revoke`, queues `api_key_revoked_by_staff` with `{ name, mode, last4, note }`); `setDeveloperLimit(tx, { plan, name, value: number | null, staffUserId, reason, now })`.
- Serious action: `name: DEVELOPER_LIMITS_CHANGE`, `permission: 'developers.manage'`, `target: (p) => 'developer_limits:' + p.plan + ':' + p.name`, `current` = value in force, `describe` = "Change Free calls a minute (live) from 60 to 120" (labels from contracts), refuses a cut below half without `confirmLargeChange` at request time and at act time.

- [ ] Failing tests: lookup by start + last4 finds keys of that mode and kind only, case-sensitive; by key id; 21 matches → 20; revoke needs fresh code, `developers.manage`, a note; revoking twice → second `already`, one mail; a revoked key answers `KEY_REVOKED` on the public API at once; limits change → pending, second person approves → row stored with `changed_by`, `reason`; acted alone when nobody else holds `developers.manage`; `value: null` deletes the row and defaults apply; two requests on the same limit → the second is stale after the first is approved; 600 → 30 without confirm → refused `DEVELOPER_LIMITS_CONFIRM_REQUIRED` (as `PLAN_FEES_CONFIRM_REQUIRED` in `plan-fee-rates.ts`).
- [ ] Implement; `pnpm api:openapi --check`; pass; commit.

### Task 6: Ops pages O1–O4

**Files:**

- Create: `apps/web/src/app/ops/developers/{page.tsx,poster-overview.tsx}`, `keys/{page.tsx,poster-keys.tsx}`, `limits/{page.tsx,poster-limits.tsx}`, `alerts/{page.tsx,poster-alerts.tsx}`, `apps/web/src/components/ops/developers-tabs.tsx` (sub-nav; if step 8 already created it, extend it), `apps/web/src/lib/ops-developers-api.ts`
- Modify: `apps/web/src/lib/ops-poster.ts` (`['/ops/developers', 'Platform']`, before `/ops/switches`)
- Test: `tests/e2e/ops-developers.spec.ts` (stubbed API, as `ops-businesses.spec.ts`), `apps/web/test/ops-developers.test.mjs` (`looksLikeWholeKey` wiring)

Build from `ops-poster-parts` (`PosterHead`, `GiantCount`, `OpsCard`, `OpsTable`, `PosterSheet`, `Tape`), hold-to-act and stamps as the existing poster pages. States per board: O1 busy/alert/7 days/closed/loading/error/no role; O2 empty/found/several/not found/whole key/paused/revoke reason/reason missing/fresh code/revoked/loading/error; O3 view/change/fields marked/big cut/back to default/waiting/approve/approved/acted alone/view only/loading; O4 list/detail/test key/handled/empty/loading/error.

- [ ] Failing e2e: Platform shows Developers; O1 numbers from the stub and the paused row in red; O2 typing a whole key shows the board's message and no request leaves (route spy); revoke flow needs a reason, then the fresh code, then shows REVOKED only after the stubbed 200; O3 change sends `{ plan, name, value, reason }` and shows the waiting note; O4 marks handled; each page without `developers.view` shows "Not part of your role"; 390 px no sideways scroll; axe clean; footer pinned on the short pages.
- [ ] Implement; pass; commit with screenshots for the PR (phone + desktop, pr-assets branch).

### Task 7: Runbook and enrolment kit

**Files:**

- Create: `docs/runbooks/github-secret-scanning.md`, `apps/api/scripts/github-scanning-fixture.mjs` (signs a sample batch with a local key so staging can be tested before enrolment)
- Modify: `apps/docs/content/docs/guides/api-keys.mdx` ("If a key leaks": GitHub revokes live secret keys found in public repositories; roll a test key yourself)

- [ ] Runbook: what to send GitHub (`secret-scanning@github.com`): type names `tipme_live_secret_key`, `tipme_test_secret_key`; regexes `tm_live_sk_[0-9A-Za-z]{49}` and `tm_test_sk_[0-9A-Za-z]{49}` (bounded by `\b`); endpoint `https://open.usetipme.xyz/github/secret-scanning`; a test account; how to verify on staging with the fixture script (point `GITHUB_SECRET_SCANNING_KEYS_URL` at a file server holding the local public key). The owner enrols; nothing here claims enrolment.
- [ ] Docs content test still passes; commit.
