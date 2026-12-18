# Public API step 6b (Developer dashboard screens D1–D5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The five developer dashboard screens the owner approved on 18 Dec 2026 (D1 Developers home, D2 API keys, D3 Webhooks, D4 Request log, D5 Usage and limits), drawn exactly as the boards and wired to the step 6a and step 5 routes.

**Architecture:** Web only. Five client pages under `/dashboard/developers…`, each rendered inside one gate (`DevelopersFrame`) that reads `GET /v1/me/developer/overview` once: a 404 draws D1's "Soon." page, otherwise the Developers sub-nav, the Test/Live switch (kept in `localStorage`) and the screen. Pure words and formatting live in `apps/web/src/lib/developers/` (node-tested); the screens live in `apps/web/src/components/dashboard-poster/developers/` with one stylesheet under `.dpd`, ported from the board's GV kit and `.dvf` rules (container units become viewport units, as the Giving port did). Developers is linked from the poster More sheet and the account menu only, and only while the overview answers.

**Tech Stack:** Next.js 16 App Router (client pages), React 19, `@tipme/contracts` (`public-api/dashboard.ts`, `webhooks.ts`, `limits.ts`), node:test for `lib`, Playwright (lane 7) for behaviour and accessibility.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Keys", "Limits by plan", "Webhooks (outgoing, new)", "Developer dashboard screens" 1–5); API contract `docs/superpowers/plans/2026-12-18-public-api-step6a-dashboard-api.md` ("What 6b needs from this", decisions 1–10 and fix rounds); boards: artifact `WuaZC9HXBo6ezBisVDKGG3`, `#/developers`, D1–D5; brief `…/next-work/6b/brief.md` (owner's calls 1–8, new refusals).

## Global Constraints

