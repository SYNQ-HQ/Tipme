# Public developer API and docs site — design

Status: design only, 16 Dec 2026. The owner's decisions are recorded as decided below. Every other choice is marked **Claude's proposal** and can be changed. Nothing here is a regulatory, legal or payment-partner approval. D-02, D-03, D-04 and D-07 stay OPEN; D-05 stays PARTLY DECIDED.

## Why

People want to take tips through TipMe from their own sites, apps and platforms. Today the only way in is the TipMe app itself. The app's API (`api.usetipme.xyz/v1`, 451 internal paths in `docs/api/openapi.json`) is built for the app: it signs in with a session cookie (`apps/api/src/auth/session.guard.ts`), changes often and exposes staff and settings routes. It can't be handed to outsiders.

So TipMe needs a small, stable, documented public API, three ways to sign in, a way for platforms to earn on top, and a docs site that makes starting take five minutes.

## The owner's decisions (16 Dec 2026)

1. **Audience: "anyone can" use it.** No single target user. Design for the broadest case and make starting very easy.
2. **Sign-in: all three, built at once.**
   - **C. No sign-in:** a copy-paste tip button or widget (script tag or iframe), plus tip links and QR codes.
   - **A. API keys** created in the TipMe dashboard: test and live keys; secret (server) and publishable (browser) keys; keys limited to chosen actions (scopes); signed webhooks.
   - **B. "Connect with TipMe" (OAuth 2.0):** an app asks a TipMe user for permissions on a consent screen; the user can revoke at any time; apps are registered and reviewed.
