# Dashboard Tips: high-fidelity remake of the reference — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With the `dashboard_poster` switch on, `/dashboard/tips` (and `/dashboard/tips/<id>`) match `reference/every-screen.html#/tips` at 1440×900 and 390×844, in light and dark: the lilac poster head, the tape of notes, the filter bar, the rope feed and the wall, and the tip sheet. Everything runs on real data. With the switch off, both routes render exactly today's DOM.

**Architecture:**

- **Routing.** `tips/page.tsx` and `tips/[tipId]/page.tsx` read the switch on the server, as `withdraw/page.tsx` does. They render `PosterTips` (with `openTipId` on the detail route), or today's views.
- **Shared state.** Today's list state (filter, search with its pause, pages, live "New tips: show", CSV download) moves verbatim into one hook, `useTips()`, that both views call.
- **Presentation.** The poster is presentation only: a lilac L3 scene inside the poster frame (`main.dps[data-scene="lilac"]`). Its sections are components in `components/dashboard-poster/tips/`. Words and decisions live in pure, unit-tested `lib/poster-tips*.ts` functions. The rope physics is a pure module (`lib/tip-ropes.ts`) driven by one rAF loop.
- **API additions.** The reference needs data the API doesn't send yet:
  - the note text on list rows, and search over notes
  - the anonymous filter
  - the filter counts, and today's and this week's counts
  - where a tip came from

  These are added to the existing endpoints (Task 2). No new endpoint, no migration.

**Tech Stack:** Next.js App Router (client views inside the existing shell), plain CSS (two new sheets scoped `.dpt`), SVG ropes, `requestAnimationFrame`, `node --test` unit tests, Nest + Drizzle (API), integration tests, Playwright e2e (behaviour only).

**Spec:** `.claude/skills/tipme-dashboard/`:

- `SKILL.md` (12 Dec TYPE RULE)
- `DESIGN.md` (§5 scene table: Tips = lilac; §10 states; §11 voice; §12 money facts)
- `COMPONENTS.md` (§9 pills, chips, tags; paper notes; tape; §15 sheets)
- `MOTION.md` (rope swing; §9 reduced motion and lite)
- `SCREENS.md` §2 Tips and §3 Tip detail

**Visual source of truth: `reference/every-screen.html` at `#/tips`** (default `html.ltype`). Line numbers point into that file:

- Screen
  - `SCREENS.tips` 1348–1362
  - `drawTipList` 1363–1377
  - rope layout `ropeHtml` 1381–1398
  - `drawRopes` 1399–1434
  - swing loop 1437–1460
  - `tipSheet` 1461–1477
  - `emptyTips` 1344
  - `tipRow` 1340–1343
- Helpers
  - `who`/`initial`/`paidAs`/`when` 1011–1021
  - `statusTag` 1023
  - `lhd`/`ltape`/`lstamp` 1279–1281
- Scene
  - map 1833 (`tips: 'lilac'`)
  - lilac tokens 420
  - `.spec` on lilac 578
- Handlers: `tfilter` 1965, `ropemode` 1947, `tip` 1964, `csv` 1967; `closeSheet` replaces the URL 2053
- CSS
  - `.seg` 140–142
  - `.inpwrap` 150–155
  - `.tamt`/`.tnote` 273–277, 473
  - `.kv` 278–281
  - `.steps` 282–290
  - `.lstamps`/`.lstamp` 530–537, 569
  - `.lbar` 585, 660–661
  - `.wall`/`.wnote`/`.wpill` 586–595
  - `.ropes`/`.rrow`/`.ropesvg`/`.rcard` 664–669
  - `.ltape` 545–549, 579
  - `.empty` 231
  - `.sheet` 256–266
  - dark 37, 91
- Target shots (light and dark, phone and desktop) in `/private/tmp/claude-502/s/255453467945/scratchpad/ref-tips/`:
  - `ref-ropes-*` (page, ropes on)
  - `ref-wall-*-full` (ropes off)
  - `ref-sheet-*` (tip sheet)
  - `ref-nomatch-*` ("Being checked" filter on sample data)
  - `ref-empty-*-full` (fresh account)
  - Note: in the phone `-full` captures the reference's own closed sheet shows at the bottom. That is a capture artefact, not part of the design.

**Pattern:** the Withdraw remake on this branch (`docs/superpowers/plans/2026-12-12-dashboard-withdraw-fidelity.md`):

