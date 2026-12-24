# Own checkout, step 1: provider and API

**Goal:** the server can open a tip's payment for TipMe's own page (`/pay/<tipId>`), behind a switch that is off. No page yet: step 2 builds it.

**Spec:** docs/superpowers/specs/2026-12-22-own-checkout-design.md (read it first; it wins over this plan).

## Constraints

- AGENTS.md financial invariants apply. Success, price and fee come only from the server and the partner's signed events.
- Switch `own_checkout`: money, off by default. Off, every request, answer and log is byte-for-byte as today.
- Only quotes with `collectionMode === 'collect'` use it. Every other tip keeps the hosted page, switch on or off.
- The payment secret (`client_secret`) is never stored in our database, never logged, never in an error, and is sent only to a holder of the tip's receipt token, with `Cache-Control: no-store`.
- The partner is never named in anything public (answers, OpenAPI text, docs pages): "payment partner". Never call the partner's API: use the pretend partner and stubbed fetch.
- No migration expected. If one proves necessary, stop and report.
- Work under the existing claim (`claimAttemptStart`, `markAttemptInitiated`, `markAttemptUnknown`, `markAttemptStartFailed`). Do not add a second way to open a payment.

## Tasks (test first, one commit each)

**1. Provider port and partner adapter** (`packages/payments/src/provider.ts`, `bachs/provider.ts`)

- `initializeCollectCheckout` takes `ui?: 'hosted' | 'embedded'` (default hosted: request body unchanged). Embedded sends `ui_mode: 'embedded'` and returns `{ providerReference, clientSecret, expiresAt }`; `checkout_url` is then `null`. `scripts/own-checkout-sandbox.mjs` has the request that worked, including which URLs to send.
- New `readCheckoutSession(providerReference)`: `{ ui: 'hosted', checkoutUrl } | { ui: 'embedded', clientSecret }`, plus whether it is still open and when it expires. The partner returns `client_secret` on a read.
- An embedded answer without a usable secret is an uncertain outcome, like an unsafe hosted URL today.
- Check that errors and logs from the client can't carry the response body.

**2. Pretend partner** (`mock/mock-provider.ts`): the same two abilities, keeping one checkout per attempt and the `ui` it was first opened with. Its secret must look like a secret but be plainly pretend. Step 2 will need a pretend browser script; not now.

**3. Switch** `own_checkout` (`packages/contracts/src/switches.ts`, tests that count switches, `docs/runbooks/settings-and-switches.md`), following `business_pro_billing`.

**4. Two-step opening** (`apps/api/src/checkout`)

- `createIntent`: switch on and quote collect → nothing is opened; `checkoutUrl` is `<web origin>/pay/<tipId>`. All of today's refusals that come before opening still come first.
- A replay whose attempt already has an embedded checkout answers `/pay/<tipId>`; one opened hosted answers its hosted URL. This holds with the switch turned off in between: a payment finishes the way it started.
- `GET /v1/tips/:tipId/payment` (receipt token, as the status endpoint takes it): what the page needs before it opens anything. Recipient as the status view shows them, the tip, any app fee and the total in minor units, currency, supporter label, allowed methods, the return host, the tip's state, whether a payment is open and until when, and the partner script's address for this environment. No secret here.
- `POST /v1/tips/:tipId/payment` (receipt token), body `{ ui: 'embedded' | 'hosted' }`: opens it once, or returns the one already open. Answer `{ ui: 'embedded', clientSecret, expiresAt } | { ui: 'hosted', checkoutUrl }`. **The first `ui` wins** for the attempt; a later request with the other gets the first one's answer.
- Move the opening code out of `createIntent` into one function both paths use; do not copy it.
- Refusals: live payments hold, page paused, quote expired, account changed, already paid, tip no longer payable, wrong or missing token (same answer as an unknown tip), rate limit like the status endpoint's neighbours. A replay during the hold still returns a payment already open.
- Hosted API checkouts (`api-checkout`) keep following `checkoutUrl`; make sure `paying` still makes sense when Pay was pressed but nothing is open yet.
- An attempt left CREATED because the supporter never reached the page: find out how expiry treats it today and prove the tip is cancelled cleanly without asking the partner.

**5. Contracts and API documents**: types in `packages/contracts/src/checkout.ts`; regenerate `openapi.json` (build `@tipme/api` first). The public developer API document must not change.

## Tests that must exist

Two requests at once open one payment; the same request twice; hosted after embedded, and the reverse; switch turned off after an embedded open; the hold turned on between the tip and the payment; a quote that expired in between; a direct (creator's account) tip with the switch on is unchanged; a wrong token; uncertain answer from the partner stays UNKNOWN and is never retried; the secret in no log line and no database column; the signed event settles an embedded payment exactly as a hosted one; an unopened tip expires.
