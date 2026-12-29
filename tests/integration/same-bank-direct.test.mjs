import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { ApiExceptionFilter } from '../../apps/api/dist/http/api-exception.filter.js';
import { PayoutDestinationController } from '../../apps/api/dist/profiles/payout-destination.controller.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  openTestDatabase,
  queuedMail,
} from '../../packages/database/dist/test-support.js';
import { seedBusiness } from '../../packages/database/test/integration/business-fixtures.mjs';

/*
 * You collect trust limits, Task 6 (spec 2026-12-05 §4.5, D8, D10): the same-bank check covers direct
 * pages. A direct page's bank save is hashed from the number it sends; a match holds the page SAVING
 * NOW (D10, owner, 5 Dec, revised), whatever the pages' ages: the page that had the account first is
 * untouched, so copying someone's bank holds only the copier. A held direct page gets a `same_bank` withdrawal hold, a held You collect page has its shares moved
 * to review as before. Only the two-person staff clear releases it; the one-person issue close is
 * refused for `collect_same_bank`. Business banks are never hashed. No partner is called: a stand-in
 * answers.
 */

const [ADA, TOBI] = ops.DEMO_PROFILES;
const SECRET = 'test-auth-code-secret-at-least-32-chars!';
const sealing = ops.mailSealing(Buffer.alloc(32, 7));
const config = {
  PAYMENT_PROVIDER: 'bachs-sandbox',
  WEB_ORIGIN: 'http://127.0.0.1:3000',
  AUTH_CODE_SECRET: SECRET,
};
const DAY = 86_400_000;
// Built at run time, so no account-number-like literal sits in the source.
const accountNumber = (n) => `${'4'.repeat(8)}${String(n).padStart(2, '0')}`;
const SHARED = accountNumber(1);
const STAFF = randomUUID();
const REASON = 'Checked the shared account with both page owners on a call';

/** A third page, newest of the three: Cara. */
const CARA = {
  id: randomUUID(),
  userId: randomUUID(),
  handle: `cara${randomUUID().slice(0, 6)}`,
};

let database;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await database.close();
});
beforeEach(async () => {
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await q(`INSERT INTO users (id, phone_e164) VALUES ($1, '+2348000000093')`, [
    CARA.userId,
  ]);
  await q(
    `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state)
     VALUES ($1, $2, $3, $3, 'Cara Obi', 'live')`,
    [CARA.id, CARA.userId, CARA.handle],
  );
  // Ada is the oldest page, Tobi the middle one, Cara the newest.
  const ages = [
    [ADA, 90],
    [TOBI, 60],
    [CARA, 30],
  ];
  for (const [profile, days] of ages) {
    await q(`UPDATE profiles SET created_at = $2 WHERE id = $1`, [
      profile.id,
      new Date(Date.now() - days * DAY),
    ]);
    await q(
      `UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2`,
      [
        `${profile.handle}.${randomUUID().slice(0, 6)}@example.test`,
        profile.userId,
      ],
    );
    await activeAccount(profile);
  }
});

/** The page's own ACTIVE partner account with manual payouts, as a direct recipient has. */
async function activeAccount(profile) {
  await q(
    `INSERT INTO payment_accounts
       (id, profile_id, provider, environment, provider_account_reference, status,
        charges_enabled, payouts_enabled, fee_collector, manual_payouts_at,
        payout_capabilities_requested_at)
     VALUES ($1, $2, 'bachs', 'sandbox', $3, 'ACTIVE', true, true, 'platform', now(), now())`,
    [randomUUID(), profile.id, accountOf(profile)],
  );
}
const accountOf = (profile) => `acct_${profile.handle}1`;

