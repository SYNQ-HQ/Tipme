# ADR-0027 — Business Pro's reports

Date: 2027-01-01
Status: PROPOSED. The owner approved the drawings (review board, batch 49) and asked for them to be built on 1 January 2027. Behind the `business_pro_extras` switch, which is off. Merging and turning it on each need the owner's yes.
Owners: Product (owner), Engineering

This is a product decision, not a legal approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

Business Pro sells room: 25 staff and 25 places. The owner asked for it to be worth having by itself. A business can see one week at a time (PR B7). It can't see a month, compare two, or give anyone a file.

A business must not learn what one person was tipped (owner, 14 November 2026), unless that person shares it. The week page keeps that by adding naira up a day at a time, and only when at least 3 tips and 2 people nobody has shown are in the sum. A month's total beside four weeks' totals could undo it: the difference may be one tip.

## Options considered

- **Add up the month by itself, with the week page's rules.** Each total would pass alone. Together with the weeks it can give away the days a month and a week don't share.
- **Store a snapshot of each month, and check each new one against all earlier ones.** Safe, and complicated: what was said has to be kept for ever, and a mistake can't be recalculated.
- **Only add up amounts the week page already gives.** Chosen.

## Decision

1. **A report's naira is a sum of the week page's own amounts** (`weekFigure`): the days that fall wholly inside the period, and each place's part of them only in a week where the week page shows that place. Whoever holds every week and every report knows nothing about a person that the weeks alone don't say. `packages/database/test/business-report.test.mjs` tries this on 60 made-up businesses, by working out every combination of everything shown.
2. **No naira at all unless at least 3 people were tipped** in the period, at the place or across the places.
3. **The report says what it leaves out.** Tips on days too quiet to add, or on days a week joins across two months, aren't in the amount. The report says how many, or "a few" for one or two.
4. **Nobody has an amount**, even someone who shares theirs on the week page. People have counts, under the same rules as there.
5. **Nothing is stored.** A report is added up when it is opened, so past months are there as soon as a business has Business Pro. A tip refunded later leaves its month.
6. **A month is finished at 03:00 on the 1st, Lagos.** A payment made before midnight can be confirmed after it.
7. **Who sees it.** An owner sees every place. A manager of one place sees that place. Free is refused with `403 BUSINESS_PRO_REQUIRED`.
8. **The email on the 1st has counts only**, goes to each owner with a confirmed email, and has its own setting, `mail_preferences.business_reports`, on until they turn it off.
9. **When staff share tips with the business** under an agreement, the amounts are from before that share, and the words say "after TipMe's fee" instead of "your staff kept".

## Consequences

- **Counts can be compared.** A month's count beside the weeks' can tell one tip from two at a place, where the week page says "fewer than 3". It is never naira and never a name. Accepted.
- **A quiet place may show no naira for months.** That is the week page's rule too, and the report says why.
- **A long-running business reads a year of tips each time it opens a year.** It is one indexed read per place. If it gets slow, finished months can be stored then.
- An accountant's access is ADR-0028. The customers' page, more prints and new names come later, each in its own pull request behind the same switch.
