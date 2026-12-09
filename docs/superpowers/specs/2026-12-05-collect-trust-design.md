# You collect: the ₦50k allowance, clean days, the ₦200k seal, and same-bank on direct pages

**Status:** draft for the owner's review (5 Dec 2026)
**Builds on:** `docs/superpowers/specs/2026-11-19-you-collect-design.md` §8–9 (fraud guards and settings), which this replaces where they differ.
**Facts this was written from:** `origin/dev` at b19baa5e. The file and line references below are from that commit.

## 1. Why

You collect protects TipMe against stolen-card tips. Today's guards are flat, and strict for honest people:

- Every tip in a new account's first 7 days waits 24 hours, even a ₦500 tip.
- The daily limit then ends 30 days after verification, whatever the account has done.

The owner wants three things:

- **Small sums move at once.** "Making someone wait 24 hours to cash out a small tip is poor UX."
- **The wait shrinks as an account proves itself.**
- **The daily limit stays sealed until there is real KYC.** "1M is still tooo much. Let's seal at 200k till kyc."

The owner also wants the same-bank check, which catches one person running several pages, to cover direct pages too.

**What success looks like:**

- A new creator's first ₦50,000 of tips is withdrawable as soon as it settles.
- An account that keeps receiving tips with no trouble reaches no wait in about a week of tip days.
- Withdrawals never exceed ₦200,000 a day for any You collect account until KYC exists.
- Two pages sharing one bank account always reach staff before money can leave the second.

**Anti-goals:**

- Anything that lets a stranger slow down someone else's money.
- Anything that lets one person get past the limits by splitting tips.
- Any wording that suggests TipMe or a regulator has verified the person's identity. D-04, D-06 and D-11 stay open, and nothing here is KYC.

## 2. The owner's decisions

| #   | Decision                                                                                                                                                                                                                                                        | When            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| D1  | A new You collect account's **first ₦50,000 of tips, counted per recipient**, has no new-recipient wait. The wait applies only to tips above that. Admin setting, default ₦50,000. A per-tip threshold was rejected because splitting tips would get around it. | 3 Dec           |
| D2  | The wait on each new tip **halves for every clean day with tips**: 24 h, 12 h, 6 h, 3 h, 1 h, then none.                                                                                                                                                        | 24 Nov, 3 Dec   |
| D3  | A clean day is a day on which the account **received tips** and had **no dispute or chargeback, refund, upheld report, staff hold or same-bank flag**. A bad event sends the account back to day 1.                                                             | 24 Nov          |
| D4  | **Only reports staff act on count.** An anonymous report on its own never resets anyone.                                                                                                                                                                        | 5 Dec           |
| D5  | Halving applies to **new tips only**. A tip's wait is fixed when it arrives, as today, and tips already waiting keep their time.                                                                                                                                | 5 Dec           |
| D6  | The daily withdrawal limit is **₦200,000 for every You collect account, with no end date, until KYC exists**. No doubling. Admin-settable.                                                                                                                      | 3 Dec, 5 Dec    |
| D7  | The **₦50,000 first-withdrawal cap stays**.                                                                                                                                                                                                                     | 24 Nov          |
| D8  | **The same-bank check covers direct pages too.** A match **holds the newcomer's withdrawals until staff clear it**, in the same Ops screen as You collect's same-bank flags.                                                                                    | 3 Dec, 5 Dec    |
| D9  | Tiered KYC (Tier 0 ₦50k, BVN ₦200k, NIN + address ₦500k+ a day) is **its own spec, later**, after an ID-check vendor is chosen. Out of scope here.                                                                                                              | 3 Dec           |
| D10 | On a same-bank match, **the page saving now is held**: whichever page just added the shared bank account, direct and You collect alike. Revised by the owner on 5 Dec; it replaces "the newer account is held". See §4.5 for the reason and the known gap.      | 5 Dec (revised) |
| D11 | A dispute or chargeback resets clean days **when it is opened**, whatever its outcome. The cost to an honest creator is only that new tips wait again.                                                                                                          | 5 Dec           |

## 3. Approaches considered

