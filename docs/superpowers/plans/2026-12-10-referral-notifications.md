# Referral notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tell people about referral events. A BRM hears at once when the role is made or ended, in the app and by email. Every referrer sees each sign-up, page-live and qualified event in the bell. Each referrer gets at most one summary email a day, and can turn it off in Settings.

**Architecture:**

- In-app notices are written when the event happens, in the same transaction as the change:
  - BRM made or ended: `makeBrm` and `endBrm`.
  - Signed up: `attachReferral`, at `/auth/verify`.
  - Page live and qualified: `advanceReferralStages`.
- Each notice is a `notifications` row with a new referral kind. A new `referral_attribution_id` column, with a unique index, makes each event notice happen once.
- The daily summary is a new database operation. A small worker handler calls it in the existing 01:00 Lagos `analytics.daily` job, after `advanceReferralStages`. The same handler welcomes BRMs made while the switch was off. There is no new schedule.
- Mail goes through the existing outbox (`mailOwner` / `enqueueMail`) with dedupe keys. The summary switch is a new column on `mail_preferences`, which is per account, so business-only accounts have it too.

**Tech Stack:** Postgres via Drizzle (`packages/database`), `@tipme/mail` templates, NestJS (`apps/api`), BullMQ worker (`apps/worker`), Next.js (`apps/web`), node:test, Playwright (CI only).

**Spec:** `docs/superpowers/specs/2026-12-10-referral-notifications-design.md`, approved by the owner 10 Dec 2026. It builds on `docs/superpowers/specs/2026-12-08-referral-links-design.md`, which executors read too for §6 (stages) and §8 (who sees names). Line references below are from `2ed8c9c6`. If a line has moved, find it by the function name.

## Global Constraints

- **No reward words.** No reward, commission, payout, bonus, earnings or money wording anywhere: copy, emails, notices, code names or comments. "Qualified" is only a stage (spec §4). D-07 stays open.
- **Never a provider name** in any copy, email or notice. Don't say "our payment partner" either: these notices have no reason to mention payments.
- **Who sees what:**
  - Ordinary referrers never see names. They read "Someone".
  - BRMs see the handle (as `@handle`) or business name only, as on their Referrals page.
  - Nobody sees an amount, an email address or a flag, in any notice, email or mail data.
- **Excluded referrals give no notices** and don't count in summaries. Flags, exclusions, clearing and reassignment send nothing to anyone.
- **Summary rules:**
  - It covers the previous Lagos calendar day (`Africa/Lagos`, UTC+1, no daylight saving).
  - At most one per person per day. Dedupe key: `referral_summary.<userId>.<YYYY-MM-DD>`.
  - It goes only to a verified email, and only while `referralSummaryEmails` is on (default on).
  - It is sent only while the `referrals` switch is on. A missed day is never sent later.
- **BRM emails always go.** The made and ended emails are not preferences (`preference: null`). They have their own dedupe keys: `referral_brm_made.<brmId>` and `referral_brm_ended.<brmId>`.
- **`welcomed_at` on `referral_brms`** (spec §5):
  - Set when the BRM is told they were made one.
  - Made while `referrals` is on: told at once.
  - Made while it is off: told on the first daily run after it is turned on.
  - Ended: told only if `welcomed_at` is set, whatever the switch says.
- **Redis must not fill.** No new `ensureSchedule`. The new work runs inside the existing `analytics.daily` job. Any scheduled run keeps `SCHEDULED_RUN_RETENTION` (`apps/worker/src/ensure-schedule.ts`). See the 21 Nov 2026 Redis-full incident.
- **Integration tests use test lanes 3–8.** Never lane 9, and avoid 6. Run one file at a time:
  `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane$LANE node --test --test-concurrency=1 <file>`,
  with `LANE` one of 3, 4, 5, 7 or 8. Below, this is written as `IT <file>`.
- **E2E runs only on GitHub CI.** Write and update specs, but never run Playwright locally. CI's burn-in runs a changed spec 5 times.
- **UI changes need screenshots.** The PR shows phone (390 px) and desktop (1440 px) screenshots of every changed screen, using test data only. Save them in `/Users/dev/Workspace/SynqHQ/tipme-notes/referral-notifications/` and push them to the `pr-assets` branch at PR time. Use `E2E_LANE=$LANE pnpm review:serve`. That serves the app and does not run Playwright tests.
- **Mac load.** At most 2 heavy builds or suites at once.
- **Never edit** these: `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`, `docs/design/DECISION-LOG.md`, and deployed migrations.
- **Migration number.** Use the next free number at build time (`ls packages/database/drizzle/*.sql | tail -1`). It is 0149 on `2ed8c9c6`. Below it is written `<NNNN>`.
- **Public repo.** Use made-up people only (Ada Okafor, Tobi Adeyemi, Grace Nwosu).
- **Commits** end with the builder's own `Co-Authored-By` trailer. Never `--no-verify`.

## Rulings (where the spec left a choice)

