# Landing home page (usetipme.xyz) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 9 Dec home page (`apps/web/src/app/page.tsx`) with a production port of the approved single-file landing prototype, keeping today's metadata, OG image, JSON-LD, `landing_viewed` tracking, `PaymentModeSlot` and `ReleaseFlagsSlot`.

**Architecture:** Section markup renders on the server; behaviour lives in small client islands plus one client `LandingDriver` that owns every document-level effect (reveals, the single rAF scroll handler, scenes, ripple, off-screen pausing). Pure logic (context, lite, theme, handle, money, QR, scenes) lives in `src/lib/landing/*.ts` so `node --test` covers it. three.js, the smoke shader and coin physics load only on the client, after `load` + idle, and never in lite mode.

**Tech Stack:** Next.js 16.4 App Router, React 19.3, plain CSS (one sheet loaded through `MarketingSheet`), three.js 0.160.0 (npm, lazy), node:test.

**Spec:** `/Users/dev/Workspace/SynqHQ/Tipme/.claude/skills/tipme-landing/SKILL.md`, `DESIGN.md` and `reference/index.html` in that folder (not tracked in git: read them by that absolute path, never copy them into the branch). The reference wins for visuals and behaviour; DESIGN.md wins for rules. Owner decisions of 11 Dec (below) win over both.

## Global Constraints

- Never name a payment provider anywhere: copy, alt text, comments, meta, test names. Say "our payment partners".
- Don't invent numbers, people, reviews or logos. Keep the "Example activity", "Illustration" and "Placeholder" labels exactly as the reference has them.
- Prices (owner, 11 Dec): Free ₦0; Pro ₦3,000/month with ₦5,000 struck through; Business ₦5,000/month with ₦10,000 struck through; screen-reader "Was " / "Now " text as in the reference. Don't touch pricing code, settings or Ops.
- Withdrawal copy: "Withdrawals usually within about 30 minutes". Never state which currency creators receive or whether Business has its own per-tip fee.
- Fees: Free keeps 5%, Pro keeps 3%. Smallest tip ₦2,000.
- Nav, footer and "tipme" wordmark are the prototype's, on the home page only. Every other page keeps the shared `Navigation`/`Footer` from `app/layout.tsx`, unchanged.
- Routes (relative paths): claim form `GET /sign-up?handle=<handle>` (lowercase, `[a-z0-9_]`, 3–30 chars; shorter shows the hint); "Start free" `/sign-up`; "Go Pro" `/pro`; Business buttons `/sign-up?for=business`; "Sign in" `/sign-in`; footer `/#our-promise`, `/careers`, `/legal/privacy`, `/legal/terms`. The availability check stays on sign-up; home does no API call.
- three.js: `three@0.160.0` as a dependency of `@tipme/web`, imported only through `import()` after `load` and idle; never in the first bundle. CSP forbids CDN scripts and `eval` in production (`src/lib/security-headers.ts`): no `new Function`, no importmap.
- Fonts: the existing `next/font/local` faces through `var(--font-manrope)` (variable 200–800 file, covers 400–800) and `var(--font-dm-serif)`. No Google Fonts link.
- Accessibility and performance (DESIGN.md §7) ship in this version: reduced motion, lite mode (`?lite=1/0`), lazy three, `.zz` off-screen pausing, no sideways scroll at 390px (`overflow-x: clip`), keyboard reach, `aria-hidden` decorative SVG.
- Every `<html>` attribute or class the landing sets (`data-theme`, `data-scene`, `data-period`, `data-special`, `lite`, `js`, `tm-landing`) is removed when the landing unmounts, so other pages never see them.
- Selectors that read the page from outside it (`html:has(…)`, `body:has(…)`) use the shown-page guard (`globals.css` comment above `.site-header`; `test/shown-page.test.mjs`).
- Light checks only until the coordinator frees a builder slot: `node --test` in `apps/web`, `pnpm --filter @tipme/web typecheck`, `pnpm --filter @tipme/web lint`, `pnpm exec prettier --check <files>`. Never `next build`, turbo build, Playwright, Lighthouse or a dev server.
- Do not edit `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`, `docs/design/DECISION-LOG.md`, `docs/design/redesign/README.md`. Don't touch dashboard, auth, payments or tip pages, or any API/contract file.
- Commits end with an accurate `Co-Authored-By:` line for the model that wrote them. Never `--no-verify`, never bare `git stash`. No push, no PR.

