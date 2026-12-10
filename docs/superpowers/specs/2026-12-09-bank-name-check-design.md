# TipMe's own bank-name check on You collect: design

**Status:** approved by the owner in chat, 9 Dec 2026 (items 1–6 of §2). The calls in §5 are the builder's, made
while writing this design; the owner can overturn any of them.
**Plan:** `docs/superpowers/plans/2026-12-09-bank-name-check.md`
**Code base:** origin/dev `087c71b2`.

This is a product and engineering decision. It is not a regulatory approval, a licence, a KYC process or written
payment-partner confirmation. D-03, D-04, D-06, D-07 and D-11 stay open (`docs/00-DECISIONS.md`). The check ties a
recipient's payout bank to the legal name they typed. It does not prove who they are: nothing checks the typed name
against an ID until KYC exists (D-06).

## 1. The gap

- `apps/api/src/profiles/collect-bank.controller.ts:203-224`, `lookup()`: resolves the account and returns the bank's
  account-holder name for "Is this you?". Nothing is stored and nothing is compared.
- `collect-bank.controller.ts:231-372`, `add()`: calls `registerBankEverywhere` → `addPayoutDestination` (POST
  `/v1/payouts/destinations`) with `accountName` = the typed legal name, and trusts the partner's status. `rejected` →
  `422 NAME_MISMATCH` with nothing saved. Anything else is saved through `setPayoutDestination`.
- The partner's create-destination reference says that for NGN, "the bank resolves the name and ignores a supplied
  value". `packages/payments/src/bachs/payouts.ts:655` says the same. The repo fixture
  `packages/payments/test/fixtures/collect/destination-usable.json` quotes `connect/payouts.md`: bank accounts "are
  approved the moment you register them".
- The partner's `connect/requirements.md` describes a live check against the connected account's own name: words
  match → saved, some match → "saved, and our team checks it", none → refused with `account_name_mismatch`. The same
  page says "The check does not run in the sandbox." TipMe has never seen that check work and cannot test it.
- `packages/database/src/operations/collect-verification.ts`, `markVerified`: verifies once the current bank is
  `usable` under the typed name's digest. So, as far as TipMe can show, a person can add an account in someone else's
  name and be marked verified.

## 2. Owner-approved design (9 Dec 2026)

1. In `add()`, the server resolves the account name itself (`provider.resolveBankAccount`). It never trusts a name
   from the browser. It compares that name with the typed legal name before anything is saved or verified.
2. The comparison ignores case, accents and diacritics, punctuation, titles and honorifics (Mr, Mrs, Ms, Miss, Dr,
   Chief, Alhaji, Alhaja, Pastor, Engr and similar) and word order. Banks often give "SURNAME FIRST MIDDLE". It handles
   middle names, initials, hyphenated names and married names.
3. Outcomes:
   - First and last name both found: **pass**, and the existing flow continues.
   - Some words in common but not both names: saved as **pending staff review**. This reuses
     `pending_review`/`manual_review`, and withdrawals are blocked while it is pending.
   - No words in common: **refused** with the existing `422 NAME_MISMATCH`, and nothing is saved.
4. Staff review: an ops queue behind a staff permission, following the ops-roles pattern. It shows the typed legal
   name next to the bank's account name, with approve and refuse. The bank's account name is sealed with the existing
   sealing service and kept only until the decision, then wiped. Refusing removes the destination and tells the
   person. Copy never names the payment provider ("our payment partner" if needed) and makes no regulatory claims.
5. Existing You collect people who are already verified get a one-off check. A mismatch, none or partial, goes to the
   staff queue, and their withdrawals pause until staff decide. Nobody is blocked for a clean match.
6. The partner's own check stays. If the partner returns `rejected`, the bank is still refused.

## 3. How it works

### 3.1 Adding a bank (`POST /v1/me/collect/bank`)

The order inside `add()`:

1. Existing cheap refusals, unchanged: `EMAIL_VERIFICATION_REQUIRED`, `NAME_LOCKED`, `WITHDRAWALS_PAUSED`,
   `BANK_CHANGE_HELD`, unknown bank.
