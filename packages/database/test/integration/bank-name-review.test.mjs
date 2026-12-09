import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  BANK_NAME_QUEUE_LIMIT,
  bankAccountHash,
  bankNameReviewsForStaff,
  legalNameDigest,
  mailSealing,
  openBankName,
  OperationError,
  sameBankHoldOpen,
  sealBankName,
  setPayoutDestination,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// You collect bank-name check, Task 4: a bank saved with TipMe's own name check, and the sealed staff
// review a partial match opens. Made-up names only.

const sealing = mailSealing(Buffer.alloc(32, 7));
const DIGEST = legalNameDigest({ first: 'Tobi', last: 'Adeyemi' });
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

const collectPage = (pool, profileId = TOBI) =>
  pool.query(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    profileId,
  ]);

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

const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;

const destinations = (pool, profileId = TOBI) =>
  rows(
    pool,
    `SELECT provider, destination_reference, status, name_check FROM payout_destinations
      WHERE profile_id = $1 AND replaced_at IS NULL ORDER BY provider`,
    [profileId],
  );
const reviews = (pool) =>
  rows(pool, `SELECT * FROM collect_bank_name_reviews ORDER BY created_at`);
const holds = (pool) =>
  rows(pool, `SELECT * FROM withdrawal_holds ORDER BY created_at`);
const nameIssues = (pool) =>
  rows(
    pool,
    `SELECT * FROM issues WHERE kind = 'collect_bank_name' ORDER BY opened_at`,
  );

const invalid = (error) =>
  error instanceof OperationError && error.code === 'INVALID_INPUT';

test('a review-checked save is pending, held and queued', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool);
  await setPayoutDestination(database.db, bank(1, REVIEW));

  assert.deepEqual(await destinations(pool), [
    {
      provider: 'bachs',
      destination_reference: 'dest_tobi_1',
      status: 'pending_review',
      name_check: 'review',
    },
  ]);
  const [review, ...more] = await reviews(pool);
  assert.equal(more.length, 0);
  assert.equal(review.status, 'open');
  assert.equal(review.source, 'add');
  assert.equal(review.outcome, 'partial');
  assert.equal(review.profile_id, TOBI);
  assert.equal(review.destination_reference, 'dest_tobi_1');
  assert.equal(review.legal_name_digest, DIGEST);
  assert.notEqual(review.bank_name_sealed, 'TOBI NWOSU');
  assert.equal(openBankName(sealing, review.bank_name_sealed), 'TOBI NWOSU');

  const issues = await nameIssues(pool);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, 'open');
  assert.equal(issues[0].id, review.issue_id);
  assert.deepEqual(issues[0].subject.profileId, TOBI);
  assert.match(
    issues[0].summary,
    /Bank account name and legal name need a staff decision \(add, partial\)\./,
  );

  const held = await holds(pool);
  assert.equal(held.length, 1);
  assert.equal(held[0].reason, 'bank_name');
  assert.equal(held[0].released_at, null);
  assert.equal(held[0].issue_id, review.issue_id);

  const audit = await rows(
    pool,
    `SELECT * FROM audit_events WHERE action = 'collect_bank_name.review_opened'`,
  );
  assert.equal(audit.length, 1);
  assert.deepEqual(JSON.parse(audit[0].reason), {
    source: 'add',
    outcome: 'partial',
  });
  assert.equal(audit[0].subject_id, TOBI);

  const everything = JSON.stringify([
    await rows(pool, `SELECT * FROM audit_events`),
    await rows(pool, `SELECT * FROM issues`),
    await rows(pool, `SELECT * FROM issue_notes`),
  ]);
  assert.ok(!everything.includes('NWOSU'), 'the bank name stays sealed');
  assert.ok(!everything.includes('Adeyemi'), 'no legal name');
});

test('the bank name is sealed under its own key', () => {
  const sealed = sealBankName(sealing, 'TOBI NWOSU');
  assert.match(sealed, /^v1\./);
  assert.equal(openBankName(sealing, sealed), 'TOBI NWOSU');
  assert.throws(() => openBankName(mailSealing(Buffer.alloc(32, 8)), sealed));
});