/** A stand-in for our payment partner, recording what it was sent. Nothing here reaches a real origin. */
function fakeBachs() {
  const calls = [];
  const record =
    (name, answer) =>
    async (...args) => {
      calls.push({ name, args });
      return answer(...args);
    };
  return {
    calls,
    named: (name) => calls.filter((call) => call.name === name),
    name: 'bachs-sandbox',
    environment: 'sandbox',
    capabilities: { connectedAccounts: true },
    listBanks: record('listBanks', async () => [
      { code: '058', name: 'Guaranty Trust Bank' },
    ]),
    resolveBankAccount: async () => ({ accountName: 'PRETEND HOLDER' }),
    addPayoutDestination: record(
      'addPayoutDestination',
      async (account, { accountNumber: number, bankCode }) => ({
        destinationRef: `pd_${account}_${bankCode}_${number.slice(-4)}`,
        usable: true,
        status: 'usable',
      }),
    ),
    payoutDestinationStatus: async () => 'usable',
    setManualPayouts: async () => undefined,
    payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
    requestPayoutCapabilities: async () => undefined,
    payoutBalance: async () => ({ availableMinor: 10_000_000n }),
    quotePayoutFee: async () => ({ feeMinor: 5000n, exact: false }),
    getRecipientAccount: async (reference) => ({
      accountReference: reference,
      active: true,
      ngnCardCollectionStatus: 'active',
      bankTransferStatus: 'active',
      feeCollector: 'platform',
      requirementsDue: [],
      holdsLocalCurrency: true,
    }),
  };
}

const partnerCache = { async invalidate() {} };

function controllerFor(provider, logs = []) {
  const logger = {
    info: (entry) => logs.push(entry),
    warn: (entry) => logs.push(entry),
    error: (entry) => logs.push(entry),
  };
  return new PayoutDestinationController(
    config,
    { db: database.db },
    provider,
    logger,
    sealing,
    partnerCache,
  );
}

/** A direct page saves its bank through PUT /v1/me/payout-destination, with a fresh email code. */
async function saveDirect(controller, profile, number = SHARED) {
  await q(`DELETE FROM email_codes`);
  await controller.requestCode(
    { userId: profile.userId },
    { bankCode: '058', accountNumber: number },
  );
  const mails = await queuedMail(database.db, sealing, { limit: 50 });
  const code = mails.find(
    (mail) =>
      mail.type === 'payout_destination_code' && mail.userId === profile.userId,
  ).data.code;
  return controller.update(
    { userId: profile.userId },
    {
      bankCode: '058',
      accountNumber: number,
      accountName: 'PRETEND HOLDER',
      emailCode: code,
    },
  );
}

/** A You collect page's bank, as the bank-details route saves it once the partner checked the name. */
async function saveCollect(profile, number = SHARED) {
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    profile.id,
  ]);
  return ops.setPayoutDestination(database.db, {
    sealing,
    profileId: profile.id,
    provider: 'bachs',
    destinationRef: `dest_${profile.handle}_${number.slice(-4)}`,
    bankCode: '058',
    bankName: 'Guaranty Trust Bank',
    last4: number.slice(-4),
    status: 'usable',
    accountHash: ops.bankAccountHash(sealing, '058', number),
    nameDigest: ops.legalNameDigest({ first: 'Pretend', last: 'Holder' }),
  });
}

/** One ₦10,000 tip paid to a direct page on its own partner account. */
async function paidDirectTip(profile) {
  const { db } = database;
  const quote = await ops.createQuote(db, {
    handle: profile.handle,
    tipMinor: 1_000_000n,
    currency: 'NGN',
  });
  const intent = await ops.createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  const reference = `${accountOf(profile)}:chk_${randomUUID().slice(0, 8)}`;
  await ops.markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'bachs',
    providerReference: reference,
  });
  await ops.recordProviderEvent(db, {
    provider: 'bachs',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: 1_000_000n,
    currency: 'NGN',
    providerFeeMinor: 15_000n,
    signatureVerified: true,
    payload: {},
  });
}

const sameBankIssues = () =>
  q(
    `SELECT id, status, subject, dedupe_key FROM issues WHERE kind = 'collect_same_bank'
      ORDER BY opened_at, id`,
  );
const issuesOf = async (profile) =>
  (await sameBankIssues()).filter((i) => i.subject.profileId === profile.id);
/** What staff read on an issue: its summary and its notes. */
const issueText = async (issueId) => {
  const [issue] = await q(`SELECT summary FROM issues WHERE id = $1`, [
    issueId,
  ]);
  const notes = await q(`SELECT text FROM issue_notes WHERE issue_id = $1`, [
    issueId,
  ]);
  return [issue.summary, ...notes.map((n) => n.text)].join('\n');
};
const activeHolds = (profile, reason) =>
  q(
    `SELECT id, reason, issue_id FROM withdrawal_holds
      WHERE profile_id = $1 AND released_at IS NULL
        AND ($2::text IS NULL OR reason = $2)`,
    [profile.id, reason ?? null],
  );
