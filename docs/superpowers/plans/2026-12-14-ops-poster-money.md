# Ops poster: Money group (plan 2026-12-14)

Batch 4 of the admin (`/ops`) in the approved "guards off" poster style, stacked on
`feat/ops-poster-people` (plan `2026-12-14-ops-poster-people.md`). Prices, Fees (with card costs),
Fee waivers, You collect and Split accounts, from `reference/admin.html` (`SCREENS.prices`,
`SCREENS.fees`, `OT.waivers/collect/split`, `OHOLD.price`, `OSC`, `OGATED`). Presentation only: every
read, permission, fresh code, required reason, limit, request body, refusal, audit write and amount
keeps today's code path. Same switch (`dashboard_poster`); off, each page is exactly today's.

You collect's sub-pages (held, transfers, disputes, reserve, unclaimed, settings, bank names) are not
drawn in the reference: they keep today's content on the shell's card, with today's tabs. Giving is
untouched.

## Tasks

1. **Pure model** in `apps/web/src/lib/ops-poster.ts` (test: `apps/web/test/ops-poster.test.mjs`).
   - `opsPosterRedesigned` also covers the five Money routes (not You collect's sub-pages).
   - `giantNaira(minor)`: the ₦ sign and grouped digits of an amount, from minor units
     (`formatNaira`), for the giant head.
   - `feeHead(freeBps, proBps)`: the head's "5% Free 3% Pro" parts (`bpsToPercent`).
   - `feeExample(bps)`: what a ₦10,000 tip comes to at a plan's fee, in minor units (BigInt).
   - `heldRow(row)`: a held recipient as Recipient, Held, Since, State and the state's tone.
   - `partnerLetters(items)` and `splitRow(item, letters)`: payment providers as "Partner A/B"
     (never named), with the amount queued at each.
2. **Shared logic lifted out of today's pages, unchanged**:
   - `usePrices` (`components/ops/use-prices.ts`, the two reads and the merged history) and
     `usePriceChange` (in `pro-price-card.tsx`, the card's checks and request);
   - `usePlanFees` and `planFeesChange` (`components/ops/plan-fees-change.ts`, the fee form's
     checks, big-move confirm and request); `WhoPays` moves to `components/ops/fee-who-pays.tsx`;
   - `useFeeWaivers` and `WaiverRules` (`components/ops/fee-waiver-rules.tsx`) with the rule words;
   - `useCollectOverview` and `useNameChange` (`components/ops/collect-overview.tsx`);
   - `useSplitAccounts`, `useSplitRead` and `SplitCheck` (`components/ops/split-accounts.tsx`).
     Source tests that read a moved file are repointed in the same commit.
3. **Shared poster parts**: `GiantNaira` (the head's amount) and `ConfirmSheet` (the reference's
   "Are you sure?" after a hold or Enter, busy while sending).
4. **Prices** (`poster-prices.tsx`, purple): "One month of Pro costs **₦N**", a card per price with
   today's stepper and limits, "Why? This goes in the audit log.", "Hold to ask for this change" →
   Are you sure? → today's request (fresh code when asked) → SENT FOR APPROVAL when it waits; today's
   renewal note and History below.
5. **Fees** (`poster-fees.tsx`, ink): "TipMe keeps **5% Free 3% Pro**", Fee waivers pill, "What a
   ₦10,000 tip looks like", "Change a fee" with today's checks, card-start lines, big-move tick and a
   required Why, held → Are you sure? → SENT FOR APPROVAL; today's business note, card costs, who
   pays and history below, on the calm card.
6. **Fee waivers** (`poster-waivers.tsx`, lilac): "Rules in force: **N**", tape, rules in `.ot`
   (For, Fee, Ends, Set by, Approved by), a row opens its sheet (who pays, starts, cost so far, why);
   upcoming rules; today's paused and waiting notes, and an organisation's own waivers.
7. **You collect** (`poster-collect.tsx`, ink): "TipMe is holding **₦N**", the sub-pages as pills,
   stamps for transfers in review, open disputes and past the holding cap, tape, recipients in `.ot`
   (a row opens the recipient), and the verified-name change held → Are you sure? → SENT FOR
   APPROVAL for `recoveries.manage`. The landing hides today's tabs; sub-pages keep them.
8. **Split accounts** (`poster-split.tsx`, purple): "Held in more than one place: **N**", tape,
   `.ot` (Who, Ledger, Partner A, Partner B…), a row opens the owner (queued per partner, last check,
   its open issue, "Read balances now"), today's Show more.
9. **E2E** `tests/e2e/ops-poster-money.spec.ts` (@alone, serial): switch off → today's five; on →
   each poster's head, a price held and confirmed → SENT FOR APPROVAL, a fee change refused by
   today's checks then sent, a waiver row's sheet, a held recipient's sheet and the name change,
   a split account's sheet; a role without the money permissions sees no change actions.
10. Screenshots (temporary `zz-` spec), reference vs ours; existing specs for these pages re-run.
