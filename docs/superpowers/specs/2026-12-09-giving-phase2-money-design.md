# TipMe Giving, phase 2: real money for organisations

Status: for the owner's approval (9 Dec 2026). The owner's answers to the builder-check questions are in §3 (P2-9 to P2-12).

This design builds on the phase 1 spec, `docs/superpowers/specs/2026-11-23-tipme-giving-design.md` (the "phase 1 spec"). Phase 1 is built and merged (#363, 1 Dec 2026), and it is switched off everywhere.

## 1. Intent

Phase 1 built Giving up to the "Give" button on pretend money:

- organisations, branches and categories;
- verification;
- giving pages, QR codes and the giver flow;
- receipts, dashboards and Giving Pro.

Phase 2 makes the money real. Gifts are collected, booked, paid out, refunded, disputed and reconciled. Giving Pro is sold for real.

**The owner's direction (9 Dec 2026):**

- Each organisation uses one of the **two routes tips already use**, the direct route or You collect.
- There is a **default route for new organisations**.
- Staff can **switch an organisation between routes**, even after it has started receiving gifts, and the switch **carries money across**.
- The owner reports that the partner has agreed TipMe's accounts can take these gifts in TipMe's ledger (P2-9).

## 2. Goals, non-goals, anti-goals

**Goals**

- A church can receive real gifts on either route. On the direct route, gifts land in the church's own partner account. On You collect, TipMe collects, holds the money as the church's, and pays it out.
- The church sees what was given, what fees were taken, what was paid out and what is still pending, and never confuses them.
- Staff can switch an organisation's route, with a second approver. Money in progress lands in the right place exactly once.
- The fee is all-in and paid by the organisation. The giver pays exactly the amount they chose.
- Refunds, disputes and reconciliation cover gifts as thoroughly as they cover tips.
- Giving Pro can be bought, renewed and refunded for real.

**Non-goals for this phase**

- Virtual accounts: O4 waits for the partner's answer.
- VAT on TipMe's fee: O5 waits for the accountant. The code carries a `TODO(O5)` marker where VAT would apply.
- A bank account per branch. One organisation has one bank account.
- Campaigns, recurring giving, member profiles and Enterprise: phase 1 spec §2.
- Tiered KYC for organisations. That is the separate KYC work (5 Dec); organisation limits here are plain settings.
- Turning Giving on in production (§13).

**Anti-goals.** Any of these would make this a failure even if it works:

- **Mixed-up money.** A gift's money, or a fee, booked to the wrong organisation, the wrong route or the wrong owner.
- **Double payment.** A switch that pays the same money twice, or leaves money stranded with no route to the organisation.
- **Hidden cost.** A church that can't tell given from paid out (phase 1 spec §6.5: ₦30M given, ₦28M paid out).
- **Naming the partner.** Any giver- or organisation-facing screen naming the payment partner. They see "our payment partner".
- **Claiming approval.** Any copy that claims a licence or regulatory approval (D-04, D-06 and D-07 are open).
- **Changing tips.** Changing how tips or businesses behave while Giving is off.

## 3. Decisions

| #     | Decision                                                                                                                                                                                                                                                                                                                                                  | Who and when      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| P2-1  | Organisations can use **either route**: direct (the organisation's own partner account) or You collect (TipMe collects and pays out). This replaces phase 1's open choice O1 between A and B: both are built.                                                                                                                                             | Owner, 9 Dec 2026 |
| P2-2  | A **default route for new organisations** is a staff setting. It starts at **You collect** (owner, 9 Dec 2026, after the builder check; it was direct at first).                                                                                                                                                                                          | Owner, 9 Dec 2026 |
| P2-3  | Staff can **switch** an organisation's route at any time, including after gifts have started. The switch **carries money across** (§6).                                                                                                                                                                                                                   | Owner, 9 Dec 2026 |
| P2-4  | A switch is decided by **staff, with a second staff member approving**. The organisation is told; it isn't asked.                                                                                                                                                                                                                                         | Owner, 9 Dec 2026 |
| P2-5  | The **organisation pays the fee, all-in**, out of each gift. The giver pays exactly what they chose. This settles phase 1's O2.                                                                                                                                                                                                                           | Owner, 9 Dec 2026 |
| P2-6  | Default fees: **3% on Giving Free, 2.5% on Giving Pro**. Both are staff settings.                                                                                                                                                                                                                                                                         | Owner, 9 Dec 2026 |
| P2-7  | Staff can set a **different fee for one organisation**.                                                                                                                                                                                                                                                                                                   | Owner, 9 Dec 2026 |
| P2-8  | The owner approved the rest of the shape as Claude proposed it on 9 Dec: the bank in the registered name with a name check; withdrawals by the owner plus admins the owner allows; organisation-specific limits; refunds, disputes, the Settlement view, reconciliation and live Giving Pro in scope; virtual accounts and VAT out; production stays off. | Owner, 9 Dec 2026 |
| P2-9  | **The partner has agreed** that TipMe's accounts can take gifts for organisations, in TipMe's ledger (owner, 9 Dec 2026). A copy of the written agreement is filed before `giving_collect` goes on in production (§13).                                                                                                                                   | Owner, 9 Dec 2026 |
| P2-10 | **A refunded giver gets the whole gift back.** TipMe returns its fee and carries the processing cost (§9).                                                                                                                                                                                                                                                | Owner, 9 Dec 2026 |
| P2-11 | **Card shows only when the gift is large enough** for the fee to cover the card cost; bank transfer always shows (§7).                                                                                                                                                                                                                                    | Owner, 9 Dec 2026 |
| P2-12 | Claude's other calls from the builder check stand (§15).                                                                                                                                                                                                                                                                                                  | Owner, 9 Dec 2026 |

Unchanged from phase 1:

- staging only until the launch gates in §13 are met;
- receipts by email only (D-11);
- Pro is never paid from gifts;
- Pro branding reuses Page Studio;
- the giver's name is optional and off by default.

## 4. Approaches considered

1. **Gifts as tips.** Run gifts through the tip machinery, with organisations as another kind of page. This is the least new code. But tips carry rules that are wrong for organisations: individual limits, the trust waits and tip wording. Every tip change would also risk Giving.
2. **A separate money system for Giving.** Clean, but it duplicates payouts, the ledger, the reserve check and the partner transfers. That is two copies of the riskiest code, and they would drift apart.
3. **Shared money foundations, gift-specific records. Chosen (Claude's call; the owner left the how to Claude).**
   - The existing money pieces learn about **organisations as a third owner**, after profiles and businesses: partner accounts, payout destinations, payouts, the ledger, the reserve invariant and partner transfers.
   - Gifts keep their own records for pricing, refunds, disputes and route switches.
   - Business release 2 added businesses the same way (`payment_accounts.business_id`, `payout_destinations.business_id`, `payouts.business_id`, `business_payable`). The tested money code stays single.

## 5. The two routes for an organisation

### 5.1 Direct route

- **The account.** The organisation gets a merchant account with the partner (`createRecipientAccount`, `entityType: 'company'`). The partner's own hosted onboarding (`createOnboardingLink`) collects the partner's full business verification: the registration certificate, address, tax ID, the directors and owners above 5%, and a selfie video (phase 1 spec §4.1).
  - TipMe never sees or stores those documents.
  - The organisation's TipMe verification (phase 1) still applies on top.
- **Ready means** the partner account is active and able to take payments, and the organisation's TipMe verification is approved.
- **A gift** is a charge on the organisation's account (`initializePayment` as the organisation's account). TipMe's fee is the platform fee. The money settles into the organisation's own partner balance.
- **Withdrawals** come from that balance to the organisation's verified bank (§8).
- **Refunds** are an account refund (`refundAccountCharge`) on the organisation's account (§9).

### 5.2 You collect route

- **The account.** The organisation gets a receive-only company account (`createReceiveOnlyAccount`), the same light account Business release 2 uses. It needs the registered name and a bank in that name. No business verification by the partner, no selfie.
- **Ready means** the receive-only account exists, the organisation's TipMe verification is approved, and its bank has passed the name check (§8).
- **A gift** is collected on TipMe's own account (`initializeCollectCheckout`, NGN). Confirmed money is booked as **held for the organisation**, a new `held_for_organisations` ledger account or an organisation owner on the existing held account; left to the builder (§14).
- **Transfer.** After the organisation's release wait (§7), the money moves TipMe → the organisation's receive-only account, exactly once. The idempotency key is `tipme-gift-transfer-<giftId>`. The transfer machine is `collect-transfers.ts`, extended to organisations.
- **Withdrawals** come from the organisation's account to its bank, as on the direct route.
- **The reserve invariant** must count money held for organisations: the partner's available balance is at least the sum of all held money (`collect-reserve.ts`). The 15-minute check and the alerts include it.
- **Production gate.** The You collect route is behind its own money switch, **`giving_collect`**. It is off by default. While it is off, no organisation can be switched to You collect (the API refuses with `GIVING_ROUTE_UNAVAILABLE`), and new organisations start on direct even though the default setting says You collect. **Claude's call**: the default is honoured as soon as the switch is on, and staging can run either way. Staff turn it on with a second person; in production, once the written agreement (P2-9) is on file (§13).

### 5.3 Which route a gift uses

- Every organisation has `giving_route`: `direct` or `collect`.
  - It is set from the default route when the organisation is created.
  - Only a switch (§6) changes it.
- Every gift copies the route when it starts (`giving_gifts.route`, not null). Every later step reads the **gift's** route, never the organisation's. This is the same rule tips follow with `tip_quotes.collection_mode`.
- **Taking gifts** (`takingGifts`, phase 1 `TODO(O1)` seams) is true only when the organisation's route is ready, as defined in §5.1 and §5.2. Otherwise the giving page shows phase 1's "set up and preview, not taking gifts yet" state.

## 6. Switching an organisation's route

- **Serious action:** `giving_route.switch`, with a reason and a second staff approver.
  - **Permission:** a new `giving.route`, held by the owner role. Who else holds it is a question for the owner (§13, Q2).
  - **Refusals:**
    - the new route isn't ready (§5);
    - the switch is to You collect and `giving_collect` is off;
    - a switch for this organisation is already in progress.
- **On approval, in one transaction:**
  - the organisation's `giving_route` changes;
  - a `giving_route_switches` row records the from-route, to-route, reason, requester, approver and time, with the audit entry;
  - the organisation's owner is notified (in-app and email: "Your organisation now receives gifts through …"), in partner-neutral words.
- **New gifts** use the new route at once. A gift already at checkout finishes on the route it started on (§5.3).
- **You collect → direct.** Money TipMe holds for the organisation is **released at the switch**: every held gift that is past its checkout and not under refund or dispute is scheduled for transfer at once, ignoring the release wait. Those transfers go to the organisation's receive-only account.
  - Any balance there stays theirs to withdraw. The direct route's merchant account is a second account for the same organisation, and withdrawals read both balances (§8).
  - Money under an open refund or dispute stays held until that is settled, then follows the normal path.
- **Direct → You collect.** The balance in the organisation's own merchant account **stays there**, theirs to withdraw as usual. Only new gifts go through TipMe. Nothing is swept: pulling the money into TipMe to pay it straight back out adds risk and fees and serves no purpose, and the organisation's account stays open.
  - The person-to-You-collect design sweeps because that person's direct account closes; an organisation's doesn't.
- **One organisation, two accounts.** After any switch, an organisation may have both a merchant account and a receive-only account with the partner.
  - **Withdrawals:** one balance and one button. The organisation's available balance is the sum across its accounts, and a withdrawal draws from them in a fixed order. This follows the per-provider balances principle: one balance, one button.
  - **A withdrawal that spans both accounts** becomes two partner payouts. **Claude's call:**
    - The organisation pays one ₦50 fee per withdrawal it asks for, and TipMe pays the second payout's ₦50. This only happens after a switch.
    - The daily limit and first-withdrawal cap count the total.
    - Each payout succeeds or fails on its own. The withdrawal shows both lines, and a failed part goes back to that account's balance with the existing "back in your balance" wording.
  - **Ops:** shows each account separately.
- **Switching back and forth** is allowed. Each switch is its own audited row. No money moves twice because:
  - every transfer is keyed per gift;
  - a gift's route never changes after it starts.

## 7. Fees and limits

**Per-gift fee (settles O2)**

- **Who pays and what it covers:** all-in and paid by the organisation. It covers the partner's processing cost.
  - **Plan rates:** `giving_fee_free_bps = 300` and `giving_fee_pro_bps = 250`. These are staff settings, changed with a second person, within 150–1000 bps (1.5–10%), the same range as the tip plan rates.
  - **Per-organisation fee:** `organisations.custom_fee_bps`, which overrides the plan rate. It is set with the serious action `giving_fee.set` (second approver, reason), within 150–1000 bps, and is clearable back to the plan rate. This follows the per-page custom fee precedent (ADR-0014).
- **Gift price snapshot:**
  - `priceGift` (phase 1 `TODO(O2)`) returns the fee and the organisation's share for the gift's amount, route and the fee that applies at that moment (`fee_bps`, `fee_minor`, `organisation_minor`).
  - The snapshot is stored on the gift when it starts.
  - Read-back checks the giver paid the gift amount.
- **Card is offered** only when the gift's fee covers the card cost: the existing `checkout-methods.ts` rule (2% + ₦45, plus a ₦15 margin). Bank transfer is always offered.
  - At 3% (Free), card shows from about **₦6,000**.
  - At 2.5% (Pro), card shows from about **₦12,000**.
  - On a waived gift, card never shows.
  - The owner accepts this (P2-11).
- **Fee waivers.**
  - The existing Giving fee waivers become live: TipMe pays the fee, per kind or per organisation.
  - `fee-waivers.ts`'s giving cost estimate stops returning 0.
- **When Pro lapses,** new gifts use the Free rate (phase 1 spec §7.1). A per-organisation fee outlives a plan change.
- **Where the fee shows:**
  - the giver sees only their amount;
  - the organisation sees the fee per gift in the gift detail and the Settlement view;
  - the Giving view never shows TipMe revenue.

**Withdrawal fee.** ₦50 per withdrawal, paid by the organisation (profit guards, 25 Nov 2026), and waivable with fee waivers.

**Organisation limits (You collect route).** These are new settings, separate from individuals' `COLLECT_DEFAULTS`, and staff-settable with a second person. Claude's starting values:

| Setting                  | Default                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Daily withdrawal limit   | ₦2,000,000                                                                                                                                 |
| First-withdrawal cap     | ₦500,000                                                                                                                                   |
| Release wait             | first ₦200,000 of gifts released with no wait; then 24 h, halving per clean day, to none (the individuals' mechanism, organisation values) |
| Holding with no bank set | not applicable: a You collect organisation can't take gifts without a verified bank (§5.2)                                                 |
| Reserve alerts           | the existing reserve alerts, counting organisations' held money                                                                            |

**Direct route.** The partner pays out the organisation's own balance under the partner's limits. TipMe adds only the ₦50 fee and the same daily withdrawal limit, as a TipMe-side check.

## 8. Settlement details and withdrawals

- **Bank account**
  - **Setup.** The organisation adds one bank account. Only the owner can add it, and it needs a fresh code. This adds the "settlement details" step to verification.
  - **Name check.** The name at the bank must match the organisation's **registered name** (`giving_verifications.registered_name`). The comparison reuses the bank-name check from #421 (`domain/bank-name-match.ts`):
    - **match:** saved;
    - **no match:** refused before anything is written to the partner;
    - **partial:** saved, with a staff review in the Bank names queue (a new "organisation" kind of row) and withdrawals held until staff decide.
  - **Changing it.** The owner can change the bank. A change is held for 24 hours before the first withdrawal to the new bank, following the existing payout-destination change rules.
- **Who can withdraw**
  - The **owner** always can.
  - The owner can allow named HQ admins to withdraw. This is a new per-member flag, `may_withdraw`, set only by the owner.
  - Finance and Viewer can see settlement but not withdraw.
  - Branch admins can't withdraw. Money belongs to the organisation, not the branch.
- **Withdrawal flow.** The tip withdrawal flow reused, with the organisation as owner: one balance, one button, the ₦50 fee line, the limits above and a fresh code. Payouts get `payouts.organisation_id`.

## 9. Refunds and disputes

**Refunds**

- **Request.** The organisation's owner or Finance asks for a refund of a successful gift from the gift detail, with a reason.
  - Phase 1 spec §6.5 also lists the button for HQ admin. Here only the owner and Finance can request; HQ admins can't. **Claude's call:** refunds move money, so they follow settlement rights. Phase 1 spec §3 gives settlement to Owner/HQ admin, Branch admin (own branch) and Finance, so this is narrower than settlement access.
- **Approval.** TipMe staff carry it out as a serious action, `gift.refund`, with a second approver. This is the same two-person rule as tip refunds.
- **Direct route.** An account refund on the organisation's account. The refunded amount comes out of the organisation's balance. If the balance can't cover it, the refund waits, and staff see why.
- **You collect route.**
  - The gift's held money is cancelled if not yet transferred (`cancel_held`). Otherwise it is taken back from the organisation's account (`take_back`). As a last resort TipMe absorbs it (`absorb`), with a reason. These are the tip `collectPlan` options.
  - Refund and transfer races follow the tip rules: a gift under refund doesn't transfer.
- **Whole gifts only.** One refund per gift, for the whole gift; no partial refunds. The partner allows one refund per payment. **Claude's call.**
- **The giver gets the whole gift back** (P2-10). TipMe gives up its fee on that gift and carries the processing cost. This differs from tips, which refund only what the recipient received (`tipRefundParts`).
  - **Direct route.** The partner's account refund takes money only from the organisation's account and never returns the platform fee. So TipMe first transfers its fee for that gift into the organisation's account, keyed `tipme-gift-refund-fee-<giftId>`, then refunds the whole gift from that account. If the fee transfer succeeds and the refund fails, the fee stays with the organisation, and staff see a "fee returned, refund not done" issue to retry or reverse.
  - **You collect route.** The refund comes from TipMe's own account for the whole gift. The organisation's part follows the plan below, and TipMe absorbs its own fee.
  - **Ledger.** The fee revenue is reversed, and the processing cost is booked as TipMe's.
- **Bank-transfer gifts can't be refunded through TipMe.** The partner can't refund bank transfers on either route; tips refuse these too (`bank_transfer`). The refund button explains: "Gifts paid by bank transfer can't be refunded here. Your organisation can return it from its own bank." **Claude's call.** Collecting givers' bank details to pay them back would add new personal data for a rare case.
- **Records.** The gift's status becomes `refunded`. A `giving_gift_refunds` row records the plan, amounts, approvals and partner reference, exactly once, keyed `tipme-gift-refund-<giftId>`.

**Disputes (chargebacks)**

- **Scope by route. Claude's call**, matching tips today:
  - **You collect gifts:** the dispute is on TipMe's own account, so these get full handling: the existing dispute handler (`disputes.ts`, today You collect tips only), extended to gifts, with a `giving_gift_disputes` table.
  - **Direct gifts:** the dispute is on the organisation's account. The partner documents no dispute events or fee for connected accounts, and direct tips today are handled as staff-alert reversals. Direct gifts get the same: a staff issue and a notice to the organisation. TipMe doesn't book a dispute fee it was never told about (`dispute_fee_unposted`).
- **Routing.** `matchCollectAttempt` and the webhook normaliser learn gift charges before any You collect gift goes live. Today, anything unmatched on TipMe's account is treated as a Pro purchase.
- **Holding the money.** While a dispute is open, the gift's money is held:
  - You collect: not transferred, or held back from the organisation's balance;
  - direct: the partner holds it on the organisation's account.
- **Evidence.** Staff submit evidence using the existing dispute evidence flow, with the gift's record, receipt and reference.
- **Lost.**
  - The amount comes back from the organisation's balance, the same order as a refund.
  - On You collect gifts, **TipMe bears the partner's dispute fee** ($15). **Claude's call**, matching tips. Gift disputes are expected to be rare, and charging churches a dollar fee would surprise them.
- **The organisation is told** when a dispute opens and when it ends. It is never told the partner's name.

## 10. Reconciliation

- **Pending gifts.** `reconcileGifts` keeps reading back pending gifts (phase 1). It also re-reads failed gifts whose checkout window could still complete: the phase 1 `TODO(O1)` at `giving-gifts.ts:519`.
- **You collect money.** Held money, transfers and payouts for organisations join the You collect checks (`collect-recon.ts`):
  - the 15-minute reserve check;
  - the daily transfers-by-group check.
- **Direct money.** Gift charges on organisations' accounts join the direct reconciliation (`reconcile.ts`): every successful gift has its partner charge, and the fee matches the snapshot.
- **Differences** open staff issues, the existing issue kinds extended to gifts, and show in the Settlement view as "reconciliation differences" (phase 1 spec §6.5).

## 11. What the organisation sees

- **Giving view.** The **Paid out** card turns on. The gift timeline gains **Paid out**: for You collect, when its transfer lands; for direct, when it is in a completed withdrawal.
- **Settlement view** (phase 1 spec §6.5, now built), for the owner, HQ admin and Finance:
  - **Totals:** Given, then Fees, then Paid out, then Pending. Pending is held (You collect), in the account but not yet withdrawn, and in withdrawal.
  - **Withdrawals:** listed with references and status.
  - **Refunds and disputes:** listed.
  - **Reconciliation differences:** shown if any.
  - **Branch admins** see given and fees for their own branch, not organisation money.
  - **Never mixed with the Giving view.**
- **Route.** One line in settings says how gifts reach the organisation ("Gifts go into your organisation's account with our payment partner" or "TipMe collects your gifts and pays them out to you"). The organisation can't change it.
- **Pro settlement report** (PDF/Excel): the phase 1 `TODO(O1)` report seams.
- **Notifications** (phase 1 spec §6.6): withdrawal sent or failed, a route switch, a refund requested, approved or done, a dispute opened or closed, and a bank-name review outcome.

## 12. Giving Pro for real

- **Checkout.** Card and bank transfer on TipMe's own account (`initializePlatformCheckout`), the same as tips Pro and Business Pro. This removes the mock-only `givingProSoldThrough` (`TODO(giving-live)`).
- **Auto-renew.** By saved card (`createPlatformCustomer`, `chargeSavedCard`), reusing `pro-auto-renew.ts`, with the organisation as owner. Reminders follow phase 1 spec §7.1. Owner only. This removes `TODO(giving-auto-renew)`.
- **Refunds of a Pro month.** Staff can refund a Giving Pro month like a tips Pro month (`pro-refunds.ts`; removes `not_a_page`).
- **Price.** It is still O3, an admin setting. Pro stays unpurchasable until the price is set.

## 13. Production, gates and constraints

**Switches**

- **`giving`:** still off in production.
- **`giving_collect`:** new, off.
- Both are money switches, needing a second person.
- Turning Giving on in production still needs:
  1. the owner's go-ahead;
  2. the load test for the first large organisation (phase 1 spec §8);
  3. a second staff member.
- Turning **`giving_collect`** on in production additionally needs **a copy of the partner's written agreement** on file (P2-9) covering collecting for organisations (Merchant Terms 6.1(14)).

**Other constraints**

- **Pretend provider first.** All development and tests run on the pretend provider, extended with organisation accounts, transfers, refunds and disputes. Agents never call the partner's live or sandbox API. The owner runs sandbox checks from a runbook and a `--dry-run` script, as with move-to-collect.
- **Exactly-once.** Every partner write has a stable idempotency key per gift, refund, transfer or switch.
- **Privacy.** Phase 1 spec §8 rules hold. Bank details are personal or financial data: sealed, as for You collect. The privacy register's Giving entry gains bank details and payouts.
- **No claims.** D-04, D-06 and D-07 stay open. No copy implies a licence or approval.
- **Tips and businesses unchanged.** With Giving off, no tip or business behaviour changes, and the existing suites prove it. Most money-table changes are additive: a new owner column and checks extended. Two existing rules must change:
  - `payment_accounts` allows one account per owner per provider and environment; an organisation may need two (§6);
  - `receive_only` is allowed only for businesses (`payment_accounts_receive_only_business`).

  Both are widened for organisations only, and tested so they stay as they were for people and businesses.

**What the code needs first** (found by the builder check)

- The bank-name check (`domain/bank-name-match.ts`) is in PR #421. It must be merged before the settlement-details work.
- `bookGift` does nothing today, and the ledger has no payable for organisations. Gift postings and an organisation payable come first.
- `collect_transfers` requires `tip_id` and `profile_id`, and its key check accepts only tip keys. Extending it to gifts is a real piece of work, not a flag.
- Gift charges on TipMe's own account must be matched (`matchCollectAttempt`) before You collect gifts are possible.

**The owner's questions after the builder check**

All three answered on 9 Dec 2026:

- the default is You collect (P2-2);
- the giver gets the whole gift back (P2-10);
- card shows only when the gift is large enough (P2-11).

**Claude's call:** `giving.route` and `giving_fee.set` are held by the owner role only, until the owner names others.

## 14. Left to the builder

- Whether held money for organisations is a new ledger account kind or an organisation owner on `held_for_recipients`.
- The withdrawal order across an organisation's two partner accounts.
- Table and column names beyond those fixed here.
- How the pretend provider models organisation accounts, onboarding and disputes.
- How to split the work into plans. A suggested order:
  1. the organisation as owner across the money tables, plus fee settings and pricing;
  2. the direct route;
  3. the You collect route and organisation limits;
  4. settlement details and withdrawals;
  5. refunds and disputes;
  6. reconciliation;
  7. route switching;
  8. the Settlement view and notifications;
  9. Giving Pro live.

## 15. Calls Claude made (owner may override)

- **Approach 3:** shared money foundations, with organisations as a third owner (§4).
- **The `giving_collect` switch** gates the You collect route in code (§5.2).
- **Switching to direct** releases held money at once. **Switching to You collect** sweeps nothing. Two accounts are shown as one balance (§6).
- **Default rates as basis points:** the 150–1000 bps range, and a per-organisation fee as a serious action (§7).
- **Organisation limit defaults:** ₦2,000,000 daily, ₦500,000 first withdrawal, the first ₦200,000 without a wait, then the halving wait (§7).
- **Who withdraws:** the owner, plus HQ admins the owner allows. Branch admins can't (§8).
- **Refunds:** requested by the owner or Finance, approved by two staff. TipMe bears the dispute fee on You collect gifts (§9).
- **The bank name** must match the registered name, with partial matches to the Bank names queue (§8).
- **A withdrawal spanning two accounts:** one ₦50 fee for the organisation, TipMe pays the second (§6).
- **Refunds:** whole gifts only. Bank-transfer gifts can't be refunded through TipMe (§9).
- **Disputes:** full handling for You collect gifts; direct gifts are handled as direct tips are today (§9).
- **Permissions:** `giving.route` and `giving_fee.set` go to the owner role only (§13).