test('a matched save opens nothing', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool);
  await setPayoutDestination(database.db, bank(1, { nameCheck: 'matched' }));
  assert.deepEqual(await destinations(pool), [
    {
      provider: 'bachs',
      destination_reference: 'dest_tobi_1',
      status: 'usable',
      name_check: 'matched',
    },
  ]);
  assert.equal((await reviews(pool)).length, 0);
  assert.equal((await holds(pool)).length, 0);
});

test('adding again supersedes the open review', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool);
  await setPayoutDestination(database.db, bank(1, REVIEW));
  await setPayoutDestination(database.db, bank(2, { nameCheck: 'matched' }));

  const [review] = await reviews(pool);
  assert.equal(review.status, 'superseded');
  assert.equal(review.bank_name_sealed, null);
  assert.ok(review.decided_at instanceof Date);
  const [issue] = await nameIssues(pool);
  assert.equal(issue.status, 'resolved');
  const [hold] = await holds(pool);
  assert.ok(hold.released_at instanceof Date);
  assert.deepEqual(await destinations(pool), [
    {
      provider: 'bachs',
      destination_reference: 'dest_tobi_2',
      status: 'usable',
      name_check: 'matched',
    },
  ]);
});

test('a second review of the same account gets its own open issue and hold', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool);
  await setPayoutDestination(database.db, bank(1, REVIEW));
  await setPayoutDestination(database.db, bank(2, { nameCheck: 'matched' }));
  // Back to the first account: the partner gives it the same destination again.
  await setPayoutDestination(database.db, bank(1, REVIEW));

  const all = await reviews(pool);
  assert.deepEqual(
    all.map((r) => r.status),
    ['superseded', 'open'],
  );
  const issues = await nameIssues(pool);
  assert.equal(issues.length, 2);
  const open = issues.find((i) => i.status === 'open');
  assert.equal(open.id, all[1].issue_id);
  const active = (await holds(pool)).filter((h) => h.released_at === null);
  assert.equal(active.length, 1);
  assert.equal(active[0].reason, 'bank_name');
  assert.equal(active[0].issue_id, open.id);
});

test('review without its details is refused', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool);
  // No open review to join: a review save must bring the bank's name.
  await assert.rejects(
    setPayoutDestination(database.db, bank(1, { nameCheck: 'review' })),
    invalid,
  );
  await assert.rejects(
    setPayoutDestination(
      database.db,
      bank(1, { nameCheck: 'matched', nameReview: REVIEW.nameReview }),
    ),
    invalid,
  );
  await assert.rejects(
    setPayoutDestination(
      database.db,
      bank(1, { nameReview: REVIEW.nameReview }),
    ),
    invalid,
  );
  assert.equal(await database.count('payout_destinations'), 0);
  assert.equal(await database.count('collect_bank_name_reviews'), 0);
});

test("a later provider's review save joins the open review", async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool);
  // registerBankEverywhere: the active provider first, with the review's details; then the others.
  await setPayoutDestination(database.db, bank(1, REVIEW));
  await setPayoutDestination(
    database.db,
    bank(1, {
      provider: 'paystack',
      destinationRef: 'other_tobi_1',
      nameCheck: 'review',
    }),
  );

  assert.deepEqual(await destinations(pool), [
    {
      provider: 'bachs',
      destination_reference: 'dest_tobi_1',
      status: 'pending_review',
      name_check: 'review',
    },
    {
      provider: 'paystack',
      destination_reference: 'other_tobi_1',
      status: 'pending_review',
      name_check: 'review',
    },
  ]);
  const all = await reviews(pool);
  assert.equal(all.length, 1);
  assert.equal(all[0].status, 'open');
  assert.equal((await nameIssues(pool)).length, 1);
  const held = await holds(pool);
  assert.equal(held.length, 1);
  assert.equal(held[0].released_at, null);
});

