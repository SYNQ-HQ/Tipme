import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  assertSettlementNotFrozen,
  businessWithdrawalQuote,
  freezeReleaseBySubject,
  freezeWithdrawals,
  mailSealing,
  refuseAskerUnderTakeover,
  resolveIssue,
  setBusinessBank,
  startPayout,
  withdrawalFreezeState,
  withdrawalsFrozen,
} from '../../dist/index.js';
import { seedBusiness, seedManager } from './business-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// Staff freeze an account that has no personal page (audit fix, 28 Dec 2026): someone who only runs
// a business or gives access to an organisation. The hold is the account's, released by its own
// report closing, and a page made while it holds is frozen too.

const STAFF = '00000000-0000-7000-8000-00000000abcd';
const REASON = 'The owner called: someone else is in the account.';
const sealing = mailSealing(Buffer.alloc(32, 7));

const codeOf = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error.code ?? String(error);
  }
};

const mock = () => ({
  calls: 0,
  name: 'mock',
  capabilities: { connectedAccounts: false },
  payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
  payoutBalance: async () => ({ availableMinor: 200000000n }),
  quotePayoutFee: async () => ({ feeMinor: 5000n, exact: false }),
  async initiatePayout() {
    this.calls += 1;
    return {
      providerReference: `mock_out_${randomUUID()}`,
      status: 'pending',
    };
  },
  findPayoutByReference: async () => null,
  fetchPayoutStatus: async () => ({ status: 'not_found' }),
});

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
  const userId = randomUUID();
  await q(`INSERT INTO users (id, email) VALUES ($1, $2)`, [
    userId,
    `${userId.slice(0, 8)}@example.com`,
  ]);
  const { businessId } = await seedBusiness(database, { owner: userId });
  const freeze = (reason = REASON) =>
    freezeWithdrawals(db, { userId, staffUserId: STAFF, reason });
  const secure = (issueId) =>
    resolveIssue(db, {
      issueId,
      staffUserId: STAFF,
      reason: 'Spoke to the owner on the number we hold.',
      outcome: 'account_secured',
      bankAndSignInChecked: true,
    });
  const saveBank = (by = userId) =>
    setBusinessBank(db, {
      businessId,
      userId: by,
      provider: 'mock',
      destinationRef: `mock_dest_${randomUUID()}`,
      bankCode: '058',
      bankName: 'Pretend Guaranty Bank',
      last4: '1234',
      status: 'usable',
      bankAccountName: 'THE YELLOW CHILLI',
      sealing,
    });
  const quote = () =>
    businessWithdrawalQuote(db, {
      businessId,
      providers: { active: mock(), withdrawOnly: [] },
    });
  return {
    database,
    db,
    q,
    userId,
    businessId,
    freeze,
    secure,
    saveBank,
    quote,
  };
}

/** A business payout waiting to start; foreign rows it doesn't have are not checked. */
async function queuedBusinessPayout(s) {
  const id = randomUUID();
  const client = await s.database.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(
      `INSERT INTO payouts (id, business_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint, created_at)
       VALUES ($1, $2, 'NGN', 100000, 'REQUESTED', 'mock', $3, 'fp', now() - interval '1 minute')`,
      [id, s.businessId, `key-${id}`],
    );
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  return id;
}

test('freezing an account with no page stops its business’s withdrawals and bank changes, until it is secured', async (t) => {
  const s = await setup(t);
  assert.deepEqual(await withdrawalFreezeState(s.db, { userId: s.userId }), {
    issueId: null,
    issueOpen: false,
  });
  assert.notDeepEqual(await s.quote(), { state: 'paused', reason: 'review' });

  const frozen = await s.freeze();
  assert.equal(frozen.state, 'frozen');
  assert.deepEqual(await withdrawalFreezeState(s.db, { userId: s.userId }), {
    issueId: frozen.issueId,
    issueOpen: true,
  });
  assert.deepEqual(await s.quote(), { state: 'paused', reason: 'review' });
  assert.equal(await codeOf(s.saveBank()), 'WITHDRAWALS_PAUSED');

  // The issue names the account and no page, and the written reason is only in the audit log.
  const [issue] = await s.q(
    'SELECT kind, severity, subject, summary FROM issues WHERE id = $1',
    [frozen.issueId],
  );
  assert.equal(issue.kind, 'account_takeover_reported');
  assert.equal(issue.severity, 'money');
  assert.deepEqual(issue.subject, { userId: s.userId });
  assert.doesNotMatch(issue.summary, /someone else is in/);
  const audits = await s.q(
    `SELECT action, subject_type, reason FROM audit_events WHERE subject_id = $1 ORDER BY seq`,
    [s.userId],
  );
  assert.deepEqual(audits, [
    { action: 'withdrawals.frozen', subject_type: 'user', reason: REASON },
  ]);
  const alerts = await s.q(
    `SELECT payload FROM outbox_events WHERE event_type = 'withdrawals.freeze_opened'`,
  );
  assert.deepEqual(alerts, [{ payload: { issueId: frozen.issueId } }]);

  // A second report adds to the open one.
  assert.deepEqual(await s.freeze('A second call about it.'), {
    state: 'already_frozen',
    issueId: frozen.issueId,
  });

  const closed = await s.secure(frozen.issueId);
  assert.deepEqual(closed, { withdrawals: 'released', stillOpen: [] });
  assert.deepEqual(await withdrawalFreezeState(s.db, { userId: s.userId }), {
    issueId: null,
    issueOpen: false,
  });
  assert.equal(await codeOf(s.saveBank()), null);
  const [hold] = await s.q(
    'SELECT released_by, released_at FROM withdrawal_holds',
  );
  assert.equal(hold.released_by, STAFF);
  assert.ok(hold.released_at);

  // It can be reported again, and that is a new report.
  const again = await s.freeze();
  assert.equal(again.state, 'frozen');
  assert.notEqual(again.issueId, frozen.issueId);
});

