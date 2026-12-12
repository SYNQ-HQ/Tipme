# Dashboard Home: high-fidelity remake of the reference — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With the `dashboard_poster` switch on, `/dashboard` (shell and Home) matches `reference/every-screen.html#/home` at 1440×900 and 390×844 — styles, type, props, motion — on real data only; with the switch off, every dashboard page is byte-for-byte today's.

**Architecture:** The dashboard layout reads the switch once per request (React `cache`) and passes `poster` to `DashboardShell`, which then wraps the same contexts and children in a new `PosterFrame` (purple scene, pill tabs, black phone tab bar, More sheet) instead of today's bar; the site header and footer are hidden by a guarded `:has()` rule. `PosterHome` is rebuilt section by section from the reference, each section a component in `components/dashboard-poster/`, its copy and state in pure, unit-tested functions in `lib/`. Heavy effects (three.js stage, coin-pit physics) load by `import()` only when not lite and not reduced motion, reusing the landing page's `mountHero` and `resolveLite`.

**Tech Stack:** Next.js App Router (client views in the existing shell), plain CSS (two sheets scoped `.dps` and `.dp`), three 0.160 (already a dependency, via `components/landing/hero-scene.ts`), Web Audio, canvas 2D, `node --test` unit tests, Playwright e2e (behaviour only), one NestJS endpoint.

**Spec:** `.claude/skills/tipme-dashboard/` — `SKILL.md` (TYPE RULE of 12 Dec at the top overrides every older type value), `DESIGN.md` (§3, §5, §6, §7, §8, §9, §10, §12, §13), `COMPONENTS.md`, `MOTION.md` (§1, §2, §5, §8, §9, §10), `SCREENS.md` §1. **Visual source of truth: `reference/every-screen.html` at `#/home`** (default `html.ltype`; NOT `guards-off.html`). Target shots: `/private/tmp/claude-502/s/255453467945/scratchpad/ref-v2/ref-home-{phone,desktop}{,-full}.png`. Read the reference's CSS/JS for every value; the line numbers below point into `every-screen.html`.

---

## Section-by-section diff (reference `#/home` vs current app with the switch on)

| #   | Section                 | Reference                                                                                                                                                                                                                                                                                                                                              | Current app                                                                                                       | Task                   |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 1   | Page top                | Purple full bleed from y=0. No site header.                                                                                                                                                                                                                                                                                                            | Cream site header (logo, How it works, Who it's for, Pro), then cream dashboard bar; purple starts at ~264px.     | 1                      |
| 2   | Desktop nav             | One row in the purple: `tip`**`me`** logo 28px/800 ("me" in `--hl` = black), pill tabs in a `rgba(255,255,255,.18)` track (Home, Tips, Earnings, Withdraw, Campaigns, My QR, Settings; current tab white card), icon buttons 42px, account chip (avatar, first name, Pro tag). Lines 414–434, 73–75, 821–830.                                          | Cream segmented nav with 11 links, Test mode pill, bell, account pill on a second line. No Withdraw tab.          | 1, 2                   |
| 3   | Prototype-only controls | "Prototype" pill and "Aa" type switch.                                                                                                                                                                                                                                                                                                                 | —                                                                                                                 | Never ship (SKILL.md). |
| 4   | Theme button            | Moon icon.                                                                                                                                                                                                                                                                                                                                             | Dashboard has no theme.                                                                                           | Left out (Flag F3).    |
| 5   | Sound button            | Speaker icon in the top row.                                                                                                                                                                                                                                                                                                                           | None.                                                                                                             | 3                      |
| 6   | Phone nav               | Logo + icon buttons on top; floating black tab bar 68px, radius 26, 12px from edges: Home, Tips, raised purple QR (62px, radius 22, lifted 14px, 5px ring in page colour), Withdraw, More. Lines 81–96.                                                                                                                                                | Site header with hamburger; a white four-item bar (Home, Tips, My page, Settings) mid-page.                       | 2                      |
| 7   | Chip                    | Black `.spec` chip with star: special-date line (Dec: "Festive season · Thank the people who made your year") else plan line.                                                                                                                                                                                                                          | "You keep 95% of every tip" (no special date).                                                                    | 4                      |
| 8   | "See the current home"  | Black small pill beside the chip.                                                                                                                                                                                                                                                                                                                      | —                                                                                                                 | Left out (Flag F1).    |
| 9   | Greeting                | Manrope 500 `clamp(32px,4vw,54px)` -.04em.                                                                                                                                                                                                                                                                                                             | Same type, but no 3D stage beside it.                                                                             | 4                      |
| 10  | Balance label           | "Your balance", 36px black eye, "Hold the number to withdraw" 13.5px.                                                                                                                                                                                                                                                                                  | Same.                                                                                                             | 4 (keep)               |
| 11  | Giant number            | Manrope 600 `clamp(72px,19.6vw,310px)`; phones `clamp(64px,19vw,250px)`; ₦ .46em raised .7em.                                                                                                                                                                                                                                                          | Close; kept.                                                                                                      | 4 (check)              |
| 12  | Pending                 | Clock icon + "₦4,850 being checked. It joins your balance once it clears." 14.5px.                                                                                                                                                                                                                                                                     | No icon. Also a "Ready to withdraw ₦N" line the reference lacks (real; kept, same style).                         | 4                      |
| 13  | Sentence                | "**1 tip** today. The latest note: “Thanks for the patience.”" / "Quiet day so far. **₦60,528** this week."                                                                                                                                                                                                                                            | "₦1,900 came in today." / "Nothing yet today…"                                                                    | 4                      |
| 14  | Pills                   | Icons in all three (withdraw, share, qr); 56px tall, `flex:1 1 auto`.                                                                                                                                                                                                                                                                                  | No icons, fixed widths.                                                                                           | 4                      |
| 15  | Stamps                  | Today / This week, black −2.5° and white 3°, change line coloured.                                                                                                                                                                                                                                                                                     | Same; label/small at 13px (crisp rule).                                                                           | 4 (keep)               |
| 16  | Notes pile              | Three clipped papers at (0%,0,−5°), (26%,136px,4°), (4%,280px,−2°), purple amount, DM Serif quote, "— Name · when", draggable; pile `min-height:460px` beside the copy. Lines 538–558.                                                                                                                                                                 | One note, far right, no amount, no time, tilts −3/2/−1, not draggable; a large empty purple gap under the stamps. | 8                      |
| 17  | Stickers                | Heart (top 2%, left 47%, −14°), coin "coin badge" with currency symbol (bottom 2%, left 40%, 10°), bell (bottom 30%, right −1%, 8°). Tap spins.                                                                                                                                                                                                        | None.                                                                                                             | 6                      |
| 18  | 3D stage                | Top right (`min(44vh,420px)`, min 260), phones on top at 230px: heart, coins, padlock, QR block, bell; SVG poster until first frame. Lines 405–413, 513–515, 832–842, 2155+.                                                                                                                                                                           | None.                                                                                                             | 7                      |
| 19  | Sticker button          | "+ Sticker" fixed fab (left 16/bottom 18; phones right 12/bottom 92+safe). Sticker bomb. Lines 724–726.                                                                                                                                                                                                                                                | None.                                                                                                             | 6 (Flag F7)            |
| 20  | Tapes                   | Black −2.2° then white 2.6° crossing (`margin-top:-52px`), `<b>` amounts lavender (`#b58cff` / purple on white), "from Name"; new account: "Share your link ♥ Put your QR where people can see it ♥ **A little tip** goes a long way".                                                                                                                 | White tape at 2.2°, amounts not coloured, nothing for a new account.                                              | 8                      |
| 21  | Attention banner        | Compact white row (radius 22): 40px lilac icon tile, bold line + small line, black small pill on the right. Lines 176–181, 507.                                                                                                                                                                                                                        | Big cream card, serif title, dotted edge, button below.                                                           | 5                      |
| 22  | Coin pit                | "Your balance, in coins." + "Each coin is ₦5,000. Grab one. Throw it. Scroll and they jump." + black 340px canvas (280 on phones), radius 40/30. Lines 696–700, 2085–2122.                                                                                                                                                                             | None.                                                                                                             | 13                     |
| 23  | Your numbers            | Section head "Your **numbers.**" (purple-scene `--hl` = black); grid c3 Today, c3 This week (black cards, value `clamp(40px,4.6vw,64px)` 500), c6 "Last 7 days" card with subtitle "What you kept each day, after the fee", "Earnings ›" link, 7 bars (`--bar:#3d2b63`, best bar purple, labels Sun…Today).                                            | Cream card "Your numbers" with a thin trend chart and "See your earnings".                                        | 10                     |
| 24  | Your tips               | Head "Your **tips.**"; c7 black list card ("Newest first" / "See all tips ›", 5 rows: initial avatar, name, serif note line, time, amount + status tag); c5: "Latest note" paper (−2.2°) and profile card (84px avatar, name + Pro tag, "@handle · role", green live dot, link row with copy button, "See my page" white pill, "Design my page" pill). | Cream list card; cream PageCard in a side column.                                                                 | 11                     |
| 25  | Moments                 | Black block c6, radius 40, heart sticker at top right, "Moments" small, statement 26–40px 500, switch "Share on my page", caption.                                                                                                                                                                                                                     | Cream list of moments with buttons.                                                                               | 12 (Flag F5)           |
| 26  | All-time                | Black block c6 with heart pattern: "All-time tips, and counting", count `clamp(64px,8vw,112px)`, rows "Last week · 11 tips ₦114,412" and "Your November recap is ready · 34 tips ₦271,067".                                                                                                                                                            | Week teaser + recap teaser links in the side column; no all-time count.                                           | 12                     |
| 27  | Business band           | Black block radius 40: "One QR for each place.<br>Tips reach your staff.", "Business is now ~~₦10,000~~ ₦5,000 a month.", white pill "Add your business", bell sticker.                                                                                                                                                                                | Plain "Add your business" link. Prices: no public API for Business Pro.                                           | 9, 12 (Flag F4)        |
| 28  | More links              | In the More sheet.                                                                                                                                                                                                                                                                                                                                     | "Campaigns Referrals Get help" link row on Home.                                                                  | 2                      |
| 29  | Footer                  | Prototype note line (prototype-only) then giant "tip**me**" `clamp(120px,31vw,460px)` 800, height .56em, clipped. Lines 492–493.                                                                                                                                                                                                                       | Cream site footer (© line, Development preview, Privacy, Terms).                                                  | 14                     |
| 30  | States                  | Loading = frame at once, no grey skeleton on L3; failed = black "That didn't load."; offline paper banner; new/empty/no bank/check/page offline per SCREENS §1.                                                                                                                                                                                        | Skeleton; today's LoadFailed; no offline state.                                                                   | 15                     |