- **R1. Kinds.** The five kinds are `referral_brm_made`, `referral_brm_ended`, `referral_signed_up`, `referral_page_live` and `referral_qualified`. The mail types are `referral_brm_made`, `referral_brm_ended` and `referral_summary`.
- **R2. Notices are written when the event happens, not derived later.** Dedupe is a unique index on `(kind, referral_attribution_id)`. BRM notices need no column: the `welcomed_at` claim and `endBrm`'s single transition already make them happen once.
- **R3. The signed-up notice never has a name, for BRMs too.** At `/auth/verify` the new account has no handle or business yet. Page-live and qualified notices name the referred person when the referrer is a BRM on the Lagos day of the event, by the same rule as `myReferrals` (`starts_on <= day` and (`ends_on` is null or `>= day`)).
- **R4. A notice failure never loses a referral.** The signed-up notice is written in a nested savepoint inside `attachIn`. If it fails, the failure is logged (`referral.notice_failed`, no personal data) and the attribution stays.
- **R5. The summary counts by stage timestamps.** Each count is the number of non-excluded referrals with `created_at`, `page_live_at` or `qualified_at` inside the day. Running totals count up to the end of that day. A BRM's names come from a period that covers that day.
  - At most 20 people are listed, ordered by `referral_attributions.created_at`, then `id`. The rest is shown as `more`.
  - Each person shows the stages they reached that day.
  - A person with no handle or business yet reads "Someone (no username yet)".
- **R6. The welcome sweep tells only open periods** (`ends_on IS NULL`). A period ended while the switch was off was never told, so it gets neither notice.
- **R7. Dates in copy.**
  - Made: a start date is shown only when `starts_on` is after the Lagos day of the welcome.
  - Ended: the copy says "has ended" when `ends_on` is today or earlier (Lagos), and otherwise "ends on <date>".
- **R8. The summary preference lives in `mail_preferences.referral_summary`** (boolean, default true). The delivery gate checks it, and so does the queueing step, so no mail is queued just to be skipped.
- **R9. No live signal is added.** The bell polls every 10 s (`notification-bell.tsx` `POLL_MS`), which is "as it happens" enough.
- **R10. Bell link.** Every referral notice links to `/dashboard/referrals` with the label "See your referrals". When the switch is off, nothing new is written, so old notices are the only ones that point there.
- **R11. When `notices` is on.** `advanceReferralStages` gets an optional `notices` flag (default false).
  - The worker passes the switch.
  - `GET /v1/referrals/me` passes `true`, because its guard means the switch is on.
  - The ops reads pass `featureOn(db, 'referrals')`.
- **R12. One failure doesn't stop the rest.** Each referrer's summary is queued in its own transaction. A failure for one referrer is logged without personal data, counted as `failed`, and the run goes on. A retried job queues nothing twice, thanks to the dedupe key.

## Review Focus

1. **The daily job runs twice, or is retried, on one day.** Nobody gets a second summary email, and no second in-app notice appears. This is pinned in Task 5 (`run again, nothing new`) and Task 6 (`run twice, still one email`).
2. **A referral excluded after its stage moved, but before the summary.** It must vanish from that summary's counts, totals and names. This is pinned in Task 6.
3. **The switch goes off and on.** BRMs made while it was off are told once, on the first run after it is turned on. A BRM ended before ever being told hears nothing. This is pinned in Task 4.
4. **A notice can't be written at sign-up.** The person must still be credited to the referrer. This is pinned in Task 5, with a blocking CHECK added only in the test.
5. **The Lagos day boundary.** An event at 23:30 UTC belongs to the next Lagos day's summary, not the previous one. This is pinned in Task 6.

---

### Task 1: Notice kinds and words

**Files:**

- Modify: `packages/contracts/src/copy.ts`. Put the kinds, `referralWho` and `REFERRAL_NOTICE_COPY` next to `FEE_WAIVER_NOTICE_COPY` (:1030). `copy.ts` has no imports, so the web bell can use them through `@tipme/contracts/copy`. Re-export all three from `packages/contracts/src/referrals.ts`, as `fee-waivers.ts:184` does.
- Test: `packages/contracts/test/referrals.test.mjs`

**Interfaces:**

- Produces:
  - `REFERRAL_NOTIFICATION_KINDS = ['referral_brm_made', 'referral_brm_ended', 'referral_signed_up', 'referral_page_live', 'referral_qualified'] as const`
  - `type ReferralNotificationKind`
  - `referralWho(name: string | null, kind: 'person' | 'business'): string | null`. It returns `@name` for a person, the name as it is for a business, and null for no name.
  - `REFERRAL_NOTICE_COPY`. Copy is fixed here. It needs straight apostrophes swapped for ’ and no em dashes.