- **Running total under the profile lock (chosen).** When a tip settles, `scheduleCollectTransfer` locks the profile row, sums the recipient's shares so far and counts clean days, then fixes `release_after`. This follows today's lock order (tip, then profile, as in `reverseTip`). Its cost is one locked read of a few rows per collect tip.
- **A stored trust row per recipient**, updated by every bad-event path. It's cheaper to read, but every path (disputes, refunds, suspensions, holds, same-bank) has to remember to update it, and a missed one fails silently. Rejected.
- **A nightly job that recomputes trust.** It's simple, but can be up to a day stale, and a bad event late in a day would not stop that day's tips. Rejected.

## 4. Design

### 4.1 The allowance (D1)

- **The total.** It is the sum of what supporters paid: `tips.gross_minor` (the tip amount the supporter chose) for every tip that has a `kind = 'share'` row for this recipient, in **every status**. So "your first ₦50,000 in tips" is literally true, and the stricter reading wins: the recipient's share, after fees, is smaller. Shares later cancelled or refunded still count, so a refund can't refill the allowance. (My call, after the builder check.)
- **Where it is computed.** In `scheduleCollectTransfer`, under a `SELECT … FROM profiles WHERE id = $1 FOR UPDATE` taken after the tip lock. That serialises two tips to one recipient settling at the same moment.
- **The tip that crosses the line waits in full.** If the total before this tip is below the allowance and the total after it is above, the tip's share gets the clean-days wait (4.2) on its whole amount. Shares stay one row per tip, so the unique index `collect_transfers_one_share` and the `tipme-collect-<tipId>` key are unchanged.
- **Inside the allowance**, `release_after = settledAt`, and the transfer goes at once, as for an established account.
- **When the allowance applies.** Only while the wait would otherwise apply. Once the account reaches no wait (4.2), the allowance no longer matters.
- **New setting `allowanceMinor`.**
  - Default 5,000,000 kobo (₦50,000).
  - Bounds 0 to 50,000,000 kobo (₦0 to ₦500,000). 0 turns the allowance off.
  - The serious action is the same as for the other settings: `collect_settings.change`, `fees.manage`, a second person.

### 4.2 Clean days (D2, D3, D5)

- **The wait for a new tip** is `delayHours` halved once per clean day, rounded down to whole hours. A result below 1 hour becomes 0.
  - With the default 24 h, that gives 24, 12, 6, 3, 1, then 0.
  - **Pure halving, my call.** If staff raise the setting, it keeps halving: 72 h gives 72, 36, 18, 9, 4, 2, 1, then 0, which is seven clean days.
  - If staff set `delayHours` to 0, there is no wait at all.
- **A day** is a Lagos day, the same day the withdrawal limit uses (`lagosDayStart`).
- **A clean day** is a **completed** Lagos day (before today) with both:
  - at least one settled tip to this recipient (direct or collect), and
  - none of the bad events in 4.3 on that day.
- **Counting** starts from the later of these two:
  - **The account's start.** This is `profiles.created_at`. An account reset doesn't change it, and the reset build keeps it that way.
  - **The end of the day of its latest bad event.** Days on or before that day never count.

  The count can stop once the wait reaches 0: at most 7 clean days at the 72 h maximum, 5 at the default.

- **Fixed at arrival (D5).** `release_after` is computed once, when the tip settles. A later clean day doesn't shorten a tip that is already waiting, and a later bad event doesn't lengthen one. Bad events already have their own holds: disputes block the share through `canReceive`, and same-bank moves shares to review.
- **The `delayForDays` window is retired.** "First 7 days after sign-up" is replaced by clean days.
  - The ops field is removed.
  - The column stays, because `collect_settings` is append-only and old rows keep it. New rows write its current value, and no code reads it any more.
  - **My call:** an account that signed up long ago but has had few tip days still waits. Waiting depends on how many tip days are clean, not on the calendar.

### 4.3 Bad events (D3, D4)

Each is read per recipient, with the time it happened:

