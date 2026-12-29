# The bank-name check on You collect

Staff runbook. Spec: `docs/superpowers/specs/2026-12-09-bank-name-check-design.md` (§3, §4, §7). Owner approved the
design in chat on 9 Dec 2026; the builder's calls (spec §5) can be overturned by the owner.

This is a product and engineering control. It is **not** a regulatory approval, a licence, a KYC process or written
confirmation from the payment partner. D-03, D-04, D-06, D-07 and D-11 stay open (`docs/00-DECISIONS.md`). The check
ties a recipient's payout bank to the legal name they typed. It does not prove who they are: nothing checks the
typed name against an ID until KYC exists.

Never name the payment provider in anything a person sees. Say "our payment partner".

## What the check does

When someone on You collect adds a bank, the server asks for the bank's own account name. It never trusts a name
from the browser. It compares that name with the legal name the person typed, ignoring case, accents, punctuation,
titles and word order.

| Result                                      | What happens                                                                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| First and last name both found (match)      | The bank is saved and the flow carries on.                                                                                       |
| Some words in common, not both (partial)    | The bank is saved but waits for staff, and **withdrawals pause**. The person sees "We're checking this by hand."                 |
| No words in common (none)                   | The bank is refused, **nothing is saved** and nothing is sent to our payment partner. The person sees the name-mismatch message. |
| The bank's name can't be read at the moment | The person is asked to try again. Nothing is saved and the email code is not spent.                                              |

The payment partner's own check stays. If it refuses a bank, the bank is still refused, even after staff approve.

## The queue

Ops, You collect, **Bank names** (`/ops/collect/bank-names`). It needs the permission `bank_names.review` (money,
sensitive). Opening the queue asks for a fresh authenticator code, because it shows legal names. It is given to the owner role only; the owner grants it to others.

Each open review shows the handle, the typed legal name, the bank's account name, the institution and last four
digits, where it came from (added now, or the one-off check), why it is here, when it opened and whether withdrawals
are held. The bank's name is kept sealed only until a decision, then wiped. Reading the queue is audited (a count,
never names).

### How to decide

- Compare the two names. A reordered name, a missing middle name or a married name is usually the same person.
  Someone else's name, or a business name for a person's page, is not.
- **Approve** is a serious action (`collect_bank_name.approve`) and needs a **second staff member**. It lets money
  leave, so it is never one person where a second exists. After approval the review closes, the hold is released and
  the person gets an in-app notice. The partner's own answer then decides: if the partner refuses the bank, it is
  still refused.
- **Refuse** is one person, with a reason and a fresh code. It removes the bank, closes the review, releases the hold
  and tells the person in the app and by email. Before verification their typed legal name is cleared; after
  verification it stays locked.
- The generic issue close does not work on these issues (`ISSUE_BANK_NAME_DECIDE`). Use the Bank names screen.
- If the person adds another bank, or an account reset removes the bank under review, the open review closes as
  superseded and the hold is released. A reset that keeps the account's bank leaves the review and hold in place.

### Organisation rows (Giving)

A Giving organisation's bank is checked against its **registered name** (filler words such as Ltd, Trustees,
Incorporated and Nigeria are ignored). A full match passes, no match is refused when the bank is saved, and a partial
match (for example the same name with a branch added, or initials such as RCCG) waits here as a row marked
**Organisation**, showing the registered name and the name at the bank. Withdrawals wait until staff decide.

- **Approve** is the serious action `giving_bank_name.approve` (`bank_names.review`): a second staff member, and never
  one of the organisation's own admins. It is refused if the bank changed or the registered name changed since the
  check.
- **Refuse** is one person, with a reason and a fresh code. The bank is marked rejected and replaced, the review closes,
  and the organisation's owner is told in the app to add a bank in the registered name.
- Both routes are `POST /v1/ops/giving/bank-name-reviews/:reviewId/approve|refuse` and work on organisation rows only.
  A page's review keeps its own routes under `/v1/ops/collect/bank-names/`.

### Business rows

A business's bank is checked too (owner, 27 Dec 2026), against the **business's name** as people see it on TipMe. That is
the name it trades under: TipMe holds no registered name for a business. A match (filler words such as Ltd and Nigeria
are ignored) can be withdrawn to at once. Anything else, partial **or nothing in common**, is saved and waits here as a
row marked **Business**, because the account may be in the company's or the owner's name. Withdrawals wait until staff
decide. If the bank gives no name for the account, nothing is saved.

- Before approving, check that the account belongs to the business: its registration, or its owner's name against what
  the business gave when it was verified. Ask through the contact on the business's page, never one given on the request.
- **Approve** is the serious action `business_bank_name.approve` (`bank_names.review`): a second staff member, and never
  one of the business's own managers. It is refused if the bank or the business's name changed since the check.
- **Refuse** is one person, with a reason and a fresh code. The bank is removed and every owner is told in the app.
- Both routes are `POST /v1/ops/businesses/bank-name-reviews/:reviewId/approve|refuse` and work on business rows only.
- A bank that **replaces** another also waits 24 hours before withdrawals go to it, even when its name matches or staff
  approved it. The first bank has no wait. Every owner is emailed when the bank changes. If an owner says they didn't
  change it, pause the business from its page under Businesses.
- If the business's name changes after the check (only possible before it is verified), an owner has to add the bank again.
- Banks saved before 27 Dec 2026 keep working and are checked the next time the bank is saved.

## The one-off check of existing banks (`bank_name_backfill`)