```ts
export const REFERRAL_NOTICE_COPY = {
  seeReferrals: 'See your referrals',
  summaryPref: 'Email me a daily referral summary',
  brmMadeTitle: 'You’re now a TipMe Business Relationship Manager',
  brmMadeBody: (startsWords: string | null) =>
    `${startsWords ? `From ${startsWords}, everyone` : 'Everyone'} you bring in with your link shows on your Referrals page.`,
  brmEndedTitle: (ended: boolean, endsWords: string) =>
    ended ? 'Your BRM role has ended' : `Your BRM role ends on ${endsWords}`,
  brmEndedBody:
    'Your link still works, and your Referrals page still shows your counts.',
  signedUpTitle: 'Someone signed up with your link',
  signedUpBody: 'They’re on your Referrals page.',
  pageLiveTitle: (who: string | null) =>
    `${who ?? 'Someone you referred'} is live on TipMe`,
  pageLiveBody: 'Their page is live.',
  qualifiedTitle: (who: string | null) =>
    `${who ?? 'Someone you referred'} reached qualified`,
  qualifiedBody: 'They reached the qualified stage.',
  noName: 'Someone (no username yet)',
} as const;
```

- [ ] **Step 1: Write the failing tests:**
  - `five referral notice kinds, in order`: deep-equal to the list above.
  - `referralWho puts @ before a handle only`: `('ada_okafor','person')` gives `'@ada_okafor'`, `('Grace Bakes','business')` gives `'Grace Bakes'`, and `(null,'person')` gives `null`.
  - `referral notice words name no reward, money, provider or flag`. Gather every string, calling each function with `null`/`'@ada'`/`'12 Dec'`/`true`/`false`, then check:
    - none matches `/reward|commission|payout|bonus|earn|paid|money|₦|naira|bachs|paystack|flutterwave|flag|exclud/i`;
    - none matches `/[–—]/`;
    - none contains `'`.