| Bad event                                      | Where it is read                                                                                                                                                                                            | Its time                                               |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A dispute on a collect tip (D11: when opened)  | `disputes` JOIN `tips` (`tips.profile_id`)                                                                                                                                                                  | `disputes.created_at`                                  |
| A chargeback or partner refund on a direct tip | the `payment_reversed` issue (`subject.attemptId` → `payment_attempts` → tip → profile). The ledger reversal is written only later, when staff act (`payouts.ts:550-558, 661-695`), so it is not the signal | `issues.opened_at`                                     |
| A staff refund                                 | `tip_refunds` JOIN `tips`, any status except `FAILED`                                                                                                                                                       | `tip_refunds.created_at`                               |
| **An upheld report (D4)**                      | Staff suspend the page (`setPageSuspension`, audit `page.suspended`) or freeze its withdrawals (`withdrawal_holds` reason `account_takeover`)                                                               | the audit event's time / `withdrawal_holds.created_at` |
| A staff hold on a transfer                     | `collect_transfers` moved to `review/staff` (`holdTransferForReview`, audit `collect_transfer.held`)                                                                                                        | the audit event's time                                 |
| A same-bank flag                               | `issues` `kind = 'collect_same_bank'`, `subject->>'profileId'`                                                                                                                                              | `issues.opened_at`                                     |

- **Reports.** An anonymous report (`profile_reports`) is **not** a bad event. It counts only through what staff do about it.
- **My call: any page suspension counts, whatever its reason.** Staff chose to act, so it counts. A suspension later lifted still counts for its day.
- **No new issue kind.** Each bad event already opens or comes with staff attention: `dispute_opened`, `payment_reversed`, a refund action, `profile_reported` or the suspension, the staff action itself, `collect_same_bank`. Going back to day 1 adds no new issue.
- **What happens to tips already waiting** is unchanged. The dispute "hold completely" rule of 24 Nov is today's dispute behaviour: `canReceive` blocks the disputed tip's share, and `held_minor` holds from the balance.
- **Index.** `issues` has no index on `subject`. The query filters by `kind` and `opened_at`, and the plan decides whether to add a partial index on `(kind, (subject->>'profileId'))`.

### 4.4 The daily limit sealed until KYC (D6, D7)

- **The limit applies to every You collect account**, verified or not, while no KYC exists. `collectStatus`'s "young" check no longer applies the limit only for `newDailyLimitDays` after verification.
- **The `newDailyLimitDays` setting is retired**, the same way as `delayForDays`: the ops field is removed and the column stays. The KYC spec (D9) will bring its own tiers.
- **Unchanged:** the amount setting (`newDailyLimitMinor`, ₦200,000), the Lagos day, and the fee counting toward the limit (`collect-guards.ts:311`). **My call:** the fee keeps counting, so the limit means "₦200,000 leaves your balance".
- **The first-withdrawal cap (₦50,000) is unchanged.**
- **The test "the daily limit ends 30 days after verification"** (`tests/integration/collect-guards.test.mjs:942`) is rewritten to say the limit still applies after 30 days.
- **Ops hint.** The settings field's label is "New-account daily limit (₦)" and its hint reads "Per Lagos day, until ID checks exist." The wrong "after sign-up" hint and contract comment go.

### 4.5 Same-bank on direct pages (D8)

- **Hashing on save.** `PUT /v1/me/payout-destination` (`payout-destination.controller.ts:254-266`) computes `bankAccountHash(bankCode, accountNumber)` (`collect-verification.ts:124-132`) from the number it already has, and passes `accountHash` to `setPayoutDestination`. That runs `flagSharedBankIn`, as for collect.
  - Business bank saves stay unhashed, as today.
- **Who is held (D10, owner, 5 Dec, revised): the page saving now**, whichever page just added the shared bank account. This applies to every match, direct and You collect alike. The other pages are untouched: no hold, no issue, their shares are not moved and their clean days are not reset. The flag and the issue name the held page; the issue's subject also names the other page, and the issue names every page it shares the account with, for staff.
  - **Why it replaced "the newer account is held".** With that rule, any older page, even a dormant one, could save a creator's published bank account and freeze the newer creator's withdrawals, since a direct bank save checks no name. Holding the saver means someone copying another's bank account only holds their own page. A new page copying an established creator is still the one held.
  - **A page re-saving an account it already had** before the other pages added it is not held for them (for example, a re-add after a name change). Each page's first use of the account counts, including replaced bank rows.
  - **Pages saved before hashing.** A direct page whose bank was saved before this change has no hash on its row. When it sends the same account again (the same destination at the partner), that row gets the hash before the check, so its first use is when it was saved, and a page that copied the account meanwhile is the later one. The copier was not held when it saved (nothing matched then), and the re-saving page is not held either, since it was first.
  - **Staff notice (owner, 7 Dec 2026: "keep the re-save exception, add the staff notice").** When a saving page is not held for another page because it had the account first, and that other page has never had a `collect_same_bank` issue for this account (open or closed), TipMe opens one `same_bank_notice` for staff ("Bank account shared by two pages, nothing held"). Its subject names the later page (`profileId`) and the page that had the account first (`otherProfileId`); its dedupe key carries the account hash cut as the same-bank issues cut it, never the number. It is opened once per pair and account and never reopened once staff closed it. It holds nothing: no withdrawal hold, no transfer moved to review, the Transfers same-bank list (holds only) is unchanged, and it is not a bad event, so clean days are not reset. One staff member closes it with the normal Resolve; the issue page links the later page.
  - **First use is the order the saves happened in.** A save reads its time before it waits for the account's lock; a new hashed row is stamped no earlier than every row of that account already committed, so a save that waited is never counted as first.
  - **Known remaining gaps.** If someone saves a creator's bank account before the creator ever does, the creator is the page held when they save it, until staff clear it. A page saved before hashing that adds its account again under a **new** destination (not the same one at the partner) before ever re-saving the old one is treated as a first save, and is held if another page has the account.