const quoteOf = (profile, provider) =>
  ops.withdrawalQuote(database.db, {
    profileId: profile.id,
    providers: { active: provider, withdrawOnly: [] },
  });
const withdraw = (profile, provider) =>
  ops.requestWithdrawal(database.db, {
    profileId: profile.id,
    amountMinor: 200_000n,
    idempotencyKey: randomUUID(),
    providers: { active: provider, withdrawOnly: [] },
  });
const clear = (profile) =>
  database.db.transaction((tx) =>
    ops.clearSameBankHold(tx, {
      profileId: profile.id,
      staffUserId: STAFF,
      reason: REASON,
      now: new Date(),
    }),
  );

test('direct save with a matching bank holds withdrawals', async () => {
  const provider = fakeBachs();
  const logs = [];
  const controller = controllerFor(provider, logs);
  await paidDirectTip(TOBI);
  // Ada has this account already; Tobi adds it second and is the page held.
  await saveDirect(controller, ADA);
  assert.deepEqual(await sameBankIssues(), []);
  await saveDirect(controller, TOBI);
  // The hash comes from the number in the request, and is all that is kept of it.
  const rows = await q(
    `SELECT * FROM payout_destinations WHERE profile_id IN ($1, $2) ORDER BY created_at`,
    [ADA.id, TOBI.id],
  );
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.account_hash, ops.bankAccountHash(sealing, '058', SHARED));
    assert.ok(!JSON.stringify(row).includes(SHARED), 'no full number stored');
  }
  assert.ok(!JSON.stringify(logs).includes(SHARED), 'no full number logged');
  const [issue] = await sameBankIssues();
  assert.equal(issue.status, 'open');
  assert.deepEqual(
    { profileId: issue.subject.profileId, other: issue.subject.otherProfileId },
    { profileId: TOBI.id, other: ADA.id },
  );
  const holds = await activeHolds(TOBI);
  assert.deepEqual(
    holds.map((h) => [h.reason, h.issue_id]),
    [['same_bank', issue.id]],
  );
  assert.deepEqual(await activeHolds(ADA), []);
  // Today's paused wording: the reason staff keep is never named to the page.
  assert.deepEqual(await quoteOf(TOBI, provider), {
    state: 'paused',
    reason: 'review',
  });
  await assert.rejects(withdraw(TOBI, provider), {
    code: 'WITHDRAWALS_PAUSED',
  });
});

test('a payout already requested is held at start', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await saveDirect(controller, ADA);
  await paidDirectTip(TOBI);
  await saveDirect(controller, TOBI, accountNumber(2));
  const { payoutId } = await withdraw(TOBI, provider);
  // Then Tobi changes to Ada's account: held, after the request.
  await saveDirect(controller, TOBI);
  assert.equal((await activeHolds(TOBI, 'same_bank')).length, 1);
  const sent = [];
  const outcome = await ops.startPayout(database.db, {
    payoutId,
    provider: () => ({
      ...provider,
      platformBalance: async () => ({ availableMinor: 10_000_000n }),
      coverPayoutFee: async () => ({ transferRef: 'tr_1' }),
      initiatePayout: async (input) => {
        sent.push(input);
        return {
          providerReference: `${accountOf(TOBI)}:po_1`,
          status: 'pending',
        };
      },
    }),
  });
  assert.deepEqual(sent, [], 'nothing is sent');
  assert.equal(outcome, 'held');
  const held = await q(
    `SELECT status FROM issues WHERE kind = 'payout_held' AND subject->>'payoutId' = $1`,
    [payoutId],
  );
  assert.deepEqual(held, [{ status: 'open' }]);
});