## Flags for the owner (the only open questions)

Where the reference shows something TipMe has no real data or feature for. Each is left out (or built as noted) with a one-line code comment; none invents numbers.

- **F1 "See the current home"** — a prototype toggle; the switch is staff-wide, there is no per-person "old Home". Left out.
- **F2 "From abroad" label in tip rows** (`€5 from abroad`) — `/v1/me/activity` rows carry no payer currency. Left out.
- **F3 Theme (moon) button** — the dashboard has no dark theme (DESIGN §13.5 open). Left out.
- **F4 Business band "was" price** (~~₦10,000~~) — no source for a previous price. Current Business Pro price is read from a new public endpoint (Task 9); the strike-through is left out. Band hidden when the price can't be read.
- **F5 Moments switch turning off** — the API can share a moment (`POST /v1/me/moments/:id/share`) but not unshare. The switch turns on once, then shows on and disabled with "Shared on your page".
- **F6 "N tips today" in the sentence** — there is no today-count field; it is exact only when the activity page (newest 10 rows) reaches back before today. Otherwise the sentence falls back to "₦N came in today." A `todayTips` field on `/v1/me/dashboard` would make it always exact.
- **F7 Sticker bomb ("+ Sticker")** — DESIGN §13.2 open (stickers can cover controls). Built on Home only, stored in this browser.
- **F8 Sound default** — DESIGN §13.1 open. Built as a dashboard-only toggle, off by default, remembered in this browser; not tied to the "Sound for new tips" setting.
- **F9 Small amounts' font** — the reference sets stamps, tapes, cards and rows in Manrope; the repo's money-font rule (owner, 17 Nov) sets every amount but the giant balance in the money face (Inter). Kept Inter; asks whether to exempt the poster.

## Global Constraints

- **Type (SKILL.md TYPE RULE, reference `html.ltype` lines 803–815):** giant money Manrope 600, -.065em, line-height .86, no text-shadow, ₦ Manrope 600 at .46em raised .7em; voice line `.dp-hi`/section heads Manrope 500 `clamp(32px,4vw,54px)` -.04em line-height 1.02; sentence Manrope 500 `clamp(23px,2.5vw,36px)` 1.14 -.035em max 25ch, highlight `--hl` 700 no block; DM Serif Display only on paper (notes, latest-note paper, row note lines). No Aa switch, no old type.
- **Colour:** `#7A32F9`, black `#0b0b0b`, white, cream `#F4F2EE`, lilac, lavender `#b58cff`/`#d6c2ff`; scene tokens exactly as COMPONENTS §1 (`.shell[data-scene="purple"]` and the dark set inside cards/blocks).
- **Crisp text (test/crisp-text.test.mjs):** no text under 13px. Every reference size below 13px (tab bar 11px, `.mute` 13px ok, tags 12px, 12.5px labels, chart labels 11.5px) is raised to 13px. Never add a named miniature exemption.
- **Targets:** every interactive target ≥ 44×44px at 390px and 1440px. Where the reference is smaller (tabs 38px, icon buttons 42px, eye 36px, copy 36px, `.pill.sm` 38px), raise to 44px. Tasks 1–15 each list their raises; Task 16 reports them all.
- **Money font (test/money-font.test.mjs):** every amount is inside `.money` or `<Money>`, except the giant balance's existing `.dp-amt` exemption. Do not widen the exemption (Flag F9).
- **Money copy (DESIGN §12):** "You keep N%" only from live rates (`usePlanFees`, `keepLine`); never a literal 95/97. Pro and Business prices only from the API. Withdrawal fee words come from `packages/contracts/src/copy.ts` and are never restated on Home. Never name a payment provider (say "payment partner").
- **Hold:** holding the balance 0.9 s, or Enter/Space, only `router.push('/dashboard/withdraw')` (`use-hold.ts`, `HOLD_MS`). No money moves from Home; no coin launch, no money-act overlay, no "Landed".
- **Real data only:** every number from `/v1/me/dashboard`, `/v1/me/activity`, `/v1/me/tips/:id` (notes), `/v1/me/reports`, `/v1/me/recaps`, `/v1/me/recaps/:month`, `/v1/me/earnings`, `/v1/me/moments`, `/v1/me/plan-fees` (via `usePlanFees`), `/v1/pro/price`, the new `/v1/pro/business-price`. Anything else: left out with a `// Not shown: <reason> (plan flag Fn)` comment.
- **Switch:** `dashboard_poster` stays `default: false`, off everywhere. With it off, `DashboardShell` renders exactly today's DOM (Task 1 test pins this).
- **CSS:** shell rules in `apps/web/src/components/dashboard-poster/dashboard-poster-shell.css`, every selector under `.dps` (the only exceptions: the guarded `html:has(.dps…)` header/footer/background rules); Home rules stay in `dashboard-poster.css` under `.dp`. Both imported by `apps/web/src/app/dashboard/layout.tsx` only (route-css: no unused preload). Every `:has()` marker carries the `:not([style*='display: none'], [style*='display:none'], [style*='display: none'] *, [style*='display:none'] *)` guard (test/shown-page.test.mjs).
- **Effects (MOTION §9):** `prefers-reduced-motion` → no count-up, sparks, shake, tape scroll, sticker spin, note swing, coin flight; stage renders still; pit drawn once. Lite (`dashboardLite()`: Data Saver, 2G/3G, `deviceMemory ≤ 2`, coarse pointer with ≤ 4 cores, `navigator.webdriver`, `?lite=1`; `?lite=0` forces off) → no three.js request, no pit physics, no sparks. Tab hidden or element off screen → loops stop.
- **No new dependencies.** three is already in `apps/web/package.json`; physics and sound are hand-written per MOTION §5/§8.
- **Unit-tested TS** is imported by `node --test` with Node's type stripping: those `lib/` files use relative imports with the `.ts` extension, never `@/`.
- **Tests:** unit tests in `apps/web/test/*.test.mjs`. E2E only in `tests/e2e/dashboard-poster-home.spec.ts`, every title starting `@alone`, switch set through the existing `setPosterSwitch()`; behaviour only, **no screenshot assertions**.
- **Machine:** at most 2 heavy builders (builds, typecheck, e2e) at once on this 16 GB Mac; never a local full suite; lane 6 only (`E2E_LANE=6`, `TIPME_TEST_DATABASE=tipme_test_lane6`), never lane 9.
- **Commits:** one per task minimum, message ends with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push from a task; Task 16 runs `pnpm api:openapi --check` before any push.

### Commands (copy-paste ready)

- **UNIT `<file>`:** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home/apps/web && node --test test/<file>` → `# fail 0`
- **LINT `<files>`:** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && pnpm --filter @tipme/web exec eslint <files>` → no output
- **TYPES (heavy):** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && pnpm --filter @tipme/web typecheck` → exit 0
- **E2E BUILD (heavy, once per task that runs e2e):** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && E2E_LANE=6 node scripts/build-e2e.mjs && E2E_LANE=6 TIPME_TEST_DATABASE=tipme_test_lane6 node scripts/prepare-e2e-database.mjs`
- **E2E `<grep>` (heavy):** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && E2E_LANE=6 E2E_ALONE=1 pnpm exec node scripts/run-e2e.mjs tests/e2e/dashboard-poster-home.spec.ts -g "<grep>"` → all passed
- **IT `<file>` (heavy):** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane6 node --test --test-concurrency=1 <file>` → `# fail 0`
- **OPENAPI:** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && pnpm turbo run build --filter=@tipme/api && pnpm api:openapi --check` → exit 0

## Review Focus

1. **Switch off after this branch:** a reviewer opening `/dashboard`, `/dashboard/tips`, `/dashboard/settings` with the switch off must see today's site header, bar and footer, unchanged. Pinned in Task 1 (unit: `DashboardShell` off-branch renders no `.dps`; e2e: header visible, `.dps` absent).
2. **A page Next keeps hidden after a soft navigation** (React Activity, `display:none`) must not keep hiding the site header on a public page. Pinned in Task 1 (shown-page test passes with the new `:has()` rules) and Task 2 (e2e: More › My page, the site header is visible).
3. **A recipient with a tip today but more than 10 activity rows today** must not be told a wrong count. Pinned in Task 4 (`todayTipCount` returns null when the page is full of today's rows; sentence falls back to the amount).
4. **A note longer than the sentence can hold** (notes up to the API's limit) must not blow the poster past 390px. Pinned in Task 4 (`latestNoteSnippet` cuts at 60 characters with "…"; e2e no sideways scroll with a 200-character note).
5. **Lite or reduced motion on a cheap phone:** no three.js request and no running physics loop; the stage shows the SVG poster and the pit a still pile. Pinned in Task 7 and Task 13 (e2e with `?lite=1` and `reducedMotion: 'reduce'`).

---

### Task 1: Poster frame and desktop top row (switch on), today's shell untouched (switch off)

**Files:**

- Create: `apps/web/src/lib/dashboard-nav.ts`, `apps/web/src/app/dashboard/poster-frame.tsx`, `apps/web/src/components/dashboard-poster/dashboard-poster-shell.css`, `apps/web/test/dashboard-nav.test.mjs`, `apps/web/test/dashboard-poster-shell-css.test.mjs`
- Modify: `apps/web/src/lib/dashboard-poster-switch-api.ts` (wrap in React `cache`), `apps/web/src/app/dashboard/layout.tsx`, `apps/web/src/app/dashboard/dashboard-shell.tsx` (move `links`, `accountOnlyLinks`, `isCurrent` to `lib/dashboard-nav.ts` unchanged; add the `poster` branch), `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces (`lib/dashboard-nav.ts`, relative `.ts` imports only):
  - `links(handle, business?)`, `accountOnlyLinks(business)`, `isCurrent(pathname, href)` — moved verbatim.
  - `type NavLink = { href: string; label: string; phone: boolean }`
  - `POSTER_TAB_HREFS = ['/dashboard','/dashboard/tips','/dashboard/earnings','/dashboard/withdraw','/dashboard/campaigns','/dashboard/qr','/dashboard/settings'] as const`
  - `posterTabs(all: readonly NavLink[]): NavLink[]` — the reference's seven in that order; Withdraw (`/dashboard/withdraw`, label "Withdraw") is added even though `links()` lacks it.
  - `moreLinks(all: readonly NavLink[]): NavLink[]` — every link of `all` not in `POSTER_TAB_HREFS`, in `all`'s order (My page, Referrals, Business, Work, Giving, What's new, Get help as present).
  - `sceneFor(pathname: string): 'purple' | null` — `'purple'` only for `/dashboard`.