## File Structure

- `apps/web/src/lib/landing/` (pure TS, node-tested)
  - `context.ts` — `resolveContext()`: period, local currency, special date, `?hour/?cur/?date` overrides.
  - `lite.ts` — `resolveLite()`.
  - `theme.ts` — `resolveTheme()`, `THEME_KEY = 'tm-theme'`, `HANDLE_KEY = 'tm-handle'`, `safeGet/safeSet` (localStorage that never throws).
  - `head-script.ts` — `LANDING_HEAD_SCRIPT` (ES5 IIFE string, pre-paint).
  - `root-state.ts` — `applyLandingRoot(win)` → cleanup; the client-navigation equivalent of the head script.
  - `handle.ts` — `cleanHandle()`, `claimHref()`, handle store (`setHandle`, `subscribeHandle`, `getHandle`).
  - `scenes.ts`, `statement.ts`, `money.ts`, `qr.ts`, `hero-light.ts`, `coins.ts`, `creators.ts`, `copy.ts` (prices, FAQ, notes, feed).
- `apps/web/src/components/landing/` — one component per section (names in each task), shared `sticker.tsx`, `pill.tsx`, `styled-qr.tsx`, `handle-text.tsx`, the driver `landing-driver.tsx`, the 3D module `hero-scene.ts`, and `styles/*.css`.
- `apps/web/src/components/marketing/sheets/home.tsx` — imports the landing sheets instead of `marketing-v2.css` + `home.css`.
- `apps/web/test/landing-*.test.mjs` — unit and render tests; `test/landing-render.mjs` transpiles TSX like `test/careers-render.mjs`.

## Review Focus

1. **Client navigation in and out of `/`** (logo click from `/pro`, back button): the head script does not run on a client navigation, so `applyLandingRoot` must set the same state; leaving must clear every html attribute and bring back the shared header/footer. Test: Task 1 `root-state` cleanup test; Task 7 e2e soft-nav spec.
2. **No JavaScript:** all content visible (reveals gated behind `html.js`), claim form still submits as a plain GET with `pattern`/`minlength`, poster shown. Test: Task 3 render test asserts no `in`-dependent hidden content without `html.js` (CSS gate check) and the form's `action="/sign-up" method="get"`.
3. **Storage blocked** (Safari private mode, cookies off): `localStorage` throws; theme toggle and handle personalisation must still work in-session. Test: Task 1 `safeGet/safeSet` with a throwing storage.
4. **Hostile handle text** (`<img onerror>`, emoji, 200 chars, uppercase): personalisation writes text only (React/textContent), saved handle is cleaned before reuse. Test: Task 2 `cleanHandle` cases + Task 4 claim-form render.
5. **Resizing across 860px / rotating a phone:** pin set up and torn down, parallax off below 860, no leftover `style.height` on `#who`. Test: Task 2 `pinTravel()` pure function returns 0 below 860 or with reduced motion.

---

### Task 1: Foundations (tokens, fonts, theme, lite, context, page shell)

**Files:**