test('staff clear releases the same_bank hold', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await paidDirectTip(TOBI);
  await saveDirect(controller, ADA);
  await saveDirect(controller, TOBI);
  assert.equal((await activeHolds(TOBI, 'same_bank')).length, 1);
  const result = await clear(TOBI);
  assert.equal(result.resolved, 1);
  assert.deepEqual(await activeHolds(TOBI), []);
  assert.deepEqual(
    (await issuesOf(TOBI)).map((i) => i.status),
    ['resolved'],
  );
  assert.equal((await quoteOf(TOBI, provider)).state, 'ready');
  const audit = await q(
    `SELECT action FROM audit_events WHERE subject_id = $1 ORDER BY seq`,
    [TOBI.id],
  );
  assert.ok(audit.some((a) => a.action === 'collect_same_bank.cleared'));
  assert.ok(audit.some((a) => a.action === 'withdrawals.released'));
  // Done once: nothing is held any more.
  await assert.rejects(clear(TOBI), {
    code: 'COLLECT_ACTION_REFUSED',
    detail: 'nothing_held',
  });
  // A save of the same account again doesn't hold it again: staff decided this pair.
  await saveDirect(controller, TOBI);
  assert.deepEqual(await activeHolds(TOBI), []);
  assert.equal((await issuesOf(TOBI)).length, 1);
});

test('clear leaves other holds', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await paidDirectTip(TOBI);
  await saveDirect(controller, ADA);
  await saveDirect(controller, TOBI);
  await ops.freezeWithdrawals(database.db, {
    profileId: TOBI.id,
    staffUserId: STAFF,
    reason: 'The owner reported their phone stolen',
  });
  assert.deepEqual((await activeHolds(TOBI)).map((h) => h.reason).sort(), [
    'account_takeover',
    'same_bank',
  ]);
  await clear(TOBI);
  // Only the same_bank hold goes; the freeze stays, and so does the pause.
  assert.deepEqual(
    (await activeHolds(TOBI)).map((h) => h.reason),
    ['account_takeover'],
  );
  assert.equal((await quoteOf(TOBI, provider)).state, 'paused');
  await assert.rejects(withdraw(TOBI, provider), {
    code: 'WITHDRAWALS_PAUSED',
  });
});

/** The page that had the account first: no issue, no hold, and no bad event (clean days not reset). */
async function untouched(profile) {
  assert.deepEqual(await issuesOf(profile), []);
  assert.deepEqual(await activeHolds(profile), []);
  assert.equal(await ops.sameBankHoldOpen(database.db, profile.id), false);
  assert.equal(
    await ops.latestBadEventAt(database.db, profile.id, new Date()),
    null,
  );
}

test('the saving page is held even when it is older (direct saver)', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  // Tobi (newer) has the account first; Ada (older) adds it second. Ada is held, not Tobi.
  await saveDirect(controller, TOBI);
  await saveDirect(controller, ADA);
  const issues = await sameBankIssues();
  assert.equal(issues.length, 1);
  assert.deepEqual(
    {
      held: issues[0].subject.profileId,
      other: issues[0].subject.otherProfileId,
    },
    { held: ADA.id, other: TOBI.id },
  );
  assert.equal((await activeHolds(ADA, 'same_bank')).length, 1);
  await untouched(TOBI);
});

test('the saving page is held even when it is older (collect saver)', async () => {
  const provider = fakeBachs();
  // Tobi (newer, direct) has the account first; Ada (older, You collect) adds it second.
  await saveDirect(controllerFor(provider), TOBI);
  await saveCollect(ADA);
  const [issue] = await sameBankIssues();
  assert.equal(issue.subject.profileId, ADA.id);
  assert.equal(issue.subject.otherProfileId, TOBI.id);
  // A collect page is held as before: its transfers wait (an open issue), no withdrawal hold.
  assert.equal(await ops.sameBankHoldOpen(database.db, ADA.id), true);
  assert.deepEqual(await activeHolds(ADA), []);
  await untouched(TOBI);
});

test("an older page saving a newer page's bank does not freeze the newer page's withdrawals", async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await paidDirectTip(TOBI);
  await saveDirect(controller, TOBI);
  // Ada, older and with no name check on a direct save, copies Tobi's account.
  await saveDirect(controller, ADA);
  assert.equal((await quoteOf(TOBI, provider)).state, 'ready');
  const { payoutId } = await withdraw(TOBI, provider);
  assert.ok(payoutId);
  assert.deepEqual(await activeHolds(TOBI), []);
  // Only the copier waits.
  assert.deepEqual(await quoteOf(ADA, provider), {
    state: 'paused',
    reason: 'review',
  });
});

