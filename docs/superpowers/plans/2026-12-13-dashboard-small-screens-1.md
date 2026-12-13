# Dashboard small screens, batch 1 (What's new, Get help, Notifications, 404): high-fidelity remake — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With the `dashboard_poster` switch on, four small screens match `reference/every-screen.html` at 1440×900 and 390×844, in light and dark, on real data:

- `/dashboard/whats-new` (`#/news`)
- `/dashboard/help` (`#/help`)
- the notifications sheet opened from the bell (`notifSheet`)
- the in-dashboard 404 (`SCREENS.lost`)

With the switch off, every one of them renders exactly today's DOM. The owner approves these four as **one batch** (13 Dec 2026).

**Architecture:**

- **Routing.** `whats-new/page.tsx` and `help/page.tsx` read the switch on the server (`getDashboardPosterOn()`, as `withdraw/page.tsx` does) and render the poster view or today's view.
- **404.** A new catch-all `app/dashboard/[...missing]/page.tsx` calls `notFound()`, and a new `app/dashboard/not-found.tsx` renders `PosterLost` (switch on) or today's `QuietScreen` content (switch off). Both render inside the dashboard layout, so the shell and its CSS load. The site-wide `app/not-found.tsx` (public pages, missing handles) is not touched.
- **Notifications.** `NotificationBell` keeps all its logic: the reads, mark-read, popups, sound, announcer, recovery-email hint and toast. It gains a `variant="poster"` prop that renders its panel as a `PosterSheet` with the reference's `.nitem` rows. The poster frame passes the variant.
- **Shared code.** Today's data and behaviour move into hooks both views call: `useWhatsNew` list loading and `useHelp`. The posters are presentation only. Pure words live in unit-tested `lib/poster-*.ts`.

**Tech Stack:** Next.js App Router (client views in the existing shell), plain CSS (four new sheets, each with its own prefix), SVG ropes (the Tips rope module), `node --test` unit tests, Playwright e2e (behaviour only). **No API change, no migration, no OpenAPI change.**

**Spec:** `.claude/skills/tipme-dashboard/`:

- `SKILL.md` (12 Dec TYPE RULE)
- `DESIGN.md` §5 scene table, §10 states, §11 voice
- `COMPONENTS.md` (`lhd` head, tape, stamps, paper on ropes, sheets, rows, tags)
- `MOTION.md` (rope swing; §9 reduced motion and lite)
- `SCREENS.md` §11 What's new, §12 Get help, §13 Notifications, and the 12 Dec update (`#/news`, `#/help`, the 404)

**Visual source of truth: `reference/every-screen.html`** (default `html.ltype`). Line numbers:

- What's new: `SCREENS.news` 1741–1746; `docRope` 1692–1700; `drawRopes` call 1841; scene map 1833 (`news: 'purple'`).
- Get help: `HELP` + `SCREENS.help` 1747–1761; handlers `helptype` 1935, `sendhelp` 1936; `.hstamps` 787–789.
- 404: `SCREENS.lost` 1821–1823; router fallback 1828.
- Notifications: `notifSheet` 1911–1916; `.nitem` CSS 368–375; bell button 828.
- Shared: `lhd`/`ltape`/`lstamp` 1279–1281; `.lword` 572, ltype 804; `.head` 436–437; `.lhi` 512, ltype 808; `.empty` 231; `.sheet` 256–266; `details` rows 1758; dark tokens 37, 91.

Target shots (light and dark, phone and desktop, with `-full` page captures) are in `/private/tmp/claude-502/s/255453467945/scratchpad/ref-small1/`:

- `ref-news-*`
- `ref-help-*` and `ref-help-open-*` ("A withdrawal" chosen)
- `ref-lost-*`
- `ref-notifs-*` (sheet over Home)

**Pattern:** the Tips remake on `feat/dashboard-poster-tips` (`docs/superpowers/plans/2026-12-13-dashboard-tips-fidelity.md`). It provides:

- `setPosterSwitch` in `tests/e2e/poster-switch.ts`
- `PosterSheet`, `Chip`, `Pill`, `Stamp`, `Tape`, `NotePaper`, `PosterSticker`, `Banner`
- `lib/tip-ropes.ts` and the Tips rope feed (reuse for What's new's rope)
- the dark sheet tokens pattern (`.dps[data-theme='dark'] .dpt .dpt-sheet`)
- `DARK_READY` / `themeFor` / `sceneFor` in `lib/dashboard-nav.ts`

---

## Section-by-section diff