- [ ] **Step 2: Run** `pnpm --filter @tipme/contracts build && node --test packages/contracts/test/referrals.test.mjs`. Expected: FAIL, because the exports are missing.
- [ ] **Step 3: Implement** the constants and `referralWho`.
- [ ] **Step 4: Run** Step 2 again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(contracts): referral notice kinds and words`

### Task 2: Schema and migration

**Files:**

- Modify: `packages/database/src/schema.ts`:
  - `notifications` (:979): add the kinds to the CHECK at :1007, the same way `BUSINESS_NOTIFICATION_KINDS` is spread in; add a column and an index;
  - `referralBrms` (:5718): `welcomedAt`;
  - `mailPreferences` (:460): `referralSummary`.
- Create: `packages/database/drizzle/<NNNN>_referral_notifications.sql`, generated with `pnpm --filter @tipme/database generate --name referral_notifications`, plus the journal entry it writes.
- Test: `packages/database/test/integration/referrals-schema.test.mjs`

**Interfaces:**

- Produces:
  - `notifications.referralAttributionId: uuid('referral_attribution_id').references(() => referralAttributions.id)`, and `uniqueIndex('notifications_referral_once').on(table.kind, table.referralAttributionId).where(sql\`referral_attribution_id IS NOT NULL\`)`;
  - `referralBrms.welcomedAt: timestamp('welcomed_at', { withTimezone: true })`, nullable;
  - `mailPreferences.referralSummary: boolean('referral_summary').notNull().default(true)`.

- [ ] **Step 1: Write the failing tests:**
  - `notifications take the five referral kinds, once per referral and kind`:
    - Insert `referral_signed_up` for one attribution twice. The second insert fails with `23505`.
    - Insert `referral_page_live` for the same attribution. It succeeds.
    - Insert `referral_reward`. It fails with `23514`.
  - `the migration keeps every earlier notification kind`: read `<NNNN>_referral_notifications.sql`. Its `notifications_kind` CHECK lists every kind from `0148_bank_name_check.sql`'s CHECK, plus the five new ones.
  - `welcomed_at starts empty and referral_summary starts on`: a new `referral_brms` row has `welcomed_at IS NULL`, and a new `mail_preferences` row has `referral_summary = true`.
- [ ] **Step 2: Run** `IT packages/database/test/integration/referrals-schema.test.mjs`. Expected: FAIL, because the columns and kinds are missing.
- [ ] **Step 3: Implement** the schema changes, generate the migration, and read the SQL. It holds only these changes, with the CHECK dropped and re-added as in 0148. It must not drop anything else.
- [ ] **Step 4: Run** Step 2 again, and `IT packages/database/test/integration/notifications.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(database): referral notice kinds, welcomed_at and the summary switch`

### Task 3: The three emails and the summary switch in mail delivery

**Files:**

- Create: `packages/mail/src/templates/types/referrals.ts`
- Modify:
  - `packages/mail/src/templates/registry.ts`;
  - `packages/mail/src/templates/define.ts:30-31`: add `'referral_summary'` to `MailPreference`;
  - `packages/database/src/operations/mail-delivery.ts:180-191`: the preference gate;
  - `packages/database/src/operations/mail-preferences.ts:56-88`: `applyUnsubscribe`.
- Test:
  - Create `packages/mail/test/referral-mail.test.mjs`.
  - Modify `packages/database/test/integration/mail-preferences.test.mjs`.

**Interfaces:**

- Consumes: nothing from Task 1. `packages/mail` does not depend on `@tipme/contracts` and must not start to. The email words live in the template, under the same word rules. The caller passes `name` and `kind` raw, and the template adds the `@` before a handle.
- Produces three mail types:

| id                   | category     | sender          | preference           | schema (`.strict()`)                                                                                                                                                                                                                                                                         |
| -------------------- | ------------ | --------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `referral_brm_made`  | `account`    | `notifications` | `null`               | `{ firstName: string 1–80, code: /^[A-Z0-9-]{4,20}$/ \| null, startsOn: YYYY-MM-DD \| null }`                                                                                                                                                                                                |
| `referral_brm_ended` | `account`    | `notifications` | `null`               | `{ firstName: string 1–80, endsOn: YYYY-MM-DD, ended: boolean }`                                                                                                                                                                                                                             |
| `referral_summary`   | `engagement` | `notifications` | `'referral_summary'` | `{ day: YYYY-MM-DD, today: Counts, totals: Counts, people: { name: string 1–80 \| null, kind: 'person' \| 'business', stages: ReferralStage[] 1–3 }[] max 20, optional, more: int ≥ 0 }`. `Counts = { signedUp, pageLive, qualified }`, each an int ≥ 0. `people` is present only for a BRM. |

- Rendering:
  - The made email shows `Your link: ${ctx.webOrigin}/r/${code}` as plain text, with no `ml` on it, and only when `code` is not null.
  - Every email has the button `See your referrals`, linking to `mailLink(ctx, '/dashboard/referrals', <id>)`.
  - The summary subject is `Your referrals on <weekday day month>`, using the Lagos words for `day`.
  - The summary has a `stats` block for `today` and a text line for `totals`.
  - For a BRM, it adds a `bullets` list: `<who or noName>: signed up, page live`. Use the stage words `signed up`, `page live` and `qualified`. Add `and N more` when `more > 0`.

- [ ] **Step 1: Write the failing mail tests** (`referral-mail.test.mjs`, importing `../dist/index.js`):
  - `the BRM emails are account mail nobody can turn off; the summary is engagement mail with its own switch`. Check the category, preference and sender of each.
  - `the made email gives the link and a way to Referrals`:
    - With code `ADA2345`, the text includes `https://usetipme.xyz/r/ADA2345` and `https://usetipme.xyz/dashboard/referrals?ml=referral_brm_made`.
    - With `code: null`, there is no `/r/`.
    - With `startsOn: '2026-12-15'`, the text has `From` and `15 Dec`.
  - `the ended email says has ended, or ends on the date`.
  - `an ordinary referrer's summary has the day's counts and the totals, and no names`.
  - `a BRM's summary names at most 20, then says and N more`:
    - With 20 people and `more: 3`, the text says `and 3 more`.
    - A person with `name: null` reads `Someone (no username yet)`.
    - A handle reads `@ada_okafor`.
    - 21 people throws.
  - `no referral email takes an email address, an amount or a flag`. Each schema throws on extra `email`, `amountMinor` or `flags`.
  - `no referral email says reward, money or a provider`. Run Task 1's regex over the subject, text and html of every sample. Subjects have no em dash and are sentence case.
- [ ] **Step 2: Write the failing gate tests** (`mail-preferences.test.mjs`):
  - `the referral summary switch: off skips the summary, no row sends it, and it never touches tip emails`.
  - `one-click unsubscribe from a summary turns off referral_summary only`. Afterwards `mail_preferences.referral_summary = false` and `engagement` is unchanged.
- [ ] **Step 3: Run** `pnpm --filter @tipme/mail build && node --test packages/mail/test/referral-mail.test.mjs`, then `IT packages/database/test/integration/mail-preferences.test.mjs`. Expected: FAIL.
- [ ] **Step 4: Implement:**
  - Add the three types and register them.
  - In the gate, `referral_summary` reads `mail_preferences.referral_summary`, and a missing row means send. The profile columns stay as they are.
  - `applyUnsubscribe` upserts `{ referralSummary: false }`.
  - Also run `node --test packages/mail/test/templates.test.mjs`, because it renders every registered type.
- [ ] **Step 5: Run** Step 3 again, plus `templates.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(mail): BRM made and ended emails, and the daily referral summary`

### Task 4: Telling a BRM they were made one, or that it ended

**Files:**

- Create: `packages/database/src/operations/referral-notices.ts`. Export it from the package index.
- Modify:
  - `packages/database/src/operations/referral-brms.ts`: `makeBrm` (:37) and `endBrm` (:121);
  - `apps/api/src/ops/referrals-ops.controller.ts:202-226`: inject `MAIL_SEALING`, as `giving-admins.controller.ts` does, and import its module if needed.
- Test:
  - Create `packages/database/test/integration/referral-notices.test.mjs`. Use `referralWorld` from `referral-fixtures.mjs`, and a stand-in sealing as the other mail integration tests do.
  - Modify `tests/integration/referrals-ops-api.test.mjs`.

**Interfaces:**

- Consumes: Task 1 copy, Task 2 columns, Task 3 mail types, `mailOwner` (`account-mail.ts:33`), `ensureReferralCode`, `lagosDateOf`, `lagosDateWords`.
- Produces:
  - `welcomeBrm(db: Database, sealing: MailSealing, input: { brmId: string; now: Date }): Promise<boolean>`:
    - Gets the live code with `ensureReferralCode` first.
    - Then, in one transaction, claims with `UPDATE referral_brms SET welcomed_at = now WHERE id = $1 AND welcomed_at IS NULL AND ends_on IS NULL RETURNING …`.
    - Inserts the `referral_brm_made` notice.
    - Queues `referral_brm_made` with `mailOwner`, using dedupe `referral_brm_made.<brmId>`.
    - Returns false when nothing was claimed.
  - `welcomeWaitingBrms(db: Database, sealing: MailSealing, input: { now: Date }): Promise<{ welcomed: number }>`. It finds rows with `ends_on IS NULL AND welcomed_at IS NULL`, 200 at a time, ordered by `created_at, id`, and calls `welcomeBrm` for each.
  - `makeBrm` input gains `notify?: { sealing: MailSealing } | null`:
    - It also returns `brmId`. The controller still answers only `{ userId, code }`, so it picks those two fields and doesn't spread the result.
    - When `notify` is given, it calls `welcomeBrm` after the commit. An error there is logged (`referral.welcome_failed`, no personal data) and does not fail `makeBrm`, because the daily run retries.
  - `endBrm` input gains `sealing: MailSealing`. Inside its transaction, if the open row has `welcomed_at`, it inserts `referral_brm_ended` and queues `referral_brm_ended.<brmId>`.
  - `firstName` is the first word of `referral_brms.display_name`.

- [ ] **Step 1: Write the failing database tests:**
  - `makeBrm with notify tells the BRM at once: one notice, one email, welcomed_at set`. Check the notice title is `REFERRAL_NOTICE_COPY.brmMadeTitle`, and the `mail_messages` row has type `referral_brm_made` and dedupe `referral_brm_made.<brmId>`.
  - `makeBrm without notify tells nobody and leaves welcomed_at empty`.
  - `welcomeWaitingBrms tells each open, untold BRM once; a second run tells nobody`. Use 2 waiting, 1 already welcomed and 1 ended. The first run gives `{ welcomed: 2 }` and the second `{ welcomed: 0 }`.
  - `a BRM ended before being told hears nothing, ever`. Call `makeBrm` without notify, then `endBrm`, then `welcomeWaitingBrms`. Expect 0 notices and 0 mails.
  - `endBrm tells a welcomed BRM once, in the app and by email`. Ending today gives `Your BRM role has ended`. Ending on a future date gives `ends on`.
  - `a start date after today is worded in the welcome; today's is not`.
  - `making a BRM again after an end is a new welcome`. Expect two `referral_brm_made` notices, one per period.
- [ ] **Step 2: Write the failing API tests** (`referrals-ops-api.test.mjs`):
  - `making a BRM with referrals on queues their welcome; with it off, nothing until the daily run`. Use `setSwitch`.
  - `ending a welcomed BRM tells them, even with referrals off`.
- [ ] **Step 3: Run** `IT packages/database/test/integration/referral-notices.test.mjs` and `IT tests/integration/referrals-ops-api.test.mjs`. Expected: FAIL.
- [ ] **Step 4: Implement** as the Interfaces say. The controller passes `notify: (await featureOn(db, 'referrals')) ? { sealing } : null` to `makeBrm`, and `sealing` to `endBrm`. Also run `IT packages/database/test/integration/referral-admin.test.mjs`, because `endBrm`'s callers there now need `sealing`, so update them.
- [ ] **Step 5: Run** the Step 3 files and `referral-admin.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(referrals): tell a person when they are made a BRM, and when it ends`

### Task 5: In-app notices for sign-ups and stage moves

**Files:**

- Modify:
  - `packages/database/src/operations/referral-notices.ts` (Task 4);
  - `packages/database/src/operations/referrals.ts`: `attachIn` (:270), after the attribution insert;
  - `packages/database/src/operations/referral-stages.ts`: `advanceReferralStages` (:76);
  - `apps/api/src/referrals/my-referrals.controller.ts:37`;
  - `apps/api/src/ops/referrals-ops.controller.ts`: the three `advanceReferralStages` calls (:119, :134, :170).
- Test:
  - `packages/database/test/integration/referral-notices.test.mjs`;
  - `tests/integration/referrals-signup-api.test.mjs`.

**Interfaces:**

- Consumes: Task 1, Task 2.
- Produces:
  - `noticeReferralSignedUp(tx: Tx, input: { attributionId: string; referrerUserId: string; now: Date }): Promise<void>`. It inserts with `ON CONFLICT DO NOTHING`.
  - `noticeStageMoves(tx: Tx, input: { stage: 'page_live' | 'qualified'; attributionIds: string[]; now: Date }): Promise<number>`:
    - It reads each id's referrer, `NAME_SQL`, `KIND_SQL` and whether the referrer is a BRM on `lagosDateOf(now)` (R3).
    - It inserts one notice per id with `ON CONFLICT DO NOTHING` and returns the number inserted.
    - It skips excluded rows.
  - `advanceReferralStages(db, input: { now: Date; referrerUserId?: string; notices?: boolean })` returns `{ pageLive; qualified; flagged; noticed: number }`.
    - With `notices`, each stage `UPDATE … RETURNING a.id` and its `noticeStageMoves` run in one `db.transaction`.
    - Without it, the behaviour is unchanged.

- [ ] **Step 1: Write the failing database tests:**
  - `a sign-up through a link gives the referrer one signed-up notice with no name, BRM or not`. Check `referral_attribution_id` is set and the title is `signedUpTitle`.
  - `a notice that can't be written leaves the referral attached`:
    - Add `ALTER TABLE notifications ADD CONSTRAINT t_block CHECK (kind <> 'referral_signed_up') NOT VALID`, attach, then drop it.
    - Expect `attachReferral` to give `'attached'`, the row to exist, and no notice.
  - `a stage move with notices on tells the referrer once; run again, nothing new`. Run `advanceReferralStages` twice, then expect one `referral_page_live` and `noticed` to be 1, then 0.
  - `a BRM's notice names the handle or business; an ordinary referrer's says Someone you referred`:
    - Check `@ada_okafor is live on TipMe` and `Grace Bakes reached qualified`.
    - A BRM whose period starts tomorrow gets `Someone you referred`.
  - `with notices off, stages still move and nobody is told`.
  - `an excluded referral gets no stage notice; flags, clearing, excluding and reassigning write no notification`. Count `notifications` before and after `clearFlag`, `excludeReferral` and `reassignReferral`.
  - `no referral notice carries an email, an amount or a flag word`. Over all referral notices' title and body, check `/\S+@\S+\.\S+|₦|\d{3,}|same_bank|burst|flag/i` doesn't match. The handle `@ada_okafor` has no dot, so it doesn't trip the email pattern.
- [ ] **Step 2: Write the failing API test** (`referrals-signup-api.test.mjs`): `a sign-up through a link puts a signed-up notice in the referrer's bell, and none with referrals off`. Read it through `GET /v1/me/notifications`.
- [ ] **Step 3: Run** `IT packages/database/test/integration/referral-notices.test.mjs` and `IT tests/integration/referrals-signup-api.test.mjs`. Expected: FAIL.
- [ ] **Step 4: Implement:**
  - In `attachIn`, put `noticeReferralSignedUp` in `tx.transaction(...)` wrapped in try/catch (R4).
  - In `advanceReferralStages`, add `notices` and return `noticed`.
  - In the API callers, apply R11.
- [ ] **Step 5: Run** the Step 3 files, plus `IT packages/database/test/integration/referral-stages.test.mjs` and `IT packages/database/test/integration/referrals.test.mjs`. Expected: PASS, with nothing changed for existing callers.
- [ ] **Step 6: Commit** `feat(referrals): in-app notices for sign-ups, pages going live and qualifying`

### Task 6: The daily summary

**Files:**

- Create: `packages/database/src/operations/referral-summary.ts`. Export it from the index.
- Test: `packages/database/test/integration/referral-summary.test.mjs`

**Interfaces:**

- Consumes: Task 2 (`mail_preferences.referral_summary`), Task 3 (`referral_summary` schema), `mailOwner`, `lagosDayStart` (`@tipme/domain`), `NAME_SQL`, `KIND_SQL`.
- Produces:
  - `referralSummaryDay(now: Date): { day: string; from: Date; to: Date }`. It covers the Lagos day before `now`'s, from Lagos midnight to Lagos midnight.
  - `sendReferralSummaries(db: Database, sealing: MailSealing, input: { now: Date }): Promise<{ referrers: number; queued: number; failed: number }>`:
    - One query finds the referrers with at least one non-excluded event in `[from, to)`.
    - For each, in its own transaction (R12):
      - skip if `mail_preferences.referral_summary` is false;
      - build the data (R5);
      - call `mailOwner(tx, sealing, { userId, type: 'referral_summary', data, dedupeKey: \`referral_summary.${userId}.${day}\`, now })`. `mailOwner` already skips unverified and deleted accounts.
    - `queued` counts `created: true`.

- [ ] **Step 1: Write the failing tests:**
  - `the covered day is the previous Lagos day`. For `now = 2026-12-10T00:30:00Z`, expect `{ day: '2026-12-09', from: 2026-12-08T23:00:00Z, to: 2026-12-09T23:00:00Z }`.
  - `an event at 23:30 UTC belongs to the next Lagos day`.
  - `one email per referrer with activity, with that day's counts and totals to the end of the day; a quiet referrer gets none`:
    - The referrer has 3 sign-ups and 1 page live that day, plus 2 older sign-ups.
    - Expect `today = {3,1,0}` and `totals = {5,1,0}`.
    - Read the data with the test helper that unseals `mail_messages.data_sealed`, as `mail-triggers.test.mjs` does.
  - `run twice, still one email`.
  - `a BRM on that day gets names, at most 20 then more; an ordinary referrer gets none; a BRM whose period ended the day before gets none`. With 23 referrals, expect `people.length === 20` and `more === 3`.
  - `a referral excluded before the run is not counted or named`.
  - `no email without a verified address, or with the summary switched off; the in-app notices stay`.
  - `a missed day is not sent later`. With events on day D and the run at D+2 01:00, expect 0 queued.
- [ ] **Step 2: Run** `IT packages/database/test/integration/referral-summary.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `referralSummaryDay` and `sendReferralSummaries`.
- [ ] **Step 4: Run** Step 2 again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(referrals): a daily referral summary email, at most one a day`

### Task 7: Worker: welcomes and summaries in the daily run

**Files:**

- Create: `apps/worker/src/handlers/referral-notices.ts`
- Modify: `apps/worker/src/job-worker.ts:1197-1210`, the `ANALYTICS_DAILY_JOB` block.
- Test:
  - Create `apps/worker/test/referral-notices-handler.test.mjs`.
  - Modify `apps/worker/test/referral-daily.test.mjs`.

**Interfaces:**

- Consumes: `welcomeWaitingBrms` (Task 4), `sendReferralSummaries` (Task 6), `advanceReferralStages({ notices })` (Task 5).
- Produces: `handleReferralNotices(deps: { db: Database; sealing: MailSealing; now: () => Date; referralsOn: boolean; log?: (entry: Record<string, unknown>) => void; welcome?: typeof welcomeWaitingBrms; summarise?: typeof sendReferralSummaries }): Promise<'skipped' | 'notified'>`. It is shaped like `handleGivingWeekly`.
  - When off, it returns `'skipped'` and calls nothing.
  - When on, it runs welcomes, then summaries, and logs `{ event: 'referral.notices', welcomed, referrers, queued, failed }`. The log has no ids.
- Job block, in order:
  1. `purgeExpiredDeviceMarks`, unchanged, with no switch.
  2. `const referralsOn = await featureOn(database.db, 'referrals')`.
  3. `advanceReferralStages(database.db, { now, notices: referralsOn })`.
  4. `handleReferralNotices({ …, referralsOn })`.

- [ ] **Step 1: Write the failing tests:**
  - Handler: `off: neither welcomes nor summaries run`, `on: welcomes first, then summaries, with the run's now`, and `the log carries counts only`. The last one has no key ending in `Id` and no `@`.
  - `referral-daily.test.mjs`: replace `the referral steps read no switch and add no schedule` with these:
    - `device marks are purged before the switch is read`: `purgeExpiredDeviceMarks(` comes before `featureOn(`.
    - `stages move whatever the switch; only notices follow it`: the code has `advanceReferralStages(database.db, { now, notices: referralsOn })` followed by `handleReferralNotices(`.
    - `still one daily schedule and no new one`: `id: ANALYTICS_DAILY_JOB` appears once, and `/id: \w*REFERRAL\w*/` doesn't match. Also, the count of `ensureSchedule(` in `job-worker.ts` is the same as on `2ed8c9c6`. Count it at build time and hard-code it in the test.
- [ ] **Step 2: Run** `pnpm turbo run build --filter=@tipme/worker && node --test apps/worker/test/referral-notices-handler.test.mjs apps/worker/test/referral-daily.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the handler and the job block.
- [ ] **Step 4: Run** Step 2 again, plus `pnpm --filter @tipme/worker test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): welcome waiting BRMs and send referral summaries on the daily run`

### Task 8: The summary switch in Settings → Notifications

**Files:**

- Modify:
  - `packages/contracts/src/profiles.ts:253-277`: `referralSummaryEmails: z.boolean().optional()`, with a doc comment;
  - `packages/database/src/operations/profiles.ts:1398-1475`: `getNotificationPrefs`, `setNotificationPrefs`, `switchesOf`, `prefsOf`;
  - `apps/web/src/app/dashboard/settings/sections/notifications.tsx`.
- Create: `apps/web/src/lib/notification-prefs.ts`
- Test:
  - `tests/integration/notification-prefs.test.mjs`;
  - create `apps/web/test/notification-prefs.test.mjs`.

**Interfaces:**

- Consumes: `REFERRAL_NOTICE_COPY.summaryPref` (Task 1), `mail_preferences.referral_summary` (Task 2), and `useReferralConfig()` (`apps/web/src/lib/referral-client.ts`), which is null while the switch is off.
- Produces:
  - `NotificationPrefsView.referralSummaryEmails: boolean`, read from `mail_preferences`, true when there is no row. It is stored only when sent.
  - `emailPrefKeys(referralsOn: boolean): readonly EmailPrefKey[]`. The order is `tipEmails, weeklyReports, milestones, referralSummaryEmails, guideEmails, newsEmails`, and `referralSummaryEmails` is there only when `referralsOn`.
  - `EMAIL_LABELS.referralSummaryEmails = REFERRAL_NOTICE_COPY.summaryPref`.
  - Hidden keys keep their saved value, because `PrefsForm` already PUTs `{ ...saved, ...draft }`.

- [ ] **Step 1: Write the failing tests:**
  - Integration:
    - `referralSummaryEmails reads true by default; a PUT turns it off; an older client's PUT leaves it`.
    - The existing `preferences default to on…` test: add the new key to its expected shape.
  - Web:
    - `the referral summary switch shows only while referrals are on`, checking `emailPrefKeys(false)` and `emailPrefKeys(true)`.
    - `its label is the notice copy's`.