test('it covers an organisation: asking for a withdrawal and changing its bank', async (t) => {
  const s = await setup(t);
  assert.equal(await codeOf(refuseAskerUnderTakeover(s.db, s.userId)), null);
  const { issueId } = await s.freeze();
  assert.equal(
    await codeOf(refuseAskerUnderTakeover(s.db, s.userId)),
    'WITHDRAWALS_PAUSED',
  );
  assert.equal(
    await codeOf(assertSettlementNotFrozen(s.db, s.userId)),
    'WITHDRAWALS_PAUSED',
  );
  await s.secure(issueId);
  assert.equal(await codeOf(refuseAskerUnderTakeover(s.db, s.userId)), null);
  assert.equal(await codeOf(assertSettlementNotFrozen(s.db, s.userId)), null);
});

test('a page made while the account is frozen is frozen too, and is released with it', async (t) => {
  const s = await setup(t);
  const { issueId } = await s.freeze();
  const pageId = randomUUID();
  await s.q(
    `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name) VALUES ($1, $2, 'funke-new', 'funke-new', 'Funke')`,
    [pageId, s.userId],
  );
  assert.equal(await withdrawalsFrozen(s.db, { profileId: pageId }), true);
  // A report from the page finds the account's, and one on the account still does.
  assert.deepEqual(
    await freezeWithdrawals(s.db, {
      profileId: pageId,
      staffUserId: STAFF,
      reason: 'Reported from the page.',
    }),
    { state: 'already_frozen', issueId },
  );
  assert.deepEqual(await s.freeze('And from the account.'), {
    state: 'already_frozen',
    issueId,
  });
  assert.deepEqual(await s.secure(issueId), {
    withdrawals: 'released',
    stillOpen: [],
  });
  assert.equal(await withdrawalsFrozen(s.db, { profileId: pageId }), false);
});

test('an account that has a page is frozen by its page, whichever way staff ask', async (t) => {
  const s = await setup(t);
  const [{ user_id: adaUser }] = await s.q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  const frozen = await freezeWithdrawals(s.db, {
    userId: adaUser,
    staffUserId: STAFF,
    reason: REASON,
  });
  assert.equal(await withdrawalsFrozen(s.db, { profileId: ADA }), true);
  const rows = await s.q('SELECT profile_id, user_id FROM withdrawal_holds');
  assert.deepEqual(rows, [{ profile_id: ADA, user_id: null }]);
  assert.deepEqual(await withdrawalFreezeState(s.db, { userId: adaUser }), {
    issueId: frozen.issueId,
    issueOpen: true,
  });
});

test('a payout already asked for is kept for staff, and an owner removed since still counts', async (t) => {
  const s = await setup(t);
  // The owner's queued business payout, made as a plain row: only who owns it matters here.
  const other = randomUUID();
  await s.q(`INSERT INTO users (id, email) VALUES ($1, 'other@example.com')`, [
    other,
  ]);
  await seedManager(s.database, { businessId: s.businessId, userId: other });
  const payoutId = await queuedBusinessPayout(s);
  await s.freeze();
  const held = await s.q(
    `SELECT id FROM issues WHERE kind = 'payout_held' AND subject->>'payoutId' = $1`,
    [payoutId],
  );
  assert.equal(held.length, 1);
  await s.q(
    `UPDATE business_managers SET removed_at = now() WHERE business_id = $1 AND user_id = $2`,
    [s.businessId, s.userId],
  );
  const provider = mock();
  assert.equal(await startPayout(s.db, { payoutId, provider }), 'held');
  assert.equal(provider.calls, 0);
});

test('someone releasing the freeze on their own account is told apart from anyone else', async (t) => {
  const s = await setup(t);
  const { issueId } = await s.freeze();
  assert.equal(
    await freezeReleaseBySubject(s.db, { issueId, actorId: s.userId }),
    'alone',
  );
  assert.equal(
    await freezeReleaseBySubject(s.db, { issueId, actorId: STAFF }),
    'not_subject',
  );
});

test('an account that doesn’t exist is refused', async (t) => {
  const s = await setup(t);
  assert.equal(
    await codeOf(
      freezeWithdrawals(s.db, {
        userId: randomUUID(),
        staffUserId: STAFF,
        reason: REASON,
      }),
    ),
    'ACCOUNT_NOT_FOUND',
  );
});