test('a collect match holds the page saving now, as before', async () => {
  await saveCollect(TOBI);
  const saved = await saveCollect(ADA);
  assert.equal(saved.sharedBank, true);
  const issues = await sameBankIssues();
  assert.equal(issues.length, 1);
  assert.equal(issues[0].subject.profileId, ADA.id);
  assert.equal(issues[0].subject.otherProfileId, TOBI.id);
  assert.equal(await ops.sameBankHoldOpen(database.db, ADA.id), true);
  assert.deepEqual(await activeHolds(ADA), []);
  await untouched(TOBI);
});

test('three pages, one bank', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  // Tobi first; then Cara is held for Tobi; then Ada (oldest) adds it and is held for both. Tobi,
  // whose account it was first, is never held.
  await saveDirect(controller, TOBI);
  await saveDirect(controller, CARA);
  assert.deepEqual(
    (await sameBankIssues()).map((i) => [
      i.subject.profileId,
      i.subject.otherProfileId,
    ]),
    [[CARA.id, TOBI.id]],
  );
  await saveDirect(controller, ADA);
  const issues = await sameBankIssues();
  assert.equal(issues.length, 2);
  assert.ok(issues.every((i) => i.status === 'open'));
  assert.deepEqual(
    issues.map((i) => i.subject.profileId),
    [CARA.id, ADA.id],
  );
  // Staff see every page sharing the account with Ada on her one issue: both Tobi and Cara.
  const adaIssue = issues.find((i) => i.subject.profileId === ADA.id);
  const seen = await issueText(adaIssue.id);
  assert.ok(seen.includes(TOBI.id), 'names Tobi');
  assert.ok(seen.includes(CARA.id), 'names Cara');
  assert.equal((await activeHolds(CARA, 'same_bank')).length, 1);
  assert.equal((await activeHolds(ADA, 'same_bank')).length, 1);
  await untouched(TOBI);
  // Saving again changes nothing: no page is held twice for the same pair, no note repeats, and a
  // page is never held for a page that added the account after it did (Tobi for anyone, Cara for
  // Ada): that page is the one held.
  const notesBefore = (await q(`SELECT id FROM issue_notes`)).length;
  await saveDirect(controller, ADA);
  await saveDirect(controller, CARA);
  await saveDirect(controller, TOBI);
  assert.equal((await q(`SELECT id FROM issue_notes`)).length, notesBefore);
  assert.equal((await sameBankIssues()).length, 2);
  assert.equal((await activeHolds(CARA)).length, 1);
  assert.equal((await activeHolds(ADA)).length, 1);
  await untouched(TOBI);
});

test('the page that had the account first is not held when it saves it again', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await paidDirectTip(TOBI);
  await saveDirect(controller, TOBI);
  await saveDirect(controller, ADA);
  // Tobi re-saves the account he had first (a re-add after a name change does this too).
  await saveDirect(controller, TOBI);
  await untouched(TOBI);
  assert.equal((await quoteOf(TOBI, provider)).state, 'ready');
  assert.equal((await activeHolds(ADA, 'same_bank')).length, 1);
});

test('a page staff cleared is not held again when a later page copies the account', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await saveDirect(controller, TOBI);
  await saveDirect(controller, CARA);
  await clear(CARA);
  assert.deepEqual(await activeHolds(CARA), []);
  // Cara saving again with only Tobi: staff already decided that pair.
  await saveDirect(controller, CARA);
  assert.deepEqual(await activeHolds(CARA), []);
  // Ada adds the account after the clear: Ada is the page saving, so Ada is held, not Cara.
  await saveDirect(controller, ADA);
  assert.deepEqual(
    (await issuesOf(CARA)).map((i) => [i.status, i.subject.otherProfileId]),
    [['resolved', TOBI.id]],
  );
  assert.deepEqual(await activeHolds(CARA), []);
  assert.equal((await activeHolds(ADA, 'same_bank')).length, 1);
  // Cara saving it again is not held for Ada: Cara had the account before Ada added it.
  await saveDirect(controller, CARA);
  assert.deepEqual(
    (await issuesOf(CARA)).map((i) => [i.status, i.subject.otherProfileId]),
    [['resolved', TOBI.id]],
  );
  assert.deepEqual(await activeHolds(CARA), []);
  await untouched(TOBI);
});

