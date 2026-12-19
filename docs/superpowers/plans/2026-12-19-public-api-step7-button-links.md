# Public API step 7 (Button and links) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone with a live TipMe page can put a tip button on their own website with no keys: a builder in Dashboard → Developers → Button & links (also reached from My QR) hands out a script snippet with an integrity hash, an iframe snippet, a tip link with an optional starting amount and source tag, and that link's QR code. The script (`/embed/v1.js`) and the framed page (`/embed/<handle>`) only ever open the normal TipMe tip page in a new window; payment never happens inside the host site.

**Approval:** the owner approved board `#/button-links` (artifact WuaZC9HXBo6ezBisVDKGG3, version 1797681395-9c09) and all 10 board defaults on 19 Dec 2026: "approved with defaults".

**Architecture:** Mostly web. One static, frozen script `apps/web/public/embed/v1.js` upgrades a plain `<a data-tipme>` link into the classic button or the small badge (drawn in a shadow root, no request to TipMe until a tap) and replaces it with an iframe of `/embed/<handle>` for the inline card. `/embed/<handle>` is a server-rendered page with no site chrome, the only path the site lets anyone frame (`frame-ancestors *`); every other page keeps `frame-ancestors 'none'` and `X-Frame-Options: DENY`. The tip page learns to start on `?amount=` and to carry `?src=<tag>` onto the tip; the tag is kept beside the tip in a new side table (`tip_link_tags`, as `tip_campaigns` is) and shown to the page owner. When the receipt page has the paid status from TipMe's API and the window was opened by a script (`window.opener`), it posts one `tipme:paid` message (public tip id, amount, currency; no names). The builder is a sixth Developers tab inside the step 6b `DevelopersFrame`, drawn exactly as the board.

**Tech Stack:** Next.js 16 App Router, React 19, `@tipme/contracts` (zod 4), Drizzle/Postgres (one migration), NestJS 12 (tip intent, public tip read), plain ES2017 for `embed/v1.js` (no build step, no dependencies), node:test, Playwright (lane 7).

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Button, widget, links and QR (no sign-in)", "Developer dashboard screens" 7, "Docs site", "Abuse and security", build order 7). Previous plans: `2026-12-18-public-api-step6a-dashboard-api.md` (overview gate), `2026-12-18-public-api-step6b-dashboard-screens.md` (frame, parts, sub-nav), `2026-12-17-public-api-step4-reads.md` (public tip object), `2026-12-16-public-api-docs-site.md`. Board: artifact `WuaZC9HXBo6ezBisVDKGG3`, route `#/button-links`, B1 (builder, 12 states), B2 (the embed on an example website, 6 states), B3 (the `/embed` page, 7 states), with the owner questions and Claude's defaults listed on the board.

## What the code does today (checked 19 Dec 2026 on `dev`, bc5563820)