- Create: `apps/web/src/lib/landing/{context,lite,theme,head-script,root-state}.ts`
- Create: `apps/web/src/components/landing/styles/base.css` (tokens §2, dark, three scenes, type §3, layout §4, pills, reveals `.rv/.rl/.rr/.rs` gated by `html.js`, `.zz`, heart pattern `.pat`, `.sr` utility, `overflow-x: clip`)
- Create: `apps/web/src/components/landing/landing-page.tsx` (server; renders `<script dangerouslySetInnerHTML={{__html: LANDING_HEAD_SCRIPT}}/>` first, then a `.lp` root with empty section slots filled by later tasks)
- Modify: `apps/web/src/components/marketing/sheets/home.tsx` (import landing styles only), `apps/web/src/app/page.tsx` (render `LandingPage`; keep `metadata`, JSON-LD, `ViewTracker`), `apps/web/test/route-css.test.mjs` (home's sheet = landing styles, its marker rule `.lp`, no `.v2-*` rule required for home; landing css paths in `MARKETING_CSS`)
- Test: `apps/web/test/landing-foundations.test.mjs`

**Interfaces:**

- Produces:
  - `type Period = 'morning'|'afternoon'|'evening'|'night'; type Cur = 'NGN'|'USD'|'EUR'|'GBP'; type Special = 'festive'|'valentine'|'independence'|null`
  - `interface TmContext { period: Period; local: Cur; sym: string; special: Special }`
  - `resolveContext(i: { now: Date; search: string; timeZone: string; language: string }): TmContext`
  - `resolveLite(i: { search: string; saveData?: boolean; effectiveType?: string; deviceMemory?: number; hardwareConcurrency?: number; coarse: boolean }): boolean`
  - `resolveTheme(saved: string | null, prefersLight: boolean): 'light' | 'dark'`; `safeGet(key): string|null`, `safeSet(key, value): void`
  - `LANDING_HEAD_SCRIPT: string` sets `window.tmLite`, `window.tmContext`, `html.lite`, `html.js`, `html.tm-landing`, `html[data-theme|data-period|data-special]`
  - `applyLandingRoot(win: Window): () => void` (same state; cleanup removes all of it and deletes `data-scene`)
  - CSS: `.lp` root class; tokens named exactly as DESIGN §2 (`--bg --fg --sub --card --block --blockfg --blocksub --line --chip --p --pd --hl`)

- [ ] **Step 1: Write failing tests** in `landing-foundations.test.mjs`:
  - `resolveContext`: hour 8/15/19/23 via `?hour=` → morning/afternoon/evening/night; `Africa/Lagos` → NGN ₦; `Europe/London` → GBP; `America/New_York` → USD; `Europe/Berlin` → EUR; `?cur=xyz` → NGN; `?date=12-20` festive, `01-06` festive, `01-07` null, `02-14` valentine, `10-01` independence, `?date=none` null.
  - `resolveLite`: saveData → true; `effectiveType: '3g'` → true; deviceMemory 2 → true; 4 cores + coarse → true; 4 cores + fine → false; `?lite=0` beats saveData; `?lite=1` forces.
  - `resolveTheme(null, true)` → light; `(null, false)` → dark; `('dark', true)` → dark; junk saved value falls back to the system.
  - `safeGet/safeSet` with a `localStorage` stub that throws: no throw, `safeGet` → null.
  - Head script parity: run `LANDING_HEAD_SCRIPT` in `node:vm` with a stub `window/document/navigator/matchMedia/localStorage/Intl` for 6 cases and assert the html state equals what `resolve*` return.
  - `applyLandingRoot` on a stub `documentElement`: sets the state; its cleanup removes `data-theme, data-scene, data-period, data-special` and classes `lite, js, tm-landing`.
  - CSS: `base.css` contains `html.js .rv` gate (no reveal hides content without `html.js`), `prefers-reduced-motion` block, `overflow-x: clip`, and every `html:has(`/`body:has(` selector carries the shown-page guard.
- [ ] **Step 2: Run** `cd apps/web && node --test test/landing-foundations.test.mjs` — expect FAIL (modules missing).
- [ ] **Step 3: Implement** the five lib files by porting the reference's head script (lines ~18–34) and context/theme script (~802–843). `base.css`: port the reference `:root`/dark/scene token blocks and base rules. Scope tokens to the landing only: base tokens on `html:has(.lp:not(<guard>))`, dark on `html[data-theme='dark']:has(…)`, scenes on `html[data-scene='…']:has(…)` (higher specificity than base), so `body` gets the scene background and nothing leaks off the page. In the same file hide the shared chrome on home only: `body:has(.lp:not(<guard>)) > :is(.site-header, .site-footer) { display: none }` (precedent: `.coming-soon-page` in globals.css). Keep the shared skip link; the landing `<main id="main" tabIndex={-1}>` is its target.
- [ ] **Step 4: Run** the test file, then `node --test test/route-css.test.mjs test/shown-page.test.mjs` — expect PASS (build-dependent cases skip). `pnpm --filter @tipme/web typecheck` — expect exit 0.
- [ ] **Step 5: Commit** `feat(web): landing foundations: tokens, theme, lite, context`.

### Task 2: Scroll driver and shared pieces

**Files:**

- Create: `apps/web/src/lib/landing/{scenes,statement,handle,qr}.ts`
- Create: `apps/web/src/components/landing/{landing-driver,handle-text,sticker,pill,styled-qr}.tsx`, `styles/shared.css` (stickers, ripple, pop, shake, notes, paper props, QR styles)
- Modify: `landing-page.tsx` (mount `<LandingDriver/>` once), `sheets/home.tsx`
- Test: `apps/web/test/landing-shared.test.mjs`

**Interfaces:**

- Consumes: `applyLandingRoot`, `safeGet/safeSet`, `HANDLE_KEY`.
- Produces:
  - `type Scene = 'base'|'purple'|'lilac'|'ink'`; `pickScene(rows: { top: number; bottom: number; scene: Scene }[], vh: number): Scene` (reference rule: last row with `top <= vh/2 && bottom > vh/2 - 40`, else base)
  - `statementProgress(top: number, height: number, vh: number): number` (0–1, reference formula); `wordsOn(progress: number, count: number): number`
  - `pinTravel(i: { reduced: boolean; width: number; height: number; overflow: number }): number` (0 when reduced, width < 860 or height < 620)
  - `cleanHandle(raw: string): string` (trim, drop leading `@`, lowercase, keep `[a-z0-9_]`, cut to 30 — reuse `sanitizeHandleInput` from `lib/claim-check.ts`); `claimHref(raw: string): string | null` (null under 3 chars)
  - Handle store: `getHandle(): string`, `setHandle(raw: string): void` (cleans, saves to `tm-handle` via `safeSet`), `subscribeHandle(fn): () => void`; `<HandleText kind="h" | "i" />` client component (`useSyncExternalStore`; `h` = handle or the reference's default, `i` = initial)
  - `type QrStyle` = the reference's five styles; `styledQr(style: QrStyle, seed: number): { viewBox: string; paths: { d: string; cls?: string }[] }` (port of reference `styled()`/`rnd()`/`fin()`, deterministic); `<StyledQr style seed label="Placeholder QR" />`
  - `<Sticker kind="heart"|"coin"|"bell" />` (decorative, `aria-hidden`), `<Pill href? variant?>`
  - `LandingDriver`: one passive `scroll` listener + `resize`, rAF-throttled `frame()` porting reference lines ~1008–1082 (slides/ends wordmark, `[data-par]` parallax off < 860 and reduced, statement words, stacking steps, pin, scene → `html[data-scene]`); reveals `IntersectionObserver` adding `.in`; ripple/pop on `.pill, .tabs button, .cur button, .arrows button, .theme, .sw`; `.zz` off-screen observer pausing CSS and SVG animations; `navigator.vibrate(8)` taps; `window.tmBurst` haptic wrapper; all removed on unmount. Other components never add their own scroll listener; they mark DOM with the reference's attributes (`data-scene`, `data-par`, `data-slide`, `data-end`, `#stmt .w`, `.steps .step`, `#who .pin`, `#car`).
- [ ] **Step 1: Write failing tests**: `pickScene` (middle row wins; none → base; boundary `bottom = vh/2 - 40` → not chosen); `statementProgress` clamps 0..1; `pinTravel` 0 at width 859, 0 when reduced, `overflow` at 1440×900; `cleanHandle('  @Chidi_Cuts ')` → `chidi_cuts`, `cleanHandle('<img onerror=x>')` → `imgonerrorx`, 40 chars → 30; `claimHref('Chidi_Cuts')` → `/sign-up?handle=chidi_cuts`, `claimHref('ab')` → null, `claimHref('')` → null; `setHandle` with throwing storage still notifies subscribers; `styledQr` same seed → identical output, every style has three finder patterns; render `<Sticker>` and `<StyledQr>` with `renderToStaticMarkup` (via a new `test/landing-render.mjs` modelled on `careers-render.mjs`): `aria-hidden="true"` on stickers, "Placeholder QR" label present.
- [ ] **Step 2: Run** `node --test test/landing-shared.test.mjs` — FAIL.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** the test, typecheck, lint — PASS.
- [ ] **Step 5: Commit** `feat(web): landing scroll driver and shared pieces`.

### Task 3: Server sections

**Files:**

- Create: `apps/web/src/components/landing/{nav,theme-toggle,hero,hero-poster,statement,money-journey,creator-strip,business-band,pricing,faq,footer,wordmark}.tsx`, `apps/web/src/lib/landing/{copy,creators}.ts`, `styles/sections.css`
- Modify: `landing-page.tsx` (section order DESIGN §8), `sheets/home.tsx`
- Test: `apps/web/test/landing-sections.test.mjs`

**Interfaces:**

- Consumes: `Sticker`, `Pill`, `StyledQr`, `HandleText`, `safeSet`, `THEME_KEY`.
- Produces:
  - `copy.ts`: `PRICES = { free: { now: 0 }, pro: { now: 3000, was: 5000 }, business: { now: 5000, was: 10000 } }` (naira, display only), `FAQ: { q: string; a: string }[]` (the reference's 8, verbatim), `WITHDRAWAL_LINE = 'Withdrawals usually within about 30 minutes'`.
  - `creators.ts`: `interface Creator { name: string; handle: string; role: string; photo: string }`, `CREATORS: Creator[]` (the reference array as data), `isPlaceholder(c): boolean` (any of name/handle/photo empty).
  - `Hero` renders the special-date chip, h1 "A little tip goes a long way." (server, LCP), lede, a `claimSlot` prop (Task 4 fills it), `HeroPoster` (the reference SVG) inside `#stage` with a `stageSlot` prop (Task 5 fills it), and under the form `PaymentModeSlot` with `copy.homeRecipientNotice` as a small note (kept from today's page).
  - `Nav`: logo, How it works, Pricing, FAQ, Business, Sign in (`/sign-in`), `ThemeToggle` (client; toggles `html[data-theme]`, saves `tm-theme`, `aria-pressed`, label "Switch to dark/light theme"), "Claim your handle" (`#claim` focus target).
  - Business CTAs (band and plan) wrapped in `ReleaseFlagsSlot`: `businessSignup` on → `/sign-up?for=business`; off or loading → `/for-businesses`.
  - `Footer` links exactly as Global Constraints; `Wordmark` big "tipme" with `data-slide`/`data-end`.
- [ ] **Step 1: Write failing tests** (render with `landing-render.mjs`): pricing shows `<span class="sr">Was </span>₦5,000` and `<span class="sr">Now </span>₦3,000`, Business `₦10,000`/`₦5,000`, "Go Pro" → `/pro`, "Start free" → `/sign-up`; FAQ has 8 `<details>`; footer has the four hrefs and no absolute `https://www.usetipme.xyz` link; journey says `WITHDRAWAL_LINE`; creator strip renders a placeholder card for an entry with an empty photo and keeps the reference caption; every section has a `data-scene` in the DESIGN §2 order (base, purple, base, lilac, base, ink, purple, base…, purple); no copy contains `!` except notes.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**: port markup and CSS from the reference (nav ~107–132, hero ~133–179, statement ~212, journey ~455–522, creators ~562–629, business ~630–651, pricing ~652–707, FAQ ~708–749, footer ~790–801), absolute site URLs → relative paths, `class` → `className`, inline `style` strings → objects, decorative SVG `aria-hidden`.
- [ ] **Step 4: Run** tests, typecheck, lint — PASS.
- [ ] **Step 5: Commit** `feat(web): landing server sections`.

### Task 4: Interactive sections

**Files:**

- Create: `apps/web/src/components/landing/{claim-form,note-ticker,how-it-works,how-tabs,play-bento,play-state,fee-calc,hold-to-tip,qr-flip,note-stack,live-tips,phone-mock,floating-cards,who-carousel}.tsx`, `apps/web/src/lib/landing/money.ts`, `styles/interactive.css`
- Modify: `landing-page.tsx`, `hero.tsx` (pass `<ClaimForm/>` as `claimSlot`)
- Test: `apps/web/test/landing-interactive.test.mjs`

**Interfaces:**

- Consumes: `claimHref`, `cleanHandle`, `setHandle`, `HandleText`, `StyledQr`, `TmContext` (`window.tmContext` read in effects, never during render, to avoid hydration mismatch).
- Produces:
  - `money.ts`: `CUR: Record<Cur, { s: string; min: number; max: number; step: number; def: number; hmax: number; hstep: number }>` (reference line ~921 values, NGN min 2000), `fmtMoney(n: number, c: Cur): string`, `feeSplit(amount: number, plan: 'free'|'pro'): { fee: number; keep: number }` (5% / 3%, display-only illustration).
  - `ClaimForm`: `<form id="claim" action="/sign-up" method="get">`, input `name="handle"` with `usetipme.xyz/@` prefix, `pattern="[A-Za-z0-9_]{3,30}"`, `maxLength={30}`; on submit with JS: empty → shake, under 3 → hint (no submit), else navigate to `claimHref(value)`; on input `setHandle`.
  - `PlayState` (client context) shares the selected currency between FeeCalc, HoldToTip and the currency switch, initial = `tmContext.local` after mount.
  - `WhoCarousel`: `#who .pin #car` markup for the driver; arrows `#prev/#next`; `ArrowLeft/ArrowRight` on `#car`; uses `window.tmPinned` from the driver when pinned.
- [ ] **Step 1: Write failing tests**: `fmtMoney(5000,'NGN')` → `₦5,000`, `fmtMoney(10.5,'USD')` → `$10.50`; `feeSplit(10000,'free')` → `{fee:500, keep:9500}`, `'pro'` → `{fee:300, keep:9700}`; `CUR.NGN.min === 2000`; render ClaimForm: `action="/sign-up"`, `method="get"`, `name="handle"`, the hint text present but hidden; render HowItWorks: `role="tablist"`, two tabs "If you get tipped" / "If you're tipping", only the selected tab `tabIndex=0`; LiveTips renders the "Example activity" label; ticker and feed contain no names beyond the reference's.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**, porting reference scripts ~831–1006 (tabs, currency, fee calc, hold, stack fling, carousel), ~1176–1249 (feed, ticker bands with scroll-speed via the driver's velocity — the ticker may keep its own rAF but not its own scroll listener; read velocity from a `subscribeScroll` export of the driver if needed), ~1250–1282 (phone mock). Hold-to-tip calls `window.tmBurst`. Everything respects reduced motion as the reference does.
- [ ] **Step 4: Run** tests, typecheck, lint — PASS.
- [ ] **Step 5: Commit** `feat(web): landing interactive sections`.

### Task 5: 3D hero

**Files:**

- Modify: `apps/web/package.json` (`"three": "0.160.0"`, `"@types/three"` pinned to the matching 0.160.x), `pnpm-lock.yaml` (`pnpm --filter @tipme/web add three@0.160.0` and `-D @types/three@0.160.0`; install is light, no build)
- Create: `apps/web/src/lib/landing/hero-light.ts`, `apps/web/src/components/landing/{hero-stage.tsx,hero-scene.ts}`
- Modify: `hero.tsx` (`stageSlot`), `docs/third-party-component-register.md` (three.js row: MIT, ~size, lazy, reduced motion)
- Test: `apps/web/test/landing-hero3d.test.mjs`

**Interfaces:**

- Produces:
  - `LIGHT: Record<Period, { key: string; amb: number; rim: string; exp: number }>` = DESIGN §5 table (morning white/.42/#bfe6ff/1.05; afternoon #ffd7a1/.36/#ffb36b/1.08; evening #ffd0ee/.30/#ff5fd2/1.0; night #c9b8ff/.22/#7A32F9/.95), plus the reference's special-date overrides.
  - `hero-scene.ts`: `mountHero(el: HTMLElement, o: { ctx: TmContext; reduced: boolean; theme: () => 'light'|'dark'; hint: HTMLElement; onFirstFrame: () => void }): () => void` — the reference module (~1306–1544) ported as-is: geometry, `M`, `FIN`, `LIGHT`, envHolo, shadow floor, raycast taps (coin → currency, heart → finish), drag, IO pause, ResizeObserver, reduced motion = one still frame; disposal in the returned cleanup.
  - `HeroStage` (client): if `window.tmLite` → set hint "Lite view, to save your data and battery." and stop; else after `load` + `requestIdleCallback` (timeout fallback) `await import('./hero-scene')` then `mountHero`; poster fades on `onFirstFrame`.
- [ ] **Step 1: Write failing tests**: `LIGHT` equals the table; source checks — `three` is imported only by `hero-scene.ts` (and `final-fx` if Task 6 needs it — it does not), `hero-scene` is referenced only through `import(` in `hero-stage.tsx`, no file references `cdn.jsdelivr` or `importmap`; `package.json` pins `three` to `0.160.0`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests, typecheck, lint — PASS.
- [ ] **Step 5: Commit** `feat(web): landing 3D hero, loaded lazily`.

### Task 6: Final CTA with shader and coins

**Files:**

- Create: `apps/web/src/components/landing/{final-cta.tsx,final-fx.tsx}`, `apps/web/src/lib/landing/coins.ts`, styles in `styles/sections.css`
- Modify: `landing-page.tsx`
- Test: `apps/web/test/landing-final.test.mjs`

**Interfaces:**

- Produces:
  - `coinHomes(w: number, h: number): { x: number; y: number }[]` — reference starting spots; below 600px only the corners.
  - `stepCoin(o: { x; y; vx; vy; held: boolean }, box: { w; h; r }, dt: number): same shape` (reference physics, wall bounce).
  - `FinalCta` (server): h2 "Get your link.", CTA pill to `/sign-up?handle=…` via `HandleText`/a client link that follows the handle store, `#fx` canvas and coins rendered by `FinalFx`.
  - `FinalFx` (client): WebGL smoke shader (reference ~1137–1155) and throwable coins (~1083–1136); lite or no WebGL → CSS gradient; paused by `IntersectionObserver` off screen; coins never cover the CTA (`pointer-events` per reference, corners < 600px); reduced motion = static.
- [ ] **Step 1: Write failing tests**: `coinHomes(390, 844)` all within 90px of a corner; `coinHomes(1440, 900)` matches reference count; `stepCoin` reverses `vx` at a wall and stays in the box; render FinalCta: link starts `/sign-up`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests, typecheck, lint — PASS.
- [ ] **Step 5: Commit** `feat(web): landing final CTA, shader and coins`.

### Task 7: Metadata, cleanup and test updates

**Files:**

- Modify: `apps/web/src/app/page.tsx` (metadata per SKILL Step 4: title kept; description = reference meta description; `openGraph.description` = reference og:description; `twitter.card: 'summary_large_image'`; canonical `/` via `marketingMetadata`; `export const viewport = { themeColor: '#7A32F9' }`; favicon stays the site's own PNG set from `layout.tsx` (controller ruling: a home-only favicon would change the tab icon on navigation; owner may override)), `apps/web/src/lib/payment-mode-copy.ts` (`HOME_DESCRIPTION` = reference meta description), `tests/e2e/homepage-structured-data.spec.ts`
- Delete (only if nothing else imports them; check with grep): `src/components/home/*`, `src/components/home-claim.tsx`, `src/components/header-claim-gate.tsx`, `src/app/home.css`. Keep `src/lib/claim-check.ts` and its test.
- Modify: `tests/e2e/home.spec.ts`, `home-claim.spec.ts`, `header.spec.ts`, `soft-nav-chrome.spec.ts` (home now has its own nav/footer; the shared header on every other page unchanged), `tests/integration/analytics-v11.test.mjs` only if it depends on removed markup.
- Create: `apps/web/test/landing-guard.test.mjs`
- [ ] **Step 1: Write failing tests** in `landing-guard.test.mjs`: no file under `components/landing`, `lib/landing` or `app/page.tsx` contains a payment provider name (list stored encoded, e.g. base64, so the test file itself names none); no `https://www.usetipme.xyz` hrefs in landing components; `HOME_DESCRIPTION` equals the reference meta description; page exports `viewport.themeColor === '#7A32F9'` (source check).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** metadata, cleanup and the e2e rewrites (claim: empty submit shakes, 2 chars shows hint, `Chidi_Cuts` → `/sign-up?handle=chidi_cuts`; nav/footer links; Was/Now text; reduced motion all visible; `?lite=1` no three request; axe at desktop + phone; soft-nav from `/` to `/pro` restores the shared header and clears html attributes). Write them; do not run them (heavy).
- [ ] **Step 4: Run** `cd apps/web && node --test test/*.test.mjs` (full web unit suite), typecheck, lint, `pnpm exec prettier --check` on changed files, `pnpm exec eslint tests/e2e/<changed>` — PASS.
- [ ] **Step 5: Commit** `feat(web): landing metadata, cleanup and tests`.

### Task 8: Step 5 checks (HEAVY — held for the coordinator)

- [ ] `pnpm --filter @tipme/web build`; `node --test test/route-css.test.mjs` (32 KB gzip CSS budget, no Studio styles) and `careers-standalone`.
- [ ] Playwright: `home.spec.ts`, `home-claim.spec.ts`, `header.spec.ts`, `soft-nav-chrome.spec.ts`, `homepage-structured-data.spec.ts`.
- [ ] SKILL Step 5 manual matrix: side by side with the reference at 1440×900 and 390×844, light/dark; scenes order; reduced motion; `?lite=1`; `?date=12-20/02-14/10-01/none`, `?hour=8/15/19/23`; claim form; phone checks; keyboard; Lighthouse mobile (LCP, CLS, JS, three not in initial bundle); grep built output for provider names.
- [ ] Whole-branch final review (opus) after these.