- Produces (`poster-frame.tsx`): `PosterFrame(props: { pathname: string; tabs: NavLink[]; more: NavLink[]; needsFix: ReadonlySet<string>; newUpdates: boolean; badge: ReactNode; bell: ReactNode; account: ReactNode; banners: ReactNode; children: ReactNode })` — renders `.dps-wrap > header.dps-nav` (logo link to `/dashboard` "tip<span>me</span>", `nav.dps-tabs[aria-label="Dashboard"]` with `aria-current="page"` and the attention dot `<i class="dps-dot">` + sr-only "(needs your attention)", then `badge`, the sound slot `<span data-slot="sound">` (filled in Task 3), `bell`, `account`), then `banners`, then `children`. Task 2 adds the tab bar and sheet to it.
- `DashboardShell` gains `poster?: boolean`. `posterOn = poster === true && !(accountOnly && !profile)`. When `posterOn`: `<main>` gets `className="dashboard-page dps"` and `data-scene={sceneFor(pathname) ?? undefined}`, and `PosterFrame` replaces `<Container>` + `.dashboard-bar`; the suspended `Slip`, `shown` attention slips and `pilotNotice` go into `banners`; the content block (contexts + children / loading / LoadFailed) is one shared JSX const used by both branches. When not: today's JSX, unchanged.
- Consumes: `getDashboardPosterOn()` (now `cache`-wrapped).

- [ ] **Step 1: Write failing unit tests** in `test/dashboard-nav.test.mjs`:
  - `posterTabs keeps the reference's seven in order` — from `links('ada',{business:true,work:false,giving:true,referrals:true})`, labels are `['Home','Tips','Earnings','Withdraw','Campaigns','My QR','Settings']`, Withdraw href `/dashboard/withdraw`.
  - `moreLinks holds every other link` — same input → `['My page','Referrals','Business','Giving','What’s new','Get help']`; with `referrals:false` no Referrals.
  - `sceneFor is purple only on Home` — `/dashboard` → `'purple'`; `/dashboard/tips`, `/dashboard/withdraw` → `null`.
  - `isCurrent unchanged` — `/dashboard` only for Home; `/dashboard/tips/abc` current for Tips; `/@ada` never.
- [ ] **Step 2:** UNIT `dashboard-nav.test.mjs` → fails (module not found).
- [ ] **Step 3: Write failing CSS contract tests** in `test/dashboard-poster-shell-css.test.mjs` (copy the `blocks()` parser from `dashboard-poster-css.test.mjs`):
  - `every rule is scoped to .dps` — each selector starts with `.dps` or is one of the `html:has(` rules.
  - `the site header and footer hide only while a shown .dps is on the page` — a rule whose head contains `html:has(.dps` and `.site-header` and `.site-footer` has `display: none`, and its marker carries all four `display: none` guard forms.
  - `tabs and icon buttons are at least 44px` — `.dps .dps-tabs a` has `min-height: 44px`, `.dps .dps-icon` has `width: 44px; height: 44px`.
  - `no text under 13px` — no `font-size` below 13px in the file.
- [ ] **Step 4:** UNIT `dashboard-poster-shell-css.test.mjs` → fails (file not found).
- [ ] **Step 5: Implement** `lib/dashboard-nav.ts`, then `dashboard-poster-shell.css` from reference lines 414–434 (`.wrap`, `.navx`, `.logo`, `.tabs`, `.tabs a`, hover lift `translateY(-3px) rotate(-3deg)` from COMPONENTS §2, `.iconbtn`, `.mebtn`) and COMPONENTS §1 scene tokens on `.dps[data-scene="purple"]` (and the dark set for `.dps[data-scene="purple"] :is(.dp-card,.dp-block)`); `.dps` base scene `--bg:#F4F2EE`; `min-height:100vh; overflow-x:clip; background:var(--bg); color:var(--fg)`; tabs hide `@media (max-width:1100px)`; raises: tabs 44px, icon buttons 44px. Guarded rules: `html:has(.dps:not(<guards>)) :is(.site-header,.site-footer){display:none}` and `html:has(.dps[data-scene="purple"]:not(<guards>)){background:#7A32F9}`. Restyle `.dps .test-pill` (summary to a 44px chip on `--chip`) and `.dps .bell__icon` (44px round `--chip`) to the icon-button look. Import the sheet in `layout.tsx` beside `dashboard-poster.css`.
- [ ] **Step 6: Wire** `layout.tsx`: inside the existing `Suspense`, an `async function DashboardFrame({ children })` awaits `getDashboardPosterOn()` and renders the existing `PaymentModeScope > ReleaseFlagsScope > DashboardShell poster={on}` tree. Add the `poster` branch to `DashboardShell` and write `PosterFrame`. The account slot for now: today's `HatSwitcher` / Sign out (Task 2 replaces it).
- [ ] **Step 7:** UNIT both files → pass; LINT the changed files; TYPES.
- [ ] **Step 8: E2E tests** (add to the spec):
  - `@alone shell: with the switch off the site header and today's bar show` — in the existing switch-off test, add: `page.locator('.site-header')` visible, `page.locator('.dps')` count 0, `.dashboard-bar` visible.
  - `@alone shell: with the switch on the purple frame replaces the header` — on `/dashboard` at 1440×900: `.site-header` and `.site-footer` hidden, `main.dps[data-scene="purple"]` visible, `getByRole('navigation',{name:'Dashboard'})` links are exactly the seven labels, Home has `aria-current="page"`; on `/dashboard/tips` `main.dps` has no `data-scene`.
    (The soft-navigation case of Review Focus 2 needs the More sheet; it is pinned in Task 2.)
- [ ] **Step 9:** E2E BUILD; E2E `@alone shell` → pass.
- [ ] **Step 10: Commit** `feat(web): the poster dashboard frame and top row behind dashboard_poster`.

### Task 2: Phone tab bar, More sheet, account chip

**Files:**

- Create: `apps/web/src/app/dashboard/poster-more.tsx`, `apps/web/src/components/dashboard-poster/nav-icons.tsx`
- Modify: `apps/web/src/app/dashboard/poster-frame.tsx`, `apps/web/src/app/dashboard/dashboard-shell.tsx`, `dashboard-poster-shell.css`, `apps/web/test/dashboard-poster-shell-css.test.mjs`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Consumes: `posterTabs`, `moreLinks`, `isCurrent` (Task 1).
- Produces:
  - `NavIcon({ name }: { name: 'home'|'tips'|'qr'|'withdraw'|'more'|'share'|'bell'|'sound'|'soundOff'|'shield'|'lock'|'clock'|'info'|'pause'|'copy'|'chev'|'cal'|'star'|'eye'|'eyeOff' })` — 24-viewBox stroke icons copied from the reference's `P` icon map (`grep -n "var P = " every-screen.html`), `aria-hidden`.
  - `PosterMore({ open, onClose, more, needsFix, newUpdates, who, children })` — a native `<dialog class="dps-sheet">` opened with `showModal()` (focus trap, Esc closes, focus returns to the opener); title "More" (Manrope 600 19px, COMPONENTS §15 `.sheet .sh h2`); body: `who` (avatar initial or photo, display name, Pro tag), the `more` links (each 52px row, attention/new-updates dot), then `children` (the account switcher or Sign out). Desktop: 480px from the right; `@media (max-width:700px)`: bottom sheet, radius 28px top, grab handle, swipe-down > 110px closes.
  - Account chip `button.dps-me` (44px tall): avatar (photo via `AvatarImage` when `hasAvatar`, else initial), first name, `.dps-tag` "Pro" when `profile.plan === 'pro'`; opens `PosterMore`. Hidden ≤1023px.
  - `nav.dps-tabbar[aria-label="Dashboard"]` (≤1023px only): Home, Tips, `a.dps-qrb` (`aria-label="My QR"`, `/dashboard/qr`), Withdraw, `button` More (`aria-expanded`, `aria-current="page"` when the path is one of `moreLinks` or Earnings/Campaigns/Settings). Labels 13px (reference 11px, crisp rule). `.dps` gets `padding-bottom: calc(110px + env(safe-area-inset-bottom))` ≤1023px.