test('a page saved before hashing that re-saves its account is not held for a page that copied it', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  // Tobi's bank was saved before direct saves were hashed: his row has no hash.
  await saveDirect(controller, TOBI);
  await q(
    `UPDATE payout_destinations SET account_hash = NULL WHERE profile_id = $1`,
    [TOBI.id],
  );
  await q(
    `UPDATE payout_destinations SET created_at = now() - interval '30 days' WHERE profile_id = $1`,
    [TOBI.id],
  );
  // Ada copies it: nothing matches yet, so nobody is held (staff hear of it once Tobi re-saves).
  await saveDirect(controller, ADA);
  assert.deepEqual(await sameBankIssues(), []);
  // Tobi re-saves the same account: his existing row is his first use, so he is not held.
  await saveDirect(controller, TOBI);
  await untouched(TOBI);
  assert.equal((await quoteOf(TOBI, provider)).state, 'ready');
});

/*
 * The staff notice (owner, 7 Dec 2026: "keep the re-save exception, add the staff notice"; spec
 * §4.5, threat Y4). A page that copied an account saved before hashing was never held, and the page
 * that had it first is not held when it re-saves. That pair now reaches staff as one
 * `same_bank_notice`, which holds nothing.
 */
const noticeIssues = () =>
  q(
    `SELECT id, status, severity, subject, summary, dedupe_key FROM issues
      WHERE kind = 'same_bank_notice' ORDER BY opened_at, id`,
  );

/** Tobi's bank was saved before hashing (no hash, a month old); then `copy` saves the same account. */
async function legacyPair(
  controller,
  copy = () => saveDirect(controller, ADA),
) {
  await saveDirect(controller, TOBI);
  await q(
    `UPDATE payout_destinations SET account_hash = NULL WHERE profile_id = $1`,
    [TOBI.id],
  );
  await q(
    `UPDATE payout_destinations SET created_at = now() - interval '30 days' WHERE profile_id = $1`,
    [TOBI.id],
  );
  await copy();
  assert.deepEqual(await sameBankIssues(), []);
  assert.deepEqual(await noticeIssues(), []);
}

test('a legacy pair reaches staff as one notice, and nobody is held', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await legacyPair(controller);
  await saveDirect(controller, TOBI);
  await untouched(TOBI);
  assert.deepEqual(await activeHolds(ADA), []);
  assert.deepEqual(await sameBankIssues(), []);
  assert.deepEqual(await q(`SELECT id FROM withdrawal_holds`), []);
  const notices = await noticeIssues();
  assert.equal(notices.length, 1);
  const [notice] = notices;
  assert.equal(notice.status, 'open');
  assert.equal(notice.severity, 'account');
  assert.equal(notice.subject.profileId, ADA.id);
  assert.equal(notice.subject.otherProfileId, TOBI.id);
  assert.equal(
    notice.summary,
    `@${ADA.handle} saved the same bank account as @${TOBI.handle} before @${TOBI.handle}'s account was checked, so neither page is held. Check whether @${ADA.handle} should be.`,
  );
  // The key carries the account's hash, cut as the same-bank issues cut it; never the number.
  const hash = ops.bankAccountHash(sealing, '058', SHARED);
  assert.equal(
    notice.dedupe_key,
    `same_bank_notice.${ADA.id}.${hash.slice(0, 24)}.${TOBI.id}`,
  );
  assert.ok(!JSON.stringify(notice).includes(SHARED));
});

test('no notice when the later page was already held for the account', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await saveDirect(controller, TOBI);
  await saveDirect(controller, ADA);
  assert.equal((await issuesOf(ADA)).length, 1);
  await saveDirect(controller, TOBI);
  assert.deepEqual(await noticeIssues(), []);
  // Still none once staff cleared Ada's issue: she reached staff already.
  await clear(ADA);
  await saveDirect(controller, TOBI);
  assert.deepEqual(await noticeIssues(), []);
});

test('one notice per pair and account, never reopened once staff closed it', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await legacyPair(controller);
  await saveDirect(controller, TOBI);
  await saveDirect(controller, TOBI);
  const [notice, ...more] = await noticeIssues();
  assert.deepEqual(more, []);
  // One staff member closes it: nothing is held, so it is not a serious action.
  await ops.resolveIssue(database.db, {
    issueId: notice.id,
    staffUserId: STAFF,
    reason: REASON,
  });
  await saveDirect(controller, TOBI);
  assert.deepEqual(
    (await noticeIssues()).map((i) => [i.id, i.status]),
    [[notice.id, 'resolved']],
  );
  assert.deepEqual(await activeHolds(ADA), []);
  await untouched(TOBI);
});

