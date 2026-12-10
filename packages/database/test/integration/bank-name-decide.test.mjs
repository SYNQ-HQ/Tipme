import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { newTotpSecret, totpAt } from '@tipme/domain';
import {
  approveBankNameReview,
  approveRequest,
  bankAccountHash,
  DEMO_PROFILES,
  ensureOwnerRole,
  legalNameDigest,
  mailSealing,
  OperationError,
  refreshPendingDestination,
  refuseBankNameReview,
  registerRealSeriousActions,
  requestSeriousAction,
  resolveIssue,
  sealSecret,
  setPayoutDestination,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { TOBI, useDatabase } from './helpers.mjs';

// You collect bank-name check, Task 7: staff decide a bank whose name only partly matches the legal
// name. Approve is a serious action (a second person); refuse is one person. Made-up names only.

const sealing = mailSealing(Buffer.alloc(32, 7));
const key = Buffer.alloc(32, 9);
const LEGAL = { first: 'Tobi', last: 'Adeyemi' };
const DIGEST = legalNameDigest(LEGAL);
const REASON = 'Checked the account holder with the person on a call';
const TOBI_USER = DEMO_PROFILES[1].userId;
// Built at run time, so no account-number-like literal sits in the source.
const accountNumber = (n) => `${'4'.repeat(8)}${String(n).padStart(2, '0')}`;
const REVIEW = {
  nameCheck: 'review',
  nameReview: {
    outcome: 'partial',
    legalNameDigest: DIGEST,
    bankAccountName: 'TOBI NWOSU',
  },
};

/** A You collect bank save, as the bank-details route makes it. */
const bank = (n, extra = {}) => ({
  sealing,
  profileId: TOBI,
  provider: 'bachs',
  destinationRef: `dest_tobi_${n}`,
  bankCode: '058',
  bankName: 'Guaranty Trust Bank',
  last4: accountNumber(n).slice(-4),
  status: 'usable',
  accountHash: bankAccountHash(sealing, '058', accountNumber(n)),
  nameDigest: DIGEST,
  ...extra,
});

const partner = (answer) => ({
  name: 'bachs',
  payoutDestinationStatus: async () => answer,
});

/** Tobi on You collect with an open partial review, and staff who can decide it. */
async function setUp(t, { verified = false } = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const q = (text, values = []) =>
    pool.query(text, values).then((result) => result.rows);
  registerRealSeriousActions();
  await ensureOwnerRole(db);
  await q(
    `UPDATE profiles SET collection_mode = 'collect', collect_legal_name = $2,
            collect_verified_at = $3
      WHERE id = $1`,
    [TOBI, JSON.stringify(LEGAL), verified ? new Date('2026-12-01') : null],
  );
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [TOBI_USER, `tobi.${randomUUID().slice(0, 6)}@example.com`],
  );
  await setPayoutDestination(db, bank(1, REVIEW));
  const [review] = await q(
    `SELECT id, issue_id FROM collect_bank_name_reviews WHERE status = 'open'`,
  );

  const people = new Map();
  /** A staff member (the Owner role) with an authenticator and a fresh ops session. */
  const staff = async () => {
    const [{ id }] = await q(
      `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
      [`staff.${randomUUID().slice(0, 8)}@example.com`],
    );
    await q(
      `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'owner', now(), now())`,
      [id],
    );
    const secret = newTotpSecret();
    await q(
      `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, $2, now())`,
      [id, sealSecret(key, secret)],
    );
    const [{ id: sessionId }] = await q(
      `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
       VALUES (gen_random_uuid(), $1, $2, now(), now(), now() + interval '1 day') RETURNING id`,
      [id, randomBytes(32).toString('hex')],
    );
    const [{ id: grantId }] = await q(
      `INSERT INTO ops_sessions (id, user_id, session_id, token_sha256, created_at, last_seen_at, expires_at, last_totp_at)
       VALUES (gen_random_uuid(), $1, $2, $3, now(), now(), now() + interval '1 hour', now()) RETURNING id`,
      [id, sessionId, randomBytes(32).toString('hex')],
    );
    people.set(id, { secret, grantId });
    return id;
  };
  const services = () => ({
    sealing,
    authCodeSecret: 'test-auth-code-secret-of-enough-length',
  });
  const ask = (actorId) =>
    requestSeriousAction(db, {
      name: 'collect_bank_name.approve',
      payload: { reviewId: review.id },
      actorId,
      grantId: people.get(actorId).grantId,
      reason: REASON,
      services: services(),
    });
  const approve = (requestId, actorId) =>
    approveRequest(db, {
      requestId,
      actorId,
      code: totpAt(
        people.get(actorId).secret,
        BigInt(Math.floor(Date.now() / 30_000)),
      ),
      key,
      services: services(),
    });
  const one = async (text, values) => (await q(text, values))[0];
  return {
    database,
    db,
    q,
    one,
    staff,
    ask,
    approve,
    reviewId: review.id,
    issueId: review.issue_id,
    reviewRow: () =>
      one(`SELECT * FROM collect_bank_name_reviews WHERE id = $1`, [review.id]),
    destinations: () =>
      q(
        `SELECT destination_reference, status, name_check, replaced_at FROM payout_destinations
          WHERE profile_id = $1 ORDER BY created_at`,
        [TOBI],
      ),
    notices: (kind) =>
      q(`SELECT * FROM notifications WHERE user_id = $1 AND kind = $2`, [
        TOBI_USER,
        kind,
      ]),
    audits: (action) =>
      q(`SELECT * FROM audit_events WHERE action = $1`, [action]),
    issue: () => one(`SELECT * FROM issues WHERE id = $1`, [review.issue_id]),
    hold: () =>
      one(
        `SELECT * FROM withdrawal_holds WHERE issue_id = $1 AND reason = 'bank_name'`,
        [review.issue_id],
      ),
    profile: () =>
      one(
        `SELECT collect_legal_name, collect_verified_at FROM profiles WHERE id = $1`,
        [TOBI],
      ),
  };
}

/** Asks for the approval and has a second staff member approve it. */
async function approvedBySecond(s) {
  const requester = await s.staff();
  const second = await s.staff();
  const asked = await s.ask(requester);
  assert.equal(asked.state, 'pending');
  assert.equal((await s.reviewRow()).status, 'open', 'nothing happens yet');
  const outcome = await s.approve(asked.requestId, second);
  assert.equal(outcome.status, 'approved', JSON.stringify(outcome));
  return { requester, second };
}

test("approve lifts the review and lets the partner's answer stand", async (t) => {
  const s = await setUp(t);
  const { requester } = await approvedBySecond(s);

  const [row, ...more] = await s.destinations();
  assert.equal(more.length, 0);
  assert.equal(row.name_check, 'approved');
  assert.equal(row.status, 'pending_review');
  const review = await s.reviewRow();
  assert.equal(review.status, 'approved');
  assert.equal(review.bank_name_sealed, null);
  assert.equal(review.decided_by, requester);
  assert.ok(review.decided_at instanceof Date);
  assert.equal((await s.issue()).status, 'resolved');
  assert.ok((await s.hold()).released_at instanceof Date);
  const notices = await s.notices('collect_bank_approved');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Your bank details are checked');

  assert.equal(
    await refreshPendingDestination(s.db, partner('usable'), {
      profileId: TOBI,
      accountReference: 'acct_tobi',
    }),
    true,
  );
  assert.equal((await s.destinations())[0].status, 'usable');
});

test("after approval the partner's refusal still refuses", async (t) => {
  const s = await setUp(t);
  await approvedBySecond(s);
  assert.equal(
    await refreshPendingDestination(s.db, partner('rejected'), {
      profileId: TOBI,
      accountReference: 'acct_tobi',
    }),
    true,
  );
  assert.equal((await s.destinations())[0].status, 'rejected');
});

test('refuse removes the bank and tells the person', async (t) => {
  const s = await setUp(t);
  const staffUserId = await s.staff();
  assert.equal(
    await refuseBankNameReview(s.db, {
      reviewId: s.reviewId,
      staffUserId,
      reason: REASON,
      sealing,
      now: new Date(),
    }),
    true,
  );

  const rows = await s.destinations();
  assert.equal(rows.length, 1);
  for (const row of rows) {
    assert.equal(row.status, 'rejected');
    assert.ok(row.replaced_at instanceof Date);
  }
  const review = await s.reviewRow();
  assert.equal(review.status, 'refused');
  assert.equal(review.bank_name_sealed, null);
  assert.equal(review.decided_by, staffUserId);
  assert.equal((await s.issue()).status, 'resolved');
  assert.ok((await s.hold()).released_at instanceof Date);

  const notices = await s.notices('collect_bank_refused');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Add a bank account in your name');
  const mail = (await queuedMail(s.db, sealing, { limit: 20 })).filter(
    (m) => m.type === 'collect_bank_refused',
  );
  assert.equal(mail.length, 1);
  assert.deepEqual(mail[0].data, { firstName: 'Tobi' });
  const audit = await s.audits('collect_bank_name.refused');
  assert.equal(audit.length, 1);
  assert.equal(audit[0].staff_user_id, staffUserId);
  assert.deepEqual(JSON.parse(audit[0].reason), {
    reviewId: s.reviewId,
    profileId: TOBI,
  });
  assert.equal((await s.profile()).collect_legal_name, null);

  const everything = JSON.stringify([
    await s.q(`SELECT * FROM audit_events`),
    await s.q(`SELECT * FROM issues`),
    await s.q(`SELECT * FROM issue_notes`),
  ]);
  assert.ok(!everything.includes('NWOSU'), 'no bank name');
  assert.ok(!everything.includes('Adeyemi'), 'no legal name');
  assert.ok(!everything.includes(accountNumber(1)), 'no account number');
});

test('refusing a verified person keeps their locked name', async (t) => {
  const s = await setUp(t, { verified: true });
  const before = await s.profile();
  assert.equal(
    await refuseBankNameReview(s.db, {
      reviewId: s.reviewId,
      staffUserId: await s.staff(),
      reason: REASON,
      sealing,
      now: new Date(),
    }),
    true,
  );
  const after = await s.profile();
  assert.equal(after.collect_legal_name, before.collect_legal_name);
  assert.equal(
    after.collect_verified_at.getTime(),
    before.collect_verified_at.getTime(),
  );
});

const refused = (error) =>
  error instanceof OperationError && error.code === 'COLLECT_ACTION_REFUSED';

test('a decision on a superseded review is refused', async (t) => {
  const s = await setUp(t);
  const staffUserId = await s.staff();
  await setPayoutDestination(s.db, bank(2, { nameCheck: 'matched' }));
  assert.equal((await s.reviewRow()).status, 'superseded');

  await assert.rejects(
    s.db.transaction((tx) =>
      approveBankNameReview(tx, {
        reviewId: s.reviewId,
        staffUserId,
        reason: REASON,
        now: new Date(),
      }),
    ),
    refused,
  );
  assert.equal(
    await refuseBankNameReview(s.db, {
      reviewId: s.reviewId,
      staffUserId,
      reason: REASON,
      sealing,
      now: new Date(),
    }),
    false,
  );
  assert.equal((await s.reviewRow()).status, 'superseded');
  const current = (await s.destinations()).filter((r) => !r.replaced_at);
  assert.deepEqual(
    current.map((r) => [r.destination_reference, r.status, r.name_check]),
    [['dest_tobi_2', 'usable', 'matched']],
  );
  assert.equal((await s.notices('collect_bank_refused')).length, 0);
  assert.equal((await s.audits('collect_bank_name.refused')).length, 0);
});

test('approval is refused once the legal name has changed', async (t) => {
  const s = await setUp(t);
  await s.q(`UPDATE profiles SET collect_legal_name = $2 WHERE id = $1`, [
    TOBI,
    JSON.stringify({ first: 'Grace', last: 'Nwosu' }),
  ]);
  await assert.rejects(
    s.db.transaction((tx) =>
      approveBankNameReview(tx, {
        reviewId: s.reviewId,
        staffUserId: TOBI_USER,
        reason: REASON,
        now: new Date(),
      }),
    ),
    refused,
  );
  assert.equal((await s.reviewRow()).status, 'open');
});

test('a stale approval is refused', async (t) => {
  const s = await setUp(t);
  const requester = await s.staff();
  const second = await s.staff();
  const asked = await s.ask(requester);
  assert.equal(asked.state, 'pending');
  // The person adds their bank again while the request waits.
  await setPayoutDestination(s.db, bank(2, { nameCheck: 'matched' }));
  assert.deepEqual(await s.approve(asked.requestId, second), {
    status: 'stale',
    why: 'facts_changed',
  });
  assert.equal((await s.reviewRow()).status, 'superseded');
  assert.equal((await s.notices('collect_bank_approved')).length, 0);
  const current = (await s.destinations()).filter((r) => !r.replaced_at);
  assert.deepEqual(
    current.map((r) => r.name_check),
    ['matched'],
  );
});

test('the generic close refuses a bank-name issue', async (t) => {
  const s = await setUp(t);
  await assert.rejects(
    resolveIssue(s.db, {
      issueId: s.issueId,
      staffUserId: await s.staff(),
      reason: REASON,
    }),
    (error) =>
      error instanceof OperationError &&
      error.code === 'INVALID_INPUT' &&
      error.detail === 'use_bank_name_decide',
  );
  assert.equal((await s.issue()).status, 'open');
  assert.equal((await s.hold()).released_at, null);
});

/** Takes the page's bank away under an open review, as an account reset does (it leaves the review). */
const bankGone = (s) =>
  s.q(
    `UPDATE payout_destinations SET replaced_at = now() WHERE profile_id = $1 AND replaced_at IS NULL`,
    [TOBI],
  );

test('refuse after the bank is gone returns false', async (t) => {
  const s = await setUp(t);
  await bankGone(s);
  const before = {
    rows: await s.destinations(),
    profile: await s.profile(),
    review: await s.reviewRow(),
    issue: await s.issue(),
    hold: await s.hold(),
  };
  assert.equal(before.review.status, 'open');
  const mailBefore = (await queuedMail(s.db, sealing, { limit: 50 })).length;
  const auditsBefore = await s.q(`SELECT id FROM audit_events`);

  assert.equal(
    await refuseBankNameReview(s.db, {
      reviewId: s.reviewId,
      staffUserId: await s.staff(),
      reason: REASON,
      sealing,
      now: new Date(),
    }),
    false,
  );

  assert.deepEqual(await s.destinations(), before.rows);
  assert.deepEqual(await s.profile(), before.profile);
  assert.deepEqual(await s.reviewRow(), before.review);
  assert.deepEqual(await s.issue(), before.issue);
  assert.deepEqual(await s.hold(), before.hold);
  assert.equal((await s.notices('collect_bank_refused')).length, 0);
  assert.equal(
    (await queuedMail(s.db, sealing, { limit: 50 })).length,
    mailBefore,
  );
  assert.deepEqual(await s.q(`SELECT id FROM audit_events`), auditsBefore);
});

test('approve after the bank is gone is refused', async (t) => {
  const s = await setUp(t);
  await bankGone(s);
  await assert.rejects(
    s.db.transaction((tx) =>
      approveBankNameReview(tx, {
        reviewId: s.reviewId,
        staffUserId: TOBI_USER,
        reason: REASON,
        now: new Date(),
      }),
    ),
    (error) => refused(error) && error.detail === 'bank_changed',
  );
  assert.equal((await s.reviewRow()).status, 'open');
  assert.equal((await s.notices('collect_bank_approved')).length, 0);
});