3. **Pricing: all built at once.**
   - The API itself is free. TipMe earns its normal tip fee on API tips (Free 5%, Pro 3%, admin-settable in Ops from 2% to 10%). The ₦50 withdrawal fee is unchanged.
   - API limits by plan: Free low; Pro and Business Pro higher, plus webhooks and exports as plan benefits. Defaults are admin-settable in Ops (numbers below are Claude's proposal).
   - Platforms (OAuth apps) may add their own fee on top. TipMe keeps its fee. The supporter sees the full total before paying.
   - No per-call or monthly API price. Big platforms may get custom rates by agreement.
4. **Docs site:** Fumadocs (MIT; fumadocs-core/ui 17.x, fumadocs-openapi 13.x) on TipMe's own server at `docs.usetipme.xyz`, in TipMe's brand. Guides, multi-language examples, an OpenAPI reference with a "try it" console on test keys, search, and a developer "What's new" fed from the in-app changelog.
5. **Status page:** hosted away from TipMe's server (for example Upptime on GitHub Pages, free), so it stays up when the box is down.
6. **Costs:** the web app is self-hosted on the app server; keep running costs near zero.

### The owner's answers to the design's questions (16 Dec 2026: "go with your picks")

7. **Keys:** API keys and publishable keys work only for the key owner's own pages (their creator page, or a business or organisation they manage). Anyone can still be tipped through the no-code button and links.
8. **App fees, who:** an app's fee can only be added to tips for TipMe users who connected that app and saw the fee on the consent screen; never on anyone else's tips.
9. **App earnings:** app fees go to a separate "App earnings" balance (`app_payable`) in Developers → Apps, with its own Withdraw button, limits and verification; never mixed with the tip balance.
10. **App fees, which recipients:** only You collect recipients for now, so app fees wait for You collect in production.
11. **Refunds:** the app fee is refunded the same way as TipMe's own fee.
12. **Custom rates** for big platforms never go below the 2% Ops floor.
13. **Free plan webhooks:** Free gets one live webhook endpoint; Pro and Business Pro get more.
14. **Hosts:** `open.usetipme.xyz` (API), `docs.usetipme.xyz` (docs), `status.usetipme.xyz` (status page).

## Must be confirmed before launch

**The payment partner and legal must confirm, in writing, that an open API fits TipMe's current collection setup:** anyone collecting tips through TipMe from their own sites, and platforms adding their own fee on top of a tip. Until then the live side stays off (switches below). Docs and the status page can ship before. Test mode can be built before too, but stays on staging until the owner opens it in production (switches below).

**TipMe's real margin per tip must be checked against the payment partner's current rates** before any number that depends on processing costs is set: the app-fee cap, and who pays processing on the app fee. This design invents none of those numbers. The Ops card-cost settings (`apps/api/src/ops/card-costs.controller.ts`) are where the current costs are recorded.

## Goals

- Start in five minutes: copy a button, or make a test key and run one `curl`.
- One small, frozen `/v1` surface with its own OpenAPI file, separate from the app's routes.
- Three sign-ins (no sign-in, keys, OAuth) on one set of routes and one permission model.
- Test mode that never touches money, the ledger or the payment partner.
- Signed outgoing webhooks with retries, replay and a log.
- App fees (a platform's own fee on top of a tip) recorded in the ledger and paid out to the platform.
- Every money rule the app has (fees, minimum tip, live payments hold, You collect rules, trust limits, fee waivers) applies unchanged to API tips.
- Near-zero running cost: no new paid service.

## Non-goals (first version)

- Moving money out through the API: no withdrawals, refunds, bank changes or settings changes. These stay in the app, with the checks the app already has.
- An export API route. Exports are a CSV download in the dashboard only in this programme (Claude's proposal).
- Giving (churches and organisations) through the API. It is off in production; revisit after it launches. Its existing `/give` links still work as links.
- Business team management through the API. Business owners can read their business's tips; nothing else.
- Official SDK packages. Copy-paste examples instead (Claude's proposal; a small JavaScript helper can come later).
- Per-call billing, paid API plans, marketplace or app store listing.

## Anti-goals

- Never expose internal routes, ledger internals, staff data, supporter emails, phone numbers or card data.
- Never let a test key reach live money, or a live key read test data.
- Never let a platform's fee be hidden from the supporter.
- Never track supporters from the widget: no cookies, no analytics, no fingerprinting.
- Never name the payment partner in the API, docs or errors.
- Never imply that the open API is approved by the partner, a regulator or legal.

## Approaches considered

| Question                  | Options                                                                                                                                               | Picked (Claude's proposal) and why                                                                                                                                                                                                                                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where the public API runs | (a) more routes in today's API under `/v1`; (b) a path prefix on `api.usetipme.xyz`; (c) a new host served by a separate Nest app from the same image | **(c).** Today's API already owns `/v1` (445 of 451 paths start with it), so (a) can't freeze anything. A separate host never receives the app's session cookie, so there is no CSRF question, and a separate Nest app that imports only public modules cannot serve an internal route by mistake. One more container from the same image costs no new service. |
| Test mode                 | (a) test keys only on staging; (b) the mock payment provider inside production; (c) a small simulator inside the public app with its own tables       | **(c).** (a) makes developers sign up twice and makes staging load public. (b) shares the ledger. (c) keeps test objects in separate tables with no ledger link, and reuses the pretend checkout page's look and the webhook signing format. Test mode still runs only on staging until the owner opens it in production.                                       |
| Outgoing webhooks         | (a) send from the request; (b) the live-updates publisher (`apps/api/src/live`); (c) the outbox and worker                                            | **(c).** The outbox (`packages/database/src/operations/outbox.ts`, `apps/worker/src/outbox-relay-loop.ts`) is transactional and already retried. Live updates are best-effort signals that never retry (`apps/api/src/live/live-publisher.ts`).                                                                                                                 |
| Docs hosting              | (a) Fumadocs as a running Next.js server; (b) Fumadocs static export served by Caddy; (c) a hosted docs service                                       | **(b).** Static files cost no memory. Fumadocs' built-in search works from a static index. (c) costs money and was not chosen by the owner.                                                                                                                                                                                                                     |
| OAuth flow                | authorization code with PKCE; implicit; client credentials only                                                                                       | **Code + PKCE for every app**, confidential or not. Implicit is deprecated.                                                                                                                                                                                                                                                                                     |

## Architecture

### Host, app and versioning (Claude's proposal)

- **Host:** `https://open.usetipme.xyz/v1/...` (owner, 16 Dec 2026). A new Caddy site in `deploy/edge/Caddyfile` routes it to a `public-api` container built from `deploy/Dockerfile`.
- **App:** `apps/api/src/public/` holds `PublicApiModule` and its own entry point. It imports domain services (checkout, profiles, ledger reads) but none of today's controllers. It shares Postgres and Redis.
- **Versioning:** `/v1` is frozen once live. Allowed in v1: new routes, new optional fields and parameters, new error codes, new webhook events. Anything else is `/v2`, with v1 kept at least 12 months after v2 ships and a deprecation header on v1 responses.
- **Public OpenAPI:** generated from the public app into `docs/api/public-openapi.json`, with `pnpm api:public-openapi --check` in CI beside `pnpm api:openapi --check`. Request and response shapes live in `packages/contracts/src/public-api/`. Today's builder (`apps/api/src/openapi/document.ts`) is written for the one internal app: it creates that app itself and knows only its guards (session, CSRF, staff, Ops permission). It must be generalised to take any Nest app and a list of guard describers, so the public app's key and token guards, scopes and security schemes appear in the public file (Claude's proposal).

### Conventions (Claude's proposal)

- **Money:** integer minor units as strings plus an ISO currency, as the app does today (`"amount": "500000", "currency": "NGN"`).
- **Ids:** opaque, prefixed: `chk_`, `tip_`, `po_`, `evt_`, `app_`, `key_`. Internal UUIDs are never shown.
- **Errors:** today's shape from `packages/contracts/src/errors.ts`, plus a request id and a docs link: `{ "error": { "code": "TIPPING_NOT_OPEN", "message": "...", "fields": [...], "request_id": "req_...", "doc_url": "https://docs.usetipme.xyz/errors#TIPPING_NOT_OPEN" } }`. The public list of codes is its own frozen subset; internal codes are mapped, never passed through.
- **Pagination:** cursor based. `?limit=` (default 20, max 100) and `?cursor=`; responses are `{ "data": [...], "next_cursor": "..." | null }`. The dashboard already pages by cursor (`apps/api/src/dashboard/dashboard.controller.ts`).
- **Idempotency (Claude's proposal):** `Idempotency-Key` header, required on every POST, any printable string up to 255 characters. Stored 24 hours per caller (key's account, or app plus user) with a hash of the body. Same key, same body: the first answer again. Same key, different body: `409 IDEMPOTENCY_CONFLICT` (existing code). Today's `/v1/tip-intents` accepts only a UUID (`apps/api/src/checkout/checkout.controller.ts`), so where a public call leads to an intent, the caller's key is mapped to a stable UUID first (UUIDv5 of the key id or app-plus-user id and the caller's key). Underneath, the app's own checkout idempotency (`tipme-checkout-<attempt>` keys in `checkout.service.ts`) is reused as is.
- **Rate-limit headers:** `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; `429` with `Retry-After`. Counters in Redis, the same pattern as `apps/api/src/checkout/rate-limit.guard.ts`.

### Keys (owner's decision: test and live, secret and publishable, scopes)

- **Format (Claude's proposal):** `tm_live_sk_…`, `tm_test_sk_…`, `tm_live_pk_…`, `tm_test_pk_…`, followed by 32 random bytes in base62 and a 6-character checksum. The fixed prefix and checksum let GitHub secret scanning and TipMe's own checks spot real keys without a database call.
- **Storage:** only a SHA-256 hash of the secret, plus prefix, last four characters, scopes, mode, created and last-used times. The full key is shown once. Keys are high-entropy, so a fast hash is enough; comparison is constant time (as in `apps/api/src/http/bearer.ts`).
- **Owner of a key:** one TipMe account. **Decided by the owner (16 Dec 2026):** a key, secret or publishable, works only for its owner's own pages: their creator page, or a business or organisation they manage. Creating a checkout for anyone else's page is refused. Anyone can still be tipped through the no-code button and links. Giving organisations wait until Giving is in the API (non-goal for v1).
- **Secret keys** work only from servers. A secret key sent with a browser `Origin` header is refused (`SECRET_KEY_IN_BROWSER`) and the owner is emailed, because it has probably leaked.
- **Publishable keys** may only read a public tip page and create a checkout, and only from the origins the owner lists. They can never read tips, balances or payouts.
- **Scopes (shared with OAuth):** `pages:read`, `checkouts:write`, `tips:read`, `tips.messages:read`, `balance:read`, `payouts:read`, `events:read`. Messages are a separate scope because they are private to the recipient.
- **Making a live key (Claude's proposal)** needs a code emailed to the account, the same guard as changing where payouts go (`requestPayoutDestinationCode` in `packages/database/src/operations/payout-destinations.ts`, used by `apps/api/src/profiles/payout-destination.controller.ts`). Rolling a key gives an optional 24-hour overlap.

### Test and live isolation (Claude's proposal)

- Test keys and test OAuth tokens reach only test tables (`dev_test_checkouts`, `dev_test_tips`, `dev_test_events` or similar). They hold no ledger postings and call no payment partner.
- A test checkout opens a pretend pay page on `usetipme.xyz` with "Pay (test)" and "Fail (test)", styled like today's pretend checkout (`apps/web/src/app/mock-checkout`, `apps/api/src/checkout/mock-checkout.controller.ts`). It is a separate page; production's mock provider stays unwired.
- Test webhooks are signed and retried exactly like live ones. The dashboard has "Send a test event".
- Live keys never read test tables. The mode is part of every stored row and every query, and a test of each route proves a test key can't see live data and back.
- The production pretend-delivery switch (`NEXT_PUBLIC_PRETEND_DELIVERY`) is a whole-build setting and is not used for this; test mode is per key.

### Limits by plan (Claude's proposal; admin-settable in Ops)

|                                       | Free  | Pro    | Business Pro |
| ------------------------------------- | ----- | ------ | ------------ |
| Requests per minute (live)            | 60    | 300    | 600          |
| Requests per day (live)               | 5,000 | 50,000 | 200,000      |
| Checkouts created per hour (live)     | 60    | 600    | 1,200        |
| Open pending checkouts per key or app | 100   | 1,000  | 2,000        |
| Live secret keys                      | 2     | 10     | 20           |
| Live webhook endpoints                | 1     | 5      | 10           |
| CSV export in the dashboard           | no    | yes    | yes          |
| OAuth apps owned                      | 1     | 5      | 10           |

- Test mode: 60 requests per minute for everyone, and test webhooks for everyone, so a Free developer can build the whole thing before deciding.
- Free gets one live webhook endpoint (owner, 16 Dec 2026). The Pro and Business Pro numbers above are Claude's proposal, admin-settable. Anyone can also poll `GET /v1/events`.
- OAuth apps have their own limits by review state: unreviewed apps 60 per minute and the app owner's own account only; reviewed apps 600 per minute across all connected users; more by agreement.
- Per-supporter-address limits, `UNFINISHED_INTENTS_PER_ADDRESS` and the You collect holding cap apply when the supporter presses Pay on TipMe's page, so they key on the supporter, not on the developer's server (see "Checkouts: hosted pending checkout").

## First public routes (Claude's proposal)

| Route                                   | Why                                                                                                                                                                                                                                                                            | Who                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| `GET /v1/me`                            | Lets a developer check a key works and see its account, plan, mode and limits. The first call in the quick start.                                                                                                                                                              | any key or token           |
| `GET /v1/pages/{handle}`                | Name, photo, preset amounts, minimum tip, currency, whether tipping is open. Enough to draw a custom button. Public data only.                                                                                                                                                 | publishable, secret, token |
| `POST /v1/checkouts`                    | Creates a TipMe-hosted pending checkout for a page (amount, optional supporter name and message, return URL, metadata, and for apps an optional `app_fee`). Returns its TipMe URL. This is the one thing almost everyone needs. No quote or intent is made yet (next section). | `checkouts:write`          |
| `GET /v1/checkouts/{id}`                | Status (pending, paying, paid, failed, expired) after the return link, without trusting the redirect.                                                                                                                                                                          | creator of the checkout    |
| `GET /v1/tips`, `GET /v1/tips/{id}`     | Your own tips: amount, TipMe fee, what you receive, status, time, source (app or key), supporter display name if shown. Messages only with `tips.messages:read`. Never supporter email or phone.                                                                               | `tips:read`                |
| `GET /v1/balance`                       | Available, waiting and held totals, so a dashboard or bot can show earnings. Read only.                                                                                                                                                                                        | `balance:read`             |
| `GET /v1/payouts`                       | Past and pending withdrawals, read only, for bookkeeping.                                                                                                                                                                                                                      | `payouts:read`             |
| `GET /v1/events`, `GET /v1/events/{id}` | The last 30 days of events, for reconciling missed webhooks and for Free accounts that poll.                                                                                                                                                                                   | `events:read`              |

**Webhook events in v1:** `checkout.expired`, `tip.paid`, `tip.refunded`, `tip.reversed` (chargeback), `payout.paid`, `payout.failed`, `app.authorization.revoked`, and `ping`.

**Stays internal:** everything under `/v1/me` (profile editing, Studio, bank details, withdrawals, Pro billing, notifications, referrals), `/v1/ops`, `/v1/auth`, Giving, Business administration and shares, refunds, live updates streams, QR art generation, analytics, and the partner's incoming webhooks. Webhook endpoints and keys are managed only in the dashboard in v1, not through the API.

## Checkouts: hosted pending checkout (Claude's proposal)

`POST /v1/checkouts` does not call today's quote and intent steps. It creates a new object, a **pending API checkout**, hosted by TipMe:

- It records the page, amount, optional supporter name and message, `app_fee` (apps only), metadata, return URL and an expiry (60 minutes). It holds no quote, intent, attempt or money.
- The developer sends the supporter to its TipMe URL. TipMe's page shows the tip, any app fee and the total. Only when the supporter presses **Pay** does TipMe create the quote and intent (`/v1/tip-quotes`, `/v1/tip-intents` logic in `checkout.service.ts`) from the supporter's own browser and address.
- So per-supporter-address limits, the You collect holding cap and `UNFINISHED_INTENTS_PER_ADDRESS` (`packages/database/src/operations/collect-guards.ts`) key on the supporter, not on the developer's server, which would otherwise hit every per-address limit at once.
- Unpaid pending checkouts never count against a page's holding cap. Each key or app has a cap on open pending checkouts (limits table).
- After payment the supporter sees TipMe's receipt, then a "Back to <app or site>" link to the return URL. The return URL must match one registered on the key or app; anything else is refused when the checkout is created.
- When a pending checkout expires unpaid, `checkout.expired` fires. Once Pay is pressed, the normal quote expiry and payment flow take over.
- **Whose pages (owner, 16 Dec 2026):** a key only for its owner's own pages; an app only for TipMe users who connected it, and its fee only on their tips.

## Checkout through the API: rules that apply unchanged

When the supporter presses Pay, the same checkout service as the tip page runs (`apps/api/src/checkout/checkout.service.ts`), so:

- **Live payments hold:** when the `live_payments` switch is off, API checkouts close too and answer `TIPPING_NOT_OPEN`, like the tip page (spec `2026-12-14-live-payments-hold-design.md`). The widget shows the closed state.
- **Fees:** the plan rate from Ops plan fees (`apps/api/src/ops/plan-fees.controller.ts`), per-account fee waivers (`apps/api/src/ops/fee-waivers.controller.ts`) and quote expiry, all unchanged.
- **Minimum tip** from the fee policy; no maximum beyond today's input bound.
- **You collect** (`apps/api/src/checkout/collection-mode.ts`, switch `you_collect`, off in production today) and its trust limits, holds and first-withdrawal verification.
- **Business pages:** a tip to a business's staff member keeps the business share rules.
- **Success only from the partner's signed events,** never from a redirect or an API caller (AGENTS.md financial invariants).

## OAuth: "Connect with TipMe"

- **Registration (dashboard → Developers → Apps):** name, logo, website, privacy policy URL, redirect URIs and checkout return URLs (exact match, `https` only; `http://localhost` only in test), scopes asked for, optional `app_fee`, a webhook URL for the app. A client id (`app_…`) and, for server apps, a client secret (`tm_cs_…`, hashed, shown once).
- **Flow:** authorization code with PKCE (S256) for every app. Authorize at `https://usetipme.xyz/oauth/authorize`; tokens at `https://open.usetipme.xyz/oauth/token`.
- **Consent screen:** on `usetipme.xyz`, signed-in, in the poster look via the `tipme-dashboard` skill. It shows the app's name, logo, verified website, review badge (or "Not yet reviewed by TipMe"), each permission in plain words, and the app's fee in naira terms ("adds 5% to each tip, paid by supporters"). Allow and Cancel are equal weight.
- **Tokens (Claude's proposal):** access tokens `tm_oat_…` for 1 hour; refresh tokens `tm_ort_…` for 90 days, rotated on each use, and a reused refresh token revokes the whole grant. Both stored hashed. Test-mode grants are separate from live grants.
- **Revoke:** Settings → Connected apps lists every app with its permissions and last use; Revoke ends tokens at once and sends `app.authorization.revoked` to the app. Apps can also revoke via `POST /oauth/revoke`.
- **Review (Claude's proposal):** an unreviewed app works in test mode and on its owner's own live account. Before connecting anyone else it asks for review. Staff check: no impersonation of TipMe or a brand, a working privacy policy, honest scopes, a fee within the cap, redirect domains owned by the app. Staff can approve, reject with a reason, or suspend; suspending stops all its tokens and checkouts.

## Button, widget, links and QR (no sign-in)

- **Builder:** Dashboard → Developers → Button & links (also reachable from My QR). Pick style (Classic button, small badge, inline card), label and amounts; copy one of:
  - `<script src="https://usetipme.xyz/embed.js" data-handle="ada" async></script>`, which draws a button and opens the tip in a new tab or a popup;
  - an `<iframe src="https://usetipme.xyz/embed/ada">` for sites that block scripts;
  - a tip link, with optional preset amount and source tag, and its QR code (the existing QR tools). Whether the tip page already reads a preset amount from the link is left to the builder to check.
- **Payment never happens inside the frame.** The button opens the normal TipMe tip page, so card entry stays on the partner's hosted checkout and the existing CSP stays strict.
- **Framing:** only `/embed/*` may be framed (`frame-ancestors *`). Every other page keeps today's refusal (`apps/web/src/lib/security-headers.ts`). `embed.js` is static, versioned, small, and served with a long cache and Subresource Integrity hashes in the copy-paste snippet.
- **Privacy:** the embed sets no cookies, loads no analytics or third-party code, stores nothing on the device and sends no supporter data to the host page. The host page may receive one `postMessage`: `tipme:paid` with the tip id and amount, no names.

## Webhooks (outgoing, new)

- **Endpoints:** in the dashboard, per mode: URL (`https` only), events chosen, a signing secret `tm_whsec_…`. OAuth apps have one app-level endpoint per mode, receiving events for every connected account with the account id in each event.
- **Signing (Claude's proposal):** reuse the `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">` format and five-minute tolerance of the mock provider's signing (`packages/payments/src/signing.ts`, header `x-mock-signature`), under a new header name, `TipMe-Signature`. The payment partner's own webhook check (`packages/payments/src/<partner>/webhooks.ts`) is separate and unchanged. Rolling a secret sends two `v1` values for 24 hours.
- **Delivery:** the event is written to the outbox in the same transaction as the change it describes; the worker sends it. At-least-once; receivers dedupe by event id; order is not guaranteed, and each event carries its whole object, exactly as `GET /v1/events/{id}` shows it, with the object's status when the event was sent (rendered once at fan-out, so retries and Resend send the same bytes; owner, 18 Dec 2026). Every delivery carries `TipMe-Webhook-Version: 2026-12-16`. The header is set when each delivery is sent, while the body is frozen at fan-out: before any future version bump, store the version with each delivery (set at fan-out) and send that, so a retry or Resend of an old body keeps its own label (review m1, PR #547).
- **Supporter names stay in webhooks (owner, 18 Dec 2026: "keep names in webhooks").** A body's tip or checkout carries `supporter_name`, the optional name the supporter typed (null if blank), exactly as `GET /v1/tips` returns it. Never an email, phone or message: the body is the event as `GET /v1/events/{id}` shows it to a key without `tips.messages:read`. Endpoints have no scopes, so the account owner's registered endpoints get the name for every tip event they chose. The privacy register records this as provisional until D-07 and a legal check.
- **OAuth apps (step 8): bodies follow the app's granted scopes.** An app's webhook bodies carry only what the account granted it, as its token would read through the API. Without `tips:read` the app gets no tip objects and no supporter names; without `payouts:read`, no payout objects; and, as for every webhook, never a message, email or phone.
- **Retries (Claude's proposal):** 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h, 24 h (about 3 days), then failed. An endpoint failing every delivery for 3 days is turned off and its owner emailed.
- **Safety:** resolve the host once and refuse private, loopback and link-local addresses; no redirects followed; 10-second timeout; response bodies not stored beyond the first 1 KB.
- **Log and replay:** the dashboard shows 30 days of deliveries (event, status code, time, attempts) with "Resend". `GET /v1/events` covers anything older than a retry window.
- **Incoming webhooks stay as they are** (`apps/api/src/webhooks/`): authenticate, store, dedupe, then process.

## App fee mechanics (a platform's own fee)

- **Owner's rules:** an app may add its own fee on top; TipMe keeps its fee; the supporter sees the full total before paying; big platforms may get custom TipMe rates by agreement.
- **Name (Claude's proposal):** the platform's fee is `app_fee` everywhere (contracts, schema, ledger account `app_payable`), because `platformFeeMinor` already means TipMe's own fee in today's quotes and schema.
- **Quote:** the app sets `app_fee` as a percentage or fixed amount in its settings, or per checkout within its setting. The quote stores the tip, the app fee and TipMe's fee separately. Cap (Claude's proposal): 10% of the tip, admin-settable, pending the margin check.
- **What the supporter sees:** "Tip ₦5,000 · Example App's fee ₦250 · Total ₦5,250" on the tip page before the partner's checkout, and on the receipt.
- **Ledger (Claude's proposal):** on `tip.paid`, the posting credits the recipient's payable with the tip minus TipMe's fee, TipMe's revenue with its fee, and a new `app_payable` account for the app with its fee. One balanced, append-only posting, keyed to the tip, as today.
- **Processing on the app fee:** TipMe's fee rates include processing on the tip. Processing on the platform's extra amount is a real cost. Claude's proposal: deduct it from the app's fee at the rate recorded in Ops card costs, and show the app its net per tip. To be confirmed after the margin check.
- **Who can be charged an app fee (owner, 16 Dec 2026):** only TipMe users who connected that app and saw the fee on the consent screen, never anyone else's tips; and only You collect recipients for now, because the money is already on TipMe's account. A connected direct-route recipient can still be tipped through the app, but without an app fee (`APP_FEE_UNAVAILABLE`). You collect is off in production today, so app fees wait for it.
- **Paying the platform (owner, 16 Dec 2026):** the app's owner is a TipMe account (person or business). App fees go to a separate "App earnings" balance (`app_payable`) in Developers → Apps, with its own Withdraw button, limits and verification, never mixed with the tip balance. It still pays out through TipMe's withdrawal machinery and the ₦50 fee. Its exact limits and verification are open (payee item below).
- **Refunds (owner, 16 Dec 2026):** the app fee is refunded the same way as TipMe's own fee: a staff refund keeps it, as TipMe keeps its own; a chargeback gives it back, taken from `app_payable`. How that works in practice is Claude's proposal: below zero holds App earnings withdrawals until later fees cover it (the existing `BALANCE_BELOW_ZERO` rule).
- **Custom TipMe rates by agreement:** set per app in Ops, inside the plan-fee bounds (2–10%), never below the 2% floor (owner, 16 Dec 2026). A two-person serious action, audited, for new quotes only.
- **Switch:** `developer_app_fees`, a money switch, off by default; first turned on only after a sandbox test with real partner sandbox flows.

## Developer dashboard screens (to design later in the single existing artifact `WuaZC9HXBo6ezBisVDKGG3`)

No design is made here, and no new artifact. Each screen is drawn in the existing artifact with the `tipme-dashboard` skill, passes the board design gate, and is approved in the usual batches.

1. **Developers home:** getting-started checklist, test/live toggle, links to docs.
2. **API keys:** list, create (name, mode, kind, scopes, allowed origins, return URLs), reveal once, roll, revoke.
3. **Webhooks:** endpoints, events, secret, "Send a test event", delivery log with Resend.
4. **Request log:** last 30 days: time, method, route, status, key or app, request id. No bodies.
5. **Usage and limits:** today's and this month's calls against the plan's limits; upgrade hint.
6. **Apps:** list; app settings (details, redirects, scopes, fee, webhook); credentials; submit for review; connected accounts count; App earnings with its own Withdraw.
7. **Button & links:** the widget and link builder with live preview.
8. **Settings → Connected apps** (every user): apps allowed, permissions, last use, Revoke.
9. **OAuth consent screen** (public, signed-in).

## Ops screens and permissions (Claude's proposal)

- **Developers overview:** calls, errors, top keys and apps, failing webhook endpoints, checkouts created per key, secret-scanning alerts.
- **App review queue and app detail:** approve, reject with reason, suspend, custom TipMe rate, app-fee earnings.
- **Key lookup:** by prefix and last four; revoke with a reason.
- **Limits:** the plan table above and the app-fee cap.
- **New permissions** in `packages/contracts/src/ops-catalogue.ts`: `developers.view`, `developers.manage` (review, suspend, revoke). **New serious actions:** `developer_limits.change`, `developer_app_rate.change`, `app_fee_cap.change` (two-person, audited, like `plan_fees.change`).
- **New switches:** `developer_api` (whole public API, live side), `oauth_apps`, `developer_app_fees` (money). All off by default. Test mode runs on staging only; it reaches production only when the owner opens it there.

## Abuse and security

- **Key leaks:** recognisable prefixes plus checksum; join GitHub's secret scanning partner programme so leaked keys reported by GitHub are revoked at once and the owner emailed (an endpoint on the public host verifies GitHub's signature). Secret keys used from a browser are refused and reported.
- **Card testing:** cards are entered only on the partner's hosted page; API checkouts still count against per-key, per-page and per-supporter-address limits; a key or app with many failed payments in an hour is paused automatically and raises an Ops issue. The minimum tip stays.
- **Fraud and self-tipping:** API tips are ordinary tips, so You collect trust limits, holds, first-withdrawal verification and the bank-name check apply. Platform balances get the same.
- **Phishing apps:** review before reaching other users, consent screen shows verified domain and review state, staff suspend in one step.
- **The live payments hold** closes API and widget checkouts with the rest.
- **Logs:** never log keys, tokens, secrets, supporter details or message text; request logs keep no bodies.
- **Terms:** developer terms and acceptable use are needed before live access (open items).

## Docs site (`docs.usetipme.xyz`)

- **Code:** `apps/docs`, Fumadocs (versions as the owner chose; the builder confirms the current 17.x and 13.x releases and their licence at install and adds them to `docs/third-party-component-register.md`).
- **Hosting:** built as static files in CI, served by Caddy on the app server as a new site block. No running process. Search uses Fumadocs' static index.
- **Brand:** TipMe purple, white and black, the poster look's type, light and dark.
- **Structure:**
  - Start here: 5-minute quick start (button first, then one `curl` with a test key).
  - Guides: tip button and widget; tip links and QR codes; API keys and scopes; test mode; checkouts; webhooks (with signature checks); Connect with TipMe (OAuth); app fees; errors; rate limits; idempotency; going live checklist.
  - Examples: copy-paste in curl, JavaScript (browser and Node), Python and PHP, plus HTML for the widget.
  - API reference: from `docs/api/public-openapi.json` with fumadocs-openapi, including "Try it".
  - What's new; Status (link out); Terms for developers.
- **"Try it":** calls the public host from the browser. A test key may do anything it may do elsewhere. A live key may only read (owner, 29 Dec 2026: seeing live data there is useful); the page and the server both refuse it for a write, so no real checkout is started from the docs. Only the exact origin `https://docs.usetipme.xyz` is allowed: any other site is refused as before. The key stays in the page's memory and is never stored.
- **What's new:** changelog entries tagged "developers", drafted from PRs and approved by staff with `changelog.publish` (the existing flow in `apps/api/src/changelog`). The docs build reads the approved developer entries; publishing one triggers a docs rebuild.

## Status page

Upptime in its own public repository (for example `SYNQ-HQ/tipme-status`) on GitHub Pages at `status.usetipme.xyz`. Checks every 5 minutes: the web app, the app API health, the public API, the docs site. Incidents are GitHub issues. Free on a public repository; nothing runs on TipMe's server. Linked from the docs and the API's error docs.

## Build order (one programme, behind switches)

Each step is one PR (or one small stack), merged to `dev` in this order. Migrations go in order with fresh journal timestamps. At most two heavy builders at once; shared files (contracts, schema, Ops catalogue) have one owner per step.

1. **Foundations:** public Nest app and container, Caddy host, `developer_api` switch, key tables (hashed), key guard, scopes, error format, rate limits, request log, public OpenAPI file and check, `GET /v1/me`, `GET /v1/pages/{handle}`.
2. **Test mode:** test tables, pretend pay page, test checkouts; on staging only.
3. **Live checkouts:** pending API checkouts (`POST/GET /v1/checkouts`), TipMe's page creating the quote and intent on Pay, return link, `checkout.expired`, idempotency, hold and You collect paths, card-testing and open-pending limits.
4. **Reads:** tips, balance, payouts, events. (The CSV export is a dashboard download, built with step 6.)
5. **Webhooks:** endpoints, outbox events, worker delivery, signing, retries, log, resend.
6. **Developer dashboard:** screens 1–5 designed in the artifact, approved, then built.
7. **Button and links:** builder, `embed.js`, `/embed/*` framing rule.
8. **OAuth:** apps, consent screen, tokens, revoke, Connected apps, review queue, `oauth_apps` switch.
9. **App fees:** quote, display, `app_payable` ledger account, earnings, withdrawal, refunds and chargebacks, Ops cap and custom rates, sandbox test; `developer_app_fees` switch.
10. **Ops screens and secret scanning:** overview, limits, key lookup, GitHub partner endpoint.
11. **Docs site** (independent; can start after step 1): guides grow with each step.
12. **Status page** (independent, any time).
13. **What's new feed** (after step 11).

Going live needs: the "must be confirmed before launch" item settled, developer terms published, the margin check done, and the owner turning on the switches.

## Open items for the owner, partner or legal

The owner's answers of 16 Dec 2026 (decisions 7–14 above) closed the design questions. Still open:

1. **Partner and legal (blocks live):** confirm an open API and app fees fit TipMe's collection setup.
2. **Margin check:** TipMe's real margin per API tip at the partner's current rates; then the app-fee cap and who pays processing on the app fee.
3. **Refund and chargeback detail** beyond decision 11, if the partner's refund and dispute flows need more.
4. **App payees:** verification and limits for App earnings withdrawals, and a written agreement with platforms.
5. **Developer terms, API acceptable use and privacy policy changes** (apps reading tips and messages; D-07). The Terms' acceptable-use section is still only a heading.
6. **GitHub:** enrol in the secret scanning partner programme; a public status repository on the org.
7. **Scope later:** Giving and Business management through the API, and official SDKs.

## Left to the builder

- Table and column names, id encoding, and the public error-code list.
- Exact retry timings, log retention within the stated bounds, and limit numbers within what Ops allows.
- Whether the tip page already reads a preset amount and source from a link.
- How the docs rebuild is triggered on a changelog publish.
- Example languages beyond the four listed.
