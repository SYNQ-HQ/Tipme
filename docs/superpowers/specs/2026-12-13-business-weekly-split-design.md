# Businesses: "Split this week's tips" (design)

**Date:** 13 Dec 2026 · **Status:** design for the owner, partner and legal. Nothing goes on screen until the partner and legal approve. · **Base:** `origin/dev` at `43a68751`

**Who reads this.** The owner decides. A builder writes the plan from it later. Sections marked **(engineering)** are for the builder; the rest is plain words. Users never see the provider's name: in the product it is always "our payment partner", and the copy examples below say "the partner".

**Not an approval.** This is a product design. It is not legal, tax, regulatory or payment-partner approval. **D-04 (custody) and D-05 (refunds and chargebacks) stay OPEN** in `docs/00-DECISIONS.md`, and this document does not edit that file. AGENTS.md's hard stop still applies: no real money moves on any of this until an accepted ADR records the flow and the owner turns its switch on.

**Where this comes from.** The owner's request of 13 Dec 2026 ("Split this week's tips", design doc first). A money check the same day found that a weekly, owner-led split can't be built on today's money model; its findings are summarised in section 2 and not repeated in full.

---

## 1. Intent, goals, non-goals, anti-goals

**Intent.** Many Nigerian businesses already share a "tip jar" among staff at the end of the week. The owner wants a business owner to do this in TipMe: tips given to "the whole team" at a location are shared across the staff who earned them, fairly and visibly.

**Goals**

- A supporter can tip the whole team at a location, not just one person.
- The business owner decides how team tips are shared among their staff, within limits that protect staff.
- Every staff member can see exactly what they got from team tips and why.
- Each naira is in the ledger at every step, and refunds and chargebacks after a split come out right.

**Non-goals (not in this design)**

- Splitting tips given to one named person. Those stay that person's, apart from an agreed business share (option B, 11 Nov). A weekly split never touches them.
- Paying staff wages or salaries, or anything that looks like payroll.
- A business-wide naira total beyond what the owner's 13 Dec Q5 change allows (totals show when 3 or more people tipped).
- Team tips at a business with nobody on the team (no one checked in this week).

**Anti-goals (we must not do these, even by accident)**

1. **TipMe holding money longer than needed.** Every day TipMe holds other people's money adds custody risk (D-04) and partner/licence questions. A design that holds a week's tips "just in case" is worse than one that pays out within days.
2. **Staff seeing less than they're owed.** No owner choice, rounding rule, refund or late action may quietly leave a staff member short, or hide from them what the team earned.
3. **Anyone identifiable from small groups.** A split screen must not let the owner, or other staff, work out which supporter tipped, or what one person earned, from groups smaller than 3 (`MIN_GROUP=3`). Personal amounts show to the business only if the person opted in (`share_amounts`).
4. **The owner able to cut someone to zero** without that person seeing it and being able to report it.

## 2. How money flows today

- **A tip to one person** is a direct charge on that staff member's own partner account ("the account collects"), with TipMe's fee taken as a platform fee. New recipients may instead be on **You collect** (ADR-0016): TipMe's own account takes the payment and holds the person's part in `held_for_recipients` until it transfers it to them.
- **A business share** (option B, 11 Nov) moves after the tip settles: staff → TipMe → business, two transfers, because the partner refuses account-to-account transfers. TipMe holds the share only between the two legs. The business has a receive-only partner account (payouts and transfers, no card payments). The ledger line is `business_payable`.
- **Team tips are designed but not built.** The `team_tips` switch is a money switch, off and marked not built; the team-tip routes were never added. The plan (Q10, M17) splits a team tip equally among people on shift **at the moment of the tip**, with no business share, and stores it in the append-only `team_tip_splits`. There is **no pool**: no ledger code for "team money not yet divided".
- **A gap the old plan didn't solve.** A direct charge goes to one account. A team tip has no single owner, so it can't be a direct charge to "the team". It has to land on **TipMe's account** (You collect) or on **one account and be moved out** (another option-B style chain). Every approach below has to pick one; A and B use You collect.

## 3. Three approaches

### A. A weekly pot held by TipMe, split by the owner

**How it works.** Team tips at a location are collected on TipMe's account (You collect) and sit in a pot for that location until the week ends (Sunday 23:59 Lagos). On Monday the owner sees "Split this week's tips": the pot total and the people who were on shift, and shares it out. If the owner hasn't split it by **Wednesday 23:59**, TipMe splits it **equally among everyone on shift that week**, automatically. Then TipMe transfers each person's part to their own partner account.