- Copy the boards exactly: their words, order, classes' values. No design rulings of our own; where the board is silent, the smallest call, listed in the PR body.
- Owner's calls: "Send a test event" on test endpoints only, a secondary (ghost, small) action in D3's endpoint detail; roll keeps the old key 24 h or stops it now (D2.10); a live make needs the emailed code (D2.7), and a live roll shows the D2.7 code step before the D2.10 confirm; no key editing; Developers in More and the account menu only while the overview answers (404 = hidden), never a main tab; no browser-use screen; D1 big word "Soon." when the API isn't open; desktop frames 1440 × 900.
- New refusals, plain words, in the board's slip style: `API_KEY_ROLL_RUNNING` "A roll is already running for this key type. It ends {time}."; `LIVE_KEY_HELD` "Live keys can be made from {availableFrom}, 72 hours after your email changed."; `API_KEY_LIMIT` with the stamp counts; `WEBHOOK_TEST_ONLY` the API's words.
- Never name the payment provider ("payment partner"); never imply regulatory approval. Money: none shown here. Whole keys and secrets only in the answer that made them, never stored in state past the reveal sheet, never logged.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`.
- Checks once each: touched web unit tests, web typecheck, lint, the new e2e specs on lane 7; `pnpm api:openapi --check` before pushing.

## Review Focus

1. A live key or roll whose code is wrong comes back to the code step with the field marked, not to a blank sheet (Task 4 e2e "wrong code").
2. Live picked on a device while `developer_api` is off: every screen shows the "live API isn't open yet" slip, never an error (Task 3/4/6/7 unit `liveClosed`, e2e "live closed").
3. Keys with no `lastUsedAt`, endpoints with no deliveries and usage counts of `null` (Redis down) read as words, never "Invalid Date" or "null" (Task 2 unit tests).
4. A revealed key is gone once the sheet closes: reopening the list never shows it (Task 4 e2e "shown once").
5. Request log filters reset the cursor; "Load more" appends with the page's `nextCursor` (Task 6 unit `requestLogPath`, e2e).

---

### Task 1: Nav, the gate and the shared parts

**Files:**

- Create: `apps/web/src/lib/developers/developer-paths.ts`, `apps/web/src/lib/developers/developer-api.ts`, `apps/web/src/lib/developers/use-developer-open.ts`
- Create: `apps/web/src/components/dashboard-poster/developers/developers.css`, `parts.tsx`, `developers-frame.tsx`
- Modify: `apps/web/src/lib/dashboard-nav.ts` (`moreLinks` takes `developers`, `isDarkReady`), `components/dashboard-poster/nav-icons.tsx` (`code` icon, `iconFor`), `app/dashboard/dashboard-shell.tsx`, `components/dashboard/hat-switcher.tsx` (a Developers item), `app/dashboard/layout.tsx` (link the sheet), `lib/session-client.ts` (`availableFrom` on a refusal)
- Test: `apps/web/test/developers-nav.test.mjs`

**Interfaces:**

- Produces: `DEVELOPERS = '/dashboard/developers'`, `developerHref.{home,keys,webhooks,endpoint(id),log,usage}`; `apiFetch`-backed `developerApi.*` (one per route: `overview`, `keys(mode)`, `keyCode()`, `makeKey(body)`, `rollKey(id, body)`, `revokeKey(id)`, `endpoints(mode)`, `addEndpoint`, `updateEndpoint`, `deleteEndpoint`, `rollSecret`, `deliveries`, `resend`, `testEvent`, `requests(path)`, `summary(mode)`, `usage(mode)`); `useDeveloperOpen(): boolean`; `<DevelopersFrame tab="d1"…>{(ctx: { overview, mode, setMode }) => …}</DevelopersFrame>`; parts `Head`, `Card`, `Slip`, `Stamp`, `Tag`, `Field`, `Choice`, `Reveal`, `LoadingCard`, `LoadFailedSlip`, `LiveClosed`, `Icon`.

- [ ] Failing tests: `moreLinks(links(...), { developers: true })` holds `/dashboard/developers` labelled "Developers" before Settings, and not with `developers: false`; `posterTabs` never holds it; `iconFor('/dashboard/developers') === 'code'`; `themeFor('/dashboard/developers/keys','dark') === 'dark'`; `sceneFor` of every Developers path is `null` (base).
- [ ] Implement; the frame: overview 404 → D1 "Soon." (chip "Developers", word "Soon.", say "Developer tools aren’t open on TipMe yet. Your tip page <em>works as usual</em>.", "Back to Home", "Read the developer docs"); loading/failed as the board's D1.6/D1.7 with the sub-nav. Mode in `localStorage['tipme-developer-mode']`, default test.
- [ ] Pass; commit.

### Task 2: Words and formatting (pure)

**Files:** Create `apps/web/src/lib/developers/developer-words.ts`. Test: `apps/web/test/developers-words.test.mjs`.

**Interfaces (produced):** `maskKey(prefix, last4)` → `tm_live_sk_••••h3Kd`; `whenUsed(iso|null, now)` → "Today, 10:41" / "Yesterday, 18:20" / "15 Dec 2026, 13:05" / "Not used yet"; `madeOn(iso)` → "12 Dec 2026"; `logTime(iso)` → "17 Dec, 11:04:12"; `planName(plan)`; `eventsLabel(events)` ("All events" for `["*"]`); `lastAnswer(delivery)` (status code, or the board's fixed words per `lastError`); `deliveryTag(status)`; `statusTone(code)`; `meterTone(used, cap)` ('', 'warn' ≥ 80 %, 'bad' ≥ cap); `countOf(n|null)`; `maskEmail(email)`; `stepsOf(overview)` → `{ done: boolean[], now: number, count: number }`; `keyFieldErrors(fields)`; `endpointUrlError(code, reason)`; `refusal(code, ctx)` for the four new refusals and the codes 6a lists; `requestLogPath(mode, filters, cursor)`; `lines(text)`.

- [ ] Failing tests for every function above with the board's exact strings, and the Review Focus 3 inputs (`null`).
- [ ] Implement; pass; commit.

### Task 3: D1 Developers home

**Files:** Create `components/dashboard-poster/developers/developers-home.tsx`, `app/dashboard/developers/page.tsx`. Test: e2e Task 8.

- [ ] Steps from `overview.steps` each on their own (done/now by `stepsOf`), "N of 5 done"; acts and say lines per the board's states (first, progress, live, liveclosed); docs list links to `https://docs.usetipme.xyz/{quick-start,guides/api-keys,guides/test-mode,guides/webhooks,errors,reference}`; "Make a test key" opens D2's sheet (`/keys?make=test`); "Coming later" card.
- [ ] Commit.