- **The tip page reads no preset amount from its link.** `apps/web/src/components/appreciation-form.tsx` starts on `amountOptions(tipAmounts).defaultMinor` (`apps/web/src/lib/tip-amounts.ts`: the page's chosen start on Pro, else the preset closest to ₦2,000); nothing reads `location.search`. Standard amounts ₦2,000 / ₦5,000 / ₦10,000, minimum ₦2,000; a Pro page sets its own (never below the floor).
- **The only query word on a tip link is `?src=qr`.** `referrerChannel` (`apps/web/src/lib/analytics-core.ts`) turns it into the analytics channel `qr`, and `profileViewed` strips it from the address. My QR adds it (`apps/web/src/app/dashboard/work/sections/my-code.tsx`, `production-launch.ts` keeps it through the launch redirect). There is no tag on tips. A campaign is a path (`/@handle/<ending>`), sent as `campaign` on the tip intent and stored in `tip_campaigns`.
- **Every page refuses framing.** `apps/web/src/lib/security-headers.ts` sets `frame-ancestors 'none'` and `X-Frame-Options: DENY` for `/:path*`; only `/studio-preview` is `'self'`/`SAMEORIGIN`. The edge (`deploy/edge/Caddyfile`, `(website)`) adds only HSTS, so the app's headers are the whole story for the web host.
- **The public tip object already has `source`** (`'tipme' | 'api_key'`, `packages/contracts/src/public-api/reads.ts`), so the link tag needs another field name: `tag`.
- **Developers** is gated by `GET /v1/me/developer/overview` (404 while `developer_api` and `developer_test_mode` are both off) in `DevelopersFrame`; sub-nav `TABS` in `components/dashboard-poster/developers/parts.tsx`.
- **Docs:** `apps/docs/content/docs/guides/button-and-widget.mdx` and `tip-links-and-qr.mdx` describe all of this as "Coming soon"; `quick-start.mdx` promises the dashboard's snippet with its integrity hash.

## Global Constraints

- Copy the boards exactly (B1–B3): words, order, sizes, colours. Where the board is silent, the smallest call, listed in the PR body. The board's owner questions are answered with Claude's defaults unless the owner says otherwise before the build; the PR body lists each.
- Payment never happens in a frame or on a host site. Every tap opens the normal tip page; card entry stays on the payment partner's hosted checkout. Never name the payment partner. Nothing here implies partner, legal or regulatory approval ("tips from your own site" is in the spec's must-confirm item).
- Embed privacy (spec): `/embed/*` and `embed/v1.js` set no cookies, read or write no `localStorage`/`sessionStorage`/IndexedDB, load no analytics or third-party code, and send nothing about the supporter to the host page. The only message is `tipme:paid` with the public tip id, amount (kobo, string) and currency: never a name, message, email or phone.
- `tipme:paid` is best effort and never proof of payment; it is sent only after the receipt page's status comes from TipMe's API (`tip.state === 'paid'`), never from a redirect query.
- Only `/embed/:path*` is framable. Every other path keeps today's headers byte for byte (tests compare).
- `embed/v1.js` is frozen once merged: its SHA-384 is committed and a test fails if the file changes. A change ships as `v2.js`; `v1.js` stays served forever.
- Money rules are unchanged: `?amount=` only chooses where the form starts; the quote, minimum, fees, live payments hold and You collect rules run as today.
- Migration `0173_tip_link_tags`, journal `when` later than every existing entry (a migration with an older `when` is silently skipped). fix/dev-screens-followups takes 0172 (endpoint disabled-at + secret last 4); if another branch takes 0173 first, renumber and re-timestamp at merge. Never edit 0001–0172.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`.
- Checks once each: touched unit tests, web and API typecheck, lint, the new e2e specs on lane 7, `pnpm api:openapi --check` and the public OpenAPI check before pushing.

## Decisions this plan makes (board defaults; the owner may change them)

1. **Gate.** The builder shows wherever Developers shows (overview answers: a developer switch is on), poster dashboard only (`dashboard_poster`, as D1–D5). `/embed/<handle>` answers only while `developer_api` is on (read from `/health/release`, which gains `developerApi`); off, it is a plain 404 page with no chrome. `embed/v1.js` is a static file and is always served: on its own it only turns a link to the public tip page into a button, and nobody gets a snippet while the builder is hidden. Production stays closed until the owner opens the live API (the partner and legal item); staging turns `developer_api` on to test.
2. **`?amount=`** is whole naira, digits only (`^[1-9][0-9]{0,8}$`), read by the tip form on first render: at or above the page's minimum it becomes the starting amount (the matching key if it is a preset, else the typed field); anything else is ignored with no message. The supporter can change it. Works on every plan (it is one link, not the page's preset list).
3. **`?src=<tag>`**: `^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$` (1–32), `qr` reserved. `src=qr` keeps meaning a QR scan (analytics channel `qr`), and also tags the tip `qr`. Any other valid tag: channel stays from the referrer, the tag rides the tip intent as `tag` (lenient like `campaign`: malformed is dropped, never a refusal, not in the request fingerprint), stored in `tip_link_tags`. Shown to the page owner only: Tips detail ("From link: menu"), the dashboard CSV export (`tag` column), the public API tip (`tag: string | null`, additive) and therefore webhook bodies. Never shown to supporters, never on receipts.
4. **Popup or tab.** `embed/v1.js` opens the tip with `window.open(url, 'tipme-tip', 'popup,width=480,height=780')` when `matchMedia('(pointer: fine)')` and the popup opens; else it lets the link open in a new tab (`target="_blank"` without `noopener`, so `window.opener` exists). The URL carries the snippet's amount and tag, plus nothing else.
5. **`tipme:paid`.** Posted by the receipt page (`apps/web/src/app/tip/[tipId]/status-view.tsx`) once per tip per page load, when the API status is `paid` and `window.opener` is set and not closed: `opener.postMessage({ type: 'tipme:paid', tip: 'tip_…', amount: '500000', currency: 'NGN' }, '*')`. `'*'` because the host's origin is unknown and the message holds nothing private. The `/embed/<handle>` frame, as the popup's opener in the iframe case, accepts the message only from its own origin, shows "Thank you.", and forwards the same object to `parent` with `'*'`. If the payment partner's checkout cuts `window.opener` (a `Cross-Origin-Opener-Policy` on its pages), no message arrives; the docs say so (Task 8 checks it on the sandbox).
6. **Colours** purple (default), black, white; no custom colours or sizes. Purple and black carry a 2 px white outer ring, white a 2 px black inner ring, so each reads at 3:1 on any host background (board B2 note).
7. **Inline card** shows the page's public display name and photo (as the public page does), served inside TipMe's frame, and the page's own presets; the builder can hide some (at least one stays) but not set new ones (choosing amounts is Pro's Page Studio).
8. **Creator pages only.** No business (`/b`) or Giving (`/give`) buttons in step 7.
9. **`/embed/<handle>` query:** `style=button|badge|card` (default `button`), `label` (≤ 30 characters, plain text, else "Tip {first name}"), `colour=purple|black|white`, `amounts=` (comma list of whole naira, each must be one of the page's presets; else the presets), `src=` (tag rule above), `theme=light|dark`. Unknown values fall back to defaults; nothing is an error page.
10. **Caching.** `embed/v1.js`: `Cache-Control: public, max-age=31536000, immutable`, `Access-Control-Allow-Origin: *`, `Cross-Origin-Resource-Policy: cross-origin` (SRI with `crossorigin="anonymous"` needs CORS). `/embed/<handle>`: `Cache-Control: public, max-age=60, s-maxage=300`; the edge caches nothing today, so this is the browser's and any CDN's.
11. **Words** come from the board: "Tips are paused here." when the page is not taking tips (tipping closed, page hidden or the live payments hold), "No tip page here." for an unknown, moved-away or not-live handle (old handles are not followed, as `GET /v1/pages/{handle}`), "Thank you." after `tipme:paid`.

## Review Focus

1. No path but `/embed/*` changed its `Content-Security-Policy` or `X-Frame-Options` (Task 2 unit test over every `headers()` entry; e2e asserts `/@handle` and `/dashboard` still answer `frame-ancestors 'none'` and `DENY`).
2. `/embed/<handle>` sets no cookie, writes no storage and makes no request beyond its own HTML, CSS, fonts and the photo (Task 4 e2e watches `page.on('request')`, `context.cookies()`, and a storage spy).
3. `tipme:paid` fires only from an API-confirmed `paid` status, once, with exactly `{ type, tip, amount, currency }` (Task 6 unit + e2e "message shape" and "no message while pending").
4. `?amount=` under the minimum, with letters, or above 9 digits does nothing; a valid one never skips the quote (Task 5 unit `startAmount`, e2e).
5. `embed/v1.js` is byte-identical to the committed hash, under 4 KB gzipped, and never touches storage or cookies (Task 3 unit: hash, size, a source scan for `cookie`, `Storage`, `fetch`, `XMLHttpRequest`).

---

### Task 1: Shared words and rules (contracts)

**Files:**

- Create: `packages/contracts/src/tip-link.ts` (export from `index.ts`)
- Modify: `packages/contracts/src/checkout.ts` (`tag` on `tipIntentRequestSchema`, lenient), `packages/contracts/src/public-api/reads.ts` (`tag: z.string().nullable()` on `publicApiTipSchema`), `packages/contracts/src/release.ts` (`developerApi: boolean`)
- Test: `packages/contracts/test/tip-link.test.mjs`

**Interfaces (produced):** `TIP_LINK_TAG` (regex), `parseTipLink(search: string, minMinor: number): { startMinor: number | null; tag: string | null }`; `EMBED_STYLES = ['button','badge','card']`, `EMBED_COLOURS = ['purple','black','white']`, `embedOptions(query, page): { style, colour, label, amountsMinor, tag, theme }` (defaults per decision 9); `TipmePaidMessage = { type: 'tipme:paid'; tip: string; amount: string; currency: 'NGN' }` and `tipmePaidMessage(view)`; `EMBED_SCRIPT_PATH = '/embed/v1.js'`.

- [ ] Failing tests: `parseTipLink('?amount=5000&src=menu', 200000)` → `{ startMinor: 500000, tag: 'menu' }`; `amount=500` (under minimum), `amount=5e3`, `amount=0`, `amount=1234567890`, two `amount`s → `startMinor: null`; tags `Menu`, `-a`, `a-`, 33 characters, `a b` → `null`; `src=qr` → `tag: 'qr'`; `embedOptions` falls back on every bad value and keeps only amounts that are presets; `tipmePaidMessage` has exactly four keys; `tipIntentRequestSchema` drops a malformed `tag` and keeps a good one; the public tip schema accepts `tag: null`.
- [ ] Implement; pass; commit.

### Task 2: Framing rule for `/embed/*` only

**Files:**

- Modify: `apps/web/src/lib/security-headers.ts` (`EMBED_SOURCE = '/embed/:path*'`; `contentSecurityPolicy({ … framedByAnyone })` → `frame-ancestors *`; `securityHeaders` leaves `X-Frame-Options` out when framed by anyone), `apps/web/next.config.ts` (site-wide source becomes `'/((?!embed/).*)'`; an `/embed/:path*` entry; `/embed/v1.js` adds the cache and CORS headers of decision 10)
- Test: `apps/web/test/security-headers.test.mjs` (extend)

- [ ] Failing tests: the embed policy is today's site policy (no Studio frame origins) with `frame-ancestors *` and no `X-Frame-Options`; every other entry is unchanged (snapshot today's three entries' values first, then compare); the site-wide source does not match `/embed/ada` or `/embed/v1.js` and matches `/`, `/@ada`, `/dashboard`, `/embedded` (no slash), `/embed` (bare) — bare `/embed` keeps refusing frames; `/embed/v1.js` gets `immutable`, `Access-Control-Allow-Origin: *`, `Cross-Origin-Resource-Policy: cross-origin`.
- [ ] Implement; pass; commit. Note in the PR that the edge adds nothing here (`(website)` block sets HSTS only).

### Task 3: `embed/v1.js`

**Files:**

- Create: `apps/web/public/embed/v1.js` (hand-written, commented, ES2017, an IIFE, no dependencies), `apps/web/src/lib/embed/embed-version.ts` (`EMBED_V1_SRI = 'sha384-…'`), `apps/web/scripts/embed-hash.mjs` (prints the SHA-384 of the file in SRI form; `pnpm --filter @tipme/web embed:hash`)
- Test: `apps/web/test/embed-script.test.mjs` (node: hash, size, source scan); behaviour in `tests/e2e/embed-script.spec.ts` (a host page on another origin loads the snippet: button, badge, card, no-JS link, keyboard, popup and tab paths)

Behaviour: on load (and once more on `DOMContentLoaded`), for each `a[data-tipme]` not yet upgraded: read `data-tipme` (handle, `^[a-z0-9_]{3,30}$`, else leave the link alone), `data-style`, `data-label`, `data-colour`, `data-amounts`, `data-amount`, `data-src`. Button and badge: replace the link's content with a shadow root holding the board's `.tmb`/`.tmg` (inline CSS, system font stack with Manrope first, no web font download), keep the element an `<a href>` to `https://usetipme.xyz/@handle?amount=…&src=…` so keyboard, middle-click and no-JS all work; a click runs decision 4. Card: replace the link with an `<iframe src="https://usetipme.xyz/embed/<handle>?style=card&…" title="Tip <label> on TipMe" loading="lazy" style="border:0;width:100%;max-width:380px;height:330px" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin">` (`allow-same-origin` so the frame is its own origin and can check message origins; it still can't touch the host). No `fetch`, no cookies, no storage, no globals except `window.__tipmeEmbed = 1` (double-load guard).

- [ ] Failing tests: the committed SRI equals the file's SHA-384; gzip size < 4,096 bytes; the source has no `document.cookie`, `localStorage`, `sessionStorage`, `indexedDB`, `fetch(`, `XMLHttpRequest`, `eval`, `new Function`; the origin is a single constant `https://usetipme.xyz`.
- [ ] Implement; pass; commit. The builder reads `EMBED_V1_SRI` from `embed-version.ts`, never computes it at run time.

### Task 4: The `/embed/<handle>` page

**Files:**

- Create: `apps/web/src/app/embed/[handle]/page.tsx` (server), `apps/web/src/app/embed/[handle]/embed-widget.tsx` (client island: amount chips, open, message relay), `apps/web/src/app/embed/embed.css` (the board's `.tmb`/`.tmg`/`.tmc`/`.bemb`, light and `theme=dark`)
- Modify: `apps/web/src/components/web-vitals-reporter.tsx` and any other root-layout piece that sends, stores or shows something (`UpdateNotice`, site header/footer, skip link, pilot notice, theme storage: audit `apps/web/src/app/layout.tsx`) so each is a no-op under `/embed/`; `apps/api/src/release/release.controller.ts` (`developerApi`), `apps/web/src/lib/` (a `getDeveloperApiOn()` like `page-studio-switch-api.ts`)
- Test: `tests/e2e/embed-page.spec.ts`

- [ ] Page: switch off → `notFound()`; reads the public profile through the existing server fetch (`profiles-api`), current handle only; states per decision 11; `robots: noindex, nofollow`; no `ProfileViewTracker`. Footer (TipMe mark + "How TipMe handles your data" → `/legal/privacy`) only when not framed (a tiny inline check `window.top === window.self` toggles a class; framed pages show the widget alone). The widget opens `https://usetipme.xyz/@handle?amount=…&src=…` with decision 4; listens for `message` from its own origin with `type === 'tipme:paid'`, shows "Thank you." (`role="status"`), forwards to `parent`.
- [ ] Failing e2e first: frame it from a test page on another origin (Playwright route to `http://host.test`) and it loads; `/@ada` framed from the same host is blocked; no `Set-Cookie`, no storage writes, requests only to the web origin and the photo; each B3 state by stubbed profile (live, paused, unknown, moved handle); `theme=dark`; keyboard: chips and button reachable, focus visible; axe clean; 360 px no sideways scroll.
- [ ] Implement; pass; commit.

### Task 5: The tip page reads `?amount` and `?src`; the tag is kept

**Files:**

- Create: migration `packages/database/drizzle/0173_tip_link_tags.sql` + journal entry (fresh `when`); `tipLinkTags` in `packages/database/src/schema.ts` (`tip_id` pk → `tips.id`, `tag text not null`, check on the tag rule, index on `(tag)`); `recordTipLinkTag` beside `tipCampaigns` writes in `packages/database/src/operations/campaigns.ts` (or a new `tip-link-tags.ts`)
- Modify: `apps/web/src/components/appreciation-form.tsx` (start amount from `parseTipLink`, send `tag`), `apps/web/src/lib/analytics.ts` (`src=qr` stays the channel; strip `src` from the address only for `qr`, as today), `apps/api/src/checkout/checkout.service.ts` and `createPaymentIntent` (store the tag in the same transaction as the intent, like `campaign`), `apps/api/src/public/…` tip read and `packages/database/src/operations/api-event-views.ts` (`tag` on the tip view, so `GET /v1/tips` and webhook bodies carry it), the dashboard tip detail and CSV export (one `tag` column), `docs/api/public-openapi.json` (regenerated)
- Test: `apps/web/test/tip-link.test.mjs`, API integration test for the intent, `tests/e2e/profile-page.spec.ts` (extend)

- [ ] Failing tests: `/@ada?amount=5000` starts on ₦5,000 (preset key pressed); `?amount=7500` fills the typed field with 7,500 and quotes it; `?amount=500` starts on the default; the quote request is still made (no skipped quote); `?src=menu` sends `tag: 'menu'` on the intent and the paid tip reads `tag: 'menu'` in `GET /v1/tips` and the Tips detail; `?src=qr` still records `qr_scanned` and strips `src`; a malformed tag is dropped and the tip goes through; the tag is not on the receipt, not in the supporter email.
- [ ] Implement; pass; `pnpm api:openapi --check` and the public OpenAPI check; commit.

### Task 6: `tipme:paid` from the receipt

**Files:**

- Create: `apps/web/src/lib/embed/tipme-paid.ts` (`postTipmePaid(view, win)`, pure enough to unit test with a fake window)
- Modify: `apps/web/src/app/tip/[tipId]/status-view.tsx` (call it in an effect keyed on the tip id when `paid`)
- Test: `apps/web/test/tipme-paid.test.mjs`, `tests/e2e/embed-message.spec.ts`

- [ ] Failing tests: posts once with exactly the four keys when `paid` and an opener exists; nothing when `pending`, `declined`, no opener, opener closed, or on a re-render; the public tip id uses the public API's `tip_` encoding (reuse its helper, never the raw uuid). E2E (mock payment mode): a host page opens the tip in a popup, pays on the mock checkout, and receives the message; the iframe case relays it to the host; the host never receives a name.
- [ ] Implement; pass; commit.

### Task 7: The builder (B1) and the My QR link

**Files:**

- Create: `apps/web/src/lib/developers/embed-snippet.ts` (`scriptSnippet(opts)`, `iframeSnippet(opts)`, `tipLink(opts)`, `builderErrors(fields, page)`), `apps/web/src/components/dashboard-poster/developers/button-links.tsx`, `apps/web/src/app/dashboard/developers/button/page.tsx`
- Modify: `components/dashboard-poster/developers/parts.tsx` (`DevTab` gains `'b1'`, sixth tab "Button & links"; the Test/Live switch is hidden on this tab and the board's line shows instead), `lib/developers/developer-paths.ts` (`developerHref.button`), `components/dashboard-poster/developers/developers.css` (the board's `.blf` rules, as viewport units), `apps/web/src/app/dashboard/qr/qr-studio.tsx` ("Tip button for your website" beside "SVG for print", only while Developers is open; links to `…/button?from=qr&tab=qr`), `components/dashboard-poster/developers/developers-home.tsx` (the "Coming later" card drops "a tip button and link builder")
- Test: `apps/web/test/embed-snippet.test.mjs`, `tests/e2e/dashboard-developers-button.spec.ts`

- [ ] Failing unit tests: snippets exactly as the board (B1.1 script with `integrity="${EMBED_V1_SRI}" crossorigin="anonymous" async`, the plain link inside; B1.2 iframe with `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin"` and sizes (`allow-same-origin` keeps the frame on its own origin so it can check message origins; it never reaches the host page); B1.4 link `https://usetipme.xyz/@ada?amount=5000&src=menu`); handles, labels and tags are escaped for HTML attributes; label > 30 characters, amount under the page minimum, bad tag and no amount ticked give the board's B1.8 words.
- [ ] Screen: data from the overview gate plus the signed-in person's page (`/v1/me` page read already used by My QR: handle, live state, presets, minimum, tipping state). States: B1.1–B1.12 (no page live → "Not live." big word, short page, footer pinned; page not taking tips → the B1.9 slip). Preview renders the same `.tmb/.tmg/.tmc` markup the embed uses (shared CSS file imported by both), Light site / Dark site only changes the preview background. Copy uses `navigator.clipboard.writeText`, shows "Copied. Paste it into your site’s HTML." for 3 s; refused → select the code block's text and say "Press Ctrl+C (⌘C on a Mac) to copy." QR tab uses the existing My QR renderer for the link (no new QR code) and "Open in My QR". Nothing is saved anywhere.
- [ ] E2E: B1 states and a11y (axe), keyboard through style, colour, amounts, tabs (`role="tablist"`, arrow keys), copy writes the exact snippet (Playwright clipboard permission), from My QR opens on the QR tab with the back link, hidden when the overview 404s, `@mobile` 360 px no sideways scroll.
- [ ] Phone (390 × 844) and desktop (1440 × 900) shots of B1–B3 states to `pr-assets` under `pr-step7/`.
- [ ] Commit.

### Task 8: Docs site

**Files:**

- Modify: `apps/docs/content/docs/guides/button-and-widget.mdx` (styles, the script snippet with the integrity hash and why to keep it, the iframe snippet with `sandbox`, colours, what it never does, listening for `tipme:paid` with an origin check `event.origin === 'https://usetipme.xyz'` and the "not proof of payment: confirm with `GET /v1/tips/{id}` or a webhook" note, what happens when the page is paused), `tip-links-and-qr.mdx` (`?amount=` in whole naira, minimum rule, `?src=` tag rule and where the tag shows, `src=qr`), `quick-start.mdx` (button first, from the dashboard), an HTML example page under the examples section
- Test: the docs build (`pnpm --filter @tipme/docs build`) and its link check

- [ ] Keep a "Not open yet" callout on both guides until the owner opens the button in production (the docs ship before the switch, as earlier steps did); the callout names no date.
- [ ] Commit.

### Task 9: Sandbox check, checks, PR

- [ ] On staging with `developer_api` on and the partner sandbox: open the tip from a popup and from the iframe, pay, and record whether `tipme:paid` arrives (does the partner's hosted checkout keep `window.opener`?). Write the result in the PR; if the opener is cut, the docs' best-effort wording stands and no workaround is built in this step.
- [ ] Touched web/contracts/database unit tests, `pnpm --filter @tipme/web typecheck`, `pnpm --filter @tipme/api typecheck`, `pnpm lint`, `pnpm api:openapi --check`, the public OpenAPI check, the new e2e specs on lane 7 once each; record commands and results.
- [ ] Search the build output for the payment partner's name (none).
- [ ] Draft PR to `dev`, body: decisions 1–11 and which board defaults the owner confirmed, the sandbox result, screenshots, the frozen-hash rule for `v1.js`.

## Left to the builder

- Whether `/embed/<handle>` can be a cached server component under `cacheComponents` or must read per request (the switch and the page's live state change); either way it answers within the decision 10 cache times.
- The exact popup size and whether the iframe card height adapts by `postMessage` (`tipme:resize` is NOT added in this step; the snippet's fixed 330 px fits all card states on the board).
- The Tips detail line's exact place (follow the existing tip detail rows).