- **Ledger (engineering).** New liability code `team_pool_payable`, owned by a location (`businessId` + `locationId`). At payment: TipMe's usual lines, with the net credited to `team_pool_payable` and debited to `held_for_recipients` (location owner). At the split: one transaction, keyed `team_split.<locationId>.<week>`, debits `team_pool_payable` and credits each person's `recipient_payable` (and moves `held_for_recipients` from location to person). Then today's collect transfers (kind `share`, TipMe → staff) pay each part. Needs ADR-0006 addendum and finance sign-off; it is not "custody-neutral" in spirit, because the pot is money nobody owns yet but TipMe holds.
- **New transfer kind.** None for the payout (reuses `collect_transfers` `share`). A new posting kind for the split itself.
- **Refunds and chargebacks.** Before the split: the pot gives the money back. After the split: each person gives back their part in proportion (the Q7 rule, remainder kobo on the largest part). If someone already withdrew, their payable goes below zero and their withdrawals stop until it's back up (Q8). On You collect, TipMe bears any loss it can't recover.
- **What staff see.** During the week: "Team tips this week at {location}: ₦X so far. {Owner} shares them on Monday." After: "You got ₦Y of ₦X, shared by {owner}." If the owner gave them less than an equal part, they see that and a "Report to TipMe" link.
- **Privacy.** The pot total shows only when 3 or more people tipped (Q5 as changed on 13 Dec). Under that: "Fewer than 3 tips this week." The owner's split screen shows each person's amount as the owner sets it (the owner is choosing it, so it is not a leak), but other staff never see each other's parts unless opted in.
- **Limits to protect staff (recommended).** Everyone on shift gets at least half an equal part; nobody gets more than three equal parts; the whole pot must be given out. An owner who is also staff can't give themselves more than an equal part.
- **Switch.** A new money switch `team_tip_pot`, on top of `team_tips`.
- **Trade-off.** It is what the owner asked for, literally. But TipMe holds up to **10 days** of team tips (7 days of the week plus 3 to split), which runs into anti-goal 1, D-04, and the You-collect holding caps. It reverses Q10/M17 and the append-only, at-the-tip `team_tip_splits`. It needs a new ledger code and the partner's yes to TipMe holding a pot for a business.

### B. Split at the moment of the tip, by the owner's weekly rule (recommended)

**How it works.** The owner sets **how** team tips are shared for the coming week, not the money itself: "Equal", or a weight per person (for example Ada 2, Tobi 1, Kemi 1), inside the same limits as A. Each team tip is split by that rule **the moment it is paid**, among the people on shift, and each part goes straight to that person. The weekly screen, "This week's team tips", shows how the week's tips were shared and lets the owner change the rule for next week. Nothing waits for the owner, so there is nothing to fall back on.

- **Ledger (engineering).** No new code. The team tip is collected on TipMe's account (You collect); `buildCollectPaymentPosting` learns to take `teamSplits` (today it refuses them), debiting `held_for_recipients` and crediting `recipient_payable` per person, exactly as one-person You-collect tips do. `team_tip_splits` stays append-only and fixed at the tip; it gains the weight used, for the receipt and audit.
- **New transfer kind.** None. Each part is paid with today's collect transfer (`share`, TipMe → staff), after the usual settle wait.
- **Refunds and chargebacks.** Each part gives back in proportion (Q7), remainder kobo on the largest part; Q8 below-zero rules apply. Refunds of team tips are refused today ("team tips" in the refund rules); that refusal is lifted only with this build.
- **What staff see.** Each tip in their list: "From the team tip at {location}: ₦Y (your share: 2 of 4)." A weekly line: "Team tips this week: ₦Z to you." A change to their weight shows as "{Owner} changed your share from 1 to 2, from Monday", with "Report to TipMe".
- **Privacy.** Same as A: location totals only at 3 or more tippers; per-person amounts to the business only with `share_amounts` on and 3 or more tips; staff see only their own part and the rule (weights are not amounts, so showing a person their weight is safe).
- **Notice.** A rule change takes effect from the next Monday (Lagos), and the staff affected are told when it is set, so nobody's share drops without warning.
- **Switch.** Uses `team_tips` (already a money switch, off). No new switch, unless the owner wants weights separately (`team_tip_weights`).
- **Trade-off.** The owner chooses the shares, but in advance, not after looking at the week's money. TipMe holds each tip only for the normal settle wait (about 48 hours), not a week. It changes Q10/M17 from "equal" to "equal or the owner's weights", but keeps "split at the tip". It still needs the partner's yes to team tips on TipMe's account.

### C. The business takes team tips and pays staff itself