- [ ] **Step 2: Run** `IT tests/integration/notification-prefs.test.mjs` and `node --test apps/web/test/notification-prefs.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** Step 2 again, plus `pnpm --filter @tipme/web lint && pnpm --filter @tipme/web typecheck`. Expected: PASS.
- [ ] **Step 5: Screenshots.** Take the Emails card with `referrals` on, at 390 and 1440, then the same card with it off. Save them as in Global Constraints.
- [ ] **Step 6: Commit** `feat(settings): a switch for the daily referral summary email`

### Task 9: Bell link and browser tests

**Files:**

- Modify:
  - `apps/web/src/lib/notification-link.ts`;
  - `tests/e2e/referrals.spec.ts`.
- Test: `apps/web/test/notification-link.test.mjs`

**Interfaces:**

- Consumes: `REFERRAL_NOTIFICATION_KINDS`, `REFERRAL_NOTICE_COPY.seeReferrals` (Task 1), from `@tipme/contracts/copy`, which is the import `notification-link.ts` already uses.
- Produces: `notificationLink(kind)` returns `{ href: '/dashboard/referrals', label: 'See your referrals' }` for every referral kind.

- [ ] **Step 1: Write the failing unit test:** `every referral notice leads to Referrals`. Loop over `REFERRAL_NOTIFICATION_KINDS`. The existing cases stay.
- [ ] **Step 2: Run** `node --test apps/web/test/notification-link.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the case.
- [ ] **Step 4: Run** Step 2 again. Expected: PASS.
- [ ] **Step 5: Write the e2e tests.** Don't run them locally: CI runs them, with burn-in. Follow `tests/e2e/AGENTS.md`: scope to regions, find your own row, and answer `/v1/me/events` and `/v1/ops/events` with 204 when routing.
  - `a person made a BRM finds the notice in the bell and follows it to Referrals, at 390 and 1440`. Staff make the BRM through the ops route, with the switch seeded on as in the existing BRM test at :556.
  - `Settings shows the daily referral summary switch while referrals are on`.
