# Ops poster: Platform group (plan 2026-12-14)

Batch 5 of the admin (`/ops`) in the approved "guards off" poster style, stacked on
`feat/ops-poster-money` (plan `2026-12-14-ops-poster-money.md`). Switches, Providers, Email,
Visibility and Market, from `reference/admin.html` (`SCREENS.switches`, `OHOLD.switch`,
`OT.providers/email/visibility/market`, `OSC`, `OGATED`). Presentation only: every read,
permission, fresh code, required reason, request body, refusal, audit write and safe-off rule keeps
today's code path. Same switch (`dashboard_poster`); off, each page is exactly today's.

`/ops/providers/confirm` is not drawn in the reference: it keeps today's content on the shell's
card. Staff pages may name email and payment providers; the posters keep exactly the labels today's
pages show (no new names, none removed).

## Tasks

1. **Pure model** in `apps/web/src/lib/ops-poster.ts` (test: `apps/web/test/ops-poster.test.mjs`).
   - `opsPosterRedesigned` also covers the five Platform routes (not `/ops/providers/confirm`).
   - `switchesOn(switches)`: how many are on, of how many.
   - `switchHold(item)`: what holding a switch asks for (`to`), whether it may be held (nothing
     built behind it: only ever off), and the stamp for each answer (ON, OFF, SENT FOR APPROVAL).
   - `providersHead(data)`: the giant word (where new mail goes now) and the true failover sentence.
   - `providerRow(card)`: Provider, State, Last test, Sent in the last 24 hours.
   - `emailHi(period)` and `mailRow(row)`: To, Kind, State.
   - `visibilityChip(days)` and `channelRows(byChannel, visits)`: Came from, Visits, Share.
   - `marketRow(entry)`: Observed, Value, Category, When.
   - Today's words move, unchanged, to `lib/ops-email-words.ts`, `lib/ops-visibility-words.ts` and
     `lib/ops-market-words.ts`, read by today's pages and the posters.
2. **Shared logic lifted out of today's pages, unchanged**:
   - Switches (`app/ops/switches/switch-parts.tsx`): `useSwitches` (the read), `useSwitchChange`
     (today's request, refusal words and outcome), `switchWho`, `SwitchHistory` and `DisplayCard`.
   - Providers (`app/ops/providers/mail-providers.tsx`): `useMailProviders` (the read, live signal,
     5 s fallback and rest deadline), `useMakeActive`, `ProviderStatus`, `SendTest`, `Failover`,
     `Overrides`, `Suppressions`, `PaymentProviders`.
   - Email (`app/ops/email/email-console.tsx`): `useEmailConsole` (period, filters, reads, Show
     more, export) and `MessageDrawer`.
   - Visibility (`useVisibility`) and Market (`useMarket`, `AddObservation`, `archive`).
3. **Switches** (`poster-switches.tsx`, lilac): "Switched on: **N** of M", "Every switch" with a
   switch per row (`.sw`, 44px target) held 0.9 s (or Enter) → Are you sure? with today's Why →
   today's request (fresh code when asked) → ON / OFF, or SENT FOR APPROVAL for a money switch.
   A row's name opens its sheet (state, default, setting replaced, history). Nothing built behind a
   switch: it can't be turned on. The web display settings and limits keep today's cards.
4. **Providers** (`poster-providers.tsx`, ink): "Email is going out through **Label.**", tape,
   `.ot` (Provider, State, Last test, Sent, 24 h); a row opens the provider (today's status,
   health, last 24 hours, test, Send test, and "Hold to make active" → Why → today's request →
   SENT FOR APPROVAL when it waits). Failover, pinned accounts, blocked addresses and payment
   providers keep today's cards, for today's permissions.
5. **Email** (`poster-email.tsx`, lilac): "Sent this month: **N**" (today's default period), the
   filter row (today's period, type, status, provider, account), stamps for the other totals,
   tape, `.ot` (To, Kind, State, When); a row opens the email (today's drawer: reveal with a
   reason, timeline, View email). Rates, charts, breakdowns and exports on today's card.
6. **Visibility** (`poster-visibility.tsx`, purple): "Visits: **N**", the anonymity sentence,
   stamps, tape, `.ot` (Came from, Visits, Share); charts and most visited pages on today's card.
7. **Market** (`poster-market.tsx`, ink): "Observations: **N**", tape, "Add…" (market.edit)
   opening today's form in a sheet, `.ot`; a row opens the observation (source, note, Archive for
   market.edit); today's chart on the card.
8. **E2E** `tests/e2e/ops-poster-platform.spec.ts` (@alone, serial): switch off → today's five;
   on → each poster's head; a switch held → Why → ON, a money switch → SENT FOR APPROVAL, Enter
   opens the same sheet, a not-built switch can't be turned on; a provider held → SENT FOR
   APPROVAL; an email's sheet; visibility's table; market's add and sheet; a role without the
   platform permissions sees no change actions. Answers held with `page.route` in the server's
   shapes, so nothing real changes.
9. Screenshots (temporary `zz-` spec), reference vs ours; existing specs for these pages re-run.
