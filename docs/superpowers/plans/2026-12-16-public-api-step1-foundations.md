# Public API step 1 (Foundations) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A second Nest app (the public API, `open.usetipme.xyz`) that authenticates hashed API keys, checks scopes, limits by plan, logs requests, answers in the public error format, documents itself in `docs/api/public-openapi.json`, and serves `GET /v1/me` and `GET /v1/pages/{handle}`, all closed behind the `developer_api` switch (off everywhere).

**Architecture:** `apps/api/src/public/` holds `PublicApiModule`, its own factory and entry point (`dist/public/main.js`), sharing the API's config, `InfraModule` (Postgres, Redis) and domain operations but none of the internal controllers. Shapes live in `packages/contracts/src/public-api/`; tables and key operations in `packages/database`. The OpenAPI builder is generalised to take any Nest app plus guard describers.

**Tech Stack:** NestJS 12, Drizzle/Postgres, ioredis, zod 4, node:test.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` (Build order step 1; Architecture; Keys; Limits by plan; Conventions; First public routes; Abuse and security; Left to the builder).

## Global Constraints

- Never name the payment provider in the public API, docs, errors or code comments added here; say "payment partner".
- Never imply partner, regulator or legal approval. Live side stays off: `developer_api` default off, not money (spec: "All off by default").
- Key format: `tm_live_sk_…`, `tm_test_sk_…`, `tm_live_pk_…`, `tm_test_pk_…` + 32 random bytes in base62 + a 6-character checksum.
- Storage: only SHA-256 of the full key, plus prefix, last four, scopes, mode, created and last-used times. Constant-time comparison where secrets are compared.
- Scopes: `pages:read`, `checkouts:write`, `tips:read`, `tips.messages:read`, `balance:read`, `payouts:read`, `events:read`.
- Ids opaque and prefixed (`key_`); internal UUIDs never shown. Money as integer minor-unit strings plus ISO currency.
- Errors: `{ "error": { "code", "message", "fields"?, "request_id": "req_…", "doc_url": "https://docs.usetipme.xyz/errors#<CODE>" } }`; public codes are their own frozen list; internal codes are mapped, never passed through.
- Rate-limit headers `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; `429` with `Retry-After`; Redis counters as `apps/api/src/checkout/rate-limit.guard.ts`.
- Limits (live, per minute / per day): Free 60 / 5,000; Pro 300 / 50,000; Business Pro 600 / 200,000. Test mode: 60 per minute for everyone.
- Secret key with a browser `Origin` header is refused `SECRET_KEY_IN_BROWSER`. Publishable keys only from listed origins, only `pages:read` (and later `checkouts:write`).
- A key works only for its owner's own pages (owner, 16 Dec 2026).
- Logs: never keys, tokens, secrets, supporter details or bodies. The request log keeps no bodies; 30 days.
- New migration number > 0161 and journal `when` > 1797257828206.

## Decisions this plan makes (spec left open)