test("re-saving the same account can't lift a name review", async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool);
  await setPayoutDestination(database.db, bank(1, REVIEW));
  const saved = await setPayoutDestination(
    database.db,
    bank(1, { status: 'usable' }),
  );
  assert.equal(saved.replaced, false);
  assert.deepEqual(await destinations(pool), [
    {
      provider: 'bachs',
      destination_reference: 'dest_tobi_1',
      status: 'pending_review',
      name_check: 'review',
    },
  ]);
  const [review] = await reviews(pool);
  assert.equal(review.status, 'open');
  assert.notEqual(review.bank_name_sealed, null);
  const held = await holds(pool);
  assert.equal(held.length, 1);
  assert.equal(held[0].released_at, null);
});

test('a business save refuses a name check', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const businessSave = {
    sealing,
    businessId: randomUUID(),
    userId: randomUUID(),
    provider: 'bachs',
    destinationRef: 'dest_business_1',
    bankCode: '058',
    bankName: 'Guaranty Trust Bank',
    last4: '0001',
    status: 'usable',
  };
  await assert.rejects(
    setPayoutDestination(database.db, {
      ...businessSave,
      nameCheck: 'matched',
    }),
    invalid,
  );
  await assert.rejects(
    setPayoutDestination(database.db, { ...businessSave, ...REVIEW }),
    invalid,
  );
});

test("a direct page's save refuses a name check", async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await assert.rejects(
    setPayoutDestination(database.db, bank(1, { nameCheck: 'matched' })),
    invalid,
  );
  assert.equal(await database.count('payout_destinations'), 0);
});

test('the same-bank check still runs', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  // Ada had the account first; Tobi (You collect) adds it with a partial name match.
  await collectPage(pool, ADA);
  await setPayoutDestination(database.db, {
    ...bank(1, { nameCheck: 'matched' }),
    profileId: ADA,
    destinationRef: 'dest_ada_1',
    nameDigest: legalNameDigest({ first: 'Ada', last: 'Okafor' }),
  });
  await collectPage(pool);
  const saved = await setPayoutDestination(database.db, bank(1, REVIEW));
  assert.equal(saved.sharedBank, true);

  // A You collect page shares a bank by its transfers waiting on an open collect_same_bank issue
  // (no same_bank withdrawal hold, as before); the name review adds its own bank_name hold.
  assert.equal(await sameBankHoldOpen(database.db, TOBI), true);
  const sameBank = await rows(
    pool,
    `SELECT subject, status FROM issues WHERE kind = 'collect_same_bank'`,
  );
  assert.equal(sameBank.length, 1);
  assert.equal(sameBank[0].subject.profileId, TOBI);
  assert.equal(sameBank[0].status, 'open');
  const held = await holds(pool);
  assert.deepEqual(
    held.map((h) => [h.profile_id, h.reason, h.released_at]),
    [[TOBI, 'bank_name', null]],
  );
  assert.equal((await reviews(pool)).length, 1);
});

// Final review T8: the staff queue is capped, oldest first, as the other ops lists are.
test('the staff queue takes the oldest reviews up to its limit', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await collectPage(pool, TOBI);
  await collectPage(pool, ADA);
  await setPayoutDestination(database.db, bank(1, REVIEW));
  await setPayoutDestination(
    database.db,
    bank(2, { ...REVIEW, profileId: ADA, destinationRef: 'dest_ada_1' }),
  );
  await pool.query(
    `UPDATE collect_bank_name_reviews SET created_at = now() - interval '1 hour'
      WHERE profile_id = $1`,
    [ADA],
  );
  const all = await bankNameReviewsForStaff(database.db, { sealing });
  assert.equal(all.length, 2);
  const capped = await bankNameReviewsForStaff(database.db, {
    sealing,
    limit: 1,
  });
  assert.deepEqual(
    capped.map((row) => row.profileId),
    [ADA],
  );
  assert.equal(BANK_NAME_QUEUE_LIMIT, 200);
});
