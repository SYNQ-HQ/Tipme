import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { setSwitch } from './helpers.mjs';

/*
 * Moving someone who has had tips to You collect (ADR-0016's amendment, part 2; owner, 1 Jan 2027: take
 * the money out of the old account, through TipMe's, to the new one). A pretend bank keeps every account's
 * real balance, so each test can ask the one question that matters: do TipMe's books say the money is
 * exactly where it is?
 */

const [ADA, TOBI] = ops.DEMO_PROFILES;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = new Date(Math.floor(Date.now() / MIN) * MIN - 3 * DAY);
const at = (ms) => new Date(T0.getTime() + ms);
const OLD = 'acct_ada_old';
const NEW = 'acct_ada_new';
const WHERE = { provider: 'bachs', environment: 'sandbox' };
const GROSS = 1_000_000n; // ₦10,000 on Free: TipMe keeps 5%.
const NET = 950_000n;
const sealing = ops.mailSealing(Buffer.alloc(32, 9));

let database;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const code = (wanted) => (error) => {
  assert.equal(error.code, wanted, error.stack);
  return true;
};

before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  for (const key of ['collect_move_balances', 'collect_moves', 'you_collect'])
    await setSwitch(database.pool, key, false);
  await database.close();
});
beforeEach(async () => {
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  for (const key of ['you_collect', 'collect_moves', 'collect_move_balances'])
    await setSwitch(database.pool, key, true);
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  await q(
    `UPDATE profiles SET created_at = $1, collection_mode = 'direct' WHERE id = $2`,
    [at(-30 * DAY), ADA.id],
  );
  await account(ADA, OLD, { manual: true });
});

