# Ops poster: Giving (plan 2026-12-14)

Batch 8 of the admin (`/ops`) in the approved "guards off" poster style, stacked on
`feat/ops-poster-staff` (plan `2026-12-14-ops-poster-staff.md`). Owner, 14 Dec 2026: "giving gets
it too". Giving is **not drawn** in `reference/admin.html`, so each page is built from the nearest
drawn screen, and every choice is a design ruling listed in the PR. Presentation only: every read,
permission, fresh code, required reason, second person, limit, request body, refusal, audit write
and amount keeps today's code path. Same switch (`dashboard_poster`); off, each page is exactly
today's. The `giving` and `giving_collect` switches are untouched.

## Rulings (each one checked by the owner in the PR)

- **Scene: lilac** for every Giving page (`OSC` has no Giving). Giving sits in the People group
  beside Businesses (lilac), its organisations are drawn as Businesses are, and it is one menu entry
  whose pages are tabs today: one scene for all of them.
- **Tabs → pills.** Today's Giving tabs become the poster's filter-row pills (as You collect's
  sub-pages), each for whoever can read it, under every Giving head.

| Page                             | Model (reference)                    | Head (voice line → giant thing)                            |
| -------------------------------- | ------------------------------------ | ---------------------------------------------------------- |
| `/ops/giving`                    | You collect head + Businesses `.ot`  | "Waiting to be verified:" → count; stamps for the rest     |
| `/ops/giving/organisations/[id]` | obiz sheet, as a page                | organisation's name → "Waiting." / "Verified." / "Paused." |
| `/ops/giving/verifications`      | Approvals/Issues (row → sheet, hold) | filter's words → count (`N+` when there is more)           |
| `/ops/giving/fees`               | Fees                                 | "TipMe keeps" → "5% Free 3% Pro"                           |
| `/ops/giving/limits`             | Fees / Prices cards                  | "Daily withdrawal limit" → ₦ amount                        |
| `/ops/giving/pro-price`          | Prices                               | "One month of Giving Pro costs" → ₦ amount / "Not set"     |
| `/ops/giving/gifts`              | `.ot` with a sheet                   | "Gift lookup" → the found gift's ₦ amount, "—" before      |
| `/ops/giving/settings`           | Switches / Fees cards                | "The largest gift is" → ₦ amount / "None."                 |

Kept on today's white card (`ops-today`): the organisation page's Details, Gift route, Contact (with
Reveal details and the document previews), Verification, Branches, Admins and Money panels; they
carry their own permissions, fresh-code reads and forms.

## Tasks

1. **Pure model** (TDD).
   - `lib/ops-poster.ts`: `opsPosterRedesigned` covers the seven Giving routes and an
     organisation's page; `opsSceneFor('/ops/giving…')` is lilac; `givingOrgRow`,
     `givingStatusWord`, `givingQueueRow`, `givingQueueHi`, `verifyAskStale`, `orgAskStale`.
   - `lib/giving/ops-giving-checks.ts`: today's checks lifted unchanged, read by today's pages and
     the posters: `givingFeesCheck`, `GIVING_LIMIT_FIELDS` + `givingLimitsCheck`,
     `givingSettingsCheck`, `defaultRouteCheck`.
2. **Shared logic lifted out of today's pages, unchanged**: the list and overview reads, the queue
   (`useGivingQueue`), the organisation (`useGivingOrganisation`, its sections), the fees, limits,
   settings and default-route reads and requests. Source tests that read a moved file: none today.
3. **Posters**, each behind `useOpsPosterOn()`; the Giving layout draws no tabs when on.
4. **E2E** `tests/e2e/ops-poster-giving.spec.ts` (@alone, serial): switch off → today's pages; on →
   each head, an organisation's sheet and page, a verification held → Why → VERIFIED (lone admin),
   a fee change held → Are you sure? → today's request (answer held), a gift's sheet, a stale
   confirm, and a role without the Giving permissions sees no change actions.
   `ops-poster.spec.ts`'s undrawn-page check moves to the missing page (base scene) and a
   changelog entry (on the card, under Changelog's lilac).
5. Screenshots (temporary `zz-` spec): ours for landing, organisations, an organisation, verifications,
   fees and gifts; the reference screens modelled on.