- `use-withdraw.ts` (move code, don't rewrite)
- `setPosterSwitch` in `tests/e2e/poster-switch.ts`
- `PosterSheet`
- `Chip`, `Pill`, `Stamp`, `Tape`, `NotePaper`, `PosterSticker`, `Banner`, `.dp-failed`
- `components/use-online.ts`, `lib/dashboard-lite.ts`
- dark sheet tokens (`.dps[data-theme='dark'] .dpw .dpw-sheet`)

---

## Section-by-section diff (reference `#/tips` vs today's `/dashboard/tips`)

| #   | Section              | Reference                                                                                                                                                                                                                                 | Today (`tips-view.tsx`, `tip-view.tsx`)                                                                            | Task             |
| --- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------- |
| 1   | Scene                | Lilac full bleed `#E9DDFF` (tokens 420), Tips tab current, footer wordmark.                                                                                                                                                               | Cream base scene.                                                                                                  | 1                |
| 2   | Chip                 | Black `.spec` "Newest first" with the star.                                                                                                                                                                                               | None.                                                                                                              | 3                |
| 3   | Heading              | `h1.lhi` "Every tip. Every note."                                                                                                                                                                                                         | `h1` "Your tips".                                                                                                  | 3                |
| 4   | Giant count          | `.lbig` count + `.lunit` "tips" (ltype: Manrope 600, `.lunit` 500), counts up on entry.                                                                                                                                                   | "₦X from N tips so far".                                                                                           | 3 (Flag F1)      |
| 5   | Sentence             | `.lsay`: "**N** came with a note. You keep 97% of every one." New: "Share your link. Your **first tip** lands right here."                                                                                                                | None.                                                                                                              | 3 (Flag F2)      |
| 6   | Stamps               | Black `lstamp` "Today · N tips · ₦X kept" (−2.5°), white "This week …" (3°).                                                                                                                                                              | None.                                                                                                              | 3                |
| 7   | Sticker              | Heart sticker top right, "+ Sticker" fab.                                                                                                                                                                                                 | None.                                                                                                              | 3                |
| 8   | Tape                 | Black `.ltape.gap`: up to 10 “note” **Name** items, ♥ between.                                                                                                                                                                            | None.                                                                                                              | 3                |
| 9   | Filter chips         | `.chipbtn` All / With a note / Anonymous / From abroad / Being checked, each with a count; active black.                                                                                                                                  | Buttons All / With a note / Being confirmed, no counts.                                                            | 4 (Flags F3, F4) |
| 10  | Layout switch        | `.seg` "On ropes \| No ropes", default ropes, remembered.                                                                                                                                                                                 | None.                                                                                                              | 4                |
| 11  | Search               | `.inpwrap` with icon, placeholder "Search names and notes".                                                                                                                                                                               | `InputField` "Search" (name, amount, end of reference).                                                            | 2, 4             |
| 12  | CSV                  | Black `.pill.kk.sm` "CSV", 50px tall.                                                                                                                                                                                                     | Secondary "Download as CSV" + status line.                                                                         | 4                |
| 13  | Ropes feed           | Rows of 2 (phone) or 3–5 (desktop) cards on SVG ropes. Funicular sag, wire clips, cards swing as damped pendulums, leaning with scroll.                                                                                                   | Day-grouped list.                                                                                                  | 5                |
| 14  | Wall feed            | CSS columns `3 280px`. Paper `.wnote` (₦ purple, DM Serif note, "— Name · when"), black `.wpill` ("₦X from Name · when"). Tilts, hover straightens.                                                                                       | —                                                                                                                  | 5                |
| 15  | Page size            | 33, then a CSV note (SCREENS: production paginates, "Load more").                                                                                                                                                                         | 20 + "Show more".                                                                                                  | 2, 5             |
| 16  | Row states           | Amber "Checking" tag with dot on checking; red "Held".                                                                                                                                                                                    | Stamps "Being confirmed" / "Declined" / "Expired".                                                                 | 5 (Flag F5)      |
| 17  | Nothing matches      | Card `.empty` "Nothing matches" + "Try another filter or search."                                                                                                                                                                         | "No tips match “q”." status line.                                                                                  | 5                |
| 18  | No tips              | Head with 0, controls still shown, `.empty` heart "No tips yet" + "Share your link or put your QR where people can see it." + "Share my link".                                                                                            | `EmptySlip` "No tips here yet.", controls hidden.                                                                  | 5                |
| 19  | Loading              | Frame and head at once; ropes draw first, cards drop on. No skeleton.                                                                                                                                                                     | `Skeleton`.                                                                                                        | 1, 6             |
| 20  | Live                 | (prototype has none)                                                                                                                                                                                                                      | `tips.changed`: first page in place; otherwise "New tips: show".                                                   | 5 (kept)         |
| 21  | Tip sheet            | Sheet "Tip": "Who tipped you", 64px amount, status tag; note on clipped paper; kv You keep / TipMe fee (3%) / They paid / When / Came from; three steps; "Show this note on my page" switch; ghost pill "Something wrong with this tip?". | Separate page: receipt (tipped, fee line, received, For, Status, Reference), fine print, note + `MessageControls`. | 7 (Flags F6–F9)  |
| 22  | Tip link             | `#/tips/<id>` draws the feed and opens the sheet; closing returns the URL to `#/tips`.                                                                                                                                                    | `/dashboard/tips/<id>` own page.                                                                                   | 1, 7             |
| 23  | Dark                 | Lilac page unchanged; the sheet turns black (dark root tokens); tab bar `#1d1d1d`; sun icon.                                                                                                                                              | Light only.                                                                                                        | 1, 7             |
| 24  | Offline / failed     | Offline paper banner; "That didn’t load."                                                                                                                                                                                                 | `LoadFailed`.                                                                                                      | 1, 6             |
| 25  | Reduced motion, lite | No swing, no count-up, no tape scroll, no hover tilt; cards hang still.                                                                                                                                                                   | n/a                                                                                                                | 6                |

## Flags for the owner (no real data or feature behind it)

Each one is left out or built as noted, with a one-line `// Not shown: <reason> (plan flag Fn)` code comment. None invents a number.

- **F1 Which tips the giant number counts.** The reference counts every sample tip. Built: `allCount`, the same rows the All chip lists (today's `status=all`: paid, being checked, declined, expired). The sentence's "came with a note" counts paid tips with a readable note.
- **F2 "You keep 97%".** Built from the live plan fee (`usePlanFees`, 100 − the person's plan rate). When the fee read fails, that half of the sentence is left out. It is never hard-coded.
- **F3 "From abroad".** TipMe takes naira only; no tip has another currency. The chip, the "$5 from abroad" line and the sheet's "They paid" row are left out.
- **F4 "Anonymous" filter and counts.** These need new API fields (Task 2): `who=anonymous` and counts on `/v1/me/tip-totals`. Built.
- **F5 Declined and Expired tips.** The reference has only Checking / Held / Paid. Declined and expired tips keep today's words as red tags. No tip state is "held", so there is no Held tag.
- **F6 "Came from".** `tip_campaigns` records the campaign for a tip made through one (Task 2 adds `campaignName` to the detail). Otherwise the row reads "Your page".
- **F7 "Show this note on my page" switch.** No such feature exists. Left out. Today's real controls (hide, report: `MessageControls`) take its place under the note.
- **F8 "Something wrong with this tip?"** The help page has no prefill. Built: a ghost pill linking to `/dashboard/help`.
- **F9 Fee row label.** The reference says "TipMe fee (3%)". Built with today's `feeLine()` label and amount (it names processing when the tip's fee version includes it). The reference's percentage is shown only when the label is the plain TipMe fee. Today's Reference row and fine print stay in the sheet.
- **F10 Notes in search.** The reference searches names and notes. Task 2 extends today's `q` to match the note text (paid, unflagged). Amount and reference search stay as they are.

## Global Constraints

- **Type (SKILL.md TYPE RULE, `html.ltype` 803–811):**
  - Head: `.lhi` Manrope 500 `clamp(32px,4vw,54px)` −.04em; `.lbig` Manrope 600 −.065em lh .86 (no extrusion); `.lunit` 500 −.03em; `.lsay` 500 `clamp(23px,2.5vw,36px)` lh 1.14, `em` = `--hl` 700, no background.
  - Paper note text: DM Serif Display. Elsewhere: Manrope.
  - No Aa switch.
- **OWNER OVERRIDE (12 Dec 2026, "The reference and the dashboard skill wins").** The reference's own sizes under 13px (12.5px stamp labels and note bylines) stay, through the poster exemption:
  - Add `dashboard-poster-tips.css` and `dashboard-poster-tips-sheet.css` to `EXEMPT_SHEETS` in `apps/web/test/crisp-text.test.mjs`, one regex each with the same comment.
  - Add `'components/dashboard-poster/tips/'` to `POSTER_MANROPE` in `apps/web/test/money-font.test.mjs`.
  - Never widen either beyond those names.
- **Scene:**
  - `sceneFor('/dashboard/tips')` and `sceneFor('/dashboard/tips/<id>')` → `'lilac'`.
  - `.dps[data-scene='lilac']` in `dashboard-poster-shell.css` carries line 420's tokens verbatim, plus `.spec` black (578).
  - Scenes look the same in both themes (the dark block sits before the scenes, as today).
- **Dark:** `DARK_READY` in `lib/dashboard-nav.ts` gains `/dashboard/tips` and tip detail paths (`themeFor` matches `/dashboard/tips/` prefix). The tip sheet sets the light root tokens on `.dpt .dpt-sheet` and the dark ones under `.dps[data-theme='dark'] .dpt .dpt-sheet`, as Withdraw's sheet does.
- **Targets:** every interactive target ≥ 44×44px at 390 and 1440. Raises:
  - `.chipbtn` 38→44
  - `.seg button` 36→44 (segment 52)
  - sheet close 44
  - "Load more" 44
  - wall and rope cards are already larger
- **Data and behaviour kept (useTips):**
  - reads `/v1/me/tips` (filter, `q`, cursor, `limit=33`) and `/v1/me/tip-totals`
  - the 300 ms search pause
  - `canInsertInPlace` live rule and "New tips: show"
  - `canSearch` gate
  - CSV via `apiDownload('/v1/me/exports/tips.csv', …)` with today's status words
  - The detail sheet reads `/v1/me/tips/<id>` with `live: ['tips.changed']` and keeps `MessageControls`.
- **Money copy:**
  - Amounts on list cards are what the supporter tipped (`grossMinor`), as the reference shows `t.amt`.
  - "kept" figures (stamps) are net.
  - The sheet's "You keep" is `netMinor`.
  - Never name a payment provider ("our payment partner").
  - "Being checked" / "Checking" are the reference's words for `confirming`.
- **Switch:** `dashboard_poster` stays `default: false`. Off → both routes are today's DOM (Task 1 e2e pins it with today's tips specs).
- **CSS:**
  - `components/dashboard-poster/dashboard-poster-tips.css`: Builder A (head, bar, feed, ropes, wall, empty).
  - `components/dashboard-poster/dashboard-poster-tips-sheet.css`: Builder B (tip sheet).
  - Every selector starts with `.dpt`, or with `.dps[data-theme='dark'] .dpt`.
  - Both are imported only by `apps/web/src/app/dashboard/layout.tsx`.
- **Effects (MOTION §9):**
  - Reduced motion: no swing loop, no count-up, no tape scroll, no hover tilt or scale, no card drop.
  - Lite (`readDashboardLite(window)`): ropes drawn, no swing loop.
  - The loop stops when `document.hidden` and when the feed unmounts.
  - Scroll and pointer listeners are passive.
- **Unit-tested TS** under `lib/` uses relative imports with the `.ts` extension, never `@/`.
- **Tests:**
  - Unit: `apps/web/test/*.test.mjs`.
  - API: `tests/integration/dashboard-api.test.mjs` (extend).
  - E2E: only in the new `tests/e2e/dashboard-poster-tips.spec.ts`. `test.describe.configure({ mode: 'serial' })`, every title starts `@alone`, `setPosterSwitch()`. Behaviour only, **no screenshot assertions**. Any test routing `**/v1/me/**` answers `/v1/me/events` with 204.
- **Machine:** at most 2 heavy builders at once (16 GB Mac); never a local full suite.
  - **Builder A:** this worktree, lane 6.
  - **Builder B:** `.claude/worktrees/dashboard-tips-b`, lane 7.
  - Never lane 9.
- **Commits:** one per task minimum, ending with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Don't push from a task; Task 8 runs OPENAPI before any push.

### Commands (copy-paste ready)

`<W>` is **A** = `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-tips` (lane 6), or **B** = `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-tips-b` (lane 7). `<N>` is the lane.

- **SETUP:** `cd <W> && pnpm install --frozen-lockfile`
- **WORKTREE B (once, before Task 2):**

  ```
  cd /Users/dev/Workspace/SynqHQ/Tipme && git worktree add .claude/worktrees/dashboard-tips-b -b feat/dashboard-poster-tips-b feat/dashboard-poster-tips && cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-tips-b && pnpm install --frozen-lockfile
  ```

- **UNIT `<file>`:** `cd <W>/apps/web && node --test test/<file>` → `# fail 0`
- **LINT `<files>`:** `cd <W> && pnpm --filter @tipme/web exec eslint <files>` → no output (API files: `pnpm --filter @tipme/api exec eslint <files>`)
- **TYPES:** `cd <W> && pnpm --filter @tipme/web typecheck && pnpm --filter @tipme/api typecheck` → exit 0
- **INTEGRATION (B):** `cd <W> && pnpm exec node --test tests/integration/dashboard-api.test.mjs` → `# fail 0` (needs the lane's test database; see `tests/integration/AGENTS.md`)
- **E2E BUILD:** `cd <W> && E2E_LANE=<N> node scripts/build-e2e.mjs && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> node scripts/prepare-e2e-database.mjs`
- **E2E `<grep>`:** `cd <W> && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> E2E_ALONE=1 pnpm exec node scripts/run-e2e.mjs tests/e2e/dashboard-poster-tips.spec.ts -g "<grep>"` → all passed
- **E2E TODAY `<spec>` (switch off):** `cd <W> && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> pnpm exec node scripts/run-e2e.mjs tests/e2e/<spec>` → all passed (today's tips specs: `ls tests/e2e | grep -i tip`)
- **MERGE B (Builder A):**

  ```
  cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-tips && git merge --no-ff feat/dashboard-poster-tips-b -m "merge: tips API fields and tip sheet" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

  After the last merge, remove B:

  ```
  cd /Users/dev/Workspace/SynqHQ/Tipme && git worktree remove .claude/worktrees/dashboard-tips-b && git branch -d feat/dashboard-poster-tips-b
  ```

- **OPENAPI:** `cd <W> && pnpm turbo run build --filter=@tipme/api && pnpm api:openapi` (B writes it in Task 2); before push `pnpm api:openapi --check` → exit 0
- **DOCS:** `cd <W> && node scripts/generate-docs.mjs && node --test scripts/generate-docs.test.mjs` → pass (only if an API route's shape changed the generated docs)

### Order and parallel work

| Task                                                              | Builder | Lane | Depends on        | Parallel with |
| ----------------------------------------------------------------- | ------- | ---- | ----------------- | ------------- |
| 1 Foundation: `useTips`, routing, lilac, dark, CSS, spec          | A       | 6    | —                 | 2             |
| 2 API: note on rows, notes in search, anonymous, counts, campaign | B       | 7    | —                 | 1             |
| MERGE B (API) into A                                              | A       | —    | 1, 2              | —             |
| 3 Head: chip, heading, count, sentence, stamps, sticker, tape     | A       | 6    | merge             | 7             |
| 4 Filter bar: chips with counts, ropes/no ropes, search, CSV      | A       | 6    | 3                 | 7             |
| 5 Feed: ropes with physics, wall, states, Load more, live         | A       | 6    | 4                 | 7             |
| 7 Tip sheet (and the tip link)                                    | B       | 7    | merge (B rebases) | 3, 4, 5       |
| MERGE B (sheet) into A                                            | A       | —    | 5, 7              | —             |
| 6 Offline, reduced motion, lite, keyboard, targets                | A       | 6    | second merge      | —             |
| 8 Fidelity check light + dark, fix loop, verification             | A       | 6    | 6                 | —             |

Files are disjoint:

- **A owns:**
  - `app/dashboard/tips/use-tips.ts`
  - `components/dashboard-poster/tips/{poster-tips,tips-head,tips-bar,tips-feed,tip-card}.tsx`
  - `lib/poster-tips.ts`, `lib/tip-ropes.ts`
  - `dashboard-poster-tips.css`
- **B owns:**
  - contracts, database, API and integration files
  - `components/dashboard-poster/tips/tip-sheet.tsx`
  - `lib/poster-tip-sheet.ts`
  - `dashboard-poster-tips-sheet.css`

`poster-tips.tsx` is written whole in Task 1 with an `openTipId` slot that renders `<TipSheet>` from a stub file B replaces. After the first merge, B runs `git -C /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-tips-b merge feat/dashboard-poster-tips` before Task 7.

## Review Focus

1. **Switch off is today's Tips.** `/dashboard/tips` and `/dashboard/tips/<id>` are unchanged after the state moved into `useTips()`. Pinned in Task 1 (today's tips specs pass with the switch off; a source test proves only `use-tips.ts` reads `/v1/me/tips?`).
2. **A hidden or reported note never shows.** Its text is not on the list row, not in the tape, not on a card, not matched by search. Pinned in Task 2 (integration: flag a message → `note` null and `q=<words>` finds nothing) and Task 5 (e2e hides a note → card is a black pill).
3. **Counts agree with lists.** Each chip's count equals what that filter lists, on an account with mixed tips (anonymous, with note, being checked, declined). Pinned in Task 2 (integration) and Task 4 (e2e).
4. **The rope loop never runs where it shouldn't.** It doesn't run in reduced motion or lite, while hidden, or after leaving the page. Pinned in Task 6 (e2e reads `window.__tmRopeFrames` counter exposed only in e2e builds: `process.env.NEXT_PUBLIC_E2E === '1'`).
5. **The tip link.** `/dashboard/tips/<id>` opens the feed with the sheet open. Closing it replaces the URL with `/dashboard/tips` without a reload. An unknown id shows the feed and a "We couldn’t find that tip" toast. Pinned in Task 7.

---

### Task 1: Foundation — `useTips()`, routing, lilac scene, dark, CSS sheets, spec (Builder A)

**Files:**

- Create:
  - `apps/web/src/app/dashboard/tips/use-tips.ts`
  - `apps/web/src/lib/poster-tips.ts`
  - `apps/web/test/poster-tips.test.mjs`
  - `components/dashboard-poster/tips/poster-tips.tsx`
  - stubs: `tips-head.tsx`, `tips-bar.tsx`, `tips-feed.tsx`, `tip-sheet.tsx`
  - `components/dashboard-poster/dashboard-poster-tips.css`, `dashboard-poster-tips-sheet.css`
  - `apps/web/test/dashboard-poster-tips-css.test.mjs`
  - `tests/e2e/dashboard-poster-tips.spec.ts`
- Modify:
  - `app/dashboard/tips/page.tsx`, `app/dashboard/tips/[tipId]/page.tsx`
  - `app/dashboard/tips/tips-view.tsx` (call the hook; JSX unchanged)
  - `lib/dashboard-nav.ts` (`sceneFor`, `DARK_READY`/`themeFor`)
  - `apps/web/test/dashboard-nav.test.mjs`
  - `dashboard-poster-shell.css` (lilac scene)
  - `app/dashboard/layout.tsx` (two imports)
  - `crisp-text.test.mjs`, `money-font.test.mjs`
  - `tests/e2e/dashboard-poster-home.spec.ts` (theme test: Tips joins Home and Withdraw; Settings stays light)

**Interfaces:**

- Produces `useTips(): TipsModel` (`'use client'`). Every hook, state and handler of today's `TipsPage` is moved verbatim:
  - the `filter`/`query`/`searched` pause
  - `more`, `listPath`, `usePanel` list and totals, `newTips`, `showNewTips`, `showMore`, `download` + `downloadCsv()`

  ```ts
  export interface TipsModel {
    id: string;
    canSearch: boolean;
    filter: TipsFilter;
    setFilter(f: TipsFilter): void; // also reloads totals, as today
    query: string;
    setQuery(q: string): void;
    searched: string;
    items: MyTipRow[] | null;
    next: string | null;
    showMore(): Promise<void>;
    error: 'load' | 'refresh' | null;
    reload(): void;
    totals: Panel<TipTotals>;
    newTips: boolean;
    inPlace: boolean;
    showNewTips(): void;
    download: string;
    downloadCsv(): Promise<void>;
    now: number;
  }
  export type TipsFilter = 'all' | 'notes' | 'anonymous' | 'confirming';
  ```

  `filterQuery` gains `anonymous: 'status=all&who=anonymous'` (the API answers from Task 2). Today's view keeps its three filter buttons and its page size 20.

- `useTips({ limit })`: the poster passes `33`, today's view passes nothing (20).
- `lib/poster-tips.ts` produces:
  - `posterTipsPhase(input: { failed: boolean; items: unknown[] | null; filter: TipsFilter; searched: string }): 'failed' | 'loading' | 'none' | 'nomatch' | 'list'`
    - `none` = no tip at all: `items` empty, filter all, no search
    - `nomatch` = empty under a filter or search
- `sceneFor`: `/dashboard/tips` and `/dashboard/tips/*` → `'lilac'`. Its type becomes `'purple' | 'lilac' | null`.
- `themeFor`: Home, Withdraw, Tips and `/dashboard/tips/*` follow the theme.
- `PosterTips({ openTipId }: { openTipId?: string })` → `div.dp.dpt`, then by phase:
  - `<TipsHead model />`
  - `<Tape>` slot (Task 3)
  - `<TipsBar model />`
  - `<TipsFeed model />`
  - `failed` shows the `.dp-failed` block ("That didn’t load.", "Try again" → `reload`, "Tell us" → `/dashboard/help`)
  - `{openTipId && <TipSheet tipId={openTipId} onClose={…} />}`. `onClose` calls `history.replaceState(null, '', '/dashboard/tips')` and clears local state. A card tap sets the id and calls `history.pushState(null, '', '/dashboard/tips/<id>')`.
- `page.tsx`: `(await getDashboardPosterOn()) ? <PosterTips /> : <TipsPage />`.
- `[tipId]/page.tsx`: same switch, passing `openTipId` from `params` (keep `export const instant = false` on both).

- [ ] **Step 1: Failing tests.**
  - `poster-tips.test.mjs`: `posterTipsPhase` one case per branch, including "a search with no rows is nomatch, never none" and "anonymous filter with no rows is nomatch".
  - `dashboard-nav.test.mjs`:
    - `sceneFor('/dashboard/tips') === 'lilac'`, `sceneFor('/dashboard/tips/abc') === 'lilac'`, `sceneFor('/dashboard/earnings') === null`
    - `themeFor` dark for `/dashboard`, `/dashboard/withdraw`, `/dashboard/tips`, `/dashboard/tips/abc`; light for `/dashboard/settings`, `/dashboard/earnings`
  - `dashboard-poster-tips-css.test.mjs` (copy Withdraw's parser and its dark-prefix regex): every rule in both tips sheets is scoped to `.dpt`; both sheets are imported only by the dashboard layout.
  - Source test in `poster-tips.test.mjs`: under `app/dashboard/tips/` and `components/dashboard-poster/tips/`, the string `` `/v1/me/tips? `` appears in `use-tips.ts` only.
- [ ] **Step 2:** UNIT the three files → the new cases fail.
- [ ] **Step 3: Implement.**
  - Move code into `use-tips.ts`. Diff review: moved lines are identical except indentation.
  - Then: `tips-view.tsx`, `lib/poster-tips.ts`, nav, the lilac scene block, the two CSS sheets (`.dpt` root: `.dpt .dpt-hd` from `.lhd` 565–569), `poster-tips.tsx` + stubs (plain words so e2e frame tests pass), pages, layout imports, exemptions.
- [ ] **Step 4:** UNIT the files plus `crisp-text`, `money-font`, `route-css`, `shown-page`, `dashboard-poster-switch` → pass; LINT; TYPES.
- [ ] **Step 5: E2E** (`describe('with the switch on')` sets the switch in `beforeAll`/`afterAll`):
  - `@alone with the switch off, Tips is today's page`: sign up, `tipAsVisitor` ₦2,000 → `/dashboard/tips`. `h1` "Your tips", `.dpt` count 0. The row link opens `/dashboard/tips/<id>` with "Back to tips".
  - `@alone frame: the switch on gives the lilac Tips`: `main.dps[data-scene="lilac"]`, Tips tab `aria-current="page"`, `.dpt` visible.
  - `@alone frame: loading shows the frame, never a skeleton`: hold `**/v1/me/tips?*` → `.dpt` visible, `getByLabel('Loading your tips')` count 0.
  - `@alone frame: a failed read says That didn’t load.`: `/v1/me/tips?*` → 500 → heading, "Try again", "Tell us".
  - Home spec theme test (dark system theme): Tips dark with the toggle; Settings light, no toggle.
- [ ] **Step 6:**
  - E2E BUILD (lane 6); E2E `@alone frame|switch off` → pass.
  - E2E TODAY: every `tests/e2e/*tip*.spec.ts` that visits `/dashboard/tips` (`grep -l "dashboard/tips" tests/e2e/*.spec.ts`) → pass.
  - E2E `dashboard-poster-home.spec.ts -g "theme:"` → pass.
- [ ] **Step 7: Commit** `feat(web): poster Tips foundation behind dashboard_poster; Tips state in useTips`.

### Task 2: API — the note on rows, notes in search, the anonymous filter, counts, the campaign (Builder B, lane 7, parallel with Task 1)

**Files:**

- Modify:
  - `packages/contracts/src/dashboard.ts`
  - `packages/database/src/operations/dashboard.ts` (`listMyTips`, `myTipTotals`, `myTipDetail`)
  - `apps/api/src/dashboard/dashboard.controller.ts` (`who` query; pass `limit` as today)
  - `tests/integration/dashboard-api.test.mjs`
  - `docs/api/openapi.json` (regenerated)
  - generated docs if `generate-docs` says so

**Interfaces:**

- `MyTipRow` gains `note: string | null`. It is the message body when the tip is `paid` and the message is not flagged (`message_flags`). Otherwise `null`. `hasMessage` is unchanged.
- `q` also matches the note text (case-insensitive substring, paid and unflagged only), in addition to today's name, amount and reference-tail matches.
- `who=anonymous` (validated like `note`: anything else → 400 `VALIDATION_FAILED`) keeps rows whose `supporterLabel` is null.
- `TipTotals` gains:
  - `allCount: number`: rows `status=all` lists
  - `withNoteCount: number`: paid with a readable note, the `status=paid&note=with` rows
  - `anonymousCount: number`: `status=all&who=anonymous` rows
  - `confirmingCount: number`: `status=confirming` rows
  - `today: { count: number; keptMinor: string }` and `thisWeek: { count: number; keptMinor: string }`: paid tips by Lagos day and Lagos ISO week (Monday), net, on the same boundaries `DashboardSummary.today`/`thisWeek` use (reuse that SQL)

  `receivedNetMinor` and `paidTipCount` are unchanged.

- `MyTipDetail` gains `campaignName: string | null` (`tip_campaigns` → `campaigns.name`; null when none).

- [ ] **Step 1: Failing integration tests** in `dashboard-api.test.mjs`, on one recipient seeded with:
  - a named paid tip with a note
  - an anonymous paid tip without a note
  - a confirming tip
  - a paid tip whose note is then reported (flag)
  - a tip through a campaign

  Tests:
  - `a list row carries its note; a flagged note never does`
  - `q finds a word from a note and never from a flagged one`
  - `who=anonymous lists only tips without a name; who=other is 400`
  - `every count on tip-totals equals the length of the list it names` (fetch each list with `limit=50`)
  - `today and this week count and sum paid tips only` (`keptMinor` = sum of net of paid today)
  - `the detail names the campaign a tip came through, else null`

- [ ] **Step 2:** INTEGRATION → the new tests fail.
- [ ] **Step 3: Implement.**
  - Select `m.body` with the existing `LEFT JOIN`/flag rule (as `myTipDetail` 295–319).
  - The `q` clause gains `OR (state = paid AND unflagged AND m.body ILIKE '%' || q || '%')`, using the existing escaping helper for `q`.
  - The `who` filter.
  - Counts in one query with `count(*) FILTER (WHERE …)`.
  - The campaign join.
- [ ] **Step 4:** INTEGRATION → pass. TYPES. LINT the changed files. OPENAPI write. DOCS if needed. `node --test scripts/*.test.mjs` → pass.
- [ ] **Step 5: Commit** `feat(api): tip rows carry their readable note; anonymous filter, tip counts and the campaign for the poster Tips`.

### Task 3: Head — chip, heading, count, sentence, stamps, sticker, tape (Builder A, after MERGE B)

**Files:** `tips/tips-head.tsx`, `poster-tips.tsx` (tape slot), `lib/poster-tips.ts`, `poster-tips.test.mjs`, `dashboard-poster-tips.css`, spec.

**Interfaces** (`lib/poster-tips.ts`):

- `tipsSentence(input: { allCount: number; withNoteCount: number; keepPercent: number | null }): { lead: string; em: string; tail: string }`
  - `allCount === 0` → `{ lead: 'Share your link. Your ', em: 'first tip', tail: ' lands right here.' }`
  - else `{ lead: '', em: String(withNoteCount), tail: ' came with a note.' + (keepPercent === null ? '' : ' You keep ' + keepPercent + '% of every one.') }`
- `tipCountWord(n: number): 'tip' | 'tips'`
- `stampLine(count: number): string` → `"1 tip"` / `"N tips"`
- `tapeNotes(rows: MyTipRow[], max = 10): { id: string; note: string; who: string }[]`: rows with `note`, in order; `who` = `supporterLabel ?? 'Anonymous'`.

Layout: `section.dpt-hd` contains:

- `<PosterSticker kind="heart">` at `top:4%;right:6%;--sr:12deg`
- `<Chip>` "Newest first"
- `h1.dp-hi` "Every tip. Every note."
- `.dpt-big` count-up of `allCount` + `span.dpt-unit` "tips" (word from `tipCountWord`)
- `p.dp-say` with `<em>`
- when `allCount > 0`, `.dpt-stamps`: black "Today" (`stampLine(today.count)`, `<Money minor>` + " kept") and white "This week" (same)

Then `<Tape>` with `tapeNotes` from the All first page (“note” **Who**, ♥ between; hidden when empty). Plus the "+ Sticker" fab as Home's. While totals load, the count shows "0" without counting, and the stamps are absent.

- [ ] **Step 1: Failing unit tests** for the four functions:
  - new account sentence
  - keep percent null drops the second sentence
  - 1 → "1 tip"
  - flagged (null-note) rows never reach the tape
- [ ] **Step 2:** UNIT → fail.
- [ ] **Step 3: Implement.** Use `usePlanFees` for `keepPercent = 100 − rate`: the person's plan, Free or Pro, from `profile.plan`. Use Home's count-up helper (reduced motion: final at once).
- [ ] **Step 4:** UNIT → pass; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone head: count, sentence and stamps from real tips`: three tips (one with note "Thanks for the patience.", one anonymous) → "Every tip. Every note." heading; count text "3"; sentence contains "1 came with a note."; Today stamp "3 tips"; tape contains “Thanks for the patience.”.
  - `@alone head: a new account reads Share your link`: 0, "first tip", no stamps, no tape.
- [ ] **Step 6:** E2E BUILD; E2E `@alone head` → pass.
- [ ] **Step 7: Commit** `feat(web): poster Tips head — count, sentence, stamps, sticker and the notes tape`.

### Task 4: Filter bar — chips with counts, ropes/no ropes, search, CSV (Builder A)

**Files:** `tips/tips-bar.tsx`, `lib/poster-tips.ts`, `poster-tips.test.mjs`, CSS, spec.

**Interfaces:**

- `tipsChips(t: TipTotals | null): { value: TipsFilter; label: string; count: number | null }[]` →
  - All `allCount`
  - With a note `withNoteCount`
  - Anonymous `anonymousCount`
  - Being checked `confirmingCount`

  Counts are null while totals load: the count `span.n` is absent, never "0".

- `readRopeMode(storage): boolean`: `localStorage['tm-tips-ropes']`, default `true`. `writeRopeMode(storage, on)`.

Layout: `.dpt-bar` (`.lbar` 585, 660–661) contains:

- `div.dpt-chips[role=group][aria-label="Filter tips"]` of `button.dpt-chipbtn[aria-pressed]` with `span.n`
- `div.dpt-seg[role=group][aria-label="How tips are laid out"]` "On ropes" / "No ropes"
- the search `.dpt-inpwrap` (icon + `input[aria-label="Search tips"][placeholder="Search names and notes"]`, `maxLength=100`; only when `canSearch`)
- `button.dpt-csv` "CSV" with the download icon, plus today's status line `p[role=status]` under the bar

The bar shows even with no tips (reference). A filter tap → `setFilter`; a rope tap writes the mode and buzzes 6 ms (Home's haptics helper).

- [ ] **Step 1: Failing unit tests:** `tipsChips` order, labels and counts; null totals → null counts; `readRopeMode` default true, stored false → false.
- [ ] **Step 2:** UNIT → fail. **Step 3: Implement.** **Step 4:** UNIT; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone bar: each chip lists what its count says`: tips seeded as Task 2's mix; for each chip, the count equals the number of cards after tapping it (`.dpt-card` count, waiting for the list).
  - `@alone bar: search finds a note's words`: type "patience" → one card; type "zzz" → "Nothing matches".
  - `@alone bar: CSV downloads`: `page.waitForEvent('download')` on "CSV" → file name starts `tipme-tips-`; status line "Downloaded.…".
  - `@alone bar: the layout choice is remembered`: "No ropes" → `.dpt-wall` visible; reload → still the wall.
- [ ] **Step 6:** E2E BUILD; E2E `@alone bar` → pass. **Step 7: Commit** `feat(web): poster Tips filter bar — counted chips, ropes or wall, search and CSV`.

### Task 5: Feed — ropes with physics, the wall, states, Load more, live (Builder A)

**Files:** `tips/tips-feed.tsx`, `tips/tip-card.tsx`, `lib/tip-ropes.ts`, `apps/web/test/tip-ropes.test.mjs`, `lib/poster-tips.ts`, CSS, spec.

**Interfaces** (`lib/tip-ropes.ts`, pure, ported from `drawRopes` 1399–1434 and the swing loop 1437–1460 with the same constants):

- `rr(i: number, k: number): number` (1380)
- `ropeColumns(width: number): number`: phone `< 620` → 2, else `max(3, min(5, floor(width / 270)))`
- `layoutRow(cards: { x: number; w: number; h: number; i: number }[], rowWidth: number, rowIndex: number, phone: boolean): { path: string; front: string; cards: { top: number; lean: number; len: number; g: number; ph: number }[]; marginTop: number }` (funicular sag, anchors, wire clips, `GRIP = 28`)
- `stepSwing(s: SwingState[], dt: number, t: number, scrollV: number): void` (k = 9.8·180/len, damping 2·.55·√k, breeze, scroll pull, ±70° clamp, 2 substeps)
- `smoothScroll(prev: number, inst: number, dt: number): number`

**Card** (`tip-card.tsx`): `button.dpt-card` with `--r` tilt from `[-2.4, 1.6, -1, 2.6, -1.8, .8]`.

- With a `note`: paper `.dpt-note`
  - `span.a` amount `<Money minor={gross}>` + "Checking" tag when confirming
  - `q` the note (DM Serif)
  - `small` "— Who · when"
- Without: black `.dpt-pill` "<b>₦X</b> from Who" + `span` when + tag

Labels:

- `when()` is ported from 1016–1021 on Lagos time (`lib/lagos-time`).
- `who` = `supporterLabel ?? 'Anonymous supporter'` on pills and the sheet, `'Anonymous'` on note bylines (reference 1011, 1373).
- Declined / Expired red tags (F5).
- `aria-label` "₦X tip from Who, when".

**Feed:**

- `ropes` mode → `.dpt-ropes` of `.dpt-rrow` rows with two `svg.dpt-ropesvg` (back, front). Laid out after mount and on resize (180 ms debounce), with one rAF swing loop (stops on hidden, unmount, reduced motion, lite).
- `wall` mode → `.dpt-wall` columns.
- "Load more" pill (`showMore`) when `next`.
- `none` → `.dpt-empty`: heart SVG, "No tips yet", "Share your link or put your QR where people can see it.", `Pill` "Share my link" (`use-share-link.ts`).
- `nomatch` → `.dpt-empty` on card "Nothing matches" / "Try another filter or search.".
- Live: today's in-place refresh; otherwise `Pill` "New tips: show" above the feed (`showNewTips`); "Couldn’t refresh" line kept.

- [ ] **Step 1: Failing unit tests** (`tip-ropes.test.mjs`):
  - `ropeColumns` at 390 / 800 / 1440 → 2 / 3 / 5
  - `layoutRow`: the card nearer the middle hangs lowest for equal weights; a heavier card sags more; anchors stay at both ends; `top = y + 28`
  - `stepSwing`: a displaced card returns towards 0 and never exceeds 70°; zero input stays 0 without breeze (`t` with `sin=0`)
  - `when()` buckets (just now, N min ago, Today, Yesterday, date)
- [ ] **Step 2:** UNIT → fail. **Step 3: Implement.** **Step 4:** UNIT; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone feed: notes hang as paper, the rest as black pills`: mix → `.dpt-note` count = tips with a note, `.dpt-pill` the rest; ropes SVG paths present (`.dpt-ropesvg path` > 0).
  - `@alone feed: a hidden note becomes a pill`: hide the note through `POST /v1/me/tips/<id>/message/hide` → reload → that card is a pill and the tape lacks the words.
  - `@alone feed: Load more brings the next 33`: seed 35 tips (`sql` insert helper as the existing tips specs do) → 33 cards; Load more → 35.
  - `@alone feed: a new tip appears live on the first page`: `tipAsVisitor` while on the page → card count +1 without reload.
  - `@alone feed: a new account shows No tips yet and Share my link`.
- [ ] **Step 6:** E2E BUILD; E2E `@alone feed` → pass. **Step 7: Commit** `feat(web): poster Tips feed — notes on ropes with physics, the wall, Load more and live tips`.

### Task 7: Tip sheet and the tip link (Builder B, lane 7, after merging Task 2 into A and A back into B)

**Files:** `tips/tip-sheet.tsx`, `lib/poster-tip-sheet.ts`, `apps/web/test/poster-tip-sheet.test.mjs`, `dashboard-poster-tips-sheet.css`, spec (own `describe` block at the end of the file).

**Interfaces:**

- `tipSteps(state: TipState): { label: string; small: string; on: boolean }[]`
  - `paid`: Tip sent ✓ / Checked "Payment confirmed" ✓ / In your balance "Ready to withdraw" ✓
  - `confirming`: Tip sent ✓ / Being checked "Usually a few minutes" off / In your balance "Once it clears" off
  - `failed`, `cancelled`: Tip sent ✓ / Declined or Expired (red) / no third step
  - The first step's `small` is `when(at)`, filled by the sheet.
- `sheetRows(tip: MyTipDetail, fee: FeeLine): { label: string; value: string }[]` → You keep (net) / fee label (F9) / When / Came from (`campaignName ?? 'Your page'`) / For (purpose, when set) / Reference (`…tail`, when set)

`TipSheet({ tipId, onClose })`: `PosterSheet` title "Tip", class `dpt-sheet`. It contains:

- `.dpt-tamt`: "Who tipped you", 64px `<Money minor={gross}>`, status tag
- the note on clipped `NotePaper` (when `message`), or today's hidden/reported line
- `MessageControls` (F7)
- `dl.dpt-kv` rows
- `.dpt-steps` card
- today's fine print (`copy.tipFineNote`, partner-confirmed line)
- ghost `Pill` "Something wrong with this tip?" → `/dashboard/help` (F8)

The sheet reads `/v1/me/tips/<id>` (`usePanel`, `live: ['tips.changed']`). A 404 closes the sheet and shows Withdraw's toast "We couldn’t find that tip".

Light root tokens on `.dpt .dpt-sheet` (`--bg #f4f2ee`, `--fg #0b0b0b`, `--sub #45423d`, `--mute #77736c`, `--line rgba(11,11,11,.12)`, `--chip #e8e5df`, `--card #fff`). Dark under `.dps[data-theme='dark'] .dpt .dpt-sheet` (37: `#0b0b0b`, `#fff`, `#c9c6c0`, `#8f8b85`, `rgba(255,255,255,.12)`, `#262626`, card `#171717`). The paper note stays `#FFFDF9`/`#0b0b0b` in both.

- [ ] **Step 1: Failing unit tests:** `tipSteps` per state; `sheetRows` (campaign null → "Your page"; no purpose → no For row; reference tail shown with the ellipsis).
- [ ] **Step 2:** UNIT → fail. **Step 3: Implement.** **Step 4:** UNIT; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone sheet: tapping a card opens the tip`: dialog "Tip" with the amount, "You keep", the note on paper; URL `/dashboard/tips/<id>`; Esc closes → URL `/dashboard/tips`, the feed still there (no navigation: a `window.__mark` set before survives).
  - `@alone sheet: a tip link opens the feed with the sheet`: `goto('/dashboard/tips/<id>')` → `.dpt` and the dialog.
  - `@alone sheet: an unknown tip says so`: `goto('/dashboard/tips/00000000-0000-0000-0000-000000000000')` → feed + "We couldn’t find that tip".
  - `@alone sheet: hide the note from the sheet`: "Hide" → the hidden line; close → that card is a pill.
  - `@alone sheet: dark sheet`: `colorScheme: 'dark'` → the dialog's computed background is `rgb(11, 11, 11)`, and `main.dps` still `data-scene="lilac"`.
- [ ] **Step 6:** E2E BUILD (lane 7); E2E `@alone sheet` → pass. **Step 7: Commit** `feat(web): poster Tips sheet — the tip, its note, fee, steps and the tip link`.

### Task 6: Offline, reduced motion, lite, keyboard, targets (Builder A, after the second MERGE B)

**Files:** the tips components, both tips CSS sheets, `lib/poster-tips.ts`, unit tests, spec.

**Interfaces:**

- Offline (`useOnline()`):
  - `Banner` "You’re offline. Showing what we last had." under the heading
  - CSV and Load more disabled with reason "Try again when you’re back online" (Home's `Pill` `reason` pattern)
  - last data stays
- Reduced motion: every `animation`/`transition` in both sheets is stopped (tape track, tag dot blink, hover tilt and scale, card drop, sheet slide). No swing loop; cards hang at their lean. Count shows final.
- Lite: no swing loop.
- E2E-only frame counter: `window.__tmRopeFrames` increments per swing step when `process.env.NEXT_PUBLIC_E2E === '1'` (check the existing e2e flag name in `scripts/build-e2e.mjs` first and use that).
- Focus: `outline: 3px solid #7A32F9; outline-offset: 4px` on lilac and in the light sheet; `#fff` in the dark sheet.

- [ ] **Step 1: Failing tests:**
  - CSS `reduced motion stops every animation in both tips sheets`
  - `every .dpt interactive class has min-height ≥ 44px` (`.dpt-chipbtn`, `.dpt-seg button`, `.dpt-csv`, `.dpt-more`, `.dpt-card`, sheet close)
- [ ] **Step 2:** UNIT → fail. **Step 3: Implement.** **Step 4:** UNIT; LINT; TYPES.
- [ ] **Step 5: E2E:**
  - `@alone offline: CSV and Load more say why`
  - `@alone motion: reduced motion hangs the cards still`: `__tmRopeFrames` stays 0 over 1 s
  - `@alone lite: no swing`: `?lite=1` → stays 0
  - `@alone motion: the loop stops off the page`: frames increase on Tips, then after going to Home stay fixed over 1 s
  - `@alone keyboard`: Tab reaches chips, segment, search, CSV, first card with a visible outline; Enter opens the sheet; Esc returns focus to that card
  - `@alone targets`: every visible control in `.dpt` and the sheet ≥ 44×44 at 390 and 1440; no sideways scroll at 390; the last card clears the tab bar
- [ ] **Step 6:** E2E BUILD; E2E those greps → pass. **Step 7: Commit** `feat(web): poster Tips offline, reduced motion, lite, keyboard and 44px targets`.

### Task 8: Fidelity check light + dark, fix loop, verification (Builder A)

**Files:** spec (opt-in capture test, no pixel assertions), any file a fix needs (in its owning task's files with its tests), this plan (append "Fidelity report").

- [ ] **Step 1: Capture.** `@alone fidelity shots` runs only with `FIDELITY_SHOTS=1`.
  - Data: a recipient with 12 tips (6 with notes, 3 anonymous, 1 confirming).
  - Shots, in light and dark (`colorScheme`), at 390×844 and 1440×900, saved to `/private/tmp/claude-502/s/255453467945/scratchpad/tips-v1/` as `app-{ropes,wall,sheet,nomatch,empty}-{phone,desktop}{,-dark}{,-full}.png`, matching the reference names in `ref-tips/`:
    - ropes (fold + full)
    - wall (full)
    - the sheet open
    - "Being checked" with no match
    - a new account (full)
- [ ] **Step 2: Fix loop.** Put each app shot beside its reference shot and walk the diff table row by row: spacing, sizes, weights, colours, radii, tilt, rope sag, row overlap, phone 2-up, sheet in dark. Fix every row not closed, with tests; re-shoot. At most three rounds.
- [ ] **Step 3:** Append "Fidelity report":
  - each diff row, closed or open with reason
  - deliberate deviations: 44px raises, F1–F10
  - data differences between the sample and the test account
- [ ] **Step 4: Whole-branch checks, one heavy builder at a time:**
  - UNIT every file this plan touched plus `crisp-text`, `money-font`, `route-css`, `shown-page`, `dashboard-poster-shell-css`
  - TYPES; LINT
  - INTEGRATION `dashboard-api.test.mjs`
  - E2E the whole new spec, then burn-in:

    ```
    cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-tips && E2E_LANE=6 TIPME_TEST_DATABASE=tipme_test_lane6 E2E_ALONE=1 pnpm exec playwright test tests/e2e/dashboard-poster-tips.spec.ts --repeat-each=5 --retries=0 --workers=1
    ```

  - E2E TODAY the tips specs (switch off)
  - `dashboard-poster-home.spec.ts` and `dashboard-poster-withdraw.spec.ts` → pass
  - `preload-warnings.spec.ts` → pass
  - OPENAPI `--check` → exit 0
  - `node --test scripts/*.test.mjs` → pass
  - Provider-name grep of `apps/web/.next/static` as the Withdraw plan's Task 8
- [ ] **Step 5: Commit** `docs(plan): dashboard Tips fidelity report` (do not push; report every command with pass/fail).