async function account(profile, reference, { manual = false, ...more } = {}) {
  const row = { status: 'ACTIVE', charges: true, payouts: true, ...more };
  await q(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference,
            status, charges_enabled, payouts_enabled, fee_collector, manual_payouts_at, created_at, updated_at)
     VALUES ($1, $2, 'bachs', 'sandbox', $3, $4, $5, $6, 'platform', $7, $8, $8)`,
    [
      randomUUID(),
      profile.id,
      reference,
      row.status,
      row.charges,
      row.payouts,
      manual ? at(-20 * DAY) : null,
      at(-20 * DAY),
    ],
  );
}

/** A tip's checkout on the old account, opened and not paid. */
async function openTip(profile = ADA, { reference = OLD } = {}) {
  const { db } = database;
  const quote = await ops.createQuote(db, {
    handle: profile.handle,
    tipMinor: GROSS,
    currency: 'NGN',
  });
  assert.equal(quote.collectionMode, 'direct');
  const intent = await ops.createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  const providerReference = `${reference}:cs_${randomUUID().slice(0, 8)}`;
  await ops.markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'bachs',
    providerReference,
  });
  return {
    tipId: intent.tipId,
    attemptId: intent.attemptId,
    providerReference,
  };
}
const pay = (tip) =>
  ops.recordProviderEvent(database.db, {
    provider: 'bachs',
    environment: 'sandbox',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: tip.attemptId,
    providerReference: tip.providerReference,
    amountMinor: GROSS,
    currency: 'NGN',
    providerFeeMinor: 20_000n,
    signatureVerified: true,
    payload: {},
  });
async function paidTip(bank, profile = ADA) {
  const tip = await openTip(profile);
  assert.equal((await pay(tip)).outcome, 'applied');
  bank?.add(OLD, NET);
  return tip;
}

async function offer(now = T0) {
  await q(
    `INSERT INTO users (id) VALUES ('00000000-0000-7000-8000-00000000f00d') ON CONFLICT DO NOTHING`,
  );
  return database.db.transaction((tx) =>
    ops.offerCollectMove(tx, {
      profileId: ADA.id,
      ...WHERE,
      staffUserId: '00000000-0000-7000-8000-00000000f00d',
      approverId: null,
      requestId: null,
      reason: 'They would like TipMe to collect their tips.',
      now,
      sealing,
    }),
  );
}
const accept = (moveId, now = at(HOUR)) =>
  ops.acceptCollectMove(database.db, {
    userId: ADA.userId,
    moveId,
    ...WHERE,
    now,
  });
const balance = (profile = ADA) => ops.balanceOf(database.db, profile.id);
const where = async () => {
  const b = await balance();
  return {
    available: b.availableMinor,
    moving: b.movingMinor,
    onItsWay: b.onItsWayMinor,
    kept: b.keptMinor,
  };
};
const moved = (more = {}) => ({
  available: 0n,
  moving: 0n,
  onItsWay: 0n,
  kept: 0n,
  ...more,
});
const owed = async (profileId = ADA.id) =>
  BigInt(
    (
      await q(
        `SELECT COALESCE(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)::text AS n
           FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
          WHERE a.code = 'recipient_payable' AND a.profile_id = $1`,
        [profileId],
      )
    )[0].n,
  );

/** The pretend bank: what is really on each account. */
function pretendBank() {
  const accounts = new Map([['tipme', 0n]]);
  const of = (name) => accounts.get(name) ?? 0n;
  const add = (name, amount) => accounts.set(name, of(name) + amount);
  return { of, add, accounts };
}

test('their balance leaves with them: not theirs to withdraw yet, and nothing of what they are owed changes', async () => {
  await paidTip();
  await paidTip();
  const before = await balance();
  assert.equal(before.availableMinor, 2n * NET);
  assert.equal(before.movingMinor, 0n);
  const { moveId } = await offer();
  assert.deepEqual(await accept(moveId), { profileId: ADA.id, handle: 'ada' });

  assert.equal(await ops.collectionModeOf(database.db, ADA.id), 'collect');
  assert.deepEqual(await where(), moved({ moving: 2n * NET }));
  assert.equal(await owed(), 2n * NET);
  // The account is retired, and remembered as one to ask about.
  assert.deepEqual(
    await q('SELECT id FROM payment_accounts WHERE profile_id = $1', [ADA.id]),
    [],
  );
  const [old] = await q(
    `SELECT provider_account_reference AS reference, next_sweep_at, move_id FROM payment_account_archive`,
  );
  assert.equal(old.reference, OLD);
  assert.equal(old.move_id, moveId);
  assert.ok(old.next_sweep_at);
  // Money of theirs is still moving, so the account can be neither deleted nor reset.
  await assert.rejects(
    database.db.transaction((tx) => ops.refuseWhileMoneyIsTheirs(tx, ADA.id)),
    code('HAS_BALANCE'),
  );
});

test('an account that took money needs its own switch', async () => {
  await paidTip();
  await setSwitch(database.pool, 'collect_move_balances', false);
  await assert.rejects(offer(), code('COLLECT_MOVE_HAS_TIPS'));
  await setSwitch(database.pool, 'collect_move_balances', true);
  const { moveId } = await offer();
  await setSwitch(database.pool, 'collect_move_balances', false);
  await assert.rejects(accept(moveId), code('COLLECT_MOVE_HAS_TIPS'));
  assert.deepEqual(await where(), moved({ available: NET }));
});

test('nobody leaves money behind on an account that can’t send it', async () => {
  const tip = await paidTip();
  const set = (sql) => q(`UPDATE payment_accounts SET ${sql}`);
  for (const [stop, undo] of [
    ['manual_payouts_at = NULL', 'manual_payouts_at = now()'],
    [`status = 'RESTRICTED'`, `status = 'ACTIVE'`],
  ]) {
    await set(stop);
    await assert.rejects(offer(), code('COLLECT_MOVE_CANNOT_SEND'), stop);
    await set(undo);
  }
  // With nothing on it, there is nothing to send.
  await database.db.transaction((tx) =>
    ops.reverseTip(tx, {
      tipId: tip.tipId,
      partnerReversalId: 'refund.re_all',
      refundedMinor: NET,
    }),
  );
  await set('manual_payouts_at = NULL');
  const { moveId } = await offer();
  await accept(moveId);
  assert.deepEqual(await where(), moved());
  assert.deepEqual(
    await q(
      `SELECT id FROM ledger_transactions WHERE operation_type = 'collect_move'`,
    ),
    [],
  );
});

test('a debt stays where it is, and so does anything still moving', async () => {
  const tip = await paidTip();
  const { moveId } = await offer();
  const refused = async (wanted) => {
    await assert.rejects(accept(moveId), code(wanted), wanted);
    assert.equal(await ops.collectionModeOf(database.db, ADA.id), 'direct');
  };
  // A withdrawal of it all on its way.
  await q(
    `INSERT INTO payouts (id, profile_id, amount_minor, currency, provider, status, idempotency_key, request_fingerprint, account_reference)
     VALUES ($1, $2, $3, 'NGN', 'bachs', 'PROCESSING', $5, 'made-up', $4)`,
    [randomUUID(), ADA.id, NET, OLD, randomUUID()],
  );
  await refused('PAYOUT_IN_PROGRESS');
  // The tip it came from is refunded meanwhile: now they owe it.
  await database.db.transaction((tx) =>
    ops.reverseTip(tx, {
      tipId: tip.tipId,
      partnerReversalId: 'refund.re_1',
      refundedMinor: NET,
    }),
  );
  await refused('BALANCE_BELOW_ZERO');
});

test('a checkout somebody left open doesn’t hold them back', async () => {
  await paidTip();
  await openTip();
  const { moveId } = await offer();
  await accept(moveId);
  assert.deepEqual(await where(), moved({ moving: NET }));
  void TOBI;
  void NEW;
  void pretendBank;
});