- **When the held page is direct** (not on You collect):
  - It opens `collect_same_bank` for the newcomer, as today.
  - It places a **withdrawal hold** with a new reason, `same_bank`, linked to that issue (`holdWithdrawals` needs an open issue).
  - The request path and the payout start job already refuse or hold on any active hold (`payouts.ts:2378`, `payout-start.ts:523-556`).
  - The recipient sees today's paused-withdrawals wording.
- **When the held page is on You collect**, a match behaves as today: its shares move to `review/same_bank`.
- **Clearing.**
  - Staff use the same serious action, `collect_same_bank.clear` (`collect.manage`, a second person), from the same list on **Ops → You collect → Transfers**.
  - `clearSameBankHold` also releases a `same_bank` withdrawal hold for the profile.
  - **The generic issue close is refused for `collect_same_bank`.** Today one person can close it through `resolveIssue` (`issues.ts:1060-1125`), and because its severity is `account`, no hold is released (`issues.ts:693-698`). A direct page's `same_bank` hold would then have no way out, since `clearSameBankHold` refuses with `nothing_held` once no issue is open (`collect-ops.ts:494-495`). So clearing goes only through the two-person action.
  - The list shows direct pages as well. Its label becomes "Bank account shared by two pages". Each row says whether the page is direct or You collect.
- **Existing direct destinations are not backfilled.** Only the bank code and last 4 digits are stored. A direct page enters the check at its next bank save. That's a known gap, and staff can't close it from TipMe's data.
- **Unchanged:** replaced destinations still match. Same-bank matches across direct and collect pages either way.
- **Risk, noted, not fixed here.** The hash key is derived from the mail sealing key, so rotating that key stops new hashes matching old ones. That belongs to the key-rotation runbook.

### 4.6 What people see

These are my proposed words, for the owner to change.

- **Withdraw screen** (`withdraw-view.tsx`, `withdraw-state.ts`), for You collect:
  - **Inside the allowance:** no wait line.
  - **When a tip is waiting:** "Your first ₦50,000 in tips arrives straight away. After that, tips arrive {hours} after they're received while your account is new." The amount is the setting in force.
  - **The daily limit, shown in advance** (new): "You can withdraw up to ₦200,000 a day." Today it shows only as a refusal.
  - **The first-withdrawal line** is unchanged.
- **Status API** (`collect-bank.controller.ts:179-186`):
  - adds `allowanceLeftMinor`;
  - `newAccountDelay.hours` becomes the wait a tip arriving now would get;
  - `until` is dropped, because there is no fixed end date any more;
  - `dailyLimitMinor` is always present for collect.
- **Direct page with a same-bank hold:** today's paused-withdrawals wording. No new copy.
- **No word says "verified identity" or "KYC done".**

### 4.7 Settings after this change