### Task 4: D2 API keys

**Files:** Create `developers/api-keys.tsx`, `developers/key-sheets.tsx`, `app/dashboard/developers/keys/page.tsx`.

- [ ] List (working, then a "Revoked" card), stamps (live: "Live secret keys" `n of cap` "{Plan} plan", "Publishable keys" `n`; test: "Test keys" `n` "Same for every plan"), paused row and banner from `pausedUntil`, details, inline revoke confirm, empty, liveclosed, loading, failed.
- [ ] Make sheet (D2.4–2.6), live code sheet (D2.7: "Check it’s you", masked email from the account), reveal (D2.8, once), roll (D2.10; live: code step first), limit (D2.12) with stamp counts, held, roll running.
- [ ] Commit.

### Task 5: D3 Webhooks

**Files:** Create `developers/webhooks.tsx`, `developers/webhook-endpoint.tsx`, `app/dashboard/developers/webhooks/page.tsx` (`?id=we_…` is the endpoint page).

- [ ] List, stamps, no-live-key slip, add sheet (choose events, url refusals), secret once, limit, empty, liveclosed.
- [ ] Endpoint page: head, failing banner with "Turn it back on", kv, on/off switch, Edit (the add form as PATCH), Roll secret (confirm then reveal), Delete (confirm), **Send a test event** (test endpoints only), deliveries table with Resend and the opened answer row.
- [ ] Commit.

### Task 6: D4 Request log

**Files:** Create `developers/request-log.tsx`, `app/dashboard/developers/log/page.tsx`.

- [ ] Summary stamps, five filters (key list from `keys?mode`), table (Answer column second), Load more by `nextCursor`, empty, no-match with Clear filters, footer hint.
- [ ] Commit.

### Task 7: D5 Usage and limits

**Files:** Create `developers/usage.tsx`, `app/dashboard/developers/usage/page.tsx`.

- [ ] Live: giant count of today's secret-key calls, near/over slips, six meters, plan card, limits table from `usage.plans` (the plan's column marked). Test: giant "60", one minute meter and test endpoints. `null` counts read "—".
- [ ] Commit.

### Task 8: Behaviour and accessibility tests

**Files:** Create `tests/e2e/dashboard-developers.spec.ts` (stubs `**/v1/me/developer/**`, `/v1/me/events` 204).

- [ ] Tests: Soon on 404 and no Developers link in More; link in More when open; D1 steps and a11y; make a test key → shown once → masked in list; live make → code → reveal; wrong code keeps the code step; limit slip with counts; roll running words; held words; roll keep/stop; revoke; D3 add → secret; test event on a test endpoint only; D4 filters send the query and Load more appends; D5 live meters and table; live closed slip; `@mobile` no sideways scroll at 360 px. One real-API test: `developer_test_mode` on, make a test key through the screen.
- [ ] Run on lane 7 once; commit.

### Task 9: Checks, screenshots, PR

- [ ] Web unit tests touched, `pnpm --filter @tipme/web typecheck`, `pnpm lint`, `pnpm api:openapi --check`.
- [ ] Phone (390 × 844) and desktop (1440 × 900) shots of each screen and key states to `pr-assets` under `pr-6b/`; draft PR to `dev`.
