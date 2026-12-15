# Ops poster shell and Overview (plan 2026-12-14)

The admin (`/ops`) in the approved "guards off" poster style: the shared poster frame around every
admin page, and the Overview remade from `reference/admin.html` (`SCREENS.ops`, `OSC`, `lhd`,
`.ot`). Presentation only: every read, rule, permission and action keeps today's code path.

Switch: the existing non-money `dashboard_poster` switch (`getDashboardPosterOn`, read in the ops
layout on the server). No new switch, no migration. Off: `/ops` is exactly today's admin.

## Tasks

1. **Pure model** `apps/web/src/lib/ops-poster.ts` (test: `apps/web/test/ops-poster.test.mjs`).
   - `opsSceneFor(pathname)`: the reference's `OSC` map onto real routes (null = base scene).
   - `opsPosterGroups(groups)`: today's permitted menu regrouped as Now, People, Money, Platform,
     Record, Staff (SCREENS.md route table), order kept.
   - `opsPosterTabs(links)`: the reference's top row (Overview, Approvals, Issues, People, Money,
     Switches, Audit log), only the ones this person may open.
   - `opsPosterRedesigned(pathname)`: pages drawn as posters (Overview only in this PR); every
     other page keeps today's content on a card inside the frame.
   - Overview words: `overviewHead`, `overviewTape`, `moneyRows`, `vitalMeter`.
2. **Shared frame** `PosterFrame` takes the admin's logo, strip, tab bar, menu sheet and account
   label as optional props (defaults keep the dashboard exactly). `PosterMore` grows `groups`.
   `PosterSheet` is split out of `PosterMore` for the confirm sheet. `useHold` takes a duration.
   `Pill` gains the reference's purple (`.pill.p`) and white-outline (`.pill.gw`) tones. Sound
   gains the reference's `thud`. Nav icons gain `check` and `user2`.
3. **Ops shell** `ops/layout.tsx` reads the switch; `OpsShell` passes `poster` to `OpsGranted`,
   which draws `OpsPosterFrame` (new) instead of `OpsFrame` when on. Same gate, same fresh-code
   prompt, same access context, same live provider. CSS: the poster sheets plus
   `dashboard-poster-ops.css` (every rule under `.dps`, nothing under 13px). `route-css` test
   names the ops layout as the second importer.
4. **Overview** `components/ops/poster-overview.tsx`: poster head (stage, chip, "Withdrawals are",
   the giant word held 1.4 s or Enter → confirm sheet with today's Why box → today's
   `POST /v1/ops/withdrawals-switch` → fresh code if refused → slammed ON/OFF stamp), stamps, tape
   (staff activity + open issue counts), approvals as clipped paper, funnel, reliability, page
   speed meters, recipients stamps, money and staff activity in `.ot` tables, every warning of
   today's Overview as a banner. `useWithdrawalsSwitch` is lifted out of `WithdrawalsSwitch` so
   both use one path.
5. **E2E** `tests/e2e/ops-poster.spec.ts` (@alone, serial): switch off → today's admin (sidebar
   frame, no `.dps`); switch on → strip, pill nav groups, ink scene, the giant answer, hold/Enter →
   Why → Off. stamp and the switch really off (then back on), and a page not yet redesigned
   (Audit log) inside the frame with today's heading.
6. Screenshots (temporary `zz-` spec), reference vs ours, Overview and Audit log, 390×844 and
   1440×900. Existing ops specs and the poster Home spec's shell tests re-run.
