# Public API step 5 (Webhooks) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A developer can register webhook endpoints per mode (test or live), and TipMe sends them every event recorded for their account in that mode, signed (`TipMe-Signature`), retried for about three days, logged for 30 days, with a Resend. Endpoints that fail every delivery for three days are turned off and their owner emailed. Everything stays behind the existing switches: test endpoints work only while `developer_test_mode` is on, live endpoints only while `developer_api` is on.

**Architecture:** Two new tables, `webhook_endpoints` and `webhook_deliveries` (migration `0167_developer_webhooks`), and a `fanned_out_at` column on `api_events` (live) and `dev_test_events` (test). The event tables are the outbox: an event row is written in the same transaction as the change it describes (steps 2 to 4 already do this). One scheduled worker job, `developer.webhooks`, every 30 seconds, under a Redis run lock: it fans new events out to delivery rows (one per matching endpoint per event), sends due deliveries through a guarded HTTP client, records each outcome, turns off endpoints failing for three days, and deletes deliveries older than 30 days. No per-delivery BullMQ job is ever queued, so nothing piles up in Redis; the one schedule uses `SCHEDULED_RUN_RETENTION` and is removed when delivery is configured off. Endpoints are managed through signed-in dashboard routes on the app API (`/v1/me/developer/webhook-endpoints…`), as the spec says ("Webhook endpoints and keys are managed only in the dashboard in v1, not through the API"); step 6 draws the screens.

**Tech Stack:** NestJS 12, Drizzle/Postgres, BullMQ (one job scheduler), node:https with a pinned, checked DNS lookup, zod 4, node:test.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Webhooks (outgoing, new)", "Conventions", "Keys", "Test and live isolation", "Limits by plan", "Abuse and security", "First public routes" → "Stays internal", build order 5). Steps 1 to 3: `docs/superpowers/plans/2026-12-16-public-api-step1-foundations.md`, `…-step2-test-mode.md`, `2026-12-17-public-api-step3-live-checkouts.md`.

## Global Constraints