| Setting                                       | Default             | Bounds               | Change                   |
| --------------------------------------------- | ------------------- | -------------------- | ------------------------ |
| Holding cap, amount / days                    | ₦50,000 / 30        | as today             | none                     |
| Reminder days                                 | 7, 21, 28           | as today             | none                     |
| **First wait (`delayHours`)**                 | 24 h                | 0–72                 | now halves per clean day |
| ~~Delay applies for (days)~~                  | —                   | —                    | retired (column kept)    |
| **Allowance with no wait (`allowanceMinor`)** | ₦50,000             | ₦0–₦500,000          | **new**                  |
| First withdrawal cap                          | ₦50,000             | ≥ minimum withdrawal | none                     |
| Daily limit                                   | ₦200,000            | ≥ minimum withdrawal | now applies until KYC    |
| ~~Daily limit applies for (days)~~            | —                   | —                    | retired (column kept)    |
| Reserve warning / critical                    | ₦500,000 / ₦250,000 | as today             | none                     |

## 5. Data and migration

**Migration `0142_collect_trust`:**

- `collect_settings.allowance_minor`: bigint, NOT NULL, DEFAULT 5000000, CHECK 0–50,000,000. The table is append-only, so the DEFAULT fills old rows without an UPDATE.
- `withdrawal_holds_reason` CHECK widened with `same_bank`.
- Optionally, the `issues` partial index of 4.3.

No backfill. No new table.

**Code that must learn the new setting** (each new setting needs all of these):

- `SETTING_KEYS`
- `collectSettingsPayload`
- `checkedCollectSettings`
- `SETTING_NAMES` / `SETTING_WORDS`
- the contract schema and the ops screen `FIELDS`
- `COLLECT_SETTING_WORDS` (audit)
- OpenAPI

Removing `delayForDays` and `newDailyLimitDays` from the request schema is a contract change. The plan decides between accepting and ignoring them, or dropping them, and checks the ops screen and tests either way.

## 6. Tests the plan must include

**Allowance:**

- Under the allowance: no wait.
- The crossing tip waits in full.
- After the line: the wait applies.
- Refunded shares still count.
- Two tips settling at once can't both slip under the line (barrier test, as in `account-reset-races`).

**Clean days:**

- The sequence 24, 12, 6, 3, 1, 0 over five clean tip days.
- A day with no tips doesn't count.
- Today doesn't count.
- Each bad event in 4.3 resets the count, and one test per event type proves it. A dispute later won still reset its day (D11).
- With `delayHours` 72, the ladder runs 72 → 0 over seven clean days.
- An anonymous report alone doesn't reset.
- A tip already waiting keeps its time when a clean day passes.

**Daily limit:**

- Still ₦200,000 sixty days after verification.
- The fee counts.
- The first cap still applies.

**Same-bank on direct pages:**

- A direct save with a matching bank holds withdrawals: the request is refused, and a payout already requested is held at start.
- Staff clearing releases it.
- A collect match behaves as today.
- The page saving now is held even when it is the older one; the other page is untouched, and an older page saving a newer page's bank account does not freeze the newer page's withdrawals (D10, revised).
- The generic issue close is refused for `collect_same_bank`.
- A business save is never hashed.

**Copy and settings:**

- The Withdraw lines.
- The new setting's bounds and approver words.
- The retired fields are gone from the ops screen.

**Tests that pin today's rules and must change:** listed in the facts doc (§F). Among them are `collect-schema.test.mjs` (`COLLECT_DEFAULTS` deep-equal), the raw positional `collect_settings` INSERTs in `collect-guards`/`collect-transfers` tests, and `collect-guards.test.mjs:942` and `:957`.

## 7. Docs to update

- `docs/superpowers/specs/2026-11-19-you-collect-design.md` §8–9 (a note pointing here)
- ADR-0016:68
- `docs/runbooks/payment-stuck-unknown.md:55` (`release_after` now follows clean days)
- `docs/runbooks/settings-and-switches.md`
- `docs/runbooks/admin-roles.md:90, 98`
- `docs/api/openapi.json`
- the threat model's You collect section

No `00-DECISIONS.md` edit: that file is the owner's.

## 8. Out of scope

- Tiered KYC (D9).
- Hashing business bank saves.
- Backfilling direct destinations.
- Shortening tips already waiting.
- A supporter-facing refund request (none exists).
- Rotating the bank-hash key.

## 9. Left to the builder

- Whether the clean-day count is one SQL query or several. It must be bounded and indexed.
- The exact advisory lock versus the profile row lock, keeping the tip → profile order.
- Whether retired request fields are accepted and ignored, or dropped (4.7 / 5).
- The `issues` index.