People who already had a bank on You collect before this check existed have no stored result. The switch
`bank_name_backfill` (Ops, Switches; **off by default**) lets the worker check them in the existing 15-minute
payout-setup run. No new scheduled job is added.

How it differs from adding a bank:

- It **never refuses**. Partial, none and unavailable all go to staff, and the person's withdrawals pause until staff
  decide. A clean match changes nothing else.
- Banks our payment partner already refused are skipped.
- It reads each stored bank from our payment partner (the destination read), and compares its `account_name` with the
  stored legal name. If the name is empty but the account number is present, it resolves that number in memory only.
- An answer with no usable name and no usable number is a failed read, logged as `read_failed`. The run stops after
  3 such answers in a row, or after 3 rate-limited reads in a row. The next run tries again.
- After 5 failed tries a bank goes to staff as "Couldn't read the bank's name".
- At most 50 partner reads per run (`BANK_NAME_BACKFILL_MAX_READS`), so a backlog spreads over many runs.

### Before turning on `bank_name_backfill`

Nothing in tests, scripts or CI may call the payment partner for this. Staff do one read by hand.

1. In the payment partner's **sandbox** only, take a test destination (a test bank account on a test account).
2. Do one read-only `GET /v1/payouts/destinations/{id}` for it, with the account header set to that test account.
3. Confirm `account_name` comes back **filled in**. A filled `account_number` alone is not enough for the main path.
4. If it is filled in: tell the owner, and turn the switch on when the owner agrees (spec §7, question 5). Turning it
   on in production needs a reason and a fresh code.
5. If it is **not** filled in, or never is: **leave the switch off and tell the owner.** The fallback is a different
   design (asking people to re-confirm their account number at their next withdrawal). It is not built; the owner
   decides it in a follow-up plan (spec §4).

Record the result without ids, names or numbers. The sandbox does not run the partner's own name check, so this read
shows only that the field exists, not that the check works.

### Watching it

In the worker logs:

- `payout_setup.swept`: the totals of each 15-minute run.
- `collect_bank.name_check`: one line per bank, with `outcome` (`match`, `partial`, `none`, `unavailable`,
  `read_failed`) and `source` (`add` or `backfill`). Never a name, number or profile id.
- `collect_bank.name_check_backfill`: the run's totals (`checked`, `matched`, `review`, `failed`) and `left`, the
  banks not yet checked. Banks whose page has no payment account at the partner can't be read and aren't counted. **When `left` reaches 0 the one-off check is done**; the switch can then go off.
- `collect_bank.name_check_stopped` with `empty_answers` or `rate_limited`: the run stopped early. Repeated stops
  mean the partner is not answering as expected. Turn the switch off and tell the owner.
- `collect_bank.name_check_backfill_failed`: the run failed as a whole. The sweep itself still ran.

If a large share of banks lands in the queue, stop and tell the owner before deciding them one by one.

## Holder names for older banks

Separate from the check above. Since 13 Dec 2026 (owner) TipMe keeps the bank account holder's name, sealed, on a
person's current bank and shows it only to that person (Withdraw and Settings). New and changed banks get it from the
bank lookup at the time; a direct page's bank still saves if the lookup gives no name. Banks saved before then have
none until this backfill fills them. Businesses and organisations never keep one.

It is a script, never scheduled, run by hand in the worker's container with the worker's environment. It never moves
money, and prints counts only, never a name, number or profile id. Only a bank lookup's answer is ever stored: it reads
the payment partner's record of each bank for the **full** account number, checks the last four digits are this
bank's, and looks that number up. The record's own account name is never stored, because it may be the name TipMe
sent. A record with no full number of this bank (none, masked, or another account's) is counted as having "no full
account number to look up". Deleted accounts are never read or written.

**Before the first `--write` in production**, staff do one check by hand in the partner's **sandbox** only: create a
test destination sending a deliberately different account name from the bank's, read it back (read-only
`GET /v1/payouts/destinations/{id}`) and confirm `account_number` comes back as the full number. Record the result
without ids, names or numbers. If the number comes back masked or empty, the backfill can fill nothing: tell the owner
and don't run `--write`.

1. Dry run (the default): reads one batch and writes nothing.
   `node apps/worker/dist/scripts/fill-bank-account-names.js`
2. Write: batches of 50, 250 ms before every partner call but the first (a bank costs up to two calls), at most 500
   banks per run.
   `node apps/worker/dist/scripts/fill-bank-account-names.js --write`
   Options: `--batch=N` (1 to 200), `--max=N` (1 to 10,000), `--pause-ms=N` (0 to 60,000).
3. Run it again to carry on. Only current banks with no name are read; a bank re-added meanwhile keeps its own.
   A failed read counts one try for that bank and the run carries on; after 5 tries the bank is left alone
   (`account_name_tries`). Three rate-limited reads in a row end the run without counting a try.

The last line gives what was filled, what failed (and how many had no full number to look up) and what is `left`.
When `left` reaches 0 the backfill is done. Banks whose page has no payment account at the partner can't be read and
aren't counted.

If the API logs `payout_account_name.unreadable`, a kept name could not be opened: the sealing key
(`MAIL_SEAL_KEY`) is wrong or was rotated. The person sees their bank without a name; fix the key.

## Open questions only the owner can answer

From spec §7: whether direct pages get the same check (businesses do since 27 Dec 2026); whether approval needs one person or two; who
besides the owner holds `bank_names.review`; whether the owner accepts that the check proves the bank matches the
typed name and not the person's identity until KYC exists; and whether staff may turn on `bank_name_backfill` in
production after the sandbox read.