- No real payments; nothing here moves money. Never call the payment partner's hosts. Never name the payment partner: "payment partner".
- The worker sends only to developer-registered URLs. Tests use a local HTTP receiver, never the internet. The API's integration test turns the worker's delivery off.
- Test endpoints receive test events only (`dev_test_events`); live endpoints live events only (`api_events`). The mode is a column on every endpoint and delivery, and fan-out joins on it.
- Any event type a later step adds to either event table is delivered with no code change: endpoints list event names by pattern, not from a fixed catalogue, and `*` means every event. Step 4 owns the catalogue and `GET /v1/events`.
- Migration `0167_developer_webhooks`, journal `when` well after now (step 4 may add a 0166). Never edit 0162–0165.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`, `docs/design/redesign/README.md`. Nothing here implies partner, legal or regulatory approval.

## Decisions this plan makes (spec left open or silent)

1. **Where endpoints are managed.** The spec keeps webhook endpoints out of the public API in v1 ("Stays internal"), so create, list, update, delete, roll secret, delivery log and Resend are signed-in app API routes (session + CSRF) for the dashboard, under `/v1/me/developer/webhook-endpoints`. No public scope is added. If the owner wants them on the public API too, they can be added later as new routes (allowed in v1).
2. **URL rules.** `https` only, in both modes; no user name or password in the URL; no fragment; at most 2,048 characters. `localhost`, `*.localhost`, `*.local`, `*.internal` and IP literals in private, loopback, link-local, metadata, carrier-grade NAT, documentation, multicast or reserved ranges (IPv4 and IPv6, IPv4-mapped included) are refused. The spec says `https` only for webhooks; the OAuth rule allowing `http://localhost` in test is for redirects, and a TipMe server can't reach a developer's laptop anyway.
3. **DNS is checked twice.** At registration (and URL change) every address the name resolves to must be public, or `422 WEBHOOK_URL_REFUSED`. At delivery the worker resolves again, refuses if any address is not public, and connects to the address it checked (no second lookup), so a rebinding name can't reach an internal address. IP literals skip DNS and are checked as they are.
4. **Sending.** POST, `content-type: application/json`, `user-agent: TipMe-Webhooks/1`, `TipMe-Signature`, `TipMe-Event-Id`. No redirect is followed (a 3xx is a failure). 10-second limit for the whole attempt (connect, send, answer). At most the first 1 KB of the answer is read and kept; the rest is dropped. Only 2xx is success.
5. **Signing.** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, five-minute tolerance for receivers, as the mock provider's format, under `TipMe-Signature`. Rolling a secret keeps the old one for 24 hours and sends two `v1` values (new first). Secrets are `tm_whsec_` + 32 random bytes in base62, shown once when made or rolled, stored sealed (AES-256-GCM under a key derived from `MAIL_SEAL_KEY`) because the worker must sign with them.
6. **Body.** `{ "id": "evt_…", "object": "event", "type": "…", "mode": "test" | "live", "created_at": "…", "data": { "object_id": "chk_…" } }`: the event's own fields only. The event tables hold the type and the object's id; step 4 renders events for `GET /v1/events` and owns the catalogue, so this step adds no per-type code. When step 4 merges, the body follows its event view if it has one (merge step). No supporter name, email, phone or message is ever in a body. **Superseded 18 Dec 2026 (owner: "let's fix both"):** the body is now the `GET /v1/events/{id}` event with its whole object (`data.object`, the supporter's chosen name included), rendered once at fan-out by the shared view in `packages/database/src/operations/api-event-views.ts`; `data.object_id` is gone; never a message, email or phone; `ping` has `data.object: null`; header `TipMe-Webhook-Version: 2026-12-16`. **Names kept (owner, 18 Dec 2026: "keep names in webhooks"):** `supporter_name` (the supporter's optional typed name, null if blank) stays in webhook bodies exactly as `GET /v1/tips` returns it; never an email, phone or message.
7. **Retries.** After the first try: 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h, 24 h (the spec's), then `failed`. Nine tries over about 2 days 21 hours.
8. **Turning an endpoint off.** An endpoint whose deliveries all failed since its first failure three days ago (no success since) is turned off (`disabled_reason = 'failing'`), its pending deliveries are marked failed, and its owner is emailed once (`webhook_endpoint_disabled`). The owner turns it back on in the dashboard (an update with `enabled: true`), which clears the failure clock. Events while an endpoint is off are not queued for it; `GET /v1/events` (step 4) covers them.
9. **Which events an endpoint gets.** Only events recorded after the endpoint was made, for the same account and mode, whose type is in its list (or `*`). Events recorded before this migration are marked as fanned out by the migration, so nothing old is sent.
10. **Limits.** Live endpoints per account by plan in `developer_limits` (`webhook_endpoints`: Free 1, Pro 5, Business Pro 10; spec table and owner's decision 13). Test endpoints: 5 for everyone (Claude's proposal; the spec gives test webhooks to everyone but no number). Events per endpoint: up to 20 names. Over the limit: `409 WEBHOOK_ENDPOINT_LIMIT`.
11. **Delivery log.** 30 days (spec), deleted in batches by the job. Each row: event id and type, status (`pending`, `succeeded`, `failed`), tries, last try time, last status code, last error (a fixed word: `timeout`, `refused_address`, `dns_failed`, `connection_failed`, `redirect`, `http_status`, `endpoint_disabled`), the first 1 KB of the last answer, next try time.
12. **Resend.** For a delivery in the log (any status) of an enabled endpoint: back to `pending`, tries from zero, due now. Resending a delivery that is already pending and due, or may be in flight (its next try within one 5-minute lease of now), changes nothing. A turned-off or deleted endpoint's delivery: `409 WEBHOOK_ENDPOINT_DISABLED`.
13. **Delete.** Soft delete: the endpoint stops getting events and its pending deliveries fail; its log stays for 30 days, then goes. Its secret is wiped at delete.
14. **The job.** `developer.webhooks` every 30 seconds (`WEBHOOK_DELIVERY_INTERVAL_MS`, default 30,000; `0` turns delivery off and removes the schedule from Redis). Per run: fan out up to 500 events per mode, send up to 50 due deliveries, 5 at a time, each claimed with a 5-minute lease so two workers never send the same one at once. Each mode is skipped while its switch is off.
15. **No "Send a test event" yet.** The `ping` event and the dashboard button come with the dashboard (step 6): `ping` is not in either event table and step 4 owns the catalogue.
16. **New error codes (app API):** `WEBHOOK_ENDPOINT_NOT_FOUND` 404, `WEBHOOK_ENDPOINT_LIMIT` 409, `WEBHOOK_URL_REFUSED` 422 (reason: `url`, `host`, `address`, `dns`), `WEBHOOK_ENDPOINT_DISABLED` 409.

## Review follow-ups (PR #528 review, 17 Dec)

- A receiver's answer is stored without NUL bytes and with broken characters replaced, so recording a try can't fail; a record that fails anyway never stops the run or the purge.
- Only port 443 is allowed, live and test, at registration (`url`) and at delivery (`refused_address`).
- An endpoint is turned off only after three days of failing with no break: the spell goes on while a delivery is still retrying a failure, otherwise a failure starts a new spell.
- The DNS lookup counts against the same 10-second limit.
- An endpoint's `created_at` comes from the database clock.
- With `WEBHOOK_DELIVERY_INTERVAL_MS=0` a run already queued does nothing.
- Known limits, left as they are: the signing-secret key is derived from `MAIL_SEAL_KEY` (rotating that key needs every secret rolled), and the log is purged by `created_at` (a delivery resent near day 30 can go before its new retries end).

## Review Focus

- The guarded client can't reach a private, loopback, link-local or metadata address by name, by IP literal, by IPv4-mapped IPv6 or by redirect (unit tests with a local receiver and a fake resolver).
- Test endpoints never get live events and back (database test).
- A new event type in either table is delivered to `*` endpoints with no code change (database test inserts a type the code never names, after widening the check in the test).
- The schedule is the only Redis state; removing it when delivery is off (worker test).
- Secrets are never logged, never returned after the first answer, never stored in plain text.

---

### Task 1: Contracts

**Files:** Create `packages/contracts/src/public-api/webhooks.ts` (constants, zod schemas, views); modify `public-api/limits.ts` (`webhook_endpoints`), `public-api/index.ts`, `errors.ts` (four codes and messages). Test: `packages/contracts/test/public-api.test.mjs`.

- [ ] Failing tests: retry delays are the spec's; `webhook_endpoints` per plan 1/5/10; create schema refuses `http://`, a bad event name, more than 20 events, unknown fields; `*` allowed alone; update schema needs at least one field.
- [ ] Implement; build contracts; pass. Commit.

### Task 2: Tables and operations

**Files:** `packages/database/src/schema.ts`; `drizzle/0167_developer_webhooks.sql`, journal, snapshot; `src/operations/webhook-address.ts` (address classification, URL rules, checked lookup), `src/operations/webhooks.ts` (endpoints, fan-out, claim, outcome, disable, resend, log, purge); `src/operations/index.ts`; `developer_limits_name` check gains `webhook_endpoints`. Mail type `webhook_endpoint_disabled` in `packages/mail`. Tests: `packages/database/test/webhook-address.test.mjs`, `test/integration/webhooks.test.mjs`.

- [ ] Failing tests (address): IPv4/IPv6 ranges, mapped addresses, names refused before DNS, a name resolving to any private address refused.
- [ ] Failing tests (database): create returns the secret once and stores it sealed; live limit by plan, test limit 5; list/update/delete/roll; roll keeps the old secret 24 hours; fan-out by mode and account, by type and `*`, only events after the endpoint was made, once per event; an unknown new type reaches `*`; claim leases; success, retry schedule, ninth failure → failed; three days failing → off, pending failed, one email; resend; log newest first, only the owner's; purge after 30 days.
- [ ] Implement; pass. Commit.

### Task 3: Worker delivery

**Files:** `apps/worker/src/webhooks/transport.ts` (guarded https client), `webhooks/signing.ts`, `handlers/developer-webhooks.ts` (one run), `job-worker.ts` (schedule, handler, close), `config.ts` (`WEBHOOK_DELIVERY_INTERVAL_MS`). Tests: `apps/worker/test/webhook-transport.test.mjs`, `webhook-signing.test.mjs`, `developer-webhooks-handler.test.mjs`.

- [ ] Failing tests: signature verifies with the guide's check, two `v1` while rolling; loopback refused by the strict policy; a fake resolver giving `169.254.169.254` refused; 302 not followed; slow answer → `timeout`; a large answer read only to 1 KB; 2xx ok, 500 → `http_status`; the handler skips a mode whose switch is off, sends claimed deliveries and records outcomes; schedule removed when the interval is 0.
- [ ] Implement; pass. Commit.

### Task 4: Dashboard routes (app API)

**Files:** `apps/api/src/developer-webhooks/webhook-endpoints.controller.ts`, module, `AppModule`; regenerate `docs/api/openapi.json`. Test: `tests/integration/webhook-endpoints-api.test.mjs` (worker delivery off).

- [ ] Failing tests: signed out → 401; switch off for the mode → 404; create → `we_` id and `tm_whsec_` secret once; list hides secrets; `http://`, `localhost`, `10.0.0.1`, `[::1]` → 422; over the limit → 409; another account's endpoint → 404; update URL/events/enabled; roll → new secret; delete → gone from the list; log and Resend; no UUID in any body.
- [ ] Implement; `pnpm api:openapi`; pass. Commit.

### Task 5: Docs, checks, PR

- [ ] Webhooks guide: headers, body, retries, turning off, Resend, Node and Python checks (the JavaScript sample stays the tested one).
- [ ] Types, lint, unit tests of touched packages, the new integration files once, `pnpm api:openapi --check`, `pnpm api:public-openapi --check`, `pnpm format:check`. Push, draft PR to `dev`.

### When step 4 merges

- Merge `origin/dev`; re-time 0167 only if it clashes; regenerate both OpenAPI files; merge `apps/docs/lib/public-document.mjs` and `packages/contracts/src/public-api/` by hand; use step 4's event view for the body if it has one.
