# Ops poster: People group (plan 2026-12-14)

Batch 3 of the admin (`/ops`) in the approved "guards off" poster style, stacked on
`feat/ops-poster-now` (plan `2026-12-14-ops-poster-now.md`), itself on `feat/ops-poster-shell`
(PR #474). People, Businesses, Pages, Usernames and Referrals, from `reference/admin.html`
(`SCREENS.people`, `OT.businesses/pages/usernames/referrals`, `operson`, `obiz`, `oreveal`, `OSC`,
`OGATED`). Presentation only: every read, permission, refusal and audit write keeps today's code
path. Same switch (`dashboard_poster`); off, each page is exactly today's.

## Tasks

1. **Pure model** in `apps/web/src/lib/ops-poster.ts` (test: `apps/web/test/ops-poster.test.mjs`).
   - `opsPosterRedesigned` also covers the five People routes (a business's own page stays today's,
     on a card).
   - `opsTagTone(word)`: the reference's `otg` colour map.
   - `peopleSay(livePages)`, `listCount(n, more)`, `shortDay(iso)`, `businessRow(row)`,
     `pagesSay(minimum)`, `reservedRow(row)`, `brmRow(row)`.
2. **Shared logic lifted out of today's pages, unchanged**:
   - `usePeopleList` (`components/ops/use-people-list.ts`) and `revealPersonEmail`;
   - `useBusinessesList` and `BusinessDetail` (`components/ops/business-detail.tsx`; the route page
     passes `useParams`, as `IssueDetail`);
   - `usePageLookup` and `PageDetail` (`components/ops/page-detail.tsx`) with `PagesHint`;
   - `useUsernames` and `CheckAnswer` (`components/ops/username-check.tsx`);
   - `useBrms`, `BrmActions` and `MakeBrm` (still in `app/ops/referrals/brms.tsx`).
     Source tests that read a moved file are repointed in the same commit.
3. **Shared poster parts**: `PosterHidden` (a hidden value as dots or its mask, "Reveal…" asking why
   in place, today's call) and the reference's `.inp` filter fields (`ops-inp`).
4. **People** (`app/ops/users/poster-people.tsx`): "Every account on TipMe: **N**", the filter row
   (search, Plan, Page, Payouts, today's joined dates and sort, List/Grid), `.ot` table or paper
   grid, a row opens the person's sheet (tags, username, email hidden with Reveal…, joined,
   collection, last active, tips received for private.view, Open their page), today's pager.
5. **Businesses** (`poster-businesses.tsx`): "Waiting to be verified: **N**", tape, filter row
   (search, Show), `.ot` table; a row opens `BusinessDetail` in a sheet: contact hidden with
   Reveal…, "Hold to verify" (0.9 s or Enter) → Why → today's call → SENT FOR APPROVAL when it
   waits; Pause/Restore with today's Why; locations, managers, fee waivers as today.
6. **Pages** (`poster-pages.tsx`): "Live pages now: **N**" (the Overview's health read, for
   analytics.view), the find row, the found page in the `.ot` card; its row opens `PageDetail`.
7. **Usernames** (`poster-usernames.tsx`): "Reserved names: **N**", tape, the filter row and
   "Check a name…" (today's check, reserve, release, take-back, claim link and give to account) in a
   sheet; reserved names in `.ot`, a row opens its facts and Release; take-backs and TipMe's own list.
8. **Referrals** (`poster-referrals.tsx`): "Brand relationship managers: **N**", tape, dates row,
   BRMs in `.ot`, a row opens its actions; today's referrer card, flags and rule below.
9. **E2E** `tests/e2e/ops-poster-people.spec.ts` (@alone, serial): switch off → today's five; on →
   each poster's head, a person's sheet with a reveal asking why, a business held to verify, a page
   found and opened, a username checked and reserved, the BRMs table.
10. Screenshots (temporary `zz-` spec), reference vs ours; existing ops specs for these pages re-run.