- [ ] **Step 6: Screenshots.** Take the open bell with a made notice and a page-live notice, for both a BRM and an ordinary referrer, at 390 and 1440.
- [ ] **Step 7: Commit** `feat(web): referral notices lead to Referrals`

### Task 10: Final verification and PR

- [ ] **Step 1: Run** these one suite at a time, and record each command's pass, fail and skip counts for the PR:
  - `node --test scripts/*.test.mjs`
  - `pnpm turbo run lint typecheck --filter='!@tipme/web'`
  - `pnpm --filter @tipme/web lint && pnpm --filter @tipme/web typecheck && pnpm --filter @tipme/web test`
  - `pnpm turbo run test --filter='!@tipme/web'`
  - `TEST_CONCURRENCY=2 TIPME_TEST_DATABASE=tipme_test_lane$LANE pnpm test:integration`, with `LANE` as in Global Constraints.
  - `pnpm format:check`
- [ ] **Step 2: Check the words.** Run `rg -n -i "reward|commission|payout|bonus|bachs" packages/mail/src/templates/types/referrals.ts packages/database/src/operations/referral-notices.ts packages/database/src/operations/referral-summary.ts apps/worker/src/handlers/referral-notices.ts`. It finds nothing.
- [ ] **Step 3: Check the files.** `git diff origin/dev --stat` touches none of the never-edit files.
- [ ] **Step 4: Push and open the PR** to `dev`. The body includes:
  - the screenshots from Tasks 8 and 9, at 390 and 1440;
  - the migration number;
  - that the `referrals` switch is unchanged;
  - the command evidence from Step 1;
  - a note for staging, where the switch is on: on the first 01:00 Lagos run after deploy, every open BRM without `welcomed_at`, which is every current BRM, gets the welcome notice and email once (spec §5);
  - the Rulings list above, for the owner to see.