test('a You collect page in a legacy pair gets the notice, and no transfer waits for review', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await paidDirectTip(ADA);
  const [{ id: tipId }] = await q(`SELECT id FROM tips WHERE profile_id = $1`, [
    ADA.id,
  ]);
  await legacyPair(controller, async () => {
    await saveCollect(ADA);
    await q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, account_reference, provider,
              environment, amount_minor, currency, status, idempotency_key)
       VALUES (gen_random_uuid(), 'share', $1, $2, 'acct_ada', 'bachs', 'sandbox', 900000, 'NGN',
               'waiting', $3)`,
      [tipId, ADA.id, `tipme-collect-${tipId}`],
    );
  });
  await saveDirect(controller, TOBI);
  const notices = await noticeIssues();
  assert.deepEqual(
    notices.map((i) => [i.subject.profileId, i.subject.otherProfileId]),
    [[ADA.id, TOBI.id]],
  );
  assert.deepEqual(
    await q(
      `SELECT status, review_reason FROM collect_transfers WHERE profile_id = $1`,
      [ADA.id],
    ),
    [{ status: 'waiting', review_reason: null }],
  );
  assert.equal(await ops.sameBankHoldOpen(database.db, ADA.id), false);
  assert.deepEqual(await activeHolds(ADA), []);
});

test('a notice is no bad event: the later page keeps its clean days', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await paidDirectTip(ADA);
  await q(
    `UPDATE tips SET completed_at = now() - interval '3 days' WHERE profile_id = $1`,
    [ADA.id],
  );
  await legacyPair(controller);
  const trust = async () => {
    const now = new Date(Date.now() + DAY);
    return database.db.transaction(async (tx) => ({
      bad: await ops.latestBadEventAt(tx, ADA.id, now),
      clean: await ops.cleanTipDays(tx, ADA.id, now, 10),
    }));
  };
  const before = await trust();
  await saveDirect(controller, TOBI);
  assert.equal((await noticeIssues()).length, 1);
  assert.deepEqual(await trust(), before);
  assert.equal(before.bad, null);
});

test('a save that waited for the account lock is later than the row it waited for', async () => {
  // Each save reads its time before it waits for the account lock, so a waiter's own time can be
  // earlier than the row committed while it waited. Its row must still count as the later use.
  const save = (profile, now) =>
    ops.setPayoutDestination(database.db, {
      sealing,
      profileId: profile.id,
      provider: 'bachs',
      destinationRef: `dest_${profile.handle}_shared`,
      bankCode: '058',
      bankName: 'Guaranty Trust Bank',
      last4: SHARED.slice(-4),
      status: 'usable',
      accountHash: ops.bankAccountHash(sealing, '058', SHARED),
      now,
    });
  const at = Date.now();
  await save(ADA, new Date(at));
  // Tobi's time was read a minute earlier, before he waited behind Ada: he is held.
  await save(TOBI, new Date(at - 60_000));
  assert.equal((await issuesOf(TOBI)).length, 1);
  // Ada, who truly had it first, re-saves: she is not held.
  await save(ADA, new Date(at + 60_000));
  await untouched(ADA);
});

test('generic resolve is refused for collect_same_bank', async () => {
  const provider = fakeBachs();
  const controller = controllerFor(provider);
  await saveDirect(controller, ADA);
  await saveDirect(controller, TOBI);
  const [issue] = await sameBankIssues();
  await assert.rejects(
    ops.resolveIssue(database.db, {
      issueId: issue.id,
      staffUserId: STAFF,
      reason: REASON,
    }),
    { code: 'INVALID_INPUT', detail: 'use_same_bank_clear' },
  );
  // Over HTTP it is its own answer, so the Ops screen can say where to clear it.
  const filter = new ApiExceptionFilter({ error() {}, warn() {}, info() {} });
  let sent;
  const response = {
    locals: {},
    getHeader: () => undefined,
    setHeader() {},
    status(code) {
      sent = { status: code };
      return this;
    },
    json(body) {
      sent.body = body;
    },
  };
  filter.catch(new ops.OperationError('INVALID_INPUT', 'use_same_bank_clear'), {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ route: { path: '/v1/ops/issues/:id/resolve' } }),
    }),
  });
  assert.equal(sent.status, 409);
  assert.equal(sent.body.error.code, 'ISSUE_SAME_BANK_CLEAR');
  assert.match(sent.body.error.message, /You collect → Transfers/);
  assert.equal((await sameBankIssues())[0].status, 'open');
  assert.equal((await activeHolds(TOBI, 'same_bank')).length, 1);
});

test('a business bank save is never hashed', async () => {
  const { businessId } = await seedBusiness(database.db, { owner: ADA.userId });
  await assert.rejects(
    ops.setPayoutDestination(database.db, {
      sealing,
      businessId: businessId,
      userId: ADA.userId,
      provider: 'bachs',
      destinationRef: 'dest_business',
      bankCode: '058',
      bankName: 'Guaranty Trust Bank',
      last4: SHARED.slice(-4),
      status: 'usable',
      accountHash: ops.bankAccountHash(sealing, '058', SHARED),
    }),
    { code: 'INVALID_INPUT' },
  );
  // A business's row, however it got a hash, is never matched against a page.
  await q(
    `INSERT INTO payout_destinations (id, business_id, provider, destination_reference, bank_code,
                                      bank_name, account_last4, status, account_hash)
     VALUES (gen_random_uuid(), $1, 'bachs', 'dest_biz', '058', 'Guaranty Trust Bank', '0001',
             'usable', $2)`,
    [businessId, ops.bankAccountHash(sealing, '058', SHARED)],
  );
  await saveDirect(controllerFor(fakeBachs()), TOBI);
  assert.deepEqual(await sameBankIssues(), []);
  assert.deepEqual(await activeHolds(TOBI), []);
});

test('the same-bank list shows direct and You collect pages, each said', async () => {
  const provider = fakeBachs();
  await saveCollect(TOBI);
  await saveDirect(controllerFor(provider), CARA);
  const list = await ops.collectSameBankHolds(database.db);
  const row = (profile) => list.find((r) => r.profileId === profile.id);
  assert.equal(list.length, 1);
  assert.equal(row(CARA).kind, 'direct');
  assert.equal(row(CARA).withdrawalsHeld, true);
  assert.equal(row(CARA).openIssues, 1);
  // Ada (collect) adds it too: Ada, the page saving, is held as a You collect page; Tobi is not.
  await saveCollect(ADA);
  const again = await ops.collectSameBankHolds(database.db);
  assert.deepEqual(
    again.map((r) => [r.profileId, r.kind]).sort(),
    [
      [CARA.id, 'direct'],
      [ADA.id, 'collect'],
    ].sort(),
  );
  assert.equal(
    again.find((r) => r.profileId === ADA.id).withdrawalsHeld,
    false,
  );
});

test('two pages saving the same account at once: exactly one, the second to save, is held', async () => {
  // Each save runs under its own page's lock only, so without a lock on the account each could miss
  // the other's uncommitted row and neither be held. With it, the second save waits for the first
  // and is the page saving with the account already on another: it alone is held.
  const direct = (profile, round) =>
    ops.setPayoutDestination(database.db, {
      sealing,
      profileId: profile.id,
      provider: 'bachs',
      destinationRef: `dest_${profile.handle}_${round}`,
      bankCode: '058',
      bankName: 'Guaranty Trust Bank',
      last4: accountNumber(round).slice(-4),
      status: 'usable',
      accountHash: ops.bankAccountHash(sealing, '058', accountNumber(round)),
    });
  for (let round = 10; round < 16; round += 1) {
    await Promise.all([direct(ADA, round), direct(TOBI, round)]);
    const hash = ops.bankAccountHash(sealing, '058', accountNumber(round));
    const held = await q(
      `SELECT subject FROM issues WHERE kind = 'collect_same_bank' AND dedupe_key LIKE $1`,
      [`%.${hash.slice(0, 24)}`],
    );
    assert.equal(held.length, 1, `round ${round}`);
    const [{ subject }] = held;
    assert.deepEqual(
      [subject.profileId, subject.otherProfileId].sort(),
      [ADA.id, TOBI.id].sort(),
      `round ${round}`,
    );
  }
});
