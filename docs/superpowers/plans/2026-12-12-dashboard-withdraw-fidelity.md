# Dashboard Withdraw: high-fidelity remake of the reference — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With the `dashboard_poster` switch on, `/dashboard/withdraw` matches `reference/every-screen.html#/withdraw` at 1440×900 and 390×844 (composition, type, props, the hold circle, the confirm sheet with its hold bar, the money act) on real data and today's money logic only; with the switch off, `/dashboard/withdraw` renders exactly today's DOM.

**Architecture:** `withdraw/page.tsx` reads the switch on the server (as `/dashboard/page.tsx` does) and renders `PosterWithdraw` or today's `WithdrawPage`. Today's page's state, reads and request move verbatim into one hook, `useWithdraw()`, that both views call, so the poster can never send a different request: the same `apiFetch` calls, the same idempotency key, the same refusal handling, the same live re-reads. The poster is presentation only: a purple L3 scene inside the existing poster frame (`main.dps[data-scene="purple"]`), sections as components in `components/dashboard-poster/withdraw/`, their words and decisions in pure, unit-tested `lib/poster-withdraw*.ts` functions. The money act's beats are a pure function of the real withdrawal row (read through today's live `withdrawals.changed` re-reads), never of a timer.

**Tech Stack:** Next.js App Router (client views inside the existing shell), plain CSS (two new sheets scoped `.dpw`), Web Animations API, canvas 2D (burst), Web Audio (existing `dashboard-sound.ts`), `node --test` unit tests, Playwright e2e (behaviour only). No API change, no new dependency.

**Spec:** `.claude/skills/tipme-dashboard/` — `SKILL.md` (TYPE RULE of 12 Dec at the top; hard rules 3, 4, 5, 6, 7, 9), `DESIGN.md` (§3, §5 scene table: Withdraw = purple, §10 states, §11 voice, **§12 money facts**, §13.2–§13.4 open), `COMPONENTS.md` (§9 pills/chips/tags, §10 hold circle, §11 giant amount field, §14 money act, §15 sheets/toasts/banners), `MOTION.md` (§4 money moments: withdrawal and failed rows, §7 burst, §8 sound, §9 reduced motion/lite, §10 haptics), `SCREENS.md` §5 Withdraw and §16 errors. **Visual source of truth: `reference/every-screen.html` at `#/withdraw`** (default `html.ltype`). Line numbers below point into that file:

- screen markup 1527–1555; hold circle `wireCircle` 1556–1580; `fitAmt`/`parseAmt` 1581–1582
- confirm sheet `withdrawReview` 1877–1895; add-bank sheet 1981–1985; identity sheet 1986–1988; chips `wpct` 1979; over-balance input 2029
- money act markup 1209–1211; `countTo` 1216; `flyCoins` 1220; `actOpen` 1231; `moneyAct` 1240–1252; `holdAct` 1271; `burst` 1869; burst canvas 855
- CSS: `.amtin`/`.bankcard`/`.hold` 325–336; `.chips`/`.chipbtn` 136–139; `.empty` 231; `.sheet` 256–266; `.toast` 267–269; `.kv` 278–281; `.lhd` 565–567; `.wside` 581–584; `.wmain` 596–607; act 611–637, 685, 707–710, 738; `.hcirc` 638–647; ltype 803–806; `.ltape` 545–549, 579
- Target shots: `/private/tmp/claude-502/s/255453467945/scratchpad/ref-withdraw/ref-withdraw-{phone,desktop}{,-full}.png`

**Pattern:** the Home remake on this branch (`docs/superpowers/plans/2026-12-12-dashboard-home-fidelity.md`): switch `dashboard_poster`, frame/shell in `components/dashboard-poster/`, CSS imported only by `app/dashboard/layout.tsx`, `lib/dashboard-lite.ts`, `lib/dashboard-sound.ts` + `sound-toggle.tsx`, `effects.ts`, `Banner`, `Pill`, `Chip`, `Tape`, `.dp-failed`, `components/use-online.ts`.

---

## Section-by-section diff (reference `#/withdraw` vs today's `/dashboard/withdraw`)

| #   | Section                                                    | Reference                                                                                                                                                                                                                                                                                                 | Today (`withdraw-view.tsx`)                                                                                              | Task                   |
| --- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | Scene                                                      | Purple full bleed L3, frame tabs with Withdraw current; footer wordmark.                                                                                                                                                                                                                                  | Cream `.dashboard-section.withdraw` inside the poster frame's base scene.                                                | 1                      |
| 2   | Chip                                                       | Black `.spec` chip with star: "Usually within about 30 minutes".                                                                                                                                                                                                                                          | None.                                                                                                                    | 2 (Flag F6)            |
| 3   | Heading                                                    | `h1.lhi` "Send it home." Manrope 500 `clamp(32px,4vw,54px)` -.04em; `.lhd:has(+ .grid .wmain){padding-bottom:6px}`.                                                                                                                                                                                       | `h1` "Withdraw".                                                                                                         | 1                      |
| 4   | Amount label                                               | `label` "How much?" 15px 700 white, left.                                                                                                                                                                                                                                                                 | InputField label "Amount (NGN)".                                                                                         | 2                      |
| 5   | Giant amount                                               | `.amtin`: ₦ Manrope 600 (ltype) `clamp(34px,5vw,74px)` ≥861px / `clamp(34px,6.4vw,92px)` phones, raised `margin-top:.1em`; input 800 -.075em lh .9 `clamp(64px,10.5vw,156px)` ≥861 / `clamp(64px,14vw,200px)`; width `max(2, len×.6+.3)em`; starts "0".                                                   | `InputField` in a `Surface`.                                                                                             | 2                      |
| 6   | Quick amounts                                              | `.chipbtn` 25% / 50% / All of it (38px, 13.5px 700), floored to ₦50.                                                                                                                                                                                                                                      | Keys ₦5,000 / ₦20,000 / Everything (`aria-pressed`).                                                                     | 2 (Flag F11)           |
| 7   | Hint                                                       | `#wHint` "Available: ₦X" `.mute` rgba(255,255,255,.86); red + shake on over-balance.                                                                                                                                                                                                                      | "Available" caption, big figure, lamp line.                                                                              | 2                      |
| 8   | Hold circle                                                | `.hcirc` 230px (210 ≤860), conic white fill on rgba(255,255,255,.22), inner black 196px (178) 21px 700 label Hold / Let go / Send / All of it; hint 15px 600 aria-live; desktop absolute `right:3%` centred, card `padding-right:320px; min-height:330px`; 2.6 s fill, 230 ms tap/hold split, ₦500 steps. | None.                                                                                                                    | 2                      |
| 9   | Bank card                                                  | Black `.bankcard` radius 22, 46px icon tile, "GTBank ••4821" bold, name line, "Change" link (`--hl`). Max 520px.                                                                                                                                                                                          | `withdraw__chip` text + Change link.                                                                                     | 2 (Flag F1)            |
| 10  | Continue                                                   | Black `.pill.p.block-w` 58px 16px, max 520px.                                                                                                                                                                                                                                                             | Submit "Withdraw ₦X".                                                                                                    | 2                      |
| 11  | Fee before the gesture                                     | Not shown on the page.                                                                                                                                                                                                                                                                                    | Fee line under the lamp.                                                                                                 | 2 (kept: DESIGN §12)   |
| 12  | Collect lines, review line, pilot notice, extra notices    | Not in the reference.                                                                                                                                                                                                                                                                                     | Fine lines (delay, daily limit, first cap, held notes), amber "Being checked", pilot notice, `ExtraNotices`.             | 2 (kept, poster style) |
| 13  | Confirm sheet                                              | "Check and confirm": "You’re withdrawing" + 60px amount; kv To / Name on account / Arrives / Left in your balance; `.hold` bar 62px purple, `--pd` fill, 1.1 s.                                                                                                                                           | No confirm; summary `dl` (fee, receive, afterwards) on the page; submit sends at once.                                   | 3 (Flags F1, F7)       |
| 14  | Refusals                                                   | Red hint + shake + buzz `[20,40,20]`.                                                                                                                                                                                                                                                                     | Field error; "Not confirmed" slip.                                                                                       | 2, 3                   |
| 15  | Money act                                                  | Overlay: Leaving TipMe → On its way → Landed. (black, stamp, burst, kaching).                                                                                                                                                                                                                             | "Withdrawal requested" slip; row lamps.                                                                                  | 4 (Flag F8)            |
| 16  | No bank                                                    | "Available" + big figure; banner (bank icon) "Add your bank account"; pill "Add a bank account" → add-bank sheet (bank select, 10 digits, name found).                                                                                                                                                    | Slip "Add your bank account" + "Go to Get paid"; You collect: `CollectBankForm` inline.                                  | 5 (Flag F3)            |
| 17  | Identity check                                             | Lock banner "Confirm it’s you first" + pill "Start the identity check" → three-step sheet.                                                                                                                                                                                                                | `setup_needed`: "Confirm who you are" + "Continue to verify" (partner's page).                                           | 5 (Flag F2)            |
| 18  | Being checked                                              | Clock banner "We’re checking your details" + amber tag "Checking" (blinking dot).                                                                                                                                                                                                                         | `destination_pending` line; collect `Checking` line + "Check again".                                                     | 5                      |
| 19  | Nothing to withdraw                                        | `.empty` "Nothing to withdraw yet" + line + "Share my link" pill (+ "Add sample money").                                                                                                                                                                                                                  | "Nothing to withdraw right now" + body.                                                                                  | 5 (Flag F4)            |
| 20  | Paused / held / unavailable / needs check / held elsewhere | Not on the page (a red "Held" row tag only).                                                                                                                                                                                                                                                              | `StandingWarning`, fine lines, "Check again".                                                                            | 5 (Flag F10)           |
| 21  | You collect: on its way, paused, all set                   | Not in the reference.                                                                                                                                                                                                                                                                                     | Meter with "On its way to you", lines, bank chip; warnings; "You’re all set" slip.                                       | 5                      |
| 22  | Cards row                                                  | `.wside` 3 columns gap 10, `margin-top:26px` (1 column ≤860).                                                                                                                                                                                                                                             | History beside the form.                                                                                                 | 6                      |
| 23  | Your withdrawals                                           | Card: h2 20/600; rows: 40px bank avatar, amount bold, "when · GTBank ••4821" 13px, tag Sent in N min (green) / On its way (amber, dot) / Held (red); empty "Withdrawals you make will be listed here."                                                                                                    | `ol` with Stamps, Steps lamps, first-row note, parts, "Back in your balance", bank line, Show more, refresh-failed line. | 6                      |
| 24  | Journey card                                               | SVG tipme → Your bank, white dot `animateMotion` 2.6 s; "Usually there in about 30 minutes"; "We’ll email you when it lands."                                                                                                                                                                             | None.                                                                                                                    | 6 (Flags F6, F9)       |
| 25  | Why held card                                              | Shield avatar; "Why money is sometimes held" + sentence.                                                                                                                                                                                                                                                  | None.                                                                                                                    | 6                      |
| 26  | Tape                                                       | `.ltape.gap` black −2.2°: "**₦40,000** landed in 21 min ♥ … on its way"; new account: "Share your link ♥ **A little tip** goes a long way".                                                                                                                                                               | None.                                                                                                                    | 6                      |
| 27  | Sticker                                                    | Coin sticker hidden on Withdraw (`.wmain .stk{display:none}`); "+ Sticker" fab.                                                                                                                                                                                                                           | None.                                                                                                                    | Left out (Flag F5)     |
| 28  | Loading / failed / offline                                 | Frame at once, no skeleton; "That didn’t load."; offline paper banner, money actions disabled with reason.                                                                                                                                                                                                | `Skeleton`; `LoadFailed`; nothing offline.                                                                               | 1, 7                   |
| 29  | Reduced motion, lite, keyboard, targets                    | MOTION §9; holds with Space/Enter held; 44px.                                                                                                                                                                                                                                                             | n/a                                                                                                                      | 7                      |

## Flags for the owner (no real data or feature behind it)

Each is left out or built as noted, with a one-line `// Not shown: <reason> (plan flag Fn)` code comment. None invents a number.

- **F1 "Name on account" (SAVIOUR EKING)** — neither the quote's `destination` nor `CollectBankView` carries the account holder's name. The bank card shows the bank line only; the confirm sheet has no name row.
- **F2 Identity-check three-step sheet** ("Your details / A photo of you / We check it") — the steps are unconfirmed (DESIGN §12). The real step is `setup_needed` → our payment partner's page (`onboardingUrl`), in `FIRST_WITHDRAWAL_COPY` words. Built as the lock banner + one pill linking there; no sheet.
- **F3 Add-bank sheet's simple form** (bank select, 10 digits, "name found") — the real flow is `CollectBankForm` (names, bank, number, lookup, "Is this you?", email code). The sheet hosts that form unchanged; a direct (not You collect) page's pill links to Settings › Get paid as today.
- **F4 "Add sample money"** — prototype only. Never shipped.
- **F5 "+ Sticker" fab and the coin sticker** — hidden by the reference on Withdraw; the bomb is open (DESIGN §13.2). Not on Withdraw.
- **F6 Arrival time** — "Usually within about 30 minutes" is DESIGN §12's fact, but `FIRST_WITHDRAWAL_COPY` says a first withdrawal "can take a few hours" and the landing FAQ says "up to 30 minutes, then usually instant". Built: first withdrawal → `FIRST_WITHDRAWAL_COPY.processing`; otherwise the §12 line. Owner to confirm one story.
- **F7 Two holds in a row** (circle, then bar) — SCREENS §5 open. Built as the reference.
- **F8 Landing while away** — DESIGN §13.4 (push or next open) is undecided. Built: the act lands live while open; closed and still on Withdraw → toast + burst; otherwise today's `withdrawal_paid` email.
- **F9 "We’ll email you when it lands"** — the `withdrawal_paid` mail type exists; Task 4 Step 1 confirms it is sent for every person's withdrawal, else the clause is dropped from the journey card and the landed sentence.
- **F10 "Held" row tag** — no withdrawal row state is "held". `in_review` shows amber "Being checked" (today's label); a paused quote is a banner.
- **F11 Quick amounts** — 25% / 50% replace today's ₦5,000 / ₦20,000 keys; "All of it" is today's "Everything". A percentage below the smallest withdrawal is not offered.

## Global Constraints

- **Type (SKILL.md TYPE RULE, reference `html.ltype` 803–806):** heading `.dp-hi` Manrope 500 `clamp(32px,4vw,54px)` -.04em lh 1.02; giant amount input Manrope (ltype keeps the field's 800 and -.075em; the ₦ is Manrope 600, not DM Serif); act number Manrope 800 with the extrusion (`.act .lbig` text-shadow, the one place it survives); DM Serif only on paper (the act's bank slip). No Aa switch, no old type.
- **OWNER OVERRIDE (12 Dec 2026, "The reference and the dashboard skill wins"):** the reference's own sizes, including those under 13px (12.5px act node labels, 12px tags, 12.5px `.actnote`), stay, through the poster CSS exemption: add `dashboard-poster-withdraw.css` and `dashboard-poster-withdraw-lower.css` to `EXEMPT_SHEETS` in `apps/web/test/crisp-text.test.mjs`, one regex each with the same comment. Amounts on the poster are Manrope: add `'components/dashboard-poster/withdraw/'` to `POSTER_MANROPE` in `apps/web/test/money-font.test.mjs`. Never widen either beyond those names.
- **Targets:** every interactive target ≥ 44×44px at 390px and 1440px. Raises: `.chipbtn` 38→44, "Change" link hit area 44, sheet close 44, act close 44, `.pill.sm` 38→44, Show more 44. Hold circle (230/210) and hold bar (62) already exceed it.
- **Colour:** `#7A32F9`, black `#0b0b0b`, white, cream, lilac, lavender `#b58cff`/`#d6c2ff`, `--pd #5a22cc`; tags `--okbg/--ok`, `--warnbg/--warn`, `--badbg/--bad` from the reference's dark card set. The root is `div.dp.dpw` so the `.dp` purple scene tokens and shared pieces (`Banner`, `Pill`, `Chip`, `Tape`, `.dp-failed`) apply unchanged.
- **Money logic unchanged:** the poster calls only `useWithdraw()` (Task 1). It adds no `apiFetch`, no request body, no key handling, no fee arithmetic of its own. Reads: `/v1/me/dashboard`, `/v1/me/withdrawal-quote` (+ `?scope=local` via `useWithdrawalQuote`), `/v1/me/withdrawals` (+ cursor), `/v1/me/collect` (`useCollectStatus`), `/v1/payout-banks`; writes: `POST /v1/me/withdrawals` (idempotency key, `withdrawRequestBody(amount, figures)`), and `CollectBankForm`'s own `POST /v1/me/collect/bank/lookup`, `/v1/me/payout-destination/code`, `/v1/me/collect/bank`. Live: `withdrawals.changed`, `tips.changed`, `useWithdrawalInFlight` exactly as today.
- **Money copy (DESIGN §12):** fee words only from `WITHDRAW_FEE_COPY` (`@tipme/contracts/copy`), shown before the hold; "Free" only where today's summary says it (TipMe pays, this withdrawal); never "free withdrawals". First-withdrawal words from `FIRST_WITHDRAWAL_COPY`, collect words from `COLLECT_COPY`/`COLLECT_WITHDRAW_WORDS`/`COLLECT_NAME_RECHECK_NOTICE`, refusal words from `withdrawRefusal`/`withdrawUnsure`, state words from `withdrawState().notice`. Never name a payment provider ("our payment partner"). "Back in your balance" only for a row the API reports `failed` (withdraw-money-lines.test.mjs keeps proving it).
- **Truthful money moment (SKILL hard rule 7):** "On its way" only from a row `processing` (or request status `PROCESSING`); "Landed." only from the row `sent` (all parts sent); `failed`/`reversed` show "That didn’t go through."; `in_review` shows "Being checked". Unknown or not yet listed stays "Leaving TipMe". A timer may delay a beat (the 2.5 s leaving beat), never cause one.
- **Exactly once:** one hold completion → one `send()`; the hold bar ignores completions after the first (`done` ref) and is disabled while `busy`; a retry after an unsure answer reuses today's key (the hook keeps `key.current`).
- **Amount over what can go now is refused** at Continue and at the circle tap: hint red, field shakes, buzz `[20,40,20]`, no sheet, no request.
- **Switch:** `dashboard_poster` stays `default: false`, off everywhere. Off → `/dashboard/withdraw` is today's DOM (Task 1 e2e pins it with today's withdraw specs).
- **CSS:** `components/dashboard-poster/dashboard-poster-withdraw.css` (Builder A: amount panel, circle, bank card, confirm sheet, hold bar, act, toast) and `components/dashboard-poster/dashboard-poster-withdraw-lower.css` (Builder B: state compositions, add-bank sheet restyle, cards row, history, journey, why-held, tape spacing). Every selector starts with `.dpw`. Both imported only by `apps/web/src/app/dashboard/layout.tsx` (route-css.test.mjs: no unused preload). No `:has()` rules needed; if one is added it carries the four `display: none` guards (shown-page.test.mjs).
- **Effects (MOTION §9):** reduced motion → no coin flight, burst, shake, stamp slam, runner, tape scroll, `animateMotion`, pill hover tilt; act shows its end state at once with the stamp still; holds still take time and show only the fill. Lite (`readDashboardLite(window)`) → no coin flight, no burst. Sound off by default (existing toggle); never before a gesture.
- **Unit-tested TS** under `lib/` uses relative imports with the `.ts` extension, never `@/` (Node type stripping).
- **Tests:** unit tests in `apps/web/test/*.test.mjs`. E2E only in the new `tests/e2e/dashboard-poster-withdraw.spec.ts`: `test.describe.configure({ mode: 'serial' })`, every title starts `@alone`, switch set through `setPosterSwitch()` (moved to `tests/e2e/poster-switch.ts` in Task 1, as `dashboard-poster-home.spec.ts` writes the `feature_switches` row); behaviour only, **no screenshot assertions**; no real money: the test stack's pretend provider pays, and states it can't reach are answered with `page.route` at the API boundary as `withdraw.spec.ts` does. Any test routing `**/v1/me/**` answers `/v1/me/events` with 204 (tests/e2e/AGENTS.md).
- **Machine:** at most 2 heavy builders (builds, typecheck, e2e) at once on this 16 GB Mac; never a local full suite. **Builder A** works in this worktree on lane 6; **Builder B** works in a second worktree on lane 7 (an e2e build writes `apps/web/.next` stamped for one lane, so two builders cannot share a worktree). Never lane 9.
- **Commits:** one per task minimum; message ends with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push from a task; Task 8 runs `pnpm api:openapi --check` before any push.

### Commands (copy-paste ready)

`<W>` is the builder's worktree: **A** = `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw` (lane 6), **B** = `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw-b` (lane 7). `<N>` is the lane.

- **SETUP (once per worktree):** `cd <W> && pnpm install --frozen-lockfile`
- **WORKTREE B (once, after Task 1 is committed):** `cd /Users/dev/Workspace/SynqHQ/Tipme && git worktree add .claude/worktrees/dashboard-withdraw-b -b feat/dashboard-poster-withdraw-b feat/dashboard-poster-withdraw && cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw-b && pnpm install --frozen-lockfile`
- **UNIT `<file>`:** `cd <W>/apps/web && node --test test/<file>` → `# fail 0`
- **LINT `<files>`:** `cd <W> && pnpm --filter @tipme/web exec eslint <files>` → no output
- **TYPES (heavy):** `cd <W> && pnpm --filter @tipme/web typecheck` → exit 0
- **E2E BUILD (heavy, once per task that runs e2e):** `cd <W> && E2E_LANE=<N> node scripts/build-e2e.mjs && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> node scripts/prepare-e2e-database.mjs`
- **E2E `<grep>` (heavy):** `cd <W> && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> E2E_ALONE=1 pnpm exec node scripts/run-e2e.mjs tests/e2e/dashboard-poster-withdraw.spec.ts -g "<grep>"` → all passed
- **E2E TODAY `<spec>` (heavy, switch off):** `cd <W> && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> pnpm exec node scripts/run-e2e.mjs tests/e2e/<spec>` → all passed
- **MERGE B (Builder A, after Tasks 5 and 6):** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw && git merge --no-ff feat/dashboard-poster-withdraw-b -m "merge: poster Withdraw states and lower half" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"` — the one expected conflict is the allow-list in `apps/web/test/withdraw-money-lines.test.mjs`: keep both entries. Then remove B: `cd /Users/dev/Workspace/SynqHQ/Tipme && git worktree remove .claude/worktrees/dashboard-withdraw-b && git branch -d feat/dashboard-poster-withdraw-b`
- **OPENAPI:** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw && pnpm turbo run build --filter=@tipme/api && pnpm api:openapi --check` → exit 0

### Order and parallel work

| Task                                                            | Builder | Lane | Depends on      | Parallel with       |
| --------------------------------------------------------------- | ------- | ---- | --------------- | ------------------- |
| 1 Foundation: switch, `useWithdraw`, frame, sheets, spec        | A       | 6    | —               | nothing (both wait) |
| 2 Amount panel: field, chips, hint, circle, bank card, Continue | A       | 6    | 1               | 5, 6                |
| 3 Confirm sheet, hold bar, send once, refusals                  | A       | 6    | 2               | 5, 6                |
| 4 Money act from real states                                    | A       | 6    | 3               | 5, 6                |
| 5 Every blocked state, add-bank sheet, You collect views        | B       | 7    | 1               | 2, 3, 4             |
| 6 Lower half: withdrawals card, journey, why held, tape         | B       | 7    | 1               | 2, 3, 4 (and 5)     |
| 7 Offline, reduced motion, lite, keyboard, targets              | A       | 6    | 4, merge of 5+6 | —                   |
| 8 Fidelity check side by side, fix loop, verification           | A       | 6    | 7               | —                   |

Tasks 2–4 (top half, the money path) and Tasks 5–6 (states and the lower half) touch disjoint files: A owns `amount-panel.tsx`, `hold-circle.tsx`, `use-fill-hold.ts`, `bank-card.tsx`, `confirm-sheet.tsx`, `money-act.tsx`, `lib/poster-withdraw.ts`, `dashboard-poster-withdraw.css`; B owns `state-panel.tsx`, `add-bank-sheet.tsx`, `lower.tsx`, `lib/poster-withdraw-states.ts`, `lib/poster-withdraw-lower.ts`, `dashboard-poster-withdraw-lower.css`. `poster-withdraw.tsx` is written whole in Task 1 with the slots each half fills; neither half edits it except where a step says so (A: the chip text and the act mount; B: nothing).

## Review Focus

1. **Switch off after this branch:** `/dashboard/withdraw` is today's page, unchanged, after its state moved into `useWithdraw()`. Pinned in Task 1 (today's `withdraw.spec.ts`, `withdraw-split.spec.ts` and `you-collect.spec.ts` pass with the switch off; the source tests that read `withdraw-view.tsx` are re-pointed, never loosened, and a new one proves only `use-withdraw.ts` posts a withdrawal).
2. **One hold, one request:** a completed hold sends exactly one `POST /v1/me/withdrawals` with an `idempotency-key`; a short press sends none; a retry after "Not confirmed" sends the same key. Pinned in Task 3 (e2e counts requests and compares keys).
3. **"Landed." only on the real row:** a row held at `processing` never reads "Landed."; a `failed` row reads "That didn’t go through." and "Your money is back in your balance."; a pretend payout that pays reads "Landed." Pinned in Task 4 (unit `beatOf`/`nextBeat`; e2e with a held list and with the real pretend payout).
4. **Over the balance and under the minimum:** nothing opens and nothing is sent; the fee line is visible before the hold. Pinned in Task 2 (e2e) and Task 3 (confirm rows unit test).
5. **The add-bank sheet keeps `CollectBankForm` whole:** same endpoints, the email-code step, the name mismatch at the account number; the dialog's focus trap doesn't fight the form's own focus moves. Pinned in Task 5 (e2e reaches the code step inside the sheet).
6. **Reduced motion and lite:** the journey SVG has no running `animateMotion`, the act shows its end state, no coin or burst canvas runs. Pinned in Task 7.

---

### Task 1: Foundation — switch routing, `useWithdraw()`, the poster's frame, sheets and spec

**Files:**

- Create: `apps/web/src/app/dashboard/withdraw/use-withdraw.ts`, `apps/web/src/lib/poster-withdraw.ts`, `apps/web/test/poster-withdraw.test.mjs`, `apps/web/src/components/dashboard-poster/poster-sheet.tsx`, `apps/web/src/components/dashboard-poster/withdraw/poster-withdraw.tsx`, `.../withdraw/amount-panel.tsx` (stub), `.../withdraw/state-panel.tsx` (stub), `.../withdraw/lower.tsx` (stub), `.../withdraw/bank-card.tsx` (stub: `BankCard({ line, href })`), `apps/web/src/components/dashboard-poster/dashboard-poster-withdraw.css`, `apps/web/src/components/dashboard-poster/dashboard-poster-withdraw-lower.css`, `apps/web/test/dashboard-poster-withdraw-css.test.mjs`, `tests/e2e/poster-switch.ts`, `tests/e2e/dashboard-poster-withdraw.spec.ts`
- Modify: `apps/web/src/app/dashboard/withdraw/page.tsx`, `apps/web/src/app/dashboard/withdraw/withdraw-view.tsx` (call the hook; JSX unchanged), `apps/web/src/lib/dashboard-nav.ts` (`sceneFor`), `apps/web/test/dashboard-nav.test.mjs`, `apps/web/src/app/dashboard/poster-more.tsx` (render through `PosterSheet`), `apps/web/src/app/dashboard/layout.tsx` (two imports), `apps/web/test/crisp-text.test.mjs`, `apps/web/test/money-font.test.mjs`, `apps/web/test/withdraw-state.test.mjs` (re-point source checks), `tests/e2e/dashboard-poster-home.spec.ts` (import `setPosterSwitch`)

**Interfaces:**

- Produces (`use-withdraw.ts`, `'use client'`): `useWithdraw(): WithdrawModel` — every hook call, state, `reloadAll`, `showMoreWithdrawals` and the body of today's `submit` moved verbatim from `WithdrawPage`; render-time derivations (`state`, `withdrawable`, `chosen`, `tooSmall`, `shortcuts`, `smallest`, `sendable`, `figures`, `covered`, `lamp`, `feeLine`, `firstNote`, `readyWithMoney`, `notice`, `onItsWay`) computed in the hook with today's expressions, `null` where today's render has returned early.
  ```ts
  export type SendResult =
    | { kind: 'blocked' } // empty or too small: today's early returns, nothing sent
    | {
        kind: 'sent';
        payoutId: string;
        status: string;
        amountMinor: bigint;
        receiveMinor: bigint;
        parts: PartView[] | null;
      }
    | { kind: 'refused'; message: string | null } // field error set as today (null: the page says why)
    | { kind: 'unsure' }; // today's "Not confirmed" slip state set
  export interface WithdrawModel {
    id: string;
    copy: PaymentModeCopy;
    pilotNotice?: never; // pilotNotice stays a prop of each view
    balance: Panel<DashboardSummary>;
    latest: WithdrawalQuotePanel;
    collect: CollectStatusView | null;
    collectKnown: boolean;
    collectFailed: boolean;
    collecting: boolean;
    reloadCollect: () => Promise<void>;
    banks: PayoutBank[] | null;
    allSet: boolean;
    reloadAll: () => void;
    history: {
      rows: WithdrawalRow[] | null;
      failed: boolean;
      refreshFailed: boolean;
      next: string | null;
      onMore: () => void;
    };
    raw: string;
    amount: number | null;
    error: string;
    checked: boolean;
    unsure: { title: string; body: string } | null;
    done: { amount: string; parts: PartView[] | null } | null;
    busy: boolean;
    type(text: string): void; // today's onChange body
    check(): void; // today's onBlur / Enter body (setChecked(true))
    choose(minor: bigint): void; // today's choose
    send(): Promise<SendResult>; // today's submit body without the event
    derived: WithdrawDerived | null; // null until summary, collect and quote are read
  }
  ```
- `WithdrawPage` keeps its JSX byte-for-byte; it reads every name from the model (`const { … } = useWithdraw()`), and `onSubmit={(event) => { event.preventDefault(); void send(); }}`. `History`, `describe`, `STEPS` stay in `withdraw-view.tsx`.
- Produces (`lib/poster-withdraw.ts`): `type PosterWithdrawPhase = 'failed' | 'loading' | 'collect-bank' | 'collect-coming' | 'amount' | 'blocked'`; `posterWithdrawPhase(input: { balanceFailed: boolean; collectFailed: boolean; summaryRead: boolean; collectKnown: boolean; collecting: boolean; collectComing: boolean; quoteSettled: boolean; readyWithMoney: boolean }): PosterWithdrawPhase` — today's branch order exactly (load failed → collect failed → loading → collecting → collect on its way → quote not settled = loading → ready with money = amount → blocked).
- Produces (`poster-sheet.tsx`): `PosterSheet({ open, onClose, title, children, className, labelledBy? })` — the native `<dialog class="dps-sheet …">` from `PosterMore` moved out (showModal, Esc, focus back to the opener, ≤700px bottom sheet with grab handle and swipe-down > 110px, 44px close). `PosterMore` renders through it with no visible change.
- Produces (`poster-withdraw.tsx`): `PosterWithdraw({ pilotNotice }: { pilotNotice?: ReactNode })` → `div.dp.dpw` > `section.dpw-hd` (`<Chip>` with `WITHDRAW_TIMING` for now, `h1.dp-hi` "Send it home."), then by phase: `failed` → the `.dp-failed` block as Home's ("That didn’t load.", "Try again" → `balance.reload` or `reloadCollect` as today, "Tell us" → `/dashboard/help`); `loading` → `label` "How much?" and a giant "₦" in the amount style (no Skeleton); `amount` → `<AmountPanel model pilotNotice />`; others → `<StatePanel model phase pilotNotice />`; then `<WithdrawLower model />` in every phase but `failed`/`loading`. Stubs render today's words plainly so the e2e frame tests pass.
- `sceneFor(pathname)` → `'purple'` for `/dashboard` and `/dashboard/withdraw`.
- `page.tsx`: `return (await getDashboardPosterOn()) ? <PosterWithdraw pilotNotice={<PilotNotice />} /> : <WithdrawPage pilotNotice={<PilotNotice />} />` (keep `export const instant = false`).
- `tests/e2e/poster-switch.ts`: `export async function setPosterSwitch(on: boolean)` moved verbatim from the Home spec; the Home spec imports it.

- [ ] **Step 1: Failing unit tests.** `test/poster-withdraw.test.mjs`: `posterWithdrawPhase follows today's order` — one case per branch, including "collect read failed beats a loaded summary", "collecting beats a ready quote", "collect on its way never waits for the quote", "a quote still loading is loading", "ready with nothing to withdraw is blocked". `test/dashboard-nav.test.mjs`: change the `sceneFor` case — `/dashboard/withdraw` → `'purple'`; `/dashboard/tips` → `null`. `test/dashboard-poster-withdraw-css.test.mjs` (copy the `blocks()` parser from `dashboard-poster-css.test.mjs`): `every rule in both withdraw sheets is scoped to .dpw`; `both sheets are imported only by the dashboard layout` (grep `src/` for the two file names: one hit each, `app/dashboard/layout.tsx`). In `withdraw-state.test.mjs` re-point: `both withdraw screens send the quoted payer with the amount` reads `app/dashboard/withdraw/use-withdraw.ts` instead of `withdraw-view.tsx` (same regex); `the first-withdrawal words … shown by the Withdraw screen only` asserts `firstWithdrawalNote(` in `use-withdraw.ts` and `firstWithdrawalRowNote(` in `withdraw-view.tsx`; the "Free" test stays on `withdraw-view.tsx`. Add `only use-withdraw.ts posts a withdrawal` — under `src/app/dashboard/withdraw/` and `src/components/dashboard-poster/withdraw/`, the string `'/v1/me/withdrawals'` together with `method: 'POST'` appears in `use-withdraw.ts` only.
- [ ] **Step 2:** UNIT `poster-withdraw.test.mjs`, `dashboard-nav.test.mjs`, `dashboard-poster-withdraw-css.test.mjs`, `withdraw-state.test.mjs` → the new and re-pointed cases fail.
- [ ] **Step 3: Implement** `use-withdraw.ts` by moving code, not rewriting it (diff review: every moved line identical but indentation and `return` of the model). Then `withdraw-view.tsx`, `lib/poster-withdraw.ts`, `sceneFor`, `PosterSheet` + `PosterMore`, the two CSS sheets (header comment, `.dpw` root rules only: `.dpw .dpw-hd` from `.lhd` lines 565–567), `poster-withdraw.tsx` and stubs, `page.tsx`, layout imports, the two exemption entries (crisp-text `EXEMPT_SHEETS`, money-font `POSTER_MANROPE`, each with the owner-override comment).
- [ ] **Step 4:** UNIT the four files plus `crisp-text.test.mjs`, `money-font.test.mjs`, `route-css.test.mjs`, `withdraw-money-lines.test.mjs`, `shown-page.test.mjs` → pass; LINT changed files; TYPES.
- [ ] **Step 5: E2E tests** in the new spec (header comment as the Home spec's; serial; `setPosterSwitch` from `poster-switch.ts`):
  - `@alone with the switch off, Withdraw is today's page` — sign up, tip ₦2,000 with `tipAsVisitor`, `/dashboard/withdraw`: `page.getByTestId('withdraw-available')` has "₦1,900", `.withdraw__meter` visible, `.dpw` count 0, `getByLabel('Amount (NGN)')` visible.
  - `@alone frame: the switch on gives the purple Withdraw` (in `describe('with the switch on')` with `beforeAll`/`afterAll` setting the switch) — `main.dps[data-scene="purple"]` visible, `.dpw h1` "Send it home.", the Withdraw tab `aria-current="page"`, `.withdraw__meter` count 0.
  - `@alone frame: loading shows the frame, never a skeleton` — `page.route('**/v1/me/withdrawal-quote', …)` held until released: "Send it home." and "How much?" visible, today's `Skeleton` (`getByLabel('Loading your balance')`) count 0; release → the amount field shows.
  - `@alone frame: a failed read says That didn’t load.` — `page.route('**/v1/me/dashboard', r => r.fulfill({ status: 500 }))` (and `/v1/me/events` → 204) → heading "That didn’t load.", "Try again" button, "Tell us" link `/dashboard/help`.
- [ ] **Step 6:** E2E BUILD (lane 6); E2E `@alone` (this spec) → pass; E2E TODAY `withdraw.spec.ts`, then `withdraw-split.spec.ts`, then `you-collect.spec.ts` (switch off) → pass; E2E `dashboard-poster-home.spec.ts -g "@alone shell"` → pass (PosterSheet move, switch helper move).
- [ ] **Step 7: Commit** `feat(web): poster Withdraw foundation behind dashboard_poster; Withdraw state in useWithdraw`. Then create worktree B (command WORKTREE B) and hand Tasks 5–6 to Builder B.

### Task 2: Amount panel — field, chips, hint, hold circle, bank card, Continue (Builder A)

**Files:**

- Create: `apps/web/src/components/dashboard-poster/withdraw/hold-circle.tsx`, `.../withdraw/use-fill-hold.ts`
- Modify: `.../withdraw/bank-card.tsx` (fill the Task 1 stub), `.../withdraw/amount-panel.tsx`, `.../withdraw/poster-withdraw.tsx` (chip text only), `apps/web/src/lib/poster-withdraw.ts`, `apps/web/test/poster-withdraw.test.mjs`, `dashboard-poster-withdraw.css`, `apps/web/test/dashboard-poster-withdraw-css.test.mjs`, `apps/web/src/components/dashboard-poster/effects.ts` (`buzz`), `tests/e2e/dashboard-poster-withdraw.spec.ts`

**Interfaces:**

- Produces (`lib/poster-withdraw.ts`; package imports such as `@tipme/contracts/copy` and `@tipme/domain` as `withdraw-state.ts` uses them, local files by relative `.ts` path):
  - `WITHDRAW_TIMING = 'Usually within about 30 minutes'` (DESIGN §12; Flag F6) and `withdrawChip(firstNote: string | null): string` → `FIRST_WITHDRAWAL_COPY.processing` when `firstNote`, else `WITHDRAW_TIMING`.
  - `quickAmounts(withdrawable: bigint, minimum: bigint): { label: '25%' | '50%' | 'All of it'; minor: bigint }[]` — 25%/50% floored to ₦50 (5,000 minor); dropped when 0, below `minimum`, or ≥ `withdrawable`; "All of it" = `withdrawable` whenever > 0.
  - `CIRCLE_MS = 2600`, `CIRCLE_DELAY_MS = 230`; `circleAmount(progress: number, withdrawable: bigint): bigint` — `progress ≥ 1` → `withdrawable`; else `round(progress^1.6 × withdrawable / 50_000) × 50_000`, clamped to `[0, withdrawable]`.
  - `amountHint(input: { chosen: bigint | null; withdrawable: bigint; available: bigint; tooSmallShown: boolean; error: string }): { text: string; bad: boolean }` — `error` → `{ error, bad }`; `chosen > withdrawable` → "That’s more than your balance of ₦W." when `W === available`, else "That’s more than the ₦W you can withdraw now."; `tooSmallShown` → `TOO_SMALL`; else `Available: ₦A`.
  - `amountWidthEm(text: string): number` → `max(2, length × 0.6 + 0.3)`.
- Produces (`use-fill-hold.ts`): `useFillHold(o: { enabled: boolean; ms: number; delayMs: number; onProgress(p: number): void; onRelease(p: number): void; onTap(): void })` → `{ ref, handlers, state: 'idle' | 'filling' | 'full' }`. Pointer down starts a 230 ms timer, then fills (`--h` written per frame, `onProgress`); up/leave/cancel → `onRelease(p)` if filling, else `onTap()`; Space/Enter keydown (ignoring `repeat`) = down, keyup = up; `contextmenu` and `click` prevented.
- Produces (`hold-circle.tsx`): `HoldCircle({ withdrawable, chosen, disabled, onAmount(minor: bigint), onSend() })` — `button.dpw-hcirc` (aria-label "Press and hold to choose how much to withdraw. Let go at the amount you want."), inner `span` label Hold / Let go / Send / All of it, `p.dpw-hchint[aria-live=polite]` with the reference's four hint sentences (1563–1576; amounts via `formatNaira`). Progress → `onAmount(circleAmount(p, withdrawable))` (buzz 5 per ₦10,000 crossed; `[14,40,22]` at full); tap with `chosen > 0` → `onSend()`; tap with none → shake + hint "Hold to fill it up. Let go at the amount you want."
- Produces (`bank-card.tsx`): `BankCard({ line, href = '/dashboard/settings#get-paid' })` — `div.dpw-bank`: 46px icon tile (bank icon), `b` line (`bankLine(destination)` / collect bank line), "Change" `Link` (44px hit area). No name line (Flag F1).
- Produces (`amount-panel.tsx`): `AmountPanel({ model, pilotNotice, online, onContinue })` — `.dpw-main` (reference `.card.wmain`, 596–607, 646–647): `label[for]` "How much?"; `.dpw-amt` with `span` ₦ and `input.money` (`inputMode="numeric"`, `aria-describedby` hint, value = `model.raw` without the ₦, width `amountWidthEm`, `onChange → model.type`, `onBlur → model.check`, Enter → `model.check`); `.dpw-chips` `button.dpw-chipbtn[aria-pressed]` per `quickAmounts` → `model.choose`; `#hint` from `amountHint`; when `withdrawable < available` a second line `lamp.text` ("Ready to withdraw ₦W"); the fee line (`feeLine`, `WITHDRAW_FEE_COPY` words) as `.dpw-fine`; collect lines with today's test ids (`collect-delay`, `collect-daily-limit`, `first-withdrawal-cap`) and `CollectHeldNotes`; review line as an amber tag "Being checked. Our payment partner is checking it."; `ExtraNotices` as `Banner`s (icon `info`); `HoldCircle`; `BankCard`; `pilotNotice`; `Pill`-style black `button.dpw-continue` "Continue" (58px). Continue / circle tap: when `chosen` is null → hint "Enter an amount to withdraw." (bad); over `withdrawable` or `tooSmall` → `model.check()`, hint bad, `shake(field)`, `buzz([20,40,20])`; only when `derived.figures !== null` → `onContinue()`. Task 3 supplies `onContinue`; until then it is a no-op prop.
- `effects.ts` gains `buzz(pattern: number | number[])` — `navigator.vibrate?.(…)` when not reduced motion.

- [ ] **Step 1: Failing unit tests** in `poster-withdraw.test.mjs`: `quickAmounts` (₦1,900 balance with ₦2,000 minimum → only "All of it"; ₦200,300 → 25% ₦50,050, 50% ₦100,150, All of it ₦200,300; never a percentage equal to the whole); `circleAmount` (0 → 0, 0.5 → ₦500 steps, 1 → exact withdrawable even when not a ₦500 multiple, never above); `amountHint` (each branch, words exact); `withdrawChip` (first → "First withdrawals can take a few hours."; else the §12 line); `amountWidthEm`. CSS tests: `.dpw .dpw-hcirc` 230px and inside `@media (max-width: 860px)` 210px; `.dpw .dpw-amt input` font-size `clamp(64px,10.5vw,156px)` in `@media (min-width: 861px)` and `clamp(64px,14vw,200px)` outside; `.dpw .dpw-chipbtn` `min-height: 44px`; `.dpw .dpw-continue` `height: 58px`; `.dpw .dpw-bank` `border-radius: 22px`.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement** from the reference values (lines 325–333, 136–139, 581, 596–607, 638–647, 806) and COMPONENTS §9–§11. Chip text in `poster-withdraw.tsx`: `withdrawChip(derived?.firstNote ?? null)`.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E** (with the switch on; a recipient with one ₦2,000 tip → ₦1,900):
  - `@alone amount: typing, the chips and the hint` — "How much?" labels the field; "All of it" fills "1,900" and is pressed; no 25%/50% at ₦1,900; hint "Available: ₦1,900"; the fee line "Transfer fee: ₦50, charged by our payment partner. It comes off the amount you withdraw." is visible before any sheet.
  - `@alone amount: over the balance is refused and nothing is sent` — record `POST /v1/me/withdrawals`; fill "999999", click Continue → hint "That’s more than your balance of ₦1,900.", no dialog, 0 posts.
  - `@alone amount: under the minimum says Too small` — fake balance/quote ₦5,400 (`fakeQuote`/`fakeBalance` pattern from `withdraw.spec.ts`), fill "1000", Continue → `TOO_SMALL` words; 0 posts.
  - `@alone circle: holding with Space fills an amount; a tap with none asks to hold` — focus the circle, Space down 1.2 s, up → field value > 0 and ≤ "1,900", label "Send"; reload; press Space briefly → hint "Hold to fill it up. Let go at the amount you want."
- [ ] **Step 6:** E2E BUILD (lane 6); E2E `@alone amount|@alone circle` → pass.
- [ ] **Step 7: Commit** `feat(web): poster Withdraw amount field, chips, hold circle and bank card`.

### Task 3: Confirm sheet, hold bar, one request, refusals (Builder A)

**Files:**

- Create: `apps/web/src/components/dashboard-poster/withdraw/confirm-sheet.tsx`
- Modify: `apps/web/src/app/dashboard/use-hold.ts`, `apps/web/test/use-hold.test.mjs`, `.../withdraw/amount-panel.tsx` (open the sheet; done and unsure banners), `apps/web/src/lib/poster-withdraw.ts`, `apps/web/test/poster-withdraw.test.mjs`, `dashboard-poster-withdraw.css`, `apps/web/test/dashboard-poster-withdraw-css.test.mjs`, `apps/web/test/withdraw-state.test.mjs` (the "Free" check also reads `confirm-sheet.tsx`), `tests/e2e/dashboard-poster-withdraw.spec.ts`

**Interfaces:**

- `useHold(onDone, enabled, options?: { ms?: number; keys?: 'instant' | 'hold' })` — defaults keep Home exactly (`HOLD_MS`, Enter/Space at once). `keys: 'hold'`: Space/Enter keydown (not `repeat`) starts the same fill, keyup before full cancels; `onDone` fires once per completed hold. Exported `holdKeyAction(key: string, repeat: boolean, mode: 'instant' | 'hold'): 'done' | 'start' | null` for the unit test.
- Produces (`lib/poster-withdraw.ts`): `WITHDRAW_HOLD_MS = 1100`; `confirmRows(input: { bank: string; arrives: string; feeMinor: bigint; feePaidBy: 'user' | 'tipme'; receiveMinor: bigint; leftMinor: bigint }): { label: string; value: { minor: bigint } | { text: string } }[]` → To, Arrives, Transfer fee ("Free" only when `feePaidBy === 'tipme'`, as today's summary), You’ll receive, Left in your balance.
- Produces (`confirm-sheet.tsx`): `ConfirmSheet({ open, onClose, model, online, onSent(result: Extract<SendResult, { kind: 'sent' }>) })` — `PosterSheet` title "Check and confirm": "You’re withdrawing" + amount (Manrope 600 60px, `.num`); `.dpw-kv` rows from `confirmRows` (bank `bankLine(ready.destination)`, arrives = `firstNote ?? WITHDRAW_TIMING`, fee/receive from `derived.figures`, left = `available − chosen`); split hint (`WITHDRAW_SPLIT_COPY.mayArrive`, test id `withdraw-split-hint`) when `partsFor(chosen) > 1`; `firstNote` (test id `first-withdrawal-note`); error `p[role=alert]` (`model.error`); `button.dpw-hold` "Hold to withdraw" (aria-label "Press and hold to withdraw ₦X", `useHold(…, enabled, { ms: WITHDRAW_HOLD_MS, keys: 'hold' })`, disabled while `busy` or `!online` or `!state.canWithdraw`); `FEE_DIFFERENCE_NOTE` when the user pays; the line "Once sent, a withdrawal can’t be cancelled. The smallest withdrawal is ₦2,000, or your whole balance if it’s less." (minimum from `smallest`). On completion: a `done` ref blocks a second call; `buzz([14,40,22])`, `playSound('whoosh')`; `const r = await model.send()` → `sent` → `onSent(r)` and close; `refused` with a message → stay open, show it, reset the bar; `refused` with null → close (the page says why); `unsure` → close; `blocked` → close and focus the field.
- Amount panel: Continue / circle tap opens `ConfirmSheet`; below the panel the **done** banner (`Banner` icon `withdraw`, title "Withdrawal requested", body `<span class="money">{done.amount}</span>{copy.withdrawDoneSuffix}` + link "Back to your dashboard", `WITHDRAW_SPLIT_COPY.mayArrive` + `PartList` with test id `withdraw-split-done`) and the **unsure** banner (black, title `unsure.title`, body `unsure.body`, a "Not confirmed" tag; no money words). Words exactly today's.

- [ ] **Step 1: Failing unit tests:** `use-hold.test.mjs` — `holdKeyAction` (instant: Enter → done; hold: Space → start, repeat → null, other key → null). `poster-withdraw.test.mjs` — `confirmRows` (user pays ₦50 on ₦10,000: fee ₦50, receive ₦9,950, left = available − 10,000; TipMe pays: fee "Free", receive ₦10,000; labels in order). CSS — `.dpw .dpw-hold` `height: 62px`, `border-radius: 999px`, `::before` `transform: scaleX(var(--h,0))`. `withdraw-state.test.mjs` — the "Free" test also reads `lib/poster-withdraw.ts`: `confirmRows` says `'Free'` only under `feePaidBy === 'tipme'` and never "Paid by TipMe".
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement** from reference 1877–1895, 278–281, 334–336, COMPONENTS §15.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES; E2E `dashboard-poster-home.spec.ts -g "hold"` (Home's hold unchanged).
- [ ] **Step 5: E2E:**
  - `@alone confirm: the sheet says where, what arrives and what is left` — ₦1,900: All of it → Continue → dialog "Check and confirm" with "₦1,900", To "GTBank ••…" (the stack's bank line), Transfer fee "₦50", You’ll receive "₦1,850", Left in your balance "₦0".
  - `@alone confirm: a full hold sends exactly one request with a key; a short press sends none` — record posts and their `idempotency-key` header; focus the bar, Space down 300 ms, up → 0 posts; Space down 1.5 s, up → exactly 1 post with a key; wait 3 s → still 1.
  - `@alone confirm: Not confirmed, then the same key again` — first post `route.fulfill({ status: 500 })`, the second continues: after the first hold the unsure banner shows (no `/money|balance|paid|safe/i`); Continue + hold again → the second post's key equals the first's.
  - `@alone confirm: a changed fee is said in the sheet` — first post answers 409 `{ code: 'WITHDRAWAL_FEE_CHANGED' }` → the sheet stays open with "The transfer fee changed. Check the new amount and confirm again."
- [ ] **Step 6:** E2E BUILD; E2E `@alone confirm` → pass.
- [ ] **Step 7: Commit** `feat(web): poster Withdraw confirm sheet and hold to withdraw, one request per hold`.

### Task 4: The money act, driven only by the real withdrawal (Builder A)

**Files:**

- Create: `apps/web/src/components/dashboard-poster/withdraw/money-act.tsx`, `.../withdraw/burst.ts`, `.../withdraw/toast.tsx`
- Modify: `.../withdraw/poster-withdraw.tsx` (mount the act), `apps/web/src/lib/poster-withdraw.ts`, `apps/web/test/poster-withdraw.test.mjs`, `apps/web/src/lib/dashboard-sound.ts` + its test (`thud`, `kaching`), `dashboard-poster-withdraw.css`, `apps/web/test/dashboard-poster-withdraw-css.test.mjs`, `apps/web/test/withdraw-money-lines.test.mjs` (allow-list + guard for the failed words), `tests/e2e/dashboard-poster-withdraw.spec.ts`

**Interfaces:**

- Produces (`lib/poster-withdraw.ts`):
  - `type ActBeat = 'leaving' | 'way' | 'checking' | 'landed' | 'failed' | 'reversed'`.
  - `beatOf(row: WithdrawalRow | null, requestStatus: string | null): ActBeat` — a row wins: `requested` → leaving, `processing` → way, `in_review` → checking, `sent` → landed, `failed` → failed, `reversed` → reversed. No row: `PROCESSING` → way, `PAID` → landed, `FAILED` → failed, `REVERSED` → reversed, anything else → leaving.
  - `nextBeat(shown: ActBeat, real: ActBeat): ActBeat` — landed/failed/reversed are final; never back to leaving; way ↔ checking follow the row.
  - `actWords(beat: ActBeat, o: { amount: string; receive: string; bank: string }): { title: string; say: string; stamp: 'LANDED' | null; dark: boolean }` — leaving "Leaving TipMe" / "Hold tight. Your money is on the move."; way "On its way" / "Out of TipMe and heading to {bank}."; checking "Being checked" / "Our payment partner is checking it."; landed "Landed." / "{receive} is in your bank. We’ve emailed you the receipt." (clause per Flag F9) dark, stamp; failed "That didn’t go through." / "Your money is back in your balance." dark; reversed "That didn’t go through." / "The payment was reversed. Your balance shows where the money is." dark. The only "back in your balance" in the file is the `case 'failed':`.
  - `LEAVING_MS = 2500`.
- `dashboard-sound.ts`: `SoundName` adds `'thud' | 'kaching'` with MOTION §8's recipes exactly (thud 120→42 Hz sine 220 ms .3; kaching thud + 1047/1319/1568/2093 triangles 70 ms apart + 2637 Hz ring + 5–9 kHz noise); every peak ≤ 0.32.
- `burst.ts`: `burst(canvas: HTMLCanvasElement): void` — MOTION §7 (70 particles, a third hearts via `HEART_PATH` from `lower/icons.tsx`, colours `#7A32F9 #b58cff #0b0b0b #ffc46b #fff`, gravity .32, 1.4 s); caller skips it under reduced motion or lite.
- `toast.tsx`: `PosterToast({ text, onDone })` — COMPONENTS §15 toast, 2.4 s, `role="status"`.
- `money-act.tsx`: `MoneyAct({ beat, amountMinor, receiveMinor, beforeMinor, bank, lite, onClose, onRetry })` — `div.dpw-act[role=dialog][aria-modal=true][aria-labelledby]` (reference 1209–1211, CSS 611–637, 685, 707–710, 738): close X (44px) and "Done" white pill (focused on open; Esc closes); `h2.dp-hi` title `aria-live=polite`; `.lbig` amount (Manrope 800, extruded `--ex`); wire with source node "Your TipMe balance" (counts `beforeMinor → beforeMinor − amountMinor` over 1.5 s from the leaving beat), mid point, runner while `way`, slip node `bank` (DM Serif not used; reference `.paper` slip) at ₦0 counting to `receiveMinor` on landed with a green "Landed" tag; `.stampx` "LANDED" slam; sentence `aria-live=polite`. Coins (`.mc`, WAAPI, 12 per leg, 95 ms apart, `playSound('coin')`, `buzz(5)`) only when not reduced and not lite. Landed: black, burst, `shake(.dpw-act-in)`, `playSound('kaching')`, `buzz([20,50,20,50,40])`. Failed/reversed: black, coins back from mid to source, `playSound('thud')`, no shake, no burst; "Try again" white pill → `onRetry` (close, focus the field) and "Get help" link `/dashboard/help`. No `actnote` prototype line.
- `poster-withdraw.tsx`: on `onSent(r)` keep `act = { payoutId: r.payoutId, status: r.status, amountMinor: r.amountMinor, receiveMinor: r.receiveMinor, beforeMinor: available, bank, openedAt }`; `row = model.history.rows?.find((x) => x.payoutId === act.payoutId) ?? null`; `real = beatOf(row, act.status)`; shown = `nextBeat`, held at `leaving` until `LEAVING_MS` after opening unless reduced motion. The act never reads a timer to advance past what `real` says. Closed before a final beat and still on the page: when `real` turns landed → `PosterToast` "₦X landed in your bank" + burst; failed → toast with the failed title.

- [ ] **Step 1: Confirm Flag F9:** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw && grep -rn "withdrawal_paid\|withdrawalPaid" apps/api/src apps/worker/src packages/database/src | head -20` — find where it is queued; if it is sent for every paid person's withdrawal keep "We’ve emailed you the receipt." (and Task 6's "We’ll email you when it lands."), else drop both clauses. Write the finding into the commit message.
- [ ] **Step 2: Failing unit tests:** `beatOf` (every row state; null row with each request status; a row beats the status), `nextBeat` (landed stays landed when a stale `processing` arrives; never landed from `processing`; leaving → way only on way), `actWords` (all six; the failed say is exactly "Your money is back in your balance."; no provider names), sound recipes (`thud`, `kaching` peaks ≤ .32), CSS (`.dpw .dpw-act` `position: fixed`, `z-index: 110`; `.dpw .dpw-act.landed` background `#0b0b0b`; reduced-motion block sets `.dpw-stampx` and `.dpw-runner` `animation: none`). `withdraw-money-lines.test.mjs`: add `lib/poster-withdraw.ts` to the allow-list and a test `the poster's act says the money is back only in actWords's failed case` (same shape as the partsView test).
- [ ] **Step 3:** UNIT → fails.
- [ ] **Step 4: Implement.**
- [ ] **Step 5:** UNIT → pass; LINT; TYPES.
- [ ] **Step 6: E2E:**
  - `@alone act: a pretend payout plays Leaving TipMe, then Landed. only once it is paid` — ₦1,900, All of it, hold → dialog title "Leaving TipMe"; then (the pretend partner pays within seconds; allow `WITHDRAWALS_SPREAD_MS + 30_000`) title "Landed." and the slip's "Landed" tag; Done closes; the history row reads "Sent".
  - `@alone act: a withdrawal still on its way never says Landed.` — `page.route('**/v1/me/withdrawals?**'` and the first page) to answer the request's payout as `processing` every time (POST continues to the stack; `/v1/me/events` → 204) → "On its way" within 10 s; 8 s later still no "Landed." text and no `.dpw-stampx` visible.
  - `@alone act: a failed withdrawal says it didn’t go through` — the list answers the payout `failed` → title "That didn’t go through.", "Your money is back in your balance.", "Try again" and "Get help"; no "Landed.".
  - `@alone act: closing early, then landing, shows a toast` — close at "Leaving TipMe" → later a status "₦1,850 landed in your bank".
- [ ] **Step 7:** E2E BUILD; E2E `@alone act` → pass.
- [ ] **Step 8: Commit** `feat(web): poster Withdraw money act from the real withdrawal state`.

### Task 5: Every blocked state, the add-bank sheet and the You collect views (Builder B, worktree B, lane 7)

**Files:**

- Create: `apps/web/src/lib/poster-withdraw-states.ts`, `apps/web/test/poster-withdraw-states.test.mjs`, `apps/web/src/components/dashboard-poster/withdraw/add-bank-sheet.tsx`
- Modify: `.../withdraw/state-panel.tsx`, `dashboard-poster-withdraw-lower.css`, `apps/web/test/dashboard-poster-withdraw-css.test.mjs` (lower-sheet cases in their own `describe`), `tests/e2e/dashboard-poster-withdraw.spec.ts` (append a `describe('states')` block)

**Interfaces:**

- Produces (`lib/poster-withdraw-states.ts`):
  ```ts
  type StateAction =
    | { kind: 'link'; label: string; href: string }
    | { kind: 'add-bank' }
    | { kind: 'check-again' }
    | { kind: 'share' };
  export interface StateView {
    figure: { caption: string; minor: string } | null; // "Available" + the balance, as the reference's 56px→giant figure
    banner: {
      icon: 'bank' | 'lock' | 'clock' | 'info' | 'pause';
      title: string;
      body: string;
      tag: 'Checking' | null;
    } | null;
    empty: { title: string; body: string } | null; // the reference's .empty block
    action: StateAction | null;
  }
  export function blockedView(
    state: WithdrawState,
    availableMinor: string,
    quote: WithdrawalQuoteResponse | null,
  ): StateView;
  export function collectBankView(collect: CollectStatusView): StateView;
  ```
  `blockedView`: `no_destination` → figure, bank banner (notice title/body), link pill "Add a bank account" → `notice.href`; `setup_needed` → figure, lock banner `FIRST_WITHDRAWAL_COPY.setupTitle`/`setupBody`, link pill `setupLink` → `quote.onboardingUrl ?? notice.href` (Flag F2); `destination_pending` → clock banner, tag "Checking"; `paused` → pause banner (notice words; `switched_off` and the support words both); `provider_unavailable` → info banner; `needs_check` → info banner + check-again; `held_elsewhere` → info banner; `ready` with nothing → `empty` (notice title/body) + share. All words from `state.notice`. `collectBankView`: no bank / `readdBank` → bank banner `COLLECT_COPY.withdrawNoBank` (+ `COLLECT_NAME_RECHECK_NOTICE.formLine` as body when `readdBank`) + add-bank; `checking` → clock banner `COLLECT_COPY.checking`, tag "Checking", check-again; `manual_review` → clock banner `COLLECT_COPY.manualCheck`.
- Produces (`add-bank-sheet.tsx`): `AddBankSheet({ open, onClose, model })` — `PosterSheet` title "Add a bank account" holding `<CollectBankForm bank={collect.readdBank ? null : collect.bank} read={collect} banks={banks} onCheckAgain={reloadCollect} onAdded={(s) => { void reloadCollect(); if (s === 'verified') reloadAll(); }} />` — the exact props today passes (Flag F3). Restyled by CSS only (`.dpw-sheet .tm-field`, `.tm-button` → COMPONENTS §9 `.inp` 50px radius 16 and `.pill.p` 48px), no change to the form's files.
- Produces (`state-panel.tsx`): `StatePanel({ model, phase, pilotNotice })` — `collect-bank`: `collect.paused` → pause `Banner` `COLLECT_COPY.pausedRecipient` first; held notes (`CollectHeldNotes`) when `keptMinor`/`refundHeldMinor` ≠ 0; `collectBankView` composition; the add-bank action opens `AddBankSheet`; check-again calls `reloadCollect`. `collect-coming`: `onItsWay.warning` → pause banner; `allSet` → banner `COLLECT_COPY.verified`; caption (`onItsWay.figure.caption`) and the giant figure (test id `withdraw-collect-figure`); amber tag with `onItsWay.lamp.text` (amber) or plain line (off); each `onItsWay.lines` as `.dpw-fine`; `BankCard` with `onItsWay.bank`; `pilotNotice`. `blocked`: `state.place === 'warning'` banner first, `allSet` banner, then `blockedView`'s figure, banner, empty block (white pill "Share my link" → the shared Home share action: move `share()` from `poster-home.tsx` into `components/dashboard-poster/use-share-link.ts` and use it in both — Home's share e2e pins it), action pill (white on purple, 58px, max 520px), `ExtraNotices` as banners, review tag, `pilotNotice`.
- `BankCard`: B imports the Task 1 stub (`./bank-card`, props `{ line, href }`); Task 2 fills its look. B never edits `bank-card.tsx`.

- [ ] **Step 1: Failing unit tests:** `blockedView` — one case per state kind above, words equal to `withdrawState(...).notice` / the copy constants; `setup_needed` pill href = `onboardingUrl` when present; `ready` with ₦0 → `empty` + share and no figure pill; never a provider name. `collectBankView` — no bank, readd, checking (tag "Checking"), manual review. CSS: every rule in the lower sheet under `.dpw`; `.dpw .dpw-tag-warn .dpw-dot` has the blink animation and the reduced-motion block stops it.
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement** from reference 1532–1540, 1981–1988, 176–181 (banner), 231 (`.empty`), COMPONENTS §9 tags, §15.
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E** (`fakeQuote`/`fakeBalance` copied from `withdraw.spec.ts`; collect accounts with the helpers `you-collect.spec.ts` uses):
  - `@alone states: no bank on a direct page links to Get paid` — quote `no_destination` → banner "Add your bank account", link "Add a bank account" href `/dashboard/settings#get-paid`; no amount field.
  - `@alone states: the identity check goes to our payment partner's page` — `setup_needed` with `onboardingUrl: 'https://example.test/verify'` → banner "Confirm who you are", link "Continue to verify" with that href.
  - `@alone states: a bank being checked shows Checking` — `destination_pending` → "Your bank account is being checked" and a "Checking" tag.
  - `@alone states: nothing to withdraw offers the link` — new account: "Nothing to withdraw right now", "You have nothing to withdraw yet.", button "Share my link".
  - `@alone states: paused says so and offers no amount` — `paused`/`switched_off` → "Withdrawals are paused" banner, no "How much?".
  - `@alone states: You collect adds the bank in the sheet` — a collect recipient with no bank → "Add a bank account" opens a dialog "Add a bank account" with "First name", "Last name", the bank picker and "Account number"; Esc closes and focus returns to the pill.
  - `@alone states: You collect, money on its way` — `page.route('**/v1/me/collect', …)` verified with `onItsWayMinor` (and `/v1/me/events` → 204), dashboard `availableMinor: '0'` → caption "On its way to you", `withdraw-collect-figure`, "You can withdraw it once it arrives.", "Withdrawals go to Opay ••5629".
- [ ] **Step 6:** E2E BUILD (lane 7); E2E `@alone states` (lane 7) → pass.
- [ ] **Step 7: Commit** `feat(web): poster Withdraw states, add-bank sheet and You collect views`.

### Task 6: Lower half — Your withdrawals, the journey card, why money is held, the tape (Builder B, lane 7)

**Files:**

- Create: `apps/web/src/lib/poster-withdraw-lower.ts`, `apps/web/test/poster-withdraw-lower.test.mjs`
- Modify: `.../withdraw/lower.tsx`, `dashboard-poster-withdraw-lower.css`, `apps/web/test/dashboard-poster-withdraw-css.test.mjs`, `apps/web/test/withdraw-money-lines.test.mjs` (allow `lower.tsx` with the same failed-guard proof), `tests/e2e/dashboard-poster-withdraw.spec.ts` (append `describe('lower')`)

**Interfaces:**

- Produces (`lib/poster-withdraw-lower.ts`, relative `.ts` imports: `./lagos-time.ts`, `./demo-amount.ts`, `./withdrawal-bank.ts`):
  - `sentIn(requestedAt: string, paidAt: string | null): string | null` — whole minutes ≥ 1 under 60 ("21 min"), whole hours under 48 ("3 h"), else null.
  - `rowTag(row: WithdrawalRow): { tone: 'ok' | 'warn' | 'bad'; text: string; dot: boolean }` — sent → ok "Sent in {sentIn}" or "Sent"; requested/processing → warn "On its way" dot; in_review → warn "Being checked" dot (Flag F10); failed → bad "Failed"; reversed → bad "Reversed"; parts partly sent → warn `WITHDRAW_SPLIT_COPY.partlySent`.
  - `rowLine(row: WithdrawalRow): string` — `"{date}, {time}"` (Lagos) plus ` · {bankLine}` when the row has a bank.
  - `tapeItems(rows: WithdrawalRow[] | null): { id: string; amountMinor: string | null; words: string }[]` — sent → "landed in {sentIn}" or "landed"; requested/processing/in_review → "on its way"; failed/reversed left out; `[]` rows → the two share lines ("Share your link", "A little tip goes a long way" with "A little tip" bold); `null` (not read) → `[]`.
- Produces (`lower.tsx`): `WithdrawLower({ model })` — `div.dpw-side` (`.wside` 581–584): **card 1** `section[aria-labelledby]` h2 "Your withdrawals", `ol` of rows (40px bank avatar, amount `.num` bold, `small` `rowLine`, tag; first-withdrawal row note test id `first-withdrawal-row-note`; `PartList` for parts; for `row.state === 'failed'` only, the line "Back in your balance: ₦X" in one `<p>` (money-lines guard); "Loading…" / "We couldn’t load your withdrawals." / empty "Withdrawals you make will be listed here." / refresh-failed `role=status` line / "Show more" 44px pill — today's words); **card 2** journey: inline SVG from line 1553 (tipme purple tile, "Your bank" white tile, dashed path) with the `<animateMotion>` child rendered only when `matchMedia('(prefers-reduced-motion: reduce)')` is false (SMIL ignores CSS), `b` "Usually there in about 30 minutes", `p` "We’ll email you when it lands." (Flags F6, F9); **card 3** shield avatar + "Why money is sometimes held" + the reference sentence. Then `<Tape tone="black" angle={-2.2}>` from `tapeItems` (amounts in `<b>` Manrope), wrapped for `.ltape.gap` spacing (`margin-top:34px; margin-bottom:84px`).

- [ ] **Step 1: Failing unit tests:** `sentIn` (18 min, 59 min, 2 h, 47 h, 3 days → null, unpaid → null), `rowTag` (every state, partly sent), `rowLine` (Lagos time; no bank → no " · "), `tapeItems` (sent with and without `paidAt`, open, failed dropped, empty → share lines, null → []). CSS: `.dpw .dpw-side` `grid-template-columns: repeat(3,minmax(0,1fr))` and `1fr` inside `@media (max-width: 860px)`. `withdraw-money-lines.test.mjs`: add `components/dashboard-poster/withdraw/lower.tsx` to the allow-list, and run the failed-guard checks on it too (one guard, one line, `row.amountMinor`).
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement** from reference 1549–1554, 160–164 (rows), 68–72 (avatars), 490–491 (`.jmini`), 545–549, 579, 659 (tape).
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone lower: rows say what the API says` — route the first page of `/v1/me/withdrawals` with four rows (sent with `paidAt` 21 min after, processing, in_review, failed; `/v1/me/events` → 204) → "Sent in 21 min", "On its way", "Being checked", "Failed" + "Back in your balance: ₦…" only on the failed row; the tape (`aria-hidden`) contains "landed in 21 min" and no failed amount.
  - `@alone lower: a new account sees the empty list and the share tape` — "Withdrawals you make will be listed here."; tape contains "Share your link".
  - `@alone lower: Show more loads the next page` — `nextCursor` set → "Show more" → the second page's row appears.
  - `@alone lower: reduced motion stops the journey dot` — `test.use({ reducedMotion: 'reduce' })` → `.dpw-journey animateMotion` count 0; tape track `animation-name` is `none`.
- [ ] **Step 6:** E2E BUILD (lane 7); E2E `@alone lower` (lane 7) → pass.
- [ ] **Step 7: Commit** `feat(web): poster Withdraw history, journey and why-held cards, and the tape`. Tell Builder A it is ready to merge (MERGE B).

### Task 7: Offline, reduced motion, lite, keyboard, targets (Builder A, after MERGE B)

**Files:**

- Modify: `.../withdraw/poster-withdraw.tsx`, `.../withdraw/amount-panel.tsx`, `.../withdraw/state-panel.tsx`, `.../withdraw/confirm-sheet.tsx`, `.../withdraw/money-act.tsx`, both withdraw CSS sheets, `apps/web/src/lib/poster-withdraw.ts`, `apps/web/test/poster-withdraw.test.mjs`, `apps/web/test/dashboard-poster-withdraw-css.test.mjs`, `tests/e2e/dashboard-poster-withdraw.spec.ts`

**Interfaces:**

- Produces: `withdrawActions(input: { online: boolean; phase: PosterWithdrawPhase }): { enabled: boolean; reason: string | null }` in `lib/poster-withdraw.ts` — offline → `{ enabled: false, reason: 'Withdraw when you’re back online' }` (Home's words); else enabled.
- Offline (`useOnline()` from `components/use-online.ts`): `Banner` icon `info` "You’re offline. Showing what we last had." first under the heading; Continue, the circle, the hold bar, the add-bank pill and check-again disabled with `reason` read with the label (Home's `Pill` `reason` pattern); last data stays.
- Reduced motion: both sheets' `@media (prefers-reduced-motion: reduce)` stop every animation/transition they define (tag dot blink, tape track, runner, stamp slam shown still at `rotate(-13deg)` opacity .95, sheet slide, pill hover tilt, circle press scale); the act jumps to the end state of the current beat (counts final, no coins, no burst); the circle and bar still take their time and show only the fill.
- Lite (`readDashboardLite(window)`): no coins, no burst.
- Focus: `outline: 3px solid #fff; outline-offset: 4px` on purple; `#7A32F9` on white/paper (sheet, slip); the circle `outline-offset: 6px` round.
- Targets ≥ 44 (Global Constraints list); phone: `.dpw` content clears the tab bar (Home's `padding-bottom`), Continue never under it.

- [ ] **Step 1: Failing tests:** `withdrawActions` cases; CSS `reduced motion stops every animation in both withdraw sheets` (every `animation`/`transition` selector also appears in a reduced-motion block with `none`) and `every .dpw interactive class has min-height ≥ 44px` (`.dpw-chipbtn`, `.dpw-continue`, `.dpw-bank a`, `.dpw-hold`, `.dpw-act-x`, `.dpw-more`, `.dpw-state-pill`).
- [ ] **Step 2:** UNIT → fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone offline: money actions are disabled and say why` — after load `context.setOffline(true)` → banner, Continue disabled with "Withdraw when you’re back online", circle disabled; back online → enabled.
  - `@alone motion: reduced motion lands without flight` — `reducedMotion: 'reduce'`, real pretend payout → "Landed." with `.mc` count 0 at every check and the stamp visible without running animations (`getAnimations` running = 0 on `.dpw-act`).
  - `@alone lite: no coins and no burst` — `?lite=1`, hold → `.mc` count 0 throughout.
  - `@alone keyboard: every Withdraw action is reachable and the hold works with keys` — Tab from the heading reaches field, chips, circle, Change, Continue in order with a visible outline; Continue → sheet; Tab to the bar; Space held 1.5 s → one post.
  - `@alone targets: every control is at least 44px; no sideways scroll at 390` — at 390×844 and 1440×900, every visible `a, button, input, [role=button]` in `.dpw` (not `.dp-sr`) ≥ 44×44 or inside a ≥ 44 parent; `fitsViewport` true at 390; Continue's box does not intersect `.dps-tabbar` after `scrollIntoViewIfNeeded`.
- [ ] **Step 6:** E2E BUILD (lane 6); E2E `@alone offline|@alone motion|@alone lite|@alone keyboard|@alone targets` → pass.
- [ ] **Step 7: Commit** `feat(web): poster Withdraw offline, reduced motion, lite, keyboard and 44px targets`.

### Task 8: Fidelity check side by side, fix loop, full verification before push (Builder A)

**Files:**

- Modify: `tests/e2e/dashboard-poster-withdraw.spec.ts` (opt-in capture test, no pixel assertions), any file a fix needs (in its owning task's files, with its tests), this plan (append "Fidelity report")

**Interfaces:**

- Produces: `@alone fidelity shots` — runs only when `process.env.FIDELITY_SHOTS === '1'` (`test.skip(!…, 'opt-in')`): a recipient with five tips (so a balance with 25%/50% chips), two earlier withdrawals paid by the pretend partner (history and tape), then full-page and fold screenshots of `/dashboard/withdraw` at 1440×900 and 390×844, plus the confirm sheet open (desktop and phone) and the act at "Landed." (desktop and phone), and the states no bank, identity, nothing to withdraw (via `fakeQuote`), saved to `/private/tmp/claude-502/s/255453467945/scratchpad/withdraw-v1/app-withdraw-{desktop,phone}{,-full}.png`, `app-confirm-{desktop,phone}.png`, `app-landed-{desktop,phone}.png`, `app-state-{nobank,identity,nothing}-phone.png`.

- [ ] **Step 1:** Add the capture test. E2E BUILD (lane 6); `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw && FIDELITY_SHOTS=1 E2E_LANE=6 TIPME_TEST_DATABASE=tipme_test_lane6 E2E_ALONE=1 pnpm exec node scripts/run-e2e.mjs tests/e2e/dashboard-poster-withdraw.spec.ts -g "@alone fidelity shots"` → 13 files written (`ls -la /private/tmp/claude-502/s/255453467945/scratchpad/withdraw-v1/`).
- [ ] **Step 2:** For the confirm sheet, act and states, also shoot the reference: open `.claude/skills/tipme-dashboard/reference/every-screen.html#/withdraw` in a local Playwright page (`file://` URL) at both sizes, click "All of it" → "Continue" (sheet), hold the bar (act; wait 6.5 s for its fake landing), and for no bank / identity set `localStorage` keys the reference reads (`grep -n "store('bank'\|store('kyc'" every-screen.html`) — save as `/private/tmp/claude-502/s/255453467945/scratchpad/withdraw-v1/ref-{confirm,landed,state-nobank,state-identity}-{desktop,phone}.png` via a throwaway script in the scratchpad (not committed).
- [ ] **Step 3: Fix loop.** Open each app shot beside its reference shot (`ref-withdraw/ref-withdraw-*.png` for the page) and walk the diff table row by row: spacing, sizes, weights, colours, radii, order, tilt, phone stacking (circle under the chips ≤ 860), tab-bar clearance. Fix every row not closed (owning task's files and tests), re-run that task's unit tests and e2e grep, re-shoot. Repeat until each row is closed or listed as a deliberate deviation. At most three rounds; anything still open after the third goes in the report with the reason.
- [ ] **Step 4:** Append "Fidelity report" to this plan: per diff-table row closed / open with reason; deliberate deviations (44px raises, fee line and collect lines kept, no form for blocked states, words from contracts copy instead of the reference's where they differ, Flags F1–F11); data differences (sample data vs test account).
- [ ] **Step 5: Whole-branch checks, one heavy builder at a time:** UNIT `poster-withdraw.test.mjs`, `poster-withdraw-states.test.mjs`, `poster-withdraw-lower.test.mjs`, `dashboard-poster-withdraw-css.test.mjs`, `dashboard-nav.test.mjs`, `use-hold.test.mjs`, `withdraw-state.test.mjs`, `withdraw-money-lines.test.mjs`, `crisp-text.test.mjs`, `money-font.test.mjs`, `route-css.test.mjs`, `shown-page.test.mjs`, `dashboard-poster-switch.test.mjs`, `dashboard-poster-shell-css.test.mjs`; TYPES; LINT every changed file; E2E the whole new spec, then burn-in like CI: `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw && E2E_LANE=6 TIPME_TEST_DATABASE=tipme_test_lane6 E2E_ALONE=1 pnpm exec playwright test tests/e2e/dashboard-poster-withdraw.spec.ts --repeat-each=5 --retries=0 --workers=1` → all passed; E2E TODAY `withdraw.spec.ts`, `withdraw-split.spec.ts`, `withdrawal-controls.spec.ts`, `you-collect.spec.ts` (switch off) → pass; E2E `dashboard-poster-home.spec.ts` → pass; `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw && E2E_LANE=6 TIPME_TEST_DATABASE=tipme_test_lane6 pnpm exec node scripts/run-e2e.mjs tests/e2e/preload-warnings.spec.ts` → pass; OPENAPI → exit 0 (no API change expected). Provider names: `ls /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw/packages/payments/src` for the integrated names, then for each `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-withdraw && grep -rli "<name>" apps/web/.next/static` → list every match with its source and confirm none comes from a file this plan added or changed.
- [ ] **Step 6: Commit** `docs(plan): dashboard Withdraw fidelity report` (do not push; report the evidence: every command above with pass/fail).