- [ ] **Step 1: Failing CSS tests** (append to `dashboard-poster-shell-css.test.mjs`): `the tab bar is the reference's` — `.dps .dps-tabbar` has `height: 68px`, `border-radius: 26px`, `grid-template-columns: repeat(5,1fr)`; `.dps .dps-qrb` has `width: 62px; height: 62px; border-radius: 22px; top: -14px`; tab bar only inside `@media (max-width: 1023px)`; `.dps-me` hidden inside the same media.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement** from reference lines 81–96 (tab bar), 256–261 (sheet), COMPONENTS §2/§15. The More sheet's `children`: `HatSwitcher` when `signedIn && account && flags?.businessSignup`, else a black 48px "Sign out" pill calling the shell's `signOut`. Remove the phone "What's new" link and today's four-item bar from the poster branch (What's new lives in More).
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E** (`test.use({ viewport: { width: 390, height: 844 } })` in a nested describe):
  - `@alone shell phone: the tab bar has Home, Tips, My QR, Withdraw and More` — `getByRole('navigation',{name:'Dashboard'})` visible with those 5 accessible names; `getByRole('link',{name:'My QR'})` has `href="/dashboard/qr"`; Home `aria-current="page"`.
  - `@alone shell phone: More opens a sheet with every other page and closes on Escape` — click More → `getByRole('dialog',{name:'More'})` contains links `What’s new`, `Get help`, `My page`; press Escape → dialog hidden and More has focus.
  - `@alone shell desktop: the account chip opens More` — at 1440: click the chip (accessible name contains the first name) → dialog visible; a link `Get help` navigates to `/dashboard/help` and `.site-header` stays hidden.
  - `@alone shell phone: no sideways scroll` — `fitsViewport(page)` true on `/dashboard`.
  - `@alone shell: leaving the dashboard brings the site header back` (Review Focus 2) — on poster Home open More, click "My page" (a client navigation to `/@<handle>`, the poster Home stays mounted hidden in React's Activity) → `.site-header` visible and `.dps` hidden.
- [ ] **Step 6:** E2E BUILD; E2E `@alone shell` → pass.
- [ ] **Step 7: Commit** `feat(web): poster phone tab bar with the raised QR, and the More sheet`.

### Task 3: Sound toggle and interface sounds

**Files:**

- Create: `apps/web/src/lib/dashboard-sound.ts`, `apps/web/src/components/dashboard-poster/sound-toggle.tsx`, `apps/web/test/dashboard-sound.test.mjs`
- Modify: `apps/web/src/app/dashboard/poster-frame.tsx` (fill the sound slot), `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces (`lib/dashboard-sound.ts`):
  - `SOUND_KEY = 'tm-dp-sound'` (value `'1'` = on; absent = off — off by default, Flag F8).
  - `type SoundName = 'tap' | 'coin' | 'whoosh'`
  - `SOUND_RECIPES: Record<SoundName, { tones: { f: number; dur: number; type: OscillatorType; vol: number; at?: number; to?: number }[]; noise?: { dur: number; vol: number; f0: number; f1: number } }>` — values from MOTION §8 (`tap` 740Hz triangle .05s .04; `coin` 1500–2000 sine .09 .05 + 2300–2700 sine .14 .035 at .03, throttled 70ms; `whoosh` noise .32s .1 300→2400).
  - `readSoundOn(storage: Pick<Storage,'getItem'> | null): boolean`, `writeSoundOn(storage, on: boolean): void`
  - `createSoundPlayer(o: { isOn: () => boolean; makeContext: () => AudioContextLike; now: () => number }): { play(name: SoundName): void; unlock(): void }` — never constructs a context while off or before `unlock()` (called from the first pointerdown/keydown); `coin` throttled to one per 70ms.
  - `useSoundOn(): [boolean, (on: boolean) => void]` and `playSound(name)` singleton (in `sound-toggle.tsx`, client).
- `SoundToggle()` — `button.dps-icon` `aria-label="Sound"` `aria-pressed={on}`, icon `sound`/`soundOff`.

- [ ] **Step 1: Failing tests** `test/dashboard-sound.test.mjs`:
  - `sound is off until turned on` — `readSoundOn({getItem:()=>null})` false; `'1'` true; storage throwing → false.
  - `every recipe stays under 0.32 gain` — max of all `vol` ≤ 0.32.
  - `no audio context while off or before a gesture` — `makeContext` counter stays 0 after `play('tap')` with `isOn:()=>false`; with on but no `unlock()` still 0; after `unlock()` and `play('tap')` → 1.
  - `coin is throttled to one per 70 ms` — with a fake context recording oscillator starts and `now` returning 0, 30, 80: two coin plays recorded.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement** per MOTION §8 (`tone`, `noise` ported; `AudioContextLike` is the subset used).
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E** `@alone sound: the toggle starts off and is remembered` — Sound `aria-pressed="false"`; click → `"true"`; reload → `"true"`; `localStorage['tm-dp-sound'] === '1'`.
- [ ] **Step 6:** E2E BUILD; E2E `@alone sound` → pass.
- [ ] **Step 7: Commit** `feat(web): poster sound toggle, off by default, with tap, coin and whoosh`.

### Task 4: Hero — layout, chip, sentence, pills, pending, type

**Files:**

- Modify: `apps/web/src/lib/poster-home.ts`, `apps/web/test/poster-home.test.mjs`, `apps/web/src/app/dashboard/poster-home.tsx`, `apps/web/src/components/dashboard-poster/pill.tsx`, `apps/web/src/components/dashboard-poster/dashboard-poster.css`, `apps/web/test/dashboard-poster-css.test.mjs`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Consumes: `NavIcon` (Task 2), `resolveContext` from `lib/landing/context.ts`.
- Produces (`lib/poster-home.ts`):
  - `SPECIAL_CHIPS = { festive: 'Festive season · Thank the people who made your year', valentine: 'Valentine’s Day · Someone might send a little love', independence: 'Happy Independence Day, Nigeria' } as const`
  - `chipLine(input: { offline: boolean; special: 'festive'|'valentine'|'independence'|null; waiverOn: boolean; keep: string | null }): string | null` — order: offline → special → (waiverOn ? null : keep).
  - `ACTIVITY_PAGE = 10`; `todayTipCount(rows: Pick<ActivityRow,'kind'|'state'|'at'>[], now: Date): number | null` — paid tips whose Lagos date is today's; `null` when `rows.length >= ACTIVITY_PAGE` and the oldest row's Lagos date is today (Flag F6).
  - `latestNoteSnippet(note: string): string` — trimmed; over 60 characters → first 59 + "…".
  - `todaySentence(state: PosterHomeState | 'loading'|'new'|'empty'|'ready', input: { todayMinor: string; weekMinor: string; tipsToday: number | null; latestNote: string | null }): { text: string; highlight: string | null }` — new: `'Share your link. Your first tip lands right here.'`/`'first tip'`; `tipsToday ≥ 1` with a note: `` `${n} ${n===1?'tip':'tips'} today. The latest note: “${snippet}”` ``/`` `${n} tip(s)` ``; without a note: `` `${n} tips today, and ${naira(week)} this week.` ``; `tipsToday === null` and today > 0: `` `${naira(today)} came in today.` ``/amount; otherwise `` `Quiet day so far. ${naira(week)} this week.` ``/`naira(week)`.
  - `emptyHint(story): string | null` — `'Your balance is empty.'` for `'empty'`, else null (shown under the number, `.dp-holdhint`).
- `Pill` gains `icon?: 'withdraw' | 'share' | 'qr'` (rendered before the label) and `disabled?: boolean` with `reason?: string` (Task 15 uses it).
- DOM produced (classes later tasks target): `section.dp-loud` grid with children `.dp-top` (chip row + `h1#dp-greeting.dp-hi`), `.dp-stage-slot` (Task 7 fills), `.dp-bal`, `.dp-copy` (sentence, `nav.dp-acts`, `.dp-stamps`), `.dp-pile` (Task 8 fills), and a `.dp-stk-slot` (Task 6).

- [ ] **Step 1: Update failing unit tests** in `poster-home.test.mjs`:
  - `chip: offline, then the special date, then nothing while a waiver is on, then what they keep` — `{offline:true,special:'festive'}` → `'Your page is offline'`; `{offline:false,special:'festive',waiverOn:true,keep:'x'}` → festive line; `{special:null,waiverOn:true}` → null; `{special:null,waiverOn:false,keep:'You keep 95% of every tip'}` → that.
  - `todayTipCount counts today's paid tips in Lagos` — rows at `2026-12-12T08:00Z` paid tip, `…T09:00Z` confirming tip, `…T10:00Z` withdrawal, `2026-12-11T22:30Z` paid tip (= 23:30 Lagos, yesterday); now `2026-12-12T12:00Z` → 1. A row at `2026-12-11T23:30Z` (= 00:30 Lagos 12 Dec) counts.
  - `todayTipCount is null when ten rows are all today` — 10 paid tips all today → null; 9 today + 1 yesterday → 9.
  - `latestNoteSnippet cuts long notes` — 61 × "a" → 59 × "a" + "…"; `'  hi  '` → `'hi'`.
  - `todaySentence follows the reference` — the five cases above with exact strings (`₦2,425`/`₦61,013` style amounts from minor `242500`/`6101300`).
  - Delete the old `'Your balance is empty.'` sentence case; add `emptyHint('empty') === 'Your balance is empty.'`, `emptyHint('ready') === null`.
- [ ] **Step 2:** UNIT `poster-home.test.mjs` → fails.
- [ ] **Step 3: Implement** the functions.
- [ ] **Step 4:** UNIT → pass.
- [ ] **Step 5: Failing CSS tests** (append to `dashboard-poster-css.test.mjs`):
  - `the Home grid is the reference's` — `.dp .dp-loud` has `grid-template-areas: "top stage" "bal bal" "copy pile"` and `grid-template-columns: minmax(0,1fr) minmax(0,.9fr)`; inside `@media (max-width: 860px)` `"stage" "top" "bal" "copy" "pile"`.
  - `pills are 56px with icons` — `.dp .dp-acts .dp-pill` has `height: 56px` and `flex: 1 1 auto`.
  - `the sentence and greeting follow the type rule` — `.dp .dp-say` has `font-weight: 500`, `max-width: 25ch`, `letter-spacing: -.035em`; `.dp .dp-say em` has `font-weight: 700` and no `background`.
- [ ] **Step 6:** UNIT `dashboard-poster-css.test.mjs` → fails.
- [ ] **Step 7: Implement CSS** from reference lines 508–537 and 550–558 (`.loud`, `.ltop`, `.lrow`, `.lhi`, `.lstage`, `.lbal`, `.lbal .lbl`, `.eye` → 44px, `.lpend` with 16px clock icon, `.lcopy` gap 22px, `.lacts`, `.pill.w/.kk/.gw`), 656–658 (`.lholdhint`), 803–812 (`ltype`). Section padding `clamp(6px,1.4vw,20px) 0 clamp(48px,6vw,90px)`. Wire in `poster-home.tsx`: `special` from `resolveContext({ now: openedAt, search: location.search, timeZone, language })` read in an effect (null until mounted); `tipsToday = todayTipCount(activity, openedAt)`; `latestNote = notes.state==='read' ? notes.notes[0]?.note ?? null : null`; pills with icons; `emptyHint` under the number.
- [ ] **Step 8:** UNIT → pass; LINT; TYPES.
- [ ] **Step 9: E2E** (update existing sentence assertions to the new copy):
  - `@alone hero: a tip with a note today reads as the count and the note` — sign up, `tipAsVisitor` with message "Thanks for tonight!" → sentence text `1 tip today. The latest note: “Thanks for tonight!”`; Withdraw, Share link, Show QR pills visible.
  - `@alone hero: a long note keeps the page inside 390px` — tip with a 200-character note, viewport 390×844 → `fitsViewport` true and the sentence ends with `…”`.
- [ ] **Step 10:** E2E BUILD; E2E `@alone hero` plus the existing poster tests → pass.
- [ ] **Step 11: Commit** `feat(web): poster Home hero to the reference — grid, chip, sentence, pills`.

### Task 5: Banners — every notice in the reference's banner, take-back banner above the poster

**Files:**

- Create: `apps/web/src/components/dashboard-poster/banner.tsx`, `apps/web/src/lib/poster-banners.ts`, `apps/web/test/poster-banners.test.mjs`
- Modify: `apps/web/src/components/dashboard-poster/index.ts`, `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `dashboard-poster-shell.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces:
  - `Banner({ icon, title, children, action, testId }: { icon: 'shield'|'lock'|'clock'|'info'|'pause'; title: ReactNode; children?: ReactNode; action?: { label: string; href: string } | { label: string; onClick: () => void }; testId?: string })` → `div.dp-banner` (role from the content: `role="status"`), `.dp-banner-ic` (40px, radius 14, `--pl`/`--hl`), `.dp-banner-txt` (`b` + `small`), action as black 44px pill (reference `.pill.k.sm` raised to 44px).
  - `bannerIcon(id: string): 'shield'|'lock'|'clock'|'info'|'pause'` in `lib/poster-banners.ts` — `recovery_email*` → shield; ids containing `identity`, `check`, `verify` → lock; `page_offline`/`paused` → pause; else info.
- Ordering inside the attention section (most blocking first, all shown — DESIGN says one at a time, but hiding money notices would be untrue; recorded as a deviation in Task 16): collect paused → check → collect no bank → dispute → fee waiver → reminders (recovery email last).
- `UsernameTakeBackBanner` and `WhatsNewSlip` render inside `.dp` **before** `section.dp-loud` (must-fix 2: its seen-clock needs it on screen); restyled to the banner look by CSS under `.dp .take-back-banner .tm-slip` and `.dp .whats-new-slip`. The shell's suspended/attention/pilot `Slip`s get the same look under `.dps .tm-slip`.
- The attention section sits after the tapes (reference order), class `.dp-banners`, `margin-bottom:14px` per banner.

- [ ] **Step 1: Failing tests** `test/poster-banners.test.mjs`: `bannerIcon` cases — `recovery_email` → shield, `identity_check_needed` → lock, `page_offline` → pause, `bank_missing` → info.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement** `bannerIcon`, `Banner`, CSS from reference lines 176–181 and 507 (purple scene: white banner, dark text; `@media (max-width:600px)` wrap with full-width pill). Replace every `Slip`/`StandingWarning`/`.collect-line` in the poster's attention section with `Banner` carrying the same words and links (`COLLECT_COPY.*`, `withAmount(...)`, `withdraw.notice.*`, `tipsCovered`, `item.title/body/action`).
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone banners: the recovery email reminder is a banner with its action` — new account → `.dp-banner` with text "Add a recovery email" and a link "Add recovery email".
  - `@alone banners: the take-back notice sits above the poster` — set a take-back row the way `tests/e2e` already does for `UsernameTakeBackBanner` (`grep -rln "take-back" tests/e2e`), open Home → `.take-back-banner` bounding box `y` < `.dp-loud` `y`, and the seen request (`/take-back/…/seen`) is sent.
- [ ] **Step 6:** E2E BUILD; E2E `@alone banners` → pass.
- [ ] **Step 7: Commit** `feat(web): poster banners for every Home notice; take-back notice above the poster`.

### Task 6: Stickers, sparks and the sticker bomb

**Files:**

- Create: `apps/web/src/components/dashboard-poster/poster-sticker.tsx`, `apps/web/src/components/dashboard-poster/effects.ts`, `apps/web/src/components/dashboard-poster/sticker-bomb.tsx`, `apps/web/src/lib/sticker-bomb.ts`, `apps/web/test/sticker-bomb.test.mjs`
- Modify: `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Consumes: `Sticker` from `components/landing/sticker.tsx`; `playSound` (Task 3).
- Produces:
  - `PosterSticker({ kind, symbol, style }: { kind: 'heart'|'coin'|'bell'; symbol?: string; style: CSSProperties })` → wraps `Sticker` with class `dp-stk`; pointerdown adds `dp-spin` for 700ms (not under reduced motion). Decorative: `aria-hidden`, not focusable.
  - Hero stickers in `.dp-loud`: heart `{top:'2%',left:'47%','--sr':'-14deg'}`, coin `{bottom:'2%',left:'40%','--sr':'10deg'}` with `symbol = context.sym ?? '₦'`, bell `{bottom:'30%',right:'-1%','--sr':'8deg'}`.
  - `effects.ts`: `sparks(x: number, y: number): void` (MOTION §2: 7 hearts, colours `#fff,#0b0b0b,#b58cff,#7A32F9`, 30–76px, 480–740ms), `shake(el: HTMLElement): void`, `TAP_FX_SELECTOR = '.dp-pill, .dps-tabs a, .dps-tabbar a, .dps-tabbar button, .dps-icon, .dps-me, .dp-stk, .dp-stkfab, .dp-stamp'`, `wireTapFx(root: HTMLElement, o: { reduced: () => boolean; lite: () => boolean; play: (n: 'tap') => void }): () => void` — capture `pointerdown`; sparks only when neither reduced nor lite; tap sound always (it self-gates on the toggle). Mounted once by `PosterFrame`.
  - `lib/sticker-bomb.ts`: `STICKER_KEY = 'tm-dp-stickers'`, `MAX_STICKERS = 24`, `STICKER_KINDS = ['heart','coin:₦','coin:$','bell','word:PAID','word:WOW','word:10/10','word:₦₦₦','word:THANK YOU']`, `type BombSticker = { id: string; kind: string; x: number; y: number; r: number }` (x/y as fractions 0–1 of the viewport, r −14..14), `parseStickers(raw: string | null): BombSticker[]` (drops invalid entries), `addSticker(list, rnd: () => number, id: string): BombSticker[]` (drops the oldest past 24), `moveSticker(list, id, x, y)`, `peelSticker(list, id)`.
  - `StickerBomb()` — `button.dp-stkfab` "+ Sticker" (reference lines 724–726; phones right 12px / bottom `calc(92px + env(safe-area-inset-bottom))`, 44px tall not 40) and a fixed `div.dp-stklayer[aria-hidden]` of stickers (slap animation `.4s cubic-bezier(.2,1.6,.4,1)`, thud sound is not used — no "thud" in Task 3's set, so silent); drag moves, double-click peels. Home only.

- [ ] **Step 1: Failing tests** `test/sticker-bomb.test.mjs`: `parseStickers` → `[]` for null, `'x'`, `'[{"id":1}]'`; keeps a valid entry. `addSticker` on 24 → length 24 and the first id gone. `peelSticker` removes by id. Positions stay in 0.05–0.95.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement**; CSS from reference lines 400–404 (`.stk`, spin keyframes), COMPONENTS §8 sticker-bomb block; reduced motion stops `dp-spin` and the slap.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E** `@alone stickers: + Sticker adds one that survives a reload` — click "+ Sticker" → one `.dp-stklayer > *`; reload → still one; double-click it → zero.
- [ ] **Step 6:** E2E BUILD; E2E `@alone stickers` → pass.
- [ ] **Step 7: Commit** `feat(web): poster stickers, tap sparks and the sticker bomb`.

### Task 7: The 3D stage (lazy three.js, SVG poster fallback, lite)

**Files:**

- Create: `apps/web/src/lib/dashboard-lite.ts`, `apps/web/test/dashboard-lite.test.mjs`, `apps/web/src/components/dashboard-poster/poster-stage.tsx`
- Modify: `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Consumes: `resolveLite` (`lib/landing/lite.ts`), `mountHero(el, o)` (`components/landing/hero-scene.ts`, by `import()` only), `HeroPoster` (`components/landing/hero-poster.tsx`) — first diff its SVG against reference lines 832–842; if they differ, port the reference SVG into `poster-stage.tsx` instead.
- Produces:
  - `dashboardLite(env: { search: string; saveData?: boolean; effectiveType?: string; deviceMemory?: number; hardwareConcurrency?: number; webdriver?: boolean; coarse: boolean }): boolean` — `resolveLite(env)`; and `readDashboardLite(win: Window): boolean` reading navigator the way `lib/landing/root-state.ts` does.
  - `PosterStage()` → `div.dp-stage-slot > div.dp-stage` containing the poster SVG (`.dp-poster`, fades `.dp-gone` on first frame) and an empty host div. On mount: if `readDashboardLite(window)` → nothing; else after `load` + `requestIdleCallback` (timeout 1200, fallback 300ms) `import('@/components/landing/hero-scene')` then `mountHero(stage, { host, ctx: resolveContext(...), reduced, theme: () => 'light', hint: hiddenHint, onFirstFrame: () => poster.classList.add('dp-gone') })`; a throw keeps the poster. Cleanup calls `stop()` and removes `dp-gone`.
- CSS: reference lines 405–413 and 513–515: `.dp-stage` `height:min(44vh,420px); min-height:260px`, slot `margin-bottom:clamp(-140px,-8vw,-40px)`; ≤860px `height:230px; min-height:0`, slot `margin-bottom:-24px`; canvas `position:absolute; inset:0; width:100%; height:100%; pointer-events:none` (read `hero-scene.ts` for the class it sets on the stage while running and mirror `hero.css`'s `.gl` rules under `.dp`).

- [ ] **Step 1: Failing tests** `test/dashboard-lite.test.mjs`: `{search:'',coarse:false}` → false; `webdriver:true` → true; `search:'?lite=1'` → true; `webdriver:true, search:'?lite=0'` → false; `saveData:true` → true; `hardwareConcurrency:4, coarse:true` → true.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement**; place `PosterStage` in the `.dp-stage-slot` grid area.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone stage: lite shows the poster and loads no 3D` — `/dashboard?lite=1`, wait for `load` + 2s: `.dp-stage canvas` count 0, `.dp-poster` visible.
  - `@alone stage: with lite off the scene mounts or the poster stays` — `/dashboard?lite=0`: `await expect.poll(async () => (await page.locator('.dp-stage canvas').count()) + (await page.locator('.dp-poster.dp-gone').count() === 0 ? 1 : 0), { timeout: 20_000 }).toBeGreaterThan(0)`, and no page error (`page.on('pageerror')` collects none).
  - `@alone stage: phones show the stage on top at 230px` — 390×844: `.dp-stage` height 230 and its top < `#dp-greeting` top.
- [ ] **Step 6:** E2E BUILD; E2E `@alone stage` → pass.
- [ ] **Step 7: Commit** `feat(web): poster 3D stage, lazy three.js with the SVG poster in lite`.

### Task 8: Notes pile and the double tape

**Files:**

- Modify: `apps/web/src/components/dashboard/week-notes.ts` (add `at` to `WeekNote`), `apps/web/src/components/dashboard-poster/note-paper.tsx`, `apps/web/src/components/dashboard-poster/tape.tsx`, `apps/web/src/lib/poster-home.ts`, `apps/web/test/poster-home.test.mjs`, `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces:
  - `WeekNote` gains `at: string` (the tip row's `at`).
  - `NOTE_SPOTS = [{x:'0%',y:'0px',r:-5},{x:'26%',y:'136px',r:4},{x:'4%',y:'280px',r:-2}] as const` and `noteWhen(atIso: string, now: Date): string` in `lib/poster-home.ts` — reference `when()`: same Lagos day: `< 2 min` "Just now", `< 60 min` "N min ago", else "Today, 13:03"; yesterday "Yesterday, 11:10"; else "11 Dec, 09:49" (24-hour, `en-GB`, Lagos).
  - `NotePaper({ amountMinor, text, name, when, href, spot })` → `a.dp-paper.dp-note` (link to `/dashboard/tips/<tipId>`), `.dp-note-a.money` amount, `q`, `small` "— Name · when". Drag: pointer moves > `HOLD_SLOP_PX` turn the press into a drag (translate, `z-index` raised, click suppressed); otherwise the link opens. Placeholder note (`href` absent) is a `div` with "Your first note will land here." / "Notes from supporters show up as they come in."
  - `tapeItems(rows: ActivityRow[]): { id: string; amount: string; who: string }[]` (12 newest paid tips) and `NEW_TAPE = ['Share your link','Put your QR where people can see it','A little tip goes a long way']` (bold `A little tip`).
  - `Tape({ items, tone, angle })` renders `<span><b class="money">₦2,000</b> from Ifeanyi</span>` (or the new-account strings), white tape at `angle={2.6}` with `margin-top:-52px` (reference lines 545–546, COMPONENTS §5).

- [ ] **Step 1: Failing tests** (append to `poster-home.test.mjs`): `noteWhen` cases (now `2026-12-12T12:00Z` = 13:00 Lagos): `T11:59:30Z` "Just now", `T11:36Z` "24 min ago", `T09:03Z` "Today, 10:03", `2026-12-11T10:10Z` "Yesterday, 11:10", `2026-12-09T08:49Z` "9 Dec, 09:49"; `tapeItems` keeps only paid tips, at most 12, label `Anonymous supporter` when `supporterLabel` is null (reference `who()`).
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement**; CSS from reference lines 395–397 (paper grain and clip data URIs, copy verbatim), 538–558 (pile, `.lnote`, hover, `.drag`, phones: stacked column with 2nd `align-self:flex-end`, 3rd `center`); note amount 15px/800 `#7A32F9`; quote DM Serif `clamp(20px,1.8vw,25px)`; small 13px `#5b5852`.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone notes: three notes hang in the pile with amount and time` — three tips with notes → 3 `.dp-note`, first contains `₦` amount, the note text and "Just now" or "min ago"; clicking one (no drag) goes to `/dashboard/tips/`.
  - `@alone notes: dragging a note does not open it` — `mouse.down` on a note, move 60px, `mouse.up` → URL still `/dashboard`.
  - `@alone tape: a new account sees the share tape` — `.dp-tape` contains "Put your QR where people can see it".
- [ ] **Step 6:** E2E BUILD; E2E `@alone notes|@alone tape` → pass.
- [ ] **Step 7: Commit** `feat(web): poster notes pile with drag, and the crossing tapes`.

### Task 9: Public Business Pro price endpoint

**Files:**

- Modify: `apps/api/src/profiles/pro-price.controller.ts`, `packages/contracts/src/pro.ts` (doc only if needed), `apps/web/src/lib/api-client.ts`, `tests/integration/pro-price.test.mjs`, `openapi.json` (generated; find its path with `pnpm api:openapi`)

**Interfaces:**

- Produces: `GET /v1/pro/business-price` → `ApiDataResponse<ProPrice>` (`amountMinor`, `currency:'NGN'`, `interval:'month'`) from `currentProPrice(db, new Date(), 'business')`; `404 BUSINESS_PRO_PRICE_NOT_SET` when unset; `Cache-Control: public, max-age=60`. Web: `businessProPrice = () => call<ProPrice>('/v1/pro/business-price', {})` in `api-client.ts`.

- [ ] **Step 1: Failing integration test** in `pro-price.test.mjs`: `the Business Pro price is public` — unauthenticated `GET ${API}/v1/pro/business-price` → 200 with `amountMinor` equal to the seeded business row (read it with `SELECT amount_minor FROM pro_prices WHERE plan='business' ORDER BY effective_from DESC LIMIT 1`; if none is seeded, insert one through `ops` as the file's other tests do), `interval:'month'`; with no business row → 404 code `BUSINESS_PRO_PRICE_NOT_SET`.
- [ ] **Step 2:** IT `tests/integration/pro-price.test.mjs` → fails (404 route).
- [ ] **Step 3: Implement** the handler beside `price()`.
- [ ] **Step 4:** IT → pass; OPENAPI (regenerate with `pnpm api:openapi`, then `--check` exit 0); LINT the API file.
- [ ] **Step 5: Commit** `feat(api): public Business Pro price for the dashboard's business band`.

### Task 10: "Your numbers." — cards and the 7-day chart; the gate fix

**Files:**

- Create: `apps/web/src/components/dashboard-poster/numbers.tsx`, `apps/web/src/components/dashboard-poster/bars.tsx`
- Modify: `apps/web/src/lib/poster-home.ts`, `apps/web/test/poster-home.test.mjs`, `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces:
  - `showNumbers(setup: 'reset'|'first-day'|'none'): boolean` — `setup !== 'first-day'` (must-fix 1: reset with activity shows Your numbers and Your tips).
  - `dayBars(days: { date: string; netMinor: string }[], now: Date): { label: string; minor: string; scale: number; best: boolean }[]` — labels `en-GB` short weekday in Lagos, last one `'Today'`; `scale = max(0.02, v/max)`; `best` only on the highest non-zero bar (first if tied).
  - `SectionHead({ before, hl })` → `h2.dp-sech` "Your <em>numbers.</em>" (reference lines 438–439: margin `clamp(56px,7vw,96px) 0 22px`).
  - `Numbers({ summary })` → `.dp-grid` (12 cols, gap 10; ≤1023px `c3` → span 6, others 12): Today card (`.dp-card.dp-stat`, label, value `.money` `clamp(40px,4.6vw,64px)` 500 -.05em, `change()` delta "vs yesterday"), This week card (delta with the words today's Home uses for `lastWeek` — read `home-view.tsx`), c6 chart card: `h3` "Last 7 days" (20px 600), sub "What you kept each day, after the fee", link "Earnings" + chev → `/dashboard/earnings`, `Bars`.
  - `Bars({ bars, label })` → reference `bars()` markup (COMPONENTS §16): `div.dp-chart[role=img][aria-label]` of `button.dp-col` (`aria-label="Mon: ₦2,000"`), bars grow on entry 40ms apart (`.dp-pre` removed next frame; reduced → no transition), tooltip on hover/focus (`.dp-tip`, `.money`), labels 13px.

- [ ] **Step 1: Failing tests:** `showNumbers` → reset true, none true, first-day false. `dayBars` for 7 days with values `[0,500000,600000,0,100000,300000,50000]` → labels end `'Today'`, best at index 2 only, zero bar scale 0.02.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement**; replace `setup === 'none' && (...)` with `showNumbers(setup) && (...)` (the reset steps still show above when `setup === 'reset'`); CSS from reference lines 101–109, 199–214, 438–442, 468 and the dark-token set inside cards on purple (`--bar:#3d2b63`, hi bar `--p`).
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone numbers: Today, This week and seven bars` — after one tip: section heading "Your numbers." visible; `.dp-stat` count 2; `.dp-chart button` count 7, last labelled `Today: ₦…`; link "Earnings" → `/dashboard/earnings`.
  - `@alone numbers: a reset page with tips still shows its numbers` — reproduce the reset the way the reset e2e does (`grep -rln "afterReset\|reset-setup" tests/e2e`), with one tip → `reset-setup` testid visible **and** "Your numbers." visible.
- [ ] **Step 6:** E2E BUILD; E2E `@alone numbers` → pass.
- [ ] **Step 7: Commit** `feat(web): poster "Your numbers." with the 7-day bars; show it after a reset`.

### Task 11: "Your tips." — list card, latest-note paper, profile card

**Files:**

- Create: `apps/web/src/components/dashboard-poster/tip-list.tsx`, `apps/web/src/components/dashboard-poster/profile-card.tsx`
- Modify: `apps/web/src/components/dashboard/activity-list.tsx` (export `stateText` and `when` as `activityWhen`, no behaviour change), `apps/web/src/lib/poster-home.ts`, `apps/web/test/poster-home.test.mjs`, `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Consumes: `useArrivals` (arriving/highlighted ids), `useLatestNotes` read (Task 8), `NavIcon`.
- Produces:
  - `rowTag(row: Pick<ActivityRow,'kind'|'state'>): { text: string; tone: 'ok'|'warn'|'bad'|'k' }` — paid/sent → ok, confirming/requested/processing/in_review → warn (with blinking dot), failed/reversed → bad, else k; text from `stateText` except tip `confirming` → "Checking" (reference).
  - `TipList({ rows, notesById, arriving, highlighted })` → `.dp-card` with head "Newest first" (13px mute) / "See all tips" + chev → `/dashboard/tips`; 5 newest rows as `a.dp-trow` (tips → `/dashboard/tips/<id>`) or `div.dp-trow` (withdrawals): `.dp-av` initial (`?` on chip for anonymous), name (tips: `supporterLabel ?? 'Anonymous supporter'`; withdrawals: "Withdrawal" + `bankLine`), serif `q` note line only when `notesById` has the tip, time via `noteWhen`, right column amount `.money` (withdrawal with "−") + tag. Arriving/highlighted classes as `ActivityList`. Empty: "No tips yet. Share your link and they show up here." Flag F2 comment where the reference prints "from abroad".
  - `LatestNotePaper({ note })` → `a.dp-paper.dp-pnote` (rotate −2.2°, `margin:40px 10px 6px`), "Latest note" small, `q` DM Serif `clamp(26px,2.6vw,34px)`, "— Name · ₦amount". Not shown without a note.
  - `ProfileCard({ profile, studioOn })` → `.dp-card.dp-pagecard` (reference lines 235–239): 84px avatar (photo or initial), name 18px + `.dp-tag` Pro, "@handle · role", live dot "Your page is live" (`pulse` 2s; reduced off) or `.dp-tag` "Page offline"; Pro paid-until line kept as 13px mute (from `usePaidUntil`); `.dp-linkrow` with `usetipme.xyz/@handle` (from `location.host`) and a 44px copy button ("Copy link" → "Link copied" in a polite status); "See my page" (white 44px pill, only when live) and "Design my page" → `/dashboard/studio` when the release flags say Page Studio is on (read the flag's name in `components/release-flags-context.tsx`), else "Edit my page" → `/dashboard/settings`; "Finish setting up" when offline and not suspended (today's rule).
- Layout: `.dp-grid` with `c7` TipList and `c5` column (`LatestNotePaper`, then `ProfileCard` with `margin-top:auto`).

- [ ] **Step 1: Failing tests:** `rowTag` — tip paid → `{text:'Paid',tone:'ok'}`, tip confirming → `{text:'Checking',tone:'warn'}`, withdrawal in_review → warn with `stateText` words, withdrawal failed → bad.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement**; CSS from reference lines 68–72 (`.av`), 220–229 (`.tlist/.trow`), 235–239, 354 (`.linkrow`), 165–173 (`.tag`, 13px), the `.pnote` rules (lines ~466–468 area, `grep -n "^\.pnote" every-screen.html`). Remove `ActivityList`, `PageCard`, `.dashboard-home` columns and the More link row from the poster.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone tips: the list, the latest note and the page card` — two tips (one with note "Appreciate you.") → heading "Your tips." ; `.dp-trow` count 2; one row contains "Appreciate you."; `.dp-pnote` contains "Appreciate you."; page card shows `@<handle>` and "Your page is live"; "Copy link" then status "Link copied".
- [ ] **Step 6:** E2E BUILD; E2E `@alone tips` → pass.
- [ ] **Step 7: Commit** `feat(web): poster "Your tips." list, latest note paper and page card`.

### Task 12: Moments, all-time tips, business band

**Files:**

- Create: `apps/web/src/components/dashboard-poster/moment-card.tsx`, `apps/web/src/components/dashboard-poster/all-time-card.tsx`, `apps/web/src/components/dashboard-poster/business-band.tsx`
- Modify: `apps/web/src/lib/poster-home.ts`, `apps/web/test/poster-home.test.mjs`, `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Consumes: `/v1/me/moments` (`MomentView[]`), `POST /v1/me/moments/:id/share`, `/v1/me/earnings` (`EarningsSummary.allTime.tips`), `/v1/me/reports` (latest week + `weekTeaserLabel`), `/v1/me/recaps` and `/v1/me/recaps/:month` (`MonthlyRecapData.totalNetMinor`, Pro only, fresh 14 days as `RecapTeaser`), `businessProPrice()` (Task 9), `loadBusinessRoles()` (band only when the read answers and `manages.length === 0`, as `AddBusinessLink`), `PosterSticker` (Task 6).
- Produces:
  - `momentCopy(moments: MomentView[] | null, now: number): { title: string; id: string | null; shared: boolean }` — newest moment's `title`, `shared` when `sharedAt` within 14 days; none → `{ title: 'Your first tip will be a moment worth keeping.', id: null, shared: false }`.
  - `MomentCard` → `.dp-block.dp-moment` (black on purple, radius 40, padding `clamp(26px,3.4vw,44px)`): heart sticker `right:18px; top:-26px; width:clamp(84px,9vw,120px)`, "Moments" small, `p` `clamp(26px,3vw,40px)` 500; when `id`: `button.dp-sw[role=switch]` (52×32 inside a 44px hit area) + "Share on my page"; on: `aria-checked="true"`, disabled, "Shared on your page" (Flag F5); caption "Sharing shows the moment on your page, never what you were given." (13px).
  - `AllTimeCard` → `.dp-block.dp-allt.dp-pat` (heart pattern `.pat` lines 398–399): "All-time tips, and counting" (14px 700 `--blocksub`), count `clamp(64px,8vw,112px)` 500 -.06em with count-up (reduced: final), rows `a.dp-report` → `/dashboard/reports/<week>` "Last week · N tips" + amount `.money`, and Pro: `/dashboard/reports/month/<month>` "Your <Month> recap is ready · N tips" + amount; Free: a locked row at 50% with lock icon + "Monthly recap · Pro" that shakes on press and toasts "Pro adds a monthly recap of your tips." (DESIGN §10 locked); count hidden while `/v1/me/earnings` fails (no number shown, no zero).
  - `BusinessBand({ priceMinor })` → `.dp-biz` (black on purple, radius 40, padding `clamp(28px,4.5vw,64px)`): `h2.dp-sech` "One QR for each place.<br>Tips reach your staff.", line "Business is now <span class="money">₦5,000</span> a month." from `priceMinor` (line omitted when the price read fails; Flag F4 comment for the strike-through), white 54px pill "Add your business" → `/dashboard/business/apply`, bell sticker `bottom:-26px; right:6%; --sr:-8deg`. Not rendered when the roles read is 404 or the person manages a business.
- Layout: `.dp-grid` margin-top 10: c6 Moment, c6 AllTime; then band.

- [ ] **Step 1: Failing tests:** `momentCopy(null)` and `([])` → first-tip line, id null; newest shared 3 days ago → shared true; shared 20 days ago → shared false.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement**; CSS from reference lines 241–251, 474–484, 506.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone moments: the first tip's moment can be shared once` — after a first tip: `.dp-moment` has a switch "Share on my page" unchecked; click → checked and disabled, text "Shared on your page".
  - `@alone all-time: the count is the real one` — after two tips the all-time count reads `2`.
  - `@alone band: the business price comes from the API` — with the business switch on in this lane (check `playwright.config.ts` env; skip the test with a reason if `BUSINESS_ENABLED` is off) the band shows "Business is now ₦" + the amount from `GET ${API_ORIGIN}/v1/pro/business-price`.
- [ ] **Step 6:** E2E BUILD; E2E `@alone moments|@alone all-time|@alone band` → pass.
- [ ] **Step 7: Commit** `feat(web): poster moments, all-time tips and the business band`.

### Task 13: Coin pit

**Files:**

- Create: `apps/web/src/lib/coin-pit.ts`, `apps/web/test/coin-pit.test.mjs`, `apps/web/src/components/dashboard-poster/coin-pit.tsx`, `apps/web/src/components/dashboard-poster/coin-pit-run.ts`
- Modify: `apps/web/src/app/dashboard/poster-home.tsx`, `dashboard-poster.css`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces (`lib/coin-pit.ts`, pure):
  - `COIN_MINOR = 500000` (₦5,000), `MAX_COINS = 72`, `coinCount(shownMinor: string): number` — `min(72, round(shown / 500000))`, 0 for ≤ 0.
  - `type Coin = { x: number; y: number; vx: number; vy: number; r: number; s: string; a: number; k: boolean }`
  - `spawnCoins(n: number, w: number, rnd: () => number): Coin[]` — MOTION §5 (R = 17 when w < 600 else 25; r = R·(0.82–1.18); symbols `['₦','₦','₦','$','€','£'][i%6]`; `k` every 5th from index 3).
  - `stepCoins(coins: Coin[], w: number, h: number, drag: Coin | null): { hit: boolean }` — two sub-steps, gravity .32, walls −.45, floor −.3 with friction .96, pairwise collision with positional correction and .6 impulse; `hit` when floor speed > 5 or closing speed > 7.
  - `stillPile(n: number, w: number, h: number, rnd): Coin[]` — coins resting on the floor (for lite/reduced).
- `CoinPit({ shownMinor })` → `section.dp-pit` "Your balance, in coins." (`h2.dp-sech`-type head, margin `70px 0 10px`), `p` "Each coin is ₦5,000. Grab one. Throw it. Scroll and they jump." (Manrope 500 `clamp(20px,2vw,28px)`; in lite/reduced: "Each coin is ₦5,000."), `canvas` 340px (280px ≤860px), radius 40/30, `#0b0b0b`, inset purple glow, `aria-label` "A pile of coins, one for every ₦5,000 in your balance". The live loop (`coin-pit-run.ts`, loaded by `import()` only when not lite and not reduced, once the canvas is in view via `IntersectionObserver`) draws per MOTION §5, drag-and-throw, scroll lift, coin sound on hits; pauses off screen and on `visibilitychange`; re-inits on resize. Lite/reduced: draws `stillPile` once. Not rendered for a new account; `₦0` → empty black pit.

- [ ] **Step 1: Failing tests** `test/coin-pit.test.mjs`: `coinCount('0')` 0, `('499999')` 1 (rounds), `('100000000')` 72, `('-5')` 0. `stepCoins` keeps every coin inside `[r, w-r]` × `≤ h-r` after 600 steps from `spawnCoins(20, 800, seeded)`; returns `hit:true` on the first floor impact; a dragged coin is not moved by the step. `stillPile` coins all have `y ≈ h - r` (±1) for the bottom row.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement**; place the pit after the banners (reference order: tapes → banners → pit → Your numbers).
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone pit: a balance draws the pit; a new account has none` — new account: `.dp-pit` count 0; after a tip: `.dp-pit canvas` visible.
  - `@alone pit: lite and reduced motion draw a still pile` — `?lite=1` and `test.use({ reducedMotion: 'reduce' })`: canvas visible, and `await page.evaluate(() => window.__dpPitRunning === true)` is false (the run module sets `window.__dpPitRunning = true` while its loop runs — a test hook documented in the file).
- [ ] **Step 6:** E2E BUILD; E2E `@alone pit` → pass.
- [ ] **Step 7: Commit** `feat(web): poster coin pit, physics only when not lite or reduced`.

### Task 14: Footer line and the giant wordmark

**Files:**

- Create: `apps/web/src/components/dashboard-poster/poster-footer.tsx`
- Modify: `apps/web/src/app/dashboard/poster-frame.tsx`, `dashboard-poster-shell.css`, `apps/web/test/dashboard-poster-shell-css.test.mjs`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces: `PosterFooter()` → `footer.dps-foot` inside `.dps-wrap` after the children: a 13px `.dps-mute` line (`margin-top:44px`, flex wrap gap 10) with "© 2026 TipMe. A little tip goes a long way." (year from `new Date()` in Lagos), the payment-mode line from `PaymentModeSlot`/`TestModeOnly` as `components/footer.tsx` uses it, links Privacy (`/legal/privacy`) and Terms (`/legal/terms`) (44px targets); then `div.dps-mega[aria-hidden]` "tip<span>me</span>" (reference lines 492–493: 800, `clamp(120px,31vw,460px)`, -.07em, line-height .74, `height:.56em`, overflow hidden, `margin-top:clamp(40px,7vw,90px)`, span `--hl`). Rendered on every poster-frame page (it replaces the hidden site footer).

- [ ] **Step 1: Failing CSS test:** `the wordmark is the reference's` — `.dps .dps-mega` has `font-size: clamp(120px,31vw,460px)`, `height: .56em`, `overflow: hidden`.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E** `@alone footer: the poster footer replaces the site footer` — `.site-footer` hidden; `getByRole('link',{name:'Privacy'})` in `.dps-foot` visible; `.dps-mega` visible; 390px `fitsViewport` true.
- [ ] **Step 6:** E2E BUILD; E2E `@alone footer` → pass.
- [ ] **Step 7: Commit** `feat(web): poster footer line and the giant tipme`.

### Task 15: States, reduced motion, lite, keyboard, targets

**Files:**

- Create: `apps/web/src/lib/use-online.ts`
- Modify: `apps/web/src/lib/poster-home.ts`, `apps/web/test/poster-home.test.mjs`, `apps/web/src/app/dashboard/poster-home.tsx`, `apps/web/src/components/dashboard-poster/giant-money.tsx`, `dashboard-poster.css`, `apps/web/test/dashboard-poster-css.test.mjs`, `tests/e2e/dashboard-poster-home.spec.ts`

**Interfaces:**

- Produces:
  - `useOnline(): boolean` — `navigator.onLine` with `online`/`offline` events (server snapshot `true`).
  - `moneyActions(input: { online: boolean; state: PosterHomeState }): { holdable: boolean; withdrawReason: string | null }` in `lib/poster-home.ts` — offline → `{ holdable:false, withdrawReason:'Withdraw when you’re back online' }`; otherwise today's `canHold` rule and null.
  - States (SCREENS §1, DESIGN §10): **loading** — the purple frame, chip, greeting and `₦` render at once (no `Skeleton`); the number counts up when the summary arrives (`GiantMoney` shows the sign alone while `minor` is null). **Failed** — black scene block (`.dp-failed`, `#0b0b0b`, L1): heading "That didn’t load.", one white pill "Try again" (existing reload), link "Tell us" → `/dashboard/help`. **Offline** — a `Banner` icon info "You’re offline. Showing what we last had." first in the banners; Withdraw pill disabled showing `withdrawReason`; hold off. **New** — ₦0, first-tip sentence, single placeholder note, no stamps, no pit, primary pill "Share link" (white). **Empty** — ₦0, `emptyHint`, empty black pit. **No bank** — white pill "Add a bank account to withdraw", not holdable. **Check** — lock banner with the quote's notice and "Check again"; not holdable. **Page offline** — chip "Your page is offline", black pill "Put my page back online". **Setup sections** (first-day and reset steps, not in the reference) — restyled as a `.dp-card` on purple: `h2` 20px 600, steps as `.dp-row` 52px rows with the action as a 44px pill or a green "Done"/"Live" tag.
  - CSS: every animation and transition in `dashboard-poster.css` and `dashboard-poster-shell.css` stopped under `@media (prefers-reduced-motion: reduce)` (extend the existing test to cover the shell sheet: tape tracks, `dp-spin`, sparks, `pulse`, `blink`, reveals, chart growth, sheet slide); focus ring `outline:3px solid #fff; outline-offset:4px` on purple and `#7A32F9` on white/paper surfaces.

- [ ] **Step 1: Failing tests:** `moneyActions` cases (offline ready → not holdable + reason; online ready with withdrawable → holdable); CSS: `reduced motion stops every animation in both sheets`; `every .dp/.dps interactive class has min-height ≥ 44px` (list: `.dp-pill`, `.dp-eye`, `.dp-copy-link`, `.dp-sw`, `.dp-report`, `.dp-trow`, `.dps-tabs a`, `.dps-icon`, `.dps-me`, `.dp-stkfab`).
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone states: offline disables money actions and says so` — `context.setOffline(true)` after Home loaded → banner "You’re offline. Showing what we last had."; Withdraw control shows "Withdraw when you’re back online" and is disabled; balance has no `role="button"`.
  - `@alone states: a failed read shows That didn’t load.` — `page.route('**/v1/me/dashboard', r => r.fulfill({ status: 500 }))` → heading "That didn’t load.", "Try again" button, "Tell us" link.
  - `@alone states: no bank` (existing test, updated copy), `@alone states: page offline` (existing, kept).
  - `@alone keyboard: every Home action is reachable` — Tab from the logo visits, in order, the tabs, sound, bell, account chip, eye, balance (when holdable), Withdraw, Share link, Show QR; Enter on the balance goes to `/dashboard/withdraw`; focused elements have a visible outline (`getComputedStyle(...).outlineStyle !== 'none'`).
  - `@alone targets: every Home control is at least 44px` — at 390×844 and 1440×900, every visible `a, button, [role=button], [role=switch]` inside `main.dps` (excluding `.dp-stk`, sr-only) has a bounding box ≥ 44×44 or sits in a parent hit area ≥ 44 (`.dp-sw` wrapper).
  - `@alone motion: reduced motion shows the final balance at once` — `reducedMotion:'reduce'`: balance text equals the final `₦` amount immediately after `.dp-say` is visible; `.dp-tape-track` `animation-name` is `none`.
- [ ] **Step 6:** E2E BUILD; E2E `@alone states|@alone keyboard|@alone targets|@alone motion` → pass.
- [ ] **Step 7: Commit** `feat(web): poster Home states, offline, reduced motion, keyboard and 44px targets`.

### Task 16: Fidelity check, side by side; full verification before push

**Files:**

- Modify: `tests/e2e/dashboard-poster-home.spec.ts` (an opt-in capture test, no assertions on pixels), `docs/superpowers/plans/2026-12-12-dashboard-home-fidelity.md` (append "Fidelity report")

**Interfaces:**

- Produces: test `@alone fidelity shots` that runs only when `process.env.FIDELITY_SHOTS === '1'` (`test.skip(!…, 'opt-in')`): signs up a Pro-less recipient, sends 5 tips (3 with notes, one 200 characters), then saves full-page and fold screenshots of `/dashboard` at 1440×900 and 390×844 to `/private/tmp/claude-502/s/255453467945/scratchpad/fidelity/app-home-{desktop,phone}{,-full}.png`.

- [ ] **Step 1:** Add the capture test. E2E BUILD; `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && FIDELITY_SHOTS=1 E2E_LANE=6 E2E_ALONE=1 pnpm exec node scripts/run-e2e.mjs tests/e2e/dashboard-poster-home.spec.ts -g "@alone fidelity shots"` → 4 files written.
- [ ] **Step 2:** Open each app shot beside `/private/tmp/claude-502/s/255453467945/scratchpad/ref-v2/ref-home-{desktop,phone}{,-full}.png` and walk the diff table at the top row by row. Fix any row that is not closed (in the owning task's files, with its tests), re-shoot.
- [ ] **Step 3:** Append a "Fidelity report" section to this plan: per diff-table row, closed / open with reason; the list of deliberate deviations (13px raises, 44px raises, Inter amounts F9, all banners shown, flags F1–F8); data differences (sample data vs test account).
- [ ] **Step 4:** Whole-branch checks, one heavy builder at a time: UNIT `test/*.test.mjs` for the files this plan touched plus `crisp-text.test.mjs`, `money-font.test.mjs`, `route-css.test.mjs`, `shown-page.test.mjs`, `dashboard-poster-switch.test.mjs`; TYPES; LINT on every changed file; E2E the whole `dashboard-poster-home.spec.ts`; `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && E2E_LANE=6 pnpm exec node scripts/run-e2e.mjs tests/e2e/preload-warnings.spec.ts` (switch off) → pass; OPENAPI → exit 0. Search the web build's client output for each payment provider the code integrates (names from `ls /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home/packages/payments/src`): `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-home && grep -rli "<name>" apps/web/.next/static` → list every match with the file it comes from, and confirm none comes from a file this plan added or changed.
- [ ] **Step 5: Commit** `docs(plan): dashboard Home fidelity report` (do not push; report the evidence).
