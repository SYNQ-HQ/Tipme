import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createPaymentIntent,
  createQuote,
  invalidateFeatureSwitches,
  markAttemptInitiated,
  recordProviderEvent,
  reconcileAttempts,
  requestWithdrawal,
} from '../../dist/index.js';
import { TOBI, useDatabase } from './helpers.mjs';

// You collect trust limits (spec 2026-12-05 §3, §4.1; plan Task 3): scheduleCollectTransfer reads the
// recipient's allowance used so far under their profile row lock (tip, then profile, as reverseTip),
// so two tips settling at once can't both slip under the ₦50,000 line, and a withdrawal (which takes
// the same profile lock first) and a settle for the same recipient never deadlock.

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Tobi on You collect, verified (so the holding cap doesn't refuse the intents), switch on. */
async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  await pool.query(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('you_collect', true, 'staff', now(), 'Set by a test')
     ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff', changed_at = now()`,
  );
  invalidateFeatureSwitches();
  t.after(() => invalidateFeatureSwitches());
  return database;
}

const toCollect = (pool) =>
  pool.query(
    `UPDATE profiles SET collection_mode = 'collect', collect_verified_at = now() WHERE id = $1`,
    [TOBI],
  );

/** A collect tip to Tobi of `tipMinor`, started at the partner and not yet paid. */
async function collectIntent(db, tipMinor) {
  const quote = await createQuote(db, {
    handle: 'tobi',
    tipMinor,
    currency: 'NGN',
  });
  assert.equal(quote.collectionMode, 'collect');
  const intent = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  await markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'bachs',
    providerReference: `platform:cs_${randomUUID().slice(0, 8)}`,
  });
  return { ...intent, paidMinor: quote.breakdown.payerTotalMinor };
}

/** The partner confirms the tip paid: the settle, in its own transaction. */
const settle = (db, tip, now) =>
  reconcileAttempts({
    db,
    provider: {
      environment: 'sandbox',
      async verifyTransaction() {
        return {
          status: 'succeeded',
          amountMinor: tip.paidMinor,
          currency: 'NGN',
          feeMinor: 20_000n,
          feePaidBy: 'platform',
          method: 'NGN_CARD',
          chargeReference: `ch_${randomUUID().slice(0, 8)}`,
        };
      },
    },
    now,
    minAgeMs: 0,
    attemptId: tip.attemptId,
  });

/**
 * A second client holding a lock in an open transaction: `waiting(n)` resolves once n backends wait
 * on a lock and fails the test if they never do within 5 s; `release` rolls back.
 */
async function holder(pool) {
  const client = await pool.connect();
  await client.query('BEGIN');
  return {
    query: (text, params) => client.query(text, params),
    async waiting(count) {
      for (let tries = 0; tries < 250; tries++) {
        const { rows } = await pool.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows[0].n >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail(`expected ${count} lock waiter(s), never saw them`);
    },
    async release() {
      await client.query('ROLLBACK');
      client.release();
    },
  };
}

const sharesOf = async (pool, tipIds) =>
  (
    await pool.query(
      `SELECT tip_id, release_after FROM collect_transfers
        WHERE kind = 'share' AND tip_id = ANY($1::uuid[])`,
      [tipIds],
    )
  ).rows;

test('two tips settling at once cannot both slip under the line', async (t) => {
  const database = await setup(t);
  const { db, pool } = database;
  await toCollect(pool);
  // Two ₦30,000 tips with ₦0 used: together they cross ₦50,000, so exactly one may skip the wait.
  const one = await collectIntent(db, 3_000_000n);
  const two = await collectIntent(db, 3_000_000n);
  // Whole seconds, after both attempts were made (reconciliation reads attempts made before `now`).
  const settledAt = new Date(Math.ceil(Date.now() / 1000) * 1000 + 1000);

  // The barrier: H holds the table lock a share insert needs, so each settle reads its allowance and
  // then stops at its insert. Both reach that point before either commits.
  const h = await holder(pool);
  await h.query('LOCK TABLE collect_transfers IN SHARE ROW EXCLUSIVE MODE');
  const settling = [settle(db, one, settledAt), settle(db, two, settledAt)];
  for (const promise of settling) promise.catch(() => {});
  await h.waiting(2);
  await h.release();
  const results = await Promise.all(settling);
  assert.deepEqual(
    results.map((result) => result.applied),
    [1, 1],
  );

  const shares = await sharesOf(pool, [one.tipId, two.tipId]);
  assert.equal(shares.length, 2);
  const waits = shares
    .map((share) => share.release_after.getTime() - settledAt.getTime())
    .sort((a, b) => a - b);
  // A new page with no clean tip day: the one that crossed waits the full 24 hours.
  assert.deepEqual(waits, [0, 24 * HOUR]);
});

test('concurrent withdrawal and settle do not deadlock', async (t) => {
  const database = await setup(t);
  const { db, pool } = database;
  // Money to withdraw: a ₦10,000 tip paid on the pretend provider while Tobi was direct.
  const quote = await createQuote(db, {
    handle: 'tobi',
    tipMinor: 1_000_000n,
    currency: 'NGN',
  });
  assert.notEqual(quote.collectionMode, 'collect');
  const direct = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  const reference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(db, {
    attemptId: direct.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await recordProviderEvent(db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: direct.attemptId,
    providerReference: reference,
    amountMinor: quote.breakdown.payerTotalMinor,
    currency: 'NGN',
    providerFeeMinor: 3000n,
    signatureVerified: true,
    payload: {},
  });
  await toCollect(pool);
  const tip = await collectIntent(db, 1_000_000n);
  const mock = {
    name: 'mock',
    capabilities: { connectedAccounts: false },
    async payoutCapability() {
      return { status: 'active', requirementsDue: [] };
    },
    async payoutBalance() {
      return { availableMinor: 100_000_000_000n };
    },
    async quotePayoutFee() {
      return { feeMinor: 5000n, exact: false };
    },
  };

  // The barrier: H holds Tobi's profile row, so the withdrawal waits at its first lock, and the settle
  // waits at its profile lock holding the attempt and the tip. Released together, they would
  // deadlock if the withdrawal then needed the tip, or the settle took the profile before the tip.
  const h = await holder(pool);
  await h.query(`SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE`, [TOBI]);
  const withdrawing = requestWithdrawal(db, {
    profileId: TOBI,
    amountMinor: 500_000n,
    idempotencyKey: randomUUID(),
    providers: { active: mock, withdrawOnly: [] },
  });
  const settling = settle(db, tip, new Date());
  withdrawing.catch(() => {});
  settling.catch(() => {});
  await h.waiting(2);
  await h.release();

  const [withdrawal, settled] = await Promise.all([withdrawing, settling]);
  assert.equal(withdrawal.parts.length, 1);
  assert.equal(settled.applied, 1);
  assert.equal(settled.errors ?? 0, 0);
  assert.equal((await sharesOf(pool, [tip.tipId])).length, 1);
  assert.equal(
    (
      await pool.query(
        `SELECT count(*)::int AS n FROM payouts WHERE profile_id = $1`,
        [TOBI],
      )
    ).rows[0].n,
    1,
  );
});