2. **New:** `resolveBankAccount({ accountNumber, bankCode })` through `calling('resolve', …)`. This runs before the
   email code is spent, so an outage costs no code.
   - A thrown error or timeout → `503 PAYOUT_PROVIDER_UNAVAILABLE`. Nothing is saved and the code is unspent.
   - `null`, or a name with no words after normalising → `422 BANK_NAME_UNKNOWN`. Nothing is saved and the code is
     unspent.
3. The email code is spent, as today.
4. **New:** `compareBankName(body.legalName, resolved.accountName)`:
   - `none` → log `collect_bank.name_check {outcome:'none', source:'add'}`, then `422 NAME_MISMATCH`. Nothing is saved,
     and no partner account is created or renamed, so `restorePartnerName` has nothing to undo.
   - `partial` → continue with `nameCheck = 'review'`.
   - `match` → continue with `nameCheck = 'matched'`.
5. The existing flow: `personAccount`, then `registerBankEverywhere`. In `save()`:
   - The partner says `rejected` → `422 NAME_MISMATCH`, as today (item 6).
   - Otherwise the row is saved with `name_check = nameCheck`. When `nameCheck = 'review'` the row's `status` is
     `pending_review` whatever the partner said, and the review is opened in the same transaction (§3.3).
6. `settleCollectVerification`, unchanged. A row in review reads as `manual_review`.

### 3.2 Data

- `payout_destinations.name_check text NULL`, `CHECK (name_check IN ('matched','review','approved'))`. `NULL` means
  the row was saved before this feature and not yet checked. `payout_destinations.name_check_tries smallint NOT NULL
DEFAULT 0` counts failed backfill reads (BC-12).
- New table `collect_bank_name_reviews`: `id`, `profile_id`, `issue_id`, `destination_reference`, `source`
  (`add`|`backfill`), `outcome` (`partial`|`none`|`unavailable`), `legal_name_digest`, `bank_name_sealed` (nullable),
  `status` (`open`|`approved`|`refused`|`superseded`), `decided_by`, `decided_at`, `created_at`.
  - `CHECK (status = 'open' OR bank_name_sealed IS NULL)`: the database refuses to keep the bank's name once a review
    is decided.
  - A partial unique index allows one open review per profile.
- `issues.kind` gains `collect_bank_name`. `withdrawal_holds.reason` gains `bank_name`. `notifications.kind` gains
  `collect_bank_review`, `collect_bank_approved` and `collect_bank_refused`.
- The sealed name is `sealSecret(hkdf(sealing.key, 'collect-bank-name'), bankName)`, using the secret-box format.

### 3.3 A review opening (`add` partial, or backfill partial/none/unavailable)

All of this happens in one transaction, under the profile row lock that `setPayoutDestination` already takes:

1. Every current destination row of the profile gets `name_check = 'review'` and `status = 'pending_review'`.
2. Any open review for the profile is closed as `superseded`, its seal is wiped, its issue is resolved and its hold
   is released.
3. An issue is opened: kind `collect_bank_name`, dedupe key `collect_bank_name.<profileId>.<destinationRef>`,
   subject `{ profileId }`. Its note carries no names.
4. A review row is written with the sealed bank name.
5. `holdWithdrawals(tx, { profileId, reason: 'bank_name', issueId })`.

`settlePendingPayoutDestination` (and through it `refreshPendingDestination` and the 15-minute sweep) never moves a
row whose `name_check = 'review'`. Without that, the partner's `usable` would undo TipMe's review.

`markVerified` and `finishNameRecheck` also require `name_check IN ('matched','approved')`.

### 3.4 Staff decision

These live under Ops → You collect → **Bank names**, permission `bank_names.review`.

- **List:** each open review shows the handle, the typed legal name (first and last), the bank's account name (opened
  from the seal), the institution and last four digits, the source, the outcome, when it was opened, and whether
  withdrawals are held.
- **Approve:** a serious action, `collect_bank_name.approve`, which needs a second person. It goes stale if the
  review or the current destination changed. It sets the profile's current rows to `name_check = 'approved'`, with
  `status` left as `pending_review`. The review becomes `approved`, the seal is wiped, the issue is resolved, the
  `bank_name` hold is released, and the person gets an in-app notice. The next status read (their next visit, or the
  15-minute sweep) moves the row to the partner's own answer, so a partner `rejected` still refuses (item 6).