1. **Key creation in step 1 = database operation only** (`createApiKey`), used by tests. The spec places the key screens (and so their routes, with the emailed code for live keys) in step 6, "Developer dashboard". No HTTP route creates keys yet, so nothing outside tests and staff SQL can make one.
2. **`developer_api` closes the whole public app in step 1** (test and live keys alike): test mode does not exist until step 2, which decides how test keys open on staging.
3. **Limits are admin-settable data:** a `developer_limits` table (plan, name, value, reason, changed_at, changed_by) read with the contract defaults as fallback. The Ops screen and the two-person `developer_limits.change` action are step 10 ("Ops screens"); no Ops permission or serious action is added now.
4. **Rate limits count per account, mode and key kind** (the key's owner), so making more keys never buys more calls, and a copied publishable key can't use up the secret keys' quota. Refusals after the key is found count too, and one address may make 1,200 calls a minute before any key lookup. Counters fail open on Redis errors, as the app's do. (Review of #519.)
5. **Plan of an account:** `business_pro` when the person owns a business on Business Pro, else their page's plan (`pro`/`free`).
6. **`GET /v1/pages/{handle}` serves the key owner's creator page only.** Another person's live, active page answers `403 PAGE_NOT_YOURS`; an unknown handle, or anyone's page that is not live, deleted or suspended, `404 NOT_FOUND`. Business and organisation pages come with later steps.
7. **Secret key from a browser:** refused and logged (`public_api.secret_key_in_browser`, key id only). Emailing the owner needs a new mail template and comes with step 6's key screens.
8. **The public container reuses the API's config and environment** (one config schema, one env file); it only reads what it needs.
9. **Deployment:** staging gets a `public-api` service, started by the deploy script, and an edge site `{$STAGING_PUBLIC_API_HOST:open.staging.usetipme.xyz}`. Production gets the edge site `{$PRODUCTION_PUBLIC_API_HOST:open.usetipme.xyz}` and one `public-api-<colour>` copy per colour, moved with the colour by `colour_services`. DNS for both hosts is the owner's.
10. **Request log retention:** each public process deletes rows older than 30 days every 10 minutes, in batches of 5,000 until a short batch, for at most 30 s a run. Refusals and 429s are sampled (one row per key and answer a minute) and don't mark the key used.
11. **Test keys are not tied to an environment yet.** A test key reads the same database as a live one in this step; step 2 (test mode) makes test keys read only test data, never live data.

## Review Focus

- A malformed or truncated `Authorization` header (no `Bearer`, wrong prefix, bad checksum) must answer 401 without a database read: test in Task 3.
- A revoked key, or a key whose owner's account is deleted, must answer 401: test in Task 3.
- A publishable key with no `Origin`, or an unlisted one, must be refused (`ORIGIN_NOT_ALLOWED`): test in Task 3.
- Unknown routes and bad methods on the public host answer the public error shape, never Nest's default or an internal code: test in Task 4.
- Mixed-case handles (`/v1/pages/Ada`) resolve the same page as lower case: test in Task 5.

---

### Task 1: Public API contracts

**Files:**

- Create: `packages/contracts/src/public-api/keys.ts`, `scopes.ts`, `errors.ts`, `limits.ts`, `resources.ts`, `index.ts`
- Modify: `packages/contracts/src/index.ts` (re-export), `packages/contracts/src/switches.ts` (add `developer_api`)
- Test: `packages/contracts/test/public-api.test.mjs`; update switch counts in `packages/contracts/test/switches.test.mjs` if pinned, `packages/database/test/integration/feature-switches.test.mjs` (25 → 26)

**Interfaces (produces):**

- `API_KEY_MODES = ['test','live']`, `API_KEY_KINDS = ['secret','publishable']` (prefix part `sk`/`pk`), types `ApiKeyMode`, `ApiKeyKind`.
- `apiKeyPrefix(mode, kind): string` → `tm_live_sk_`.
- `apiKeyChecksum(prefixAndBody: string): string` — CRC-32 (pure TS table) of the text, base62, left-padded with `0` to 6.
- `formatApiKey(mode, kind, body43: string): string` — prefix + body + checksum. Body is 32 bytes as base62, left-padded to 43.
- `parseApiKey(text: string): { mode; kind; last4: string } | null` — null unless exact shape `^tm_(test|live)_(sk|pk)_[0-9A-Za-z]{43}[0-9A-Za-z]{6}$` and checksum matches.
- `base62(bytes: Uint8Array): string`.
- `PUBLIC_API_SCOPES` (the seven), `PublicApiScope`, `PUBLISHABLE_SCOPES = ['pages:read','checkouts:write']`.
- `PUBLIC_API_ERRORS: Record<PublicApiErrorCode, { status: number; message: string }>` with codes `VALIDATION_FAILED` 400, `UNAUTHENTICATED` 401, `SECRET_KEY_IN_BROWSER` 403, `ORIGIN_NOT_ALLOWED` 403, `KEY_KIND_NOT_ALLOWED` 403, `INSUFFICIENT_SCOPE` 403, `PAGE_NOT_YOURS` 403, `NOT_FOUND` 404, `PAYLOAD_TOO_LARGE` 413, `RATE_LIMITED` 429, `INTERNAL_ERROR` 500, `API_CLOSED` 503, `DEPENDENCY_UNAVAILABLE` 503. `publicErrorDocUrl(code)`. Type `PublicApiErrorResponse`.
- `DEVELOPER_PLANS = ['free','pro','business_pro']`, `DEVELOPER_LIMIT_NAMES = ['requests_per_minute','requests_per_day']`, `DEVELOPER_LIMIT_DEFAULTS`, `TEST_MODE_REQUESTS_PER_MINUTE = 60`, `developerLimitBounds` (1..1,000,000).
- `PublicMe`, `PublicPage` response types (snake_case):
  - `PublicMe = { object:'me', mode, key:{ id, kind, scopes, last4, name }, account:{ handle: string|null, plan }, limits:{ requests_per_minute, requests_per_day: number|null } }` (test mode: per-day null).
  - `PublicPage = { object:'page', handle, name, photo_url: string|null, url, currency:'NGN', preset_amounts: string[], minimum_amount: string, tipping_open: boolean }`.
- Switch `developer_api`: label "Developer API", non-money, default off, `env: null`.

- [ ] **Step 1: Write failing tests**: a formatted key parses back to its mode/kind/last4; one changed character, wrong prefix, wrong length or bad checksum → null; `apiKeyChecksum` is 6 chars of base62; every error code has a status and a message naming no partner; defaults equal the table above; `FEATURE_SWITCH_CATALOGUE.developer_api` is off, not money.
- [ ] **Step 2:** `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(contracts): public API keys, scopes, errors, limits and developer_api switch`.

### Task 2: Tables and key operations

**Files:**

- Modify: `packages/database/src/schema.ts` (tables `api_keys`, `api_request_log`, `developer_limits`)
- Create: `packages/database/drizzle/0162_developer_api.sql` + journal entry (`when` later than 1797257828206) + snapshot via drizzle-kit
- Create: `packages/database/src/operations/api-keys.ts`; export from operations index
- Test: `packages/database/test/integration/api-keys.test.mjs`

**Schema:**

- `api_keys`: `id uuid pk`, `public_id text unique` (`key_` + 24 base62), `user_id uuid → users`, `name text (1..60)`, `mode text check in ('test','live')`, `kind text check in ('secret','publishable')`, `secret_hash bytea unique` (32 bytes), `last4 text`, `scopes text[]`, `allowed_origins text[] default '{}'`, `created_at`, `last_used_at`, `revoked_at`. Index on `user_id` where not revoked.
- `api_request_log`: `id bigint identity pk`, `at timestamptz default now()`, `key_id uuid → api_keys`, `user_id uuid`, `mode`, `method`, `route` (the route pattern), `status int`, `request_id text`, `duration_ms int`. Index `(user_id, at desc)` and `(at)`.
- `developer_limits`: pk `(plan, name)`, `value int`, `reason text`, `changed_at`, `changed_by uuid null`; checks on plan and name.

**Interfaces (produces):**

- `createApiKey(db, { userId, name, mode, kind, scopes, allowedOrigins? }): Promise<{ key: string; id: string }>` — refuses publishable keys with a scope outside `PUBLISHABLE_SCOPES` (`OperationError`); 32 random bytes from node:crypto.
- `findApiKeyByHash(db, hash: Buffer): Promise<ApiKeyRecord | null>` where `ApiKeyRecord = { uuid, publicId, userId, name, mode, kind, scopes, allowedOrigins, last4, revokedAt, ownerActive: boolean }` (`ownerActive`: user not deleted, status active).
- `revokeApiKey(db, publicId, userId): Promise<boolean>`.
- `touchApiKey(db, uuid, now)`: sets `last_used_at` only when null or older than 60 s.
- `recordApiRequest(db, row)`, `purgeApiRequestLog(db, before: Date, batch = 5000): Promise<number>`.
- `developerLimits(db, plan): Promise<{ requests_per_minute; requests_per_day }>` — stored values else defaults.
- `developerPlanOf(db, userId): Promise<DeveloperPlan>` and `ownPageOf(db, userId): Promise<{ handleLower } | null>`.
- `hashApiKey(key: string): Buffer` (sha256).

- [ ] **Step 1: Failing tests**: created key's hash finds it, the stored row never holds the key text; revoked key reports `revokedAt`; a deleted owner reports `ownerActive:false`; publishable with `tips:read` throws; stored limit overrides default, missing falls back; `developerPlanOf` gives `business_pro` for a Business Pro owner, `pro` for a Pro page, else `free`; purge deletes only rows older than the cutoff.
- [ ] **Step 2:** Run `node --test packages/database/test/integration/api-keys.test.mjs` (after build + migrate on the local template) → FAIL.
- [ ] **Step 3:** Implement schema, migration (hand-written SQL matching schema; snapshot from `drizzle-kit generate` checked to produce no further diff), operations.
- [ ] **Step 4:** Same → PASS.
- [ ] **Step 5:** Commit `feat(database): API keys, request log and developer limits`.

### Task 3: Public app skeleton, key guard, scopes, rate limits, request log

**Files (create under `apps/api/src/public/`):**

- `public-api.module.ts` — `PublicApiModule.forRoot(config, logger)`: imports `InfraModule`; provides `API_CONFIG`, `LOGGER`, `RequestLogService`, `PublicRateLimiter`; global guards in order `DeveloperApiOpenGuard` → `ApiKeyGuard` → `PublicRateLimitGuard`; controllers `PublicHealthController` (`/health/live`, `/health/ready` with Postgres+Redis probes), `PublicMeController`, `PublicPagesController`.
- `public-app.factory.ts` — `createPublicApp(config, { logDestination? })`: request id middleware (`req_` + 24 base62, header `Request-Id`, one allowlisted log line), CORS (origin reflected only for `GET`/`POST` with `authorization, content-type, idempotency-key`; never credentials; the guard decides), JSON body 16 kb, `PublicExceptionFilter`, 10 s timeouts as the app's.
- `main.ts` — as `apps/api/src/main.ts` but `createPublicApp`.
- `auth.ts` — `@PublicAccess({ scopes?: PublicApiScope[]; kinds?: ApiKeyKind[] })` decorator (metadata `tipme:public-access`), `@NoKey()` for health; `ApiKeyGuard`.
- `rate-limit.ts` — `PublicRateLimitGuard`: per-minute window (and per-day for live) keyed `rl:<prefix>:public:<mode>:<userId>:<window>`; sets headers; throws `PublicApiException('RATE_LIMITED', { retryAfter })`.
- `request-log.service.ts` — on response finish, for authenticated requests, `recordApiRequest` + `touchApiKey` (errors logged, never thrown); purge timer (10 min, `unref`).
- `errors.ts` — `PublicApiException(code, extra?)`, `PublicExceptionFilter` mapping: `PublicApiException` → its code; zod `ValidationFailedException` → `VALIDATION_FAILED` with field paths; Nest 404/405 → `NOT_FOUND`; 413 → `PAYLOAD_TOO_LARGE`; database availability → `DEPENDENCY_UNAVAILABLE`; anything else → `INTERNAL_ERROR` (logged with name only, reported).
- `switch.guard.ts` — `DeveloperApiOpenGuard`: `featureOn(db,'developer_api')` false → `API_CLOSED` (health excluded).

**ApiKeyGuard order:** no `Bearer` / `parseApiKey` null → `UNAUTHENTICATED` (no DB read); lookup by hash; missing, revoked or owner inactive → `UNAUTHENTICATED`; `secret` + `Origin` header → `SECRET_KEY_IN_BROWSER` (log); `publishable` + origin absent or not in `allowedOrigins` → `ORIGIN_NOT_ALLOWED`; route's kinds exclude the key's kind → `KEY_KIND_NOT_ALLOWED`; missing scope → `INSUFFICIENT_SCOPE`. Attaches `request.apiKey: ApiKeyRecord`.

**Test:** `tests/integration/public-api.test.mjs` with a `startPublicStack()` helper added to `tests/integration/helpers.mjs` (public app on port 0, same config as `startStack`'s API).

- [ ] **Step 1: Failing tests**: switch off → 503 `API_CLOSED` with `request_id` and `doc_url`; health open with the switch off; no header / malformed / bad checksum / revoked / deleted owner → 401; secret key + `Origin` → 403 `SECRET_KEY_IN_BROWSER`; publishable key from unlisted or no origin → 403 `ORIGIN_NOT_ALLOWED`; over the minute limit (limit row set to 2) → 429 with `Retry-After` and `RateLimit-*` headers; a successful call writes one request-log row with route pattern and no query string, and sets `last_used_at`; an unknown path → 404 public shape.
- [ ] **Step 2:** Build api, run the file → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(api): public API app with key guard, scopes, limits and request log`.

### Task 4: GET /v1/me and GET /v1/pages/{handle}

**Files:** `apps/api/src/public/me.controller.ts`, `apps/api/src/public/pages.controller.ts`; tests in `tests/integration/public-api.test.mjs`.

- `GET /v1/me`: `@PublicAccess({ kinds: ['secret'] })`, any scope; returns `PublicMe` (limits for the key's mode and the owner's plan).
- `GET /v1/pages/:handle`: `@PublicAccess({ scopes: ['pages:read'], kinds: ['secret','publishable'] })`. Lower-case the handle; owner's own page only (`ownPageOf`), else 403 `PAGE_NOT_YOURS` if a page with that handle exists, else 404. Reads `publicProfile` with the same switches and `tipReadiness` as `PublicProfileController`; `tipping_open` as there (live checkout rule and `live_payments`); `photo_url`: an uploaded photo (`/v1/avatars/<id>/<n>.webp`) is served by the app API, so it is `${API_PUBLIC_ORIGIN}${path}` from a new optional config `API_PUBLIC_ORIGIN` (null while unset); a web demo portrait (`/portraits/…`, `/illustrations/…`) is `${WEB_ORIGIN}${path}`; anything else null (as `apps/web/src/lib/avatar-source.ts`). `url` = `${WEB_ORIGIN}/${handle}`; amounts from `tipAmounts`.

- [ ] **Step 1: Failing tests**: `/v1/me` with a live Free key → plan `free`, limits 60/5000, key id starts `key_`, no UUID anywhere in the body; publishable key on `/v1/me` → 403 `KEY_KIND_NOT_ALLOWED`; `/v1/pages/<own>` and `/v1/pages/<OWN upper>` → page with `currency:'NGN'`, string amounts, `tipping_open` boolean; someone else's page → 403 `PAGE_NOT_YOURS`; unknown → 404; key without `pages:read` → 403 `INSUFFICIENT_SCOPE`; body never contains `email` or `phone`.
- [ ] **Step 2–4:** Run → FAIL, implement, run → PASS.
- [ ] **Step 5:** Commit `feat(api): GET /v1/me and GET /v1/pages/{handle} on the public API`.

### Task 5: OpenAPI generalised, public document and check

**Files:**

- Modify: `apps/api/src/openapi/document.ts` → `buildOpenApi(app, options?: OpenApiOptions)` where `OpenApiOptions = { info; describers: GuardDescriber[]; securitySchemes; errorSchema; otherAccess; pretendModules }` and `GuardDescriber = (ctx: { guards: unknown[]; handler; controller; method }) => Partial<{ access: string; security: Json[]; extensions: Json }> | undefined`. The internal defaults reproduce today's output byte for byte (`pnpm api:openapi --check` passes unchanged).
- Create: `apps/api/src/public/openapi.ts` (`createPublicOpenApiApp()`, `buildPublicOpenApi(app)`: security scheme `apiKey` (http bearer), per operation `security`, `x-tipme-scopes`, `x-tipme-key-kinds`, public `ErrorResponse` with the public code enum), `apps/api/src/public/openapi-generate.ts` (writes/`--check`s `docs/api/public-openapi.json`).
- Modify: root `package.json` (`api:public-openapi`), `.github/workflows/ci.yml` (step beside `api:openapi --check`), `apps/api/src/public/*` controllers' response docs.
- Create: `docs/api/public-openapi.json` (generated).
- Test: `tests/integration/public-openapi.test.mjs` — every route the public app answers is documented and nothing else; no path from the internal document's `/v1/me/*`, `/v1/ops/*`, `/v1/auth/*` appears; `/v1/pages/{handle}` lists scope `pages:read`.

- [ ] Steps: failing test → implement → `pnpm api:openapi --check` and `pnpm api:public-openapi --check` pass → commit `feat(api): public OpenAPI document and check`.

### Task 6: Container, edge and deploy wiring

**Files:** `deploy/compose.staging.yml` (service `public-api`, `<<: *app`, environment anchored from `api`'s, command `apps/api/dist/public/main.js`, `edge-staging` alias `staging-public-api`, mem 256m, healthcheck `/health/ready`), `deploy/compose.production.yml` (`x-public-api` + `public-api-blue/green`, one copy, edge-production), `deploy/scripts/lib.sh` (`app_services` adds `public-api`; `colour_services` adds `public-api-<colour>` when the version's compose defines it), `deploy/edge/Caddyfile` (two sites with defaulted host placeholders), `deploy/edge/edge.env.example`, `scripts/*.test.mjs` updated where they pin service lists. Each public copy takes a fixed pool of 2 (`DATABASE_POOL_MAX`), counted by every other process through `DATABASE_BUDGET_FIXED_CONNECTIONS` (4 in production for both colours, 2 on staging). A rollback to a version without the public API stops the old colour's copy through the file of the version it ran.

- [ ] Steps: update `scripts/deploy-scripts.test.mjs` / `production-compose.test.mjs` / `edge-caddy.test.mjs` expectations first (public-api started with its colour; edge routes the public host) → run `node --test scripts/deploy-scripts.test.mjs scripts/production-compose.test.mjs` → FAIL → implement → PASS (edge-caddy runs in CI; it starts its own containers) → commit `feat(deploy): public API container and edge host, off behind developer_api`.

### Task 7: Checks, PR

- [ ] Types, lint, contracts/database/api unit tests, the new integration files once, `pnpm api:openapi --check`, `pnpm api:public-openapi --check`, format check on touched files. Push, draft PR to `dev` early, mark ready at the end, watch CI.