**How it works.** Team tips are charged to the business's own partner account. The business shares them with staff in cash or by bank transfer, outside TipMe. TipMe shows the business the total.

- **Ledger (engineering).** Team tips credit `business_payable` only. No per-person lines, no new code.
- **New transfer kind.** None in TipMe. The business's account must be allowed card payments; today it is receive-only, so the partner would have to verify the business as a seller.
- **Refunds and chargebacks.** The business's account gives back the whole tip. TipMe can't help staff with any of it.
- **What staff see.** At best, a team total. TipMe can't show what they were owed or got, because it never knows.
- **Privacy.** Simple; staff amounts never exist in TipMe.
- **Switch.** `team_tips` with a business-collects mode.
- **Trade-off.** Least custody for TipMe. But it breaks anti-goal 2 outright: staff can't see what they're owed, and supporters tipping "the team" can't be sure the team gets it. It also makes the business the seller, which is a bigger partner onboarding step.

### Recommendation

**Build B.** It gives the owner control over how team tips are shared without TipMe holding a week of other people's money, keeps every naira traceable to a person at the moment of the tip, and needs no new ledger code. Consider A only if the owner says choosing after the week is essential **and** the partner and legal both say yes to a TipMe-held pot in writing. Don't build C.

## 4. Decisions this reverses or needs

- **Q10 / M17** (team tip split equally among people on shift when the tip is made). B keeps "at the tip" and changes "equally" to "equally or by the owner's weights". A reverses both: no split at the tip, a pot, and a later split.
- **`team_tip_splits` append-only at the tip.** B keeps it. A needs a new split table written at the week's end.
- **ADR-0006 (custody-neutral ledger).** B uses existing codes. A adds `team_pool_payable`, money held for a group with no single owner; it needs an ADR-0006 addendum and finance sign-off.
- **ADR-0016 (You collect).** A and B both put team tips on You collect, which today refuses team splits. That needs an ADR-0016 addendum. A also needs holding caps for a location pot, like the ones You collect sets for a person.
- **Q5** (business naira). The owner's 13 Dec change (totals when 3 or more people tipped) is assumed here.
- **The refund rule** refusing team tips (14 Nov "Refund tip") is lifted only with this build.
- **D-04 (custody) and D-05 (refunds, chargebacks) stay OPEN.** Nothing here closes them.

## 5. Questions for the partner

1. Can team tips at a business be collected on TipMe's account (You collect) and sent to several staff members' accounts by transfer? Is that the flow covered by the advice the owner reported on 19 Nov?
2. (Approach A only) Is there any licence or agreement concern with TipMe holding a pot of tips for a business's team for up to 10 days, before it is decided who it belongs to?
3. Any limit on the number or size of transfers per tip, per day, or per receiving account?
4. On a refund or chargeback after the parts were sent, can TipMe pull a part back from a staff member's account, or must it be held back from later tips?
5. (Approach C only) Could a business's receive-only account take card payments, and what would the business need to provide?

## 6. Questions for legal

1. Does an owner choosing how team tips are shared (B weights, or A after the fact) make tips part of staff pay in law, with tax or labour consequences for the business or TipMe?
2. Must staff consent to a business setting their share, as they do for a business share today? What notice is fair?
3. (A) Does holding a team pot change TipMe's position on custody (D-04) compared with You collect for one person?
4. What must the tip page tell the supporter? Suggested copy: "Shared among the 4 people on today at The Yellow Chilli, as the business sets it. Paid through the partner."
5. What records must be kept, and for how long, if a staff member disputes their share?

## 7. Owner's open questions (most important first)

1. **After the week or in advance?** Must the owner split the week's money after seeing it (A, TipMe holds up to 10 days), or is setting the shares for the week in advance enough (B, paid within about 2 days)?
2. **Who is in the split?** Only people on shift when the tip was paid (today's rule), or everyone who worked at that location that week?
3. **Staff protection limits.** Are "at least half an equal part, at most three equal parts" the right floor and ceiling, or do you want different ones?
4. **Staff consent.** Should a staff member have to accept a weight below an equal part, like a business share today, or just be told with 7 days' notice?
5. **Can an owner or manager who also works shifts take part in the split?** If yes, capped at an equal part?
6. **Fallback (A only).** If the owner doesn't split by Wednesday, is an equal split among that week's staff right?
7. **Business share on team tips.** Q10 says team tips carry no business share. Keep that?
8. **Who sets the rule.** Only owners, or location managers too?
9. **Rollout.** Staging first with the partner's sandbox, then one pilot business, before anyone else sees it?
