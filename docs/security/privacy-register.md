# Privacy register

What personal data TipMe holds, why, who can see it and how long it is kept. This page starts with TipMe Giving
(plan `2026-11-26-tipme-giving-phase1`, spec §8, G13); other products add their entries in the same format.

**Status: provisional.** Every Giving entry below is **provisional until D-07 and a legal check**. D-07 (retention) stays
OPEN in `docs/00-DECISIONS.md`, and no lawyer has reviewed these periods. Nothing here says a period, a purpose or a
practice is lawful or approved; it records what the code does now so it can be checked.

Columns: **Data** is what is held. **Why** is the only use. **Where** is where it is stored. **Who sees it** is who can
read it. **Kept** is how long, and what removes it.

## TipMe Giving

| Data                                       | Why                                                                                             | Where                                                                                    | Who sees it                                                                                                                                    | Kept                                                                                                                                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Giver name (optional)                      | Shown with the gift to the organisation, only when it turned on "ask for name" (off by default) | `giving_gifts.giver_name`                                                                | The organisation's admins, with the gift; in exports only when the giver gave it. Never in staff lists by default                              | With the gift. Not deleted by the retention job. Provisional until D-07 and a legal check                                                                                                           |
| Receipt email                              | The giver's receipt only                                                                        | `giving_gifts.receipt_email_sealed` (sealed with the mail sealing key) and a masked hint | The giver (their receipt). The organisation sees it only if the giver ticked "Share my contact with {Organisation}". Never linked across gifts | 180 days (`GIVING_RECEIPT_EMAIL_DAYS`), then the sealed address and hint are cleared by the daily retention job, unless the contact was shared. Provisional until D-07 and a legal check            |
| Share-contact choice                       | Records whether the giver agreed to share their contact with that organisation, for that gift   | `giving_gifts.share_contact`                                                             | The organisation's admins (as the reason the email is shown); staff in the gift record                                                         | With the gift. Not deleted by the retention job. Provisional until D-07 and a legal check                                                                                                           |
| Note and purpose note                      | The giver's own words to the organisation, and what the gift is for                             | `giving_gifts.note`, `giving_gifts.purpose_note`                                         | The organisation's admins. Not shown in staff lists by default                                                                                 | With the gift. Not deleted by the retention job. Provisional until D-07 and a legal check                                                                                                           |
| Verification documents                     | Checking that an organisation is who it says it is                                              | Private file storage, only if TipMe holds them (see below)                               | Staff with the verification permission; every view is audited                                                                                  | If TipMe holds verification documents: private, staff view audited, kept while active plus 6 years after closing. No deletion job in phase 1. Provisional; may change with how verification is done |
| Organisation contacts (name, email, phone) | Reaching the organisation about its page, verification and its account                          | `giving_organisations` (contact fields) and the admins' accounts                         | The organisation's admins and staff with the Giving permission                                                                                 | While the organisation is active; after it closes, until the owner and legal decide (not decided). Provisional until D-07 and a legal check                                                         |

Notes.

- **Verification documents depend on an open owner decision (O1).** How organisations are verified is not decided; it
  may go through our payment partner's own checks, in which case TipMe may hold few or no documents. The entry is true
  either way: it applies only to documents TipMe itself holds.
- **No giving profile across gifts.** Nothing links two gifts by email, device or name. The receipt email is not used for
  anything but the receipt.
- **No phone number from givers.** Receipts are email only until D-11.
- **The job.** `deleteExpiredReceiptEmails` (`packages/database/src/operations/giving-retention.ts`) runs on the existing
  01:00 Lagos analytics job, in batches of 1,000 by id. It clears only the email and its hint; the gift row, amount and
  any name stay. It runs even while the `giving` switch is off (see `docs/runbooks/settings-and-switches.md`).
- **Not an approval.** D-04, D-06, D-07 and D-11 stay open. This register is not legal advice and does not describe TipMe
  or Giving as licensed, regulated or approved.