- **Refuse:** one staff member, with a fresh code and a reason, audited. Every current destination row of the profile
  becomes `status = 'rejected'` with `replaced_at = now`. The review becomes `refused`, the seal is wiped, the issue is
  resolved and the hold is released. Before verification the typed legal name is cleared, as a partner refusal clears
  it; after verification the name stays locked. The person gets an in-app notice and an email.
- The generic issue close refuses a `collect_bank_name` issue with `409 ISSUE_BANK_NAME_DECIDE`, as
  `ISSUE_SAME_BANK_CLEAR` does.

### 3.5 Existing You collect people (item 5)

See §4 for the decision. The candidates are current destination rows (`replaced_at IS NULL`, `profile_id` set, on the
active provider) of profiles with `collection_mode = 'collect'` and `name_check IS NULL`, verified or not.

- A clean match sets `name_check = 'matched'` and changes nothing else.
- Partial, none or unavailable opens a review (§3.3). Withdrawals pause, and the person gets an in-app notice and an
  email: "We're checking your bank details".

## 4. Item 5 decision: the one-off check reads the bank's name from the partner

**Decision:** the backfill reads each stored destination with `GET /v1/payouts/destinations/{id}` (account header =
the person's partner account) and compares its `account_name` with the stored legal name. Nobody is asked to
re-confirm their account number.

**Evidence:**

- The partner's Get-payout-destination reference, read 9 Dec 2026 at
  `https://docs.bachs.io/api-reference/payouts/get-payout-destination.md`, lists `account_name` ("Account holder name
  as resolved from the bank. Only populated for bank_account destinations"). It also lists `account_number` ("Account
  number for bank routes that use one", example `0123456789`, no masking stated).
- The create-destination reference gives the same response fields.
- The repo already reads this endpoint: `packages/payments/src/bachs/payouts.ts:670-683`, `payoutDestinationStatus`.
  Its schema (`payouts.ts:121-125`) keeps only `id`, `status` and `is_usable`, so a new read keeps `account_name`
  too.
- The repo's own test fixture returns `account_number` in a destination body:
  `packages/payments/test/bachs-payouts.test.mjs:445`.
- What TipMe stores (`packages/database/src/schema.ts:1674-1717`) is `destination_reference`, `bank_code`,
  `bank_name` (the institution), `account_last4`, `account_hash` and `name_digest`. That is enough to address the
  read, and too little to re-resolve locally.

**Not proven:** the docs describe it, but no recorded sandbox or live response in the repo shows `account_name`
filled in. The sandbox does not run the partner's name check. So:

- The backfill sits behind the switch `bank_name_backfill` (off by default). Before turning it on, staff run one
  read-only sandbox read of a test destination (runbook step) and check that `account_name` comes back filled in.
- For each row, if `account_name` is null but `account_number` is present, the backfill resolves that number
  (`resolveBankAccount`), holding it in memory only.
- If the returned `account_number`'s last four digits differ from `account_last4`, or no name can be had, the row goes
  to staff as `unavailable`.
- If the sandbox read shows the field is never filled in, the fallback is the re-confirm-at-next-withdrawal design.
  The owner decides on it then, in a follow-up plan. It is not built here.

## 5. Builder's calls (not decided by the owner)

- **BC-1. Resolve failure or timeout:** `503 PAYOUT_PROVIDER_UNAVAILABLE`. It is retryable, the code is unspent and
  nothing is saved. An unchecked bank is never saved.
- **BC-2. Order:** resolve before spending the code, compare after it. A person can't probe names without a valid
  code (the lookup route already shows the name to its owner, rate-limited), and an outage costs no code.
- **BC-3. Matching details:**
  - A single-letter initial never counts toward a pass. It counts as "in common", which means review.
  - There is no typo tolerance; a typo goes to review.
  - Extra words in the bank's name (a middle name, "ENTERPRISES") never block a pass.
  - A typed part with several words, or hyphenated, is found if any of its words is found, or if its words joined
    together equal a bank word or two adjacent bank words joined.
  - Apostrophes are removed (O'Brien → obrien).
  - Titles are dropped from both sides, except a title word the person typed as part of their name ("Prince",
    "Chief").
  - The title list is fixed in code (plan Task 1, `NAME_TITLES`).
- **BC-4. Storage:** `pending_review` is reused for the state, and a separate `name_check` column says why. A CHECK
  constraint enforces the wipe.
- **BC-5. Holds:** both paths open an issue and a `bank_name` withdrawal hold, so withdrawals already queued are
  raised for staff by the existing `holdWithdrawals`. Transfers into the person's own partner account are not paused:
  the owner asked for withdrawals to pause, and money there can't leave without a withdrawal.
- **BC-6. Permission:** new `bank_names.review` (group money, sensitive), because it shows legal names and releases
  withdrawals. The migration grants it to the owner role only; the owner grants it to others.
- **BC-7. Approve and refuse:** approve is a serious action that needs a second person, since it lets money leave.
  A lone admin acts alone with the existing alert. Refuse is one person with a fresh code and a reason, as "Send to
  review" is, since it only stops money.
- **BC-8. Audit:**
  - Approve is audited by the serious-action framework.
  - Refuse writes `collect_bank_name.refused`.
  - Opening a review writes `collect_bank_name.review_opened` (source and outcome).
  - Reading the queue writes `collect_bank_name.viewed` (the count only).
  - Audit rows carry ids, never names or numbers.
- **BC-9. What the person sees:**
  - During review: the existing `manual_review` slip, "We're checking this by hand. We'll tell you when it's done."
  - A backfill review adds a notice: "We're checking your bank details by hand. Withdrawals wait until we're done.
    We'll tell you when it's done."
  - Approve: "Your bank details are checked. You can withdraw again."
  - Refuse: "We couldn't match this bank account to your name, so we removed it. Add an account in your name to
    withdraw."
  - No provider name and no regulatory words in any of these.
- **BC-10. Logging:** one event, `collect_bank.name_check {outcome, source}`. Never a name, an account number, last
  four digits or a profile id; worker logs carry no profile ids, as today.
- **BC-11. Rate limits:** no new bucket. `add` is already `auth_verify`-limited and needs a one-time code. `lookup`
  keeps `bank_resolve`.
- **BC-12. Backfill runner:** it runs inside the existing 15-minute payout-setup job (no new scheduled job, after the
  21 Nov Redis incident), at most 50 partner reads per run, behind `bank_name_backfill`. A failed read is retried next
  run; after 5 failed runs (`name_check_tries` column) the row goes to staff as `unavailable`.
- **BC-13. Refuse:** removes every current row of the profile, across providers. Before verification it clears the
  typed legal name.
- **BC-14. Supersede:** re-adding a bank or an account reset closes an open review as `superseded`, wipes the seal and
  releases the hold.
- **BC-15. Pretend provider:** `resolveBankAccount` returns a name scripted per account number (Redis key) for e2e.
  The default `PRETEND ACCOUNT HOLDER` is unchanged.
- **BC-16. Migration number:** the next free number at build time. `0147_sign_in_code_inbox.sql` is the latest on
  dev; other open branches may take 0148.
- **BC-17. Several providers:** one check per add. Every provider row gets the same `name_check`, and there is one
  review per profile.
- **BC-18. Legacy rows that are not verified yet:** they can't become verified until checked (`markVerified` needs a
  non-null `name_check`). They wait for the backfill or for the person to add the bank again.
- **BC-19. No switch on the add-time check:** it ships on, because it closes a security gap.

## 6. Out of scope

- Direct pages' and businesses' bank forms (`payout-destination.controller.ts`, `business-payouts.controller.ts`).
- Identity checks or KYC (D-06).
- Fuzzy or phonetic matching.
- Re-confirming the account number at the next withdrawal (only if §4's sandbox read fails).

## 7. Only the owner can answer

1. Should direct pages and businesses get the same check? They also add banks with no server-side name comparison.
2. Should staff approve with one person instead of two (BC-7)?
3. Who besides the owner holds `bank_names.review` (BC-6)?
4. Does the owner accept that the check proves the bank matches the _typed_ name, not the person's identity, until
   KYC exists?
5. When the sandbox read is done (§4), may staff turn on `bank_name_backfill` in production?