| #   | Screen        | Reference                                                                                                                                                                                                                                  | Today                                                                                                   | Task           |
| --- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | -------------- |
| 1   | What's new    | Purple scene. Chip = newest entry's date. `.lhi` "What’s new." Giant `.lword` "Ropes." (the newest entry's short headline). `.lsay` "**N updates** lately. The newest: …". Bell sticker.                                                   | `h1` "What’s new", entries grouped by day.                                                              | 2 (S1)         |
| 2   | What's new    | Black tape: "**New** Title" items, ♥ between.                                                                                                                                                                                              | —                                                                                                       | 2              |
| 3   | What's new    | Entries as paper cards clipped to ropes (`docRope`, 3 per row on desktop, 1 under 620px): small "NEW · 12 December 2026", serif `h3` title, `p` two lines. Tags New / Pro / Fixed.                                                         | `<li>` line + "Pro" badge.                                                                              | 2 (S2)         |
| 4   | What's new    | (none shown)                                                                                                                                                                                                                               | Skeleton, error slip, "Nothing new yet" empty; opening marks entries seen.                              | 2 (kept)       |
| 5   | Get help      | Base scene. `.head`: `.lhi` "We’ve got you." (44–80px), sub "Real people answer." + Pro tag "Pro requests are answered first" (plain sentence when not Pro). Heart sticker.                                                                | `h1` "Get help", `proLine` paragraph.                                                                   | 3              |
| 6   | Get help      | "What do you need help with?" + four big `lstamp` buttons (A withdrawal, A tip, My account, Something else), alternating black/white tilt, pressed = purple scaled 1.08.                                                                   | `<select>` of six topics.                                                                               | 3 (S3)         |
| 7   | Get help      | Picking one opens a card "Tell us what happened": "Which one?" chips of the 3 latest tips or withdrawals, textarea "A sentence or two is enough.", purple "Send to TipMe support" with mail icon. Empty send shakes the textarea.          | Textarea with counter, hint, errors, "Send to TipMe support".                                           | 3 (S4)         |
| 8   | Get help      | Two cards side by side: **Your requests** rows (topic bold, first line · date, tag Solved green / Open amber with dot; "None yet.") and **Quick answers** (`details` rows with +).                                                         | Plain list "topic · date · Waiting/Closed"; email line.                                                 | 3 (S5, S6, S7) |
| 9   | Get help      | Sent: toast "Sent. A real person will reply by email." and the request appears on top.                                                                                                                                                     | Status line "Sent. TipMe support will reply by email." and reload.                                      | 3              |
| 10  | Notifications | Sheet "Notifications": `.nitem` rows with a black 38px icon tile, bold line, one line, time; unread rows tinted `--pl`. Bell shows a dot badge.                                                                                            | Dropdown panel: title, body, optional link; count badge; recovery-email hint; "Nothing yet."            | 5 (S8, S9)     |
| 11  | 404           | Base scene. `lhd`: chip "404", `.lhi` "We can’t find that page.", giant "Lost.", `.lsay` "The link may be old. Your money and your tips are _right where you left them_.", purple "Go home" (60px) + black ghost "My tips". Heart sticker. | Unknown `/dashboard/*` paths fall through to the site 404 ("We can’t find that page." + "Go to TipMe"). | 4              |
| 12  | Dark          | News: the purple page is unchanged; tab bar `#1d1d1d`. Help and 404: base turns black (root dark tokens, cards `#171717`). Notifications sheet: black.                                                                                     | Light only.                                                                                             | 1, 2, 3, 4, 5  |
| 13  | Motion        | Rope swing (news), `rl`/`rv` entrances, stamp press spring, textarea shake. Reduced motion and lite: still.                                                                                                                                | n/a                                                                                                     | 2, 3, 6        |

## Flags for the owner (no real data or feature behind it)

Each one is built as noted, with a one-line `// Not shown: <reason> (plan flag Sn)` code comment. None invents a fact or a number.

- **S1 The giant word on What's new.** The reference shows a short hand-written headline ("Ropes."). Changelog entries have one `line` only, with no short headline. Built: the giant word is left out, and the head is chip (newest `liveOn` date) + "What’s new." + sentence "**N updates** lately. The newest: {line}". Question: add a short-headline field to changelog entries in Ops?
- **S2 Entry title, body and "Fixed" tag.** The reference cards have a title, a two-line body and New / Pro / Fixed tags. Entries have one `line` and a `pro` flag. Built: the card's `h3` is the line, there is no body, and the tag is "Pro" when `pro`, else "New". Question: add title, body and kind (new / fixed) to entries?
- **S3 Four help topics, not six.** The reference has four stamps. Today's API takes six topics (`withdrawal`, `tip`, `page`, `account`, `pro`, `other`). Built: the four reference stamps map to `withdrawal`, `tip`, `account`, `other`. "My page" and "TipMe Pro" requests go under "Something else" or "My account". The API is unchanged. Question: keep four, or add "My page" and "TipMe Pro" stamps?
- **S4 "Which one?" picker.** A support request can't carry a tip or withdrawal id. Built: left out. Question: add an optional `ref` to support requests so staff see which one?
- **S5 Request first line.** `MySupportRequest` has no body text. Built: rows show the topic and date only. Question: return the first line of the body?
- **S6 Request status words.** The reference uses Open / Waiting on you / Solved. The API has `waiting` / `closed`. Built: today's words ("Waiting" amber with dot, "Closed" green), in the reference's tags.
- **S7 Quick answers.** The reference's answers include facts TipMe can't promise:
  - "from abroad": naira only
  - "95% / 97%": fees are admin-set
  - "₦2,000": the minimum is admin-set
  - "change it 3 times": verify in code
  - "about 30 minutes": an open owner question

  Built: only answers backed by live data or code. The keep % comes from `usePlanFees`, and the smallest tip from the live minimum. Each answer is verified in code, and any answer that can't be verified is left out and listed in the report. Question: which quick answers do you want, and what's the withdrawal-speed wording?

- **S8 "Tap a money notification opens its moment at the landing beat".** There is no moment replay. Built: a row is a link when `notificationLink(kind)` gives one, otherwise plain.
- **S9 Notification kinds.** The reference shows tip, withdrawal, report and new-feature icons. Built: an icon per real kind (heart for tip, withdraw for withdrawal or payout, cal for report, news for changelog, help for support, bell for anything else). Text is the API's `title` and `body`; time is from `createdAt`.
- **S10 Reply received (Help).** The reference shows a purple dot and banner when support replies. Replies go by email and the API has no reply state. Built: left out.

## Global Constraints

- **Type (SKILL.md TYPE RULE, `html.ltype` 803–811):**
  - `.lhi`: Manrope 500 `clamp(32px,4vw,54px)` −.04em. On Help the inline override is `clamp(44px,5.4vw,80px)`.
  - `.lword`: Manrope 500 −.065em lh .86, no extrusion. What's new uses `clamp(56px,11vw,170px)` if S1 is answered.
  - `.lsay`: 500 `clamp(23px,2.5vw,36px)`; `em` is `--hl` 700.
  - Paper card titles: DM Serif Display. Everything else: Manrope. No Aa switch.
- **OWNER OVERRIDE (12 Dec 2026, "the reference wins"):** the reference's sub-13px sizes stay through the poster exemption.
  - Add the four new sheets to `EXEMPT_SHEETS` in `apps/web/test/crisp-text.test.mjs` (one regex each, same comment).
  - Add the new component folders to `POSTER_MANROPE` in `apps/web/test/money-font.test.mjs`.
  - Never widen either beyond those names.
- **Scenes:** `sceneFor('/dashboard/whats-new')` → `'purple'`. Help and the 404 have no scene (base).
- **Dark:**
  - `DARK_READY` gains `/dashboard/whats-new` and `/dashboard/help`.
  - The 404 path is unknown by definition, so `PosterLost` opts in through a small frame context, `useDarkReadyPage()`, which the shell's `themeFor` honours.
  - The notifications sheet follows the frame's theme; it is black only on a page that is dark-ready.
  - Sheets set light root tokens, and dark ones under `.dps[data-theme='dark'] …`, as the Tips sheet does.
  - Update `apps/web/test/dashboard-nav.test.mjs` and the Home e2e theme test: News and Help turn dark; Settings stays light.
- **CSS:** one sheet and prefix per screen, every selector starting with the prefix or with `.dps[data-theme='dark'] <prefix>`:
  - `dashboard-poster-news.css` `.dpn`
  - `dashboard-poster-help.css` `.dph`
  - `dashboard-poster-lost.css` `.dpl`
  - `dashboard-poster-notifs.css` `.dpnt`

  All four are imported only by `apps/web/src/app/dashboard/layout.tsx`. Add a `dashboard-poster-<name>-css.test.mjs` scope test per sheet, copying `dashboard-poster-withdraw-css.test.mjs`.

- **Targets:** every interactive target ≥ 44×44px at 390 and 1440. That includes the stamps, the `details` summaries (44px rows), the sheet close button and the notification rows.
- **Data and behaviour kept:**
  - **What's new:** `/v1/me/whats-new`; 404 → empty; `markSeen(newestLiveAt)` when `unseen > 0`; `groupByDay` is no longer used by the poster but stays for today's view.
  - **Help:** `/v1/me/support` GET and POST `{ topic, body }`; `SUPPORT_BODY_LIMIT` counter and errors (`SUPPORT_TOO_MANY_OPEN` words); the "don't include card numbers or codes" hint; the mailto line.
  - **Bell:** everything in `notification-bell.tsx` except its markup.
- **Copy:** never name a payment provider; never imply regulatory approval; no response-time promise on Help (owner ruling 7).
- **Switch:** `dashboard_poster` stays `default: false`. Off means today's DOM on all four. Task 1 pins this with today's specs: `whats-new.spec.ts`, `notifications.spec.ts` and any help or support spec (`ls tests/e2e | grep -iE "help|support"`).
- **Unit-tested TS** under `lib/` uses relative imports with `.ts`, never `@/`.
- **Tests:**
  - Unit: `apps/web/test/*.test.mjs`.
  - E2E: only in the new `tests/e2e/dashboard-poster-small1.spec.ts`. Use `test.describe.configure({ mode: 'serial' })`; every title starts `@alone <screen>:`; call `setPosterSwitch()`. Behaviour only, **no screenshot assertions**. Any test routing `**/v1/me/**` answers `/v1/me/events` with 204.
- **Machine:** at most 2 heavy builders (16 GB Mac); never a local full suite.
  - **Builder A:** `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-small1`, lane 6.
  - **Builder B:** `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-small1-b`, lane 7.
  - Never lane 9.
- **Commits:** at least one per task, ending with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Don't push from a task.

### Commands (copy-paste ready)

`<W>` is **A** = `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-small1` (lane 6) or **B** = `/Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-small1-b` (lane 7). `<N>` is the lane.

- **SETUP:** `cd <W> && pnpm install --frozen-lockfile`
- **WORKTREE B (once, before Task 5):**

  ```
  cd /Users/dev/Workspace/SynqHQ/Tipme && git worktree add .claude/worktrees/dashboard-small1-b -b feat/dashboard-poster-small1-b feat/dashboard-poster-small1 && cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-small1-b && pnpm install --frozen-lockfile
  ```

- **UNIT `<file>`:** `cd <W>/apps/web && node --test test/<file>` → `# fail 0`
- **LINT `<files>`:** `cd <W> && pnpm --filter @tipme/web exec eslint <files>` → no output
- **TYPES:** `cd <W> && pnpm --filter @tipme/web typecheck` → exit 0
- **E2E BUILD:** `cd <W> && E2E_LANE=<N> node scripts/build-e2e.mjs && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> node scripts/prepare-e2e-database.mjs`
- **E2E `<grep>`:** `cd <W> && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> E2E_ALONE=1 pnpm exec node scripts/run-e2e.mjs tests/e2e/dashboard-poster-small1.spec.ts -g "<grep>"` → all passed
- **E2E TODAY `<spec>` (switch off):** `cd <W> && E2E_LANE=<N> TIPME_TEST_DATABASE=tipme_test_lane<N> pnpm exec node scripts/run-e2e.mjs tests/e2e/<spec>` → all passed
- **MERGE B (Builder A):**

  ```
  cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-small1 && git merge --no-ff feat/dashboard-poster-small1-b -m "merge: notifications sheet and Get help" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

- **OPENAPI (before any push):** `cd <W> && pnpm api:openapi --check` → up to date

### Order and parallel work

| Task                                                                 | Builder | Lane | Depends on                | Parallel with |
| -------------------------------------------------------------------- | ------- | ---- | ------------------------- | ------------- |
| 1 Foundation: routing, 404 catch-all, scenes, dark, CSS sheets, spec | A       | 6    | —                         | 5             |
| 5 Notifications sheet (bell `variant="poster"`)                      | B       | 7    | — (worktree B off Task 0) | 1, 2          |
| 2 What's new poster                                                  | A       | 6    | 1                         | 5, 3          |
| 3 Get help poster                                                    | B       | 7    | 1 (B merges A after 1), 5 | 2, 4          |
| 4 404 "Lost."                                                        | A       | 6    | 1                         | 3             |
| MERGE B into A                                                       | A       | —    | 2, 3, 4, 5                | —             |
| 6 Fidelity check light + dark, fix loop, verification                | A       | 6    | merge                     | —             |

Files are disjoint:

- **A owns:**
  - `app/dashboard/whats-new/*`, `app/dashboard/[...missing]/page.tsx`, `app/dashboard/not-found.tsx`
  - `components/dashboard-poster/news/*`, `components/dashboard-poster/lost/*`
  - `lib/poster-news.ts`
  - `dashboard-poster-news.css`, `dashboard-poster-lost.css`
  - `lib/dashboard-nav.ts`, `poster-frame.tsx` (dark opt-in context)
- **B owns:**
  - `components/dashboard/notification-bell.tsx`
  - `components/dashboard-poster/notifs/*`, `app/dashboard/help/*`, `components/dashboard-poster/help/*`
  - `lib/poster-help.ts`, `lib/poster-notifs.ts`
  - `dashboard-poster-notifs.css`, `dashboard-poster-help.css`
- **Shared, one line each:** `layout.tsx` CSS imports and the two exemption tests. B adds only its own lines, and A resolves the trivial conflict at the merge.
- **Help routing:** `help/page.tsx` switch routing is B's (Task 3), not Task 1's.

## Review Focus

1. **Switch off is today's.** What's new, Help, the bell panel and unknown dashboard paths are unchanged, and today's `whats-new.spec.ts` and `notifications.spec.ts` pass with the switch off. Pinned in Task 1 (routing) and Task 5 (bell).
2. **The bell keeps every behaviour.** Opening the sheet marks unread as read (one POST with the ids). Popups, sound and the announcer still fire on a new tip. The recovery-email hint shows when needed. Pinned in Task 5 e2e (unread tint → read after open; badge clears).
3. **What's new still marks seen.** Opening the poster page calls `/v1/me/whats-new/seen` with the newest `liveAt` when `unseen > 0`, and the nav dot clears. Pinned in Task 2.
4. **Help sends and refuses the same way.** An empty send shakes and doesn't POST. Over the limit shows today's words. A fourth open request shows "You have 3 requests waiting…". A sent request appears on top. Pinned in Task 3.
5. **The 404 doesn't shadow real routes.** Every existing `/dashboard/*` route still renders, `/dashboard/tips/<id>` still opens a tip, and public 404s (`/@nobody`) still use the site page. Pinned in Task 4.

---

### Task 1: Foundation (Builder A)

**Files:**

- Modify: `apps/web/src/app/dashboard/whats-new/page.tsx`, `apps/web/src/lib/dashboard-nav.ts`, `apps/web/src/app/dashboard/poster-frame.tsx`, `apps/web/src/app/dashboard/dashboard-shell.tsx`, `apps/web/src/app/dashboard/layout.tsx`, `apps/web/test/{crisp-text,money-font,dashboard-nav}.test.mjs`, `tests/e2e/dashboard-poster-home.spec.ts`
- Create:
  - `apps/web/src/app/dashboard/whats-new/use-whats-new-list.ts` (today's list loading and `markSeen`, moved verbatim)
  - `apps/web/src/components/dashboard-poster/news/poster-news.tsx` (stub)
  - `apps/web/src/app/dashboard/[...missing]/page.tsx`, `apps/web/src/app/dashboard/not-found.tsx`
  - `apps/web/src/components/dashboard-poster/lost/poster-lost.tsx` (stub)
  - the four CSS sheets (empty except a header comment)
  - `apps/web/test/dashboard-poster-{news,lost}-css.test.mjs`
  - `tests/e2e/dashboard-poster-small1.spec.ts`

**Interfaces:**

- Produces:
  - `useWhatsNewList(): { list: WhatsNewList | null | 'error' }` (it calls `markSeen` itself, exactly as today)
  - `PosterNews` (no props)
  - `PosterLost` (no props)
  - `useDarkReadyPage(): void` (frame context; makes `themeFor` return the chosen theme on the current page)
  - `sceneFor('/dashboard/whats-new') === 'purple'`
  - `DARK_READY` includes `/dashboard/whats-new` and `/dashboard/help`

- [ ] **Step 1: Failing unit tests.**
  - `dashboard-nav.test.mjs`: themeFor dark for `/dashboard/whats-new` and `/dashboard/help`; light for `/dashboard/settings`; `sceneFor('/dashboard/whats-new') === 'purple'`; `sceneFor('/dashboard/help') === null`.
  - The two css scope tests: every selector starts `.dpn` / `.dpl` or with the dark-frame prefix.
  - `crisp-text`: the four sheets are exempt.
- [ ] **Step 2: Run them.** UNIT → fail for the right reason.
- [ ] **Step 3: Implement.**
  - Routing: `whats-new/page.tsx` renders `PosterNews` when the switch is on, otherwise today's view.
  - Move the list loading into `use-whats-new-list.ts`; today's view calls it, with the same DOM.
  - The catch-all and `not-found.tsx`: switch on → `PosterLost`, off → today's `QuietScreen` copy and "Go to TipMe".
  - `DARK_READY` and `sceneFor` changes; the `useDarkReadyPage` context.
  - The CSS imports in `layout.tsx`.
- [ ] **Step 4: Unit and lint pass.** UNIT (the four files), LINT, TYPES.
- [ ] **Step 5: E2E (switch on/off).** Write `@alone frame:` tests:
  - switch on: `/dashboard/whats-new` has `main.dps[data-scene="purple"]` and the stub; `/dashboard/nope` shows the stub inside the frame (tab bar visible).
  - switch off: `/dashboard/nope` shows today's "We can’t find that page." and "Go to TipMe".
  - Home theme test: News and Help dark, Settings light.

  E2E BUILD (lane 6); E2E `@alone frame`; E2E TODAY `whats-new.spec.ts` → pass.

- [ ] **Step 6: Commit** `feat(web): small screens foundation — routing, 404 in the frame, scenes, dark, sheets`.

### Task 2: What's new poster (Builder A)

**Files:** `components/dashboard-poster/news/{poster-news,news-rope}.tsx`, `lib/poster-news.ts`, `dashboard-poster-news.css`, `apps/web/test/poster-news.test.mjs`, the e2e spec.

**Interfaces:**

- Consumes:
  - `useWhatsNewList()` (Task 1)
  - `lib/tip-ropes.ts` (`ropeColumns`, `layoutRow`, `stepSwing`, `GRIP`)
  - `Chip`, `Tape`, `PosterSticker`
- Produces:
  - `newsHead(entries: WhatsNewEntry[]): { chip: string; count: number; newest: string } | null`
  - `newsTag(entry): 'Pro' | 'New'`
  - `newsDate(liveOn: string): string` ("12 December 2026")

- [ ] **Step 1: Failing unit tests.**
  - `newsDate('2026-12-12') === '12 December 2026'`
  - `newsTag({ pro: true }) === 'Pro'`, `newsTag({ pro: false }) === 'New'`
  - `newsHead([])` is null
  - `newsHead(two entries).count === 2`, with `newest` = the first entry's line and `chip` = `newsDate` of the first entry's `liveOn`
- [ ] **Step 2: Run them** → fail.
- [ ] **Step 3: Implement.**
  - **Head (ref 1743):** chip = newest date; `.lhi` "What’s new."; no giant word (S1); `.lsay` "<em>{count} update(s)</em> lately. The newest: {line}" (singular at 1); bell sticker top 5% right 6% rotate 10°.
  - **Tape (`ltape … 'gap'`):** "<b>{tag}</b> {line}" per entry.
  - **Rope:** `docRope` with 3 per row, 1 under 620px. Each paper card has `small` "{TAG} · {date}", serif `h3` {line}, no `p` (S2), and the rope swing from `lib/tip-ropes.ts`. It is still under reduced motion and lite, pauses off screen or hidden, and cleans up on unmount.
  - **States:** loading draws the head chip "What’s new." with no rope (no skeleton); error is the `dp-failed` block "That didn’t load." + Try again; empty is `.empty` "Nothing new yet" + "Updates to TipMe will show here."
  - Drop the reference's "Sample entries" line.
- [ ] **Step 4:** UNIT, LINT, TYPES pass.
- [ ] **Step 5: E2E `@alone news:`.**
  - Seed 2 published entries (one Pro) through the Ops changelog path `ops-changelog.spec.ts` uses, or SQL as `whats-new.spec.ts` does.
  - Assert the chip date, "2 updates", both lines on paper cards, a "Pro" tag, and the tape.
  - The seen call fires and the nav What's new dot clears.
  - Empty state with no entries.
  - E2E → pass.
- [ ] **Step 6: Commit** `feat(web): poster What's new — head, tape and entries on a rope`.

### Task 3: Get help poster (Builder B, after merging A's Task 1)

**Files:** `app/dashboard/help/{page.tsx,help-view.tsx,use-help.ts}`, `components/dashboard-poster/help/poster-help.tsx`, `lib/poster-help.ts`, `dashboard-poster-help.css`, `apps/web/test/{poster-help,dashboard-poster-help-css}.test.mjs`, the e2e spec.

**Interfaces:**

- Consumes:
  - `/v1/me/support` (GET and POST)
  - `SUPPORT_TOPIC_WORDS`, `SUPPORT_BODY_LIMIT`
  - `usePlanFees`, and the live minimum tip (find today's source: the public page settings or `/v1/me/page`)
- Produces:
  - `useHelp()`: today's state and submit, moved verbatim
  - `HELP_STAMPS: readonly { topic: SupportTopic; label: string; icon: NavIconName }[]`: withdrawal/'A withdrawal'/withdraw, tip/'A tip'/tips, account/'My account'/user, other/'Something else'/help
  - `requestTag(status): { word: 'Waiting' | 'Closed'; tone: 'warn' | 'ok' }`
  - `quickAnswers(input: { keepFree: number | null; keepPro: number | null; minTipMinor: bigint | null }): { q: string; a: string }[]`. Each answer comes only from verified facts, and one is omitted when its input is null (S7).

- [ ] **Step 1: Failing unit tests.**
  - `HELP_STAMPS` has exactly four, in the reference order.
  - `requestTag('waiting')` is `{ word: 'Waiting', tone: 'warn' }`.
  - `quickAnswers({ keepFree: 95, keepPro: 97, minTipMinor: 200000n })` includes "How much do I keep?" with 95% and 97%, and "What’s the smallest tip?" with ₦2,000.
  - With `keepFree: null` that answer is absent.
  - No answer mentions "abroad".
- [ ] **Step 2: Run them** → fail.
- [ ] **Step 3: Implement.**
  - Routing as in Task 1 (switch on → `PosterHelp`).
  - **Head (ref 1751):** `.head` with `.lhi` "We’ve got you." at `clamp(44px,5.4vw,80px)`; sub "Real people answer." plus the Pro tag (when `proLine` is not null, the tag shows "Pro requests are answered first"; otherwise the plain sentence "Pro requests are answered first."); heart sticker top −6px right 4% rotate 12°.
  - **Stamps:** `.h2` "What do you need help with?" and `.hstamps` with 4 `lstamp` buttons (`aria-pressed`, alternating `w`, icon span, `b` label). A second press closes the card. On open, focus moves to the textarea after 80ms.
  - **Card:** "Tell us what happened", textarea placeholder "A sentence or two is enough." (keep today's counter hint and limits), and the purple pill with the mail icon "Send to TipMe support" ("Sending…" while busy). An empty send adds `.shake`, focuses and doesn't POST. Errors use today's words. On success: toast "Sent. A real person will reply by email.", the card closes, the request list reloads.
  - **Grid of two cards:** Your requests (rows: `b` topic words, `small` date via `madeOn`; tag from `requestTag`; "None yet.") and Quick answers (`details` rows, `summary` with "+", 44px).
  - Keep the mailto line under the grid.
- [ ] **Step 4:** UNIT, LINT, TYPES pass.
- [ ] **Step 5: E2E `@alone help:`.**
  - Pick "A withdrawal" → the card opens and focuses the textarea.
  - An empty send makes no POST (count requests).
  - Send → the toast shows and the row "A withdrawal" appears with "Waiting".
  - With 3 open requests, a fourth send shows "You have 3 requests waiting…".
  - The Quick answers summary opens on Enter.
  - Switch off: today's `select` is present.

  E2E BUILD (lane 7); E2E → pass.

- [ ] **Step 6: Commit** `feat(web): poster Get help — stamps, the request card, your requests and quick answers`.

### Task 4: 404 "Lost." (Builder A)

**Files:** `components/dashboard-poster/lost/poster-lost.tsx`, `dashboard-poster-lost.css`, the e2e spec.

- [ ] **Step 1: Failing e2e `@alone lost:`.**
  - `/dashboard/nope` shows the chip "404", "We can’t find that page.", "Lost." and the sentence.
  - "Go home" goes to `/dashboard`; "My tips" goes to `/dashboard/tips`.
  - The tab bar is present on the phone.
  - `/dashboard/settings` and `/dashboard/tips` still render their pages.
  - `/@definitely-nobody-xyz` still shows today's site 404 ("We can’t find @…").
  - Dark: with the saved theme dark, `/dashboard/nope` has `data-theme="dark"`.
- [ ] **Step 2: Run it** → fail.
- [ ] **Step 3: Implement** (ref 1822). It uses `lhd` and calls `useDarkReadyPage()`. Go home is a purple 60px pill (padding 0 30px, 16px); My tips is a black ghost pill (`kk`). Heart sticker top 8% right 8% rotate −16°. HTTP status stays 404 (`notFound()`).
- [ ] **Step 4:** LINT, TYPES; E2E → pass.
- [ ] **Step 5: Commit** `feat(web): poster 404 — Lost., inside the dashboard`.

### Task 5: Notifications sheet (Builder B, from Task 0 — parallel with Task 1)

**Files:** `components/dashboard/notification-bell.tsx`, `components/dashboard-poster/notifs/notif-row.tsx`, `lib/poster-notifs.ts`, `dashboard-poster-notifs.css`, `apps/web/src/app/dashboard/dashboard-shell.tsx` (pass the variant in the poster branch only), `apps/web/test/{poster-notifs,dashboard-poster-notifs-css}.test.mjs`, the e2e spec.

**Interfaces:**

- Consumes: `NotificationView` (`kind`, `title`, `body`, `read`, `createdAt`), `notificationLink`, `PosterSheet`.
- Produces:
  - `NotificationBell({ variant?: 'poster' })`. Without the variant the markup is byte-identical to today's.
  - `notifIcon(kind: string): NavIconName`. List every kind the API emits: grep the API's notification inserts, and map unknown kinds to `bell`.
  - `notifWhen(createdAt: string, now: Date): string`: "18 min ago", "Yesterday, 20:13", "9 days ago", Lagos time (copy the Tips `tipWhen` rule).

- [ ] **Step 1: Failing unit tests.**
  - `notifIcon('tip') === 'heart'`
  - `notifIcon('withdrawal_paid')` (or the real kind name) `=== 'withdraw'`
  - an unknown kind → `'bell'`
  - `notifWhen` matches the Tips `tipWhen` cases
- [ ] **Step 2: Run them** → fail.
- [ ] **Step 3: Implement.**
  - **Poster variant:** the bell button is the frame's `.dps-icon` with a dot badge (`<i>`) when unread > 0. The accessible label is today's "Notifications, N unread".
  - The panel becomes `PosterSheet` titled "Notifications" and keeps the recovery-email hint at the top.
  - **Rows (`.dpnt-item`, ref 368–375):** 38px black icon tile; `b` title; `small` body; `small` `notifWhen`. Unread rows (before the read POST) carry `--pl` tint. A row with a link is an `<a>` (44px+).
  - **States:** loading → no skeleton, rows appear; empty → "Nothing yet."
  - The sheet uses light root tokens, with dark ones under the dark frame.
  - Today's popups, sound, announcer and toast are untouched.
- [ ] **Step 4:** UNIT, LINT, TYPES pass.
- [ ] **Step 5: E2E `@alone notifs:`.**
  - With two unread tips the bell shows the dot.
  - Opening the sheet shows both rows as unread with the heart icon.
  - The read POST fires once with both ids.
  - Closing and reopening shows them read.
  - Escape closes it and returns focus to the bell.
  - Switch off: today's `.bell__panel`.
  - E2E TODAY `notifications.spec.ts` → pass.
- [ ] **Step 6: Commit** `feat(web): poster notifications sheet — the bell opens the reference's rows`.

### Task 6: Fidelity check, light and dark (Builder A, after MERGE B)

- [ ] **Step 1:** MERGE B. E2E BUILD (lane 6). Run the whole `dashboard-poster-small1.spec.ts` and the TODAY specs (`whats-new.spec.ts`, `notifications.spec.ts`, any help spec) → pass.
- [ ] **Step 2: App shots.** Use a temporary uncommitted spec, `tests/e2e/zz-small1-shots.spec.ts`, with the switch on and `colorScheme` light, then dark. Capture phone 390×844 and desktop 1440×900, page and `-full`, for:
  - news
  - help
  - help with "A withdrawal" open
  - `/dashboard/nope`
  - the notifications sheet over Home

  Save them to `/private/tmp/claude-502/s/255453467945/scratchpad/small1-v1/` as `app-<screen>-<theme>-<size>.png`, matching the `ref-small1/` names.

- [ ] **Step 3: Compare.** Compare each pair section by section. Fix every difference that isn't an S-flag, then re-shoot. Two fix rounds at most, then list what's left.
- [ ] **Step 4: Burn-in.**
  ```
  cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/dashboard-small1 && E2E_LANE=6 TIPME_TEST_DATABASE=tipme_test_lane6 E2E_ALONE=1 pnpm exec playwright test tests/e2e/dashboard-poster-small1.spec.ts --repeat-each=5 --retries=0 --workers=1
  ```
  → all passed.
- [ ] **Step 5:** UNIT (all files touched), LINT, TYPES, OPENAPI → pass. Delete the shots spec.
- [ ] **Step 6: Commit** `fix(web): small screens fidelity round`. Report the remaining differences and every S-flag.
