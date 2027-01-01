import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import {
  ADA,
  DAY,
  MIN,
  OLD,
  NEW,
  GROSS,
  NET,
  WHERE,
  T0,
  q,
  code,
  account,
  openTip,
  pay,
  paidTip,
  offer,
  accept,
  balance,
  where,
  moved,
  owed,
  movedWith,
  reverse,
  nextSweep,
  sweepLater,
  closeBench,
  database,
  freshBench,
  openBench,
} from './collect-move-bench.mjs';
import { setSwitch } from './helpers.mjs';

/*
 * Moving someone who has had tips to You collect (ADR-0016's amendment, part 2; owner, 1 Jan 2027: take
 * the money out of the old account, through TipMe's, to the new one): what the books say at the move, and
 * about the old account after it. How the money then travels is `collect-move-sweep.test.mjs`.
 */

before(openBench);
after(closeBench);
beforeEach(freshBench);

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
});

test('a checkout opened before the move and paid after it lands on the old account, and follows them', async () => {
  const late = await openTip();
  await movedWith(1);
  await sweepLater(new Date(Date.now() + DAY));
  assert.equal((await pay(late)).outcome, 'applied');
  assert.deepEqual(await where(), moved({ moving: 2n * NET }));
  assert.equal(await owed(), 2n * NET);
  assert.ok((await nextSweep()) <= new Date(), 'the account is asked again');
  // Told twice, it is booked once.
  await pay(late);
  assert.deepEqual(await where(), moved({ moving: 2n * NET }));
});

test('a tip paid on an older account that never moved is theirs to withdraw, as ever', async () => {
  await paidTip();
  assert.deepEqual(await where(), moved({ available: NET }));
  assert.deepEqual(
    await q(
      `SELECT id FROM ledger_transactions WHERE operation_type = 'collect_move'`,
    ),
    [],
  );
});

test('a tip refunded before its money has left is taken from the old account', async () => {
  const [tip] = await movedWith(2);
  await reverse(tip, 'refund.re_part', NET / 2n);
  assert.deepEqual(await where(), moved({ moving: NET + NET / 2n }));
  await reverse(tip, 'refund.re_rest', NET / 2n);
  assert.deepEqual(await where(), moved({ moving: NET }));
  assert.equal(await owed(), NET);
  // The same refund told again takes nothing more.
  await reverse(tip, 'refund.re_rest', NET / 2n);
  assert.deepEqual(await where(), moved({ moving: NET }));
});

test('a chargeback takes what they received, and TipMe’s fee never touches their part', async () => {
  const [tip] = await movedWith(2);
  await reverse(tip, 'dispute.dp_1', GROSS);
  assert.deepEqual(await where(), moved({ moving: NET }));
  assert.equal(await owed(), NET);
});

test('a tip TipMe collected is never taken from the old account', async () => {
  await movedWith(1);
  const quote = await ops.createQuote(database.db, {
    handle: ADA.handle,
    tipMinor: GROSS,
    currency: 'NGN',
  });
  assert.equal(quote.collectionMode, 'collect');
  const intent = await ops.createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  const providerReference = `platform:cs_${randomUUID().slice(0, 8)}`;
  await ops.markAttemptInitiated(database.db, {
    attemptId: intent.attemptId,
    provider: 'bachs',
    providerReference,
  });
  assert.equal(
    (await pay({ attemptId: intent.attemptId, providerReference })).outcome,
    'applied',
  );
  assert.deepEqual(await where(), moved({ moving: NET, kept: NET }));
  await reverse({ tipId: intent.tipId }, 'refund.re_new');
  assert.equal((await where()).moving, NET);
});

test('an event about the old account still finds the tip, the person and nobody else', async () => {
  const late = await openTip();
  const unknown = await openTip();
  await movedWith(1);
  await q(
    `UPDATE payment_attempts SET status = 'UNKNOWN', provider_reference = NULL WHERE id = $1`,
    [unknown.attemptId],
  );
  // Their new account is another one, and TipMe's own.
  await account(ADA, NEW, { manual: true });
  const { db } = database;
  const by = (accountReference) => ({
    accountReference,
    environment: 'sandbox',
  });
  for (const [reference, wanted] of [
    [OLD, late.attemptId],
    ['acct_someone_else', null],
  ]) {
    assert.equal(
      await ops.findBachsAttemptByOperationReference(db, {
        attemptId: late.attemptId,
        ...by(reference),
      }),
      wanted,
    );
    assert.equal(
      await ops.findBachsAttemptByReference(db, {
        providerReference: late.providerReference,
        ...by(reference),
      }),
      wanted,
    );
  }
  const target = await ops.getUnknownBachsAttemptForOperations(
    db,
    unknown.attemptId,
    'sandbox',
  );
  assert.equal(target.accountReference, OLD);
  const found = (more) =>
    ops.findPaymentAccountByReference(db, {
      provider: 'bachs',
      environment: 'sandbox',
      providerAccountReference: OLD,
      ...more,
    });
  // Never an account anyone is paid into again, so only a reader that asks for it finds it.
  assert.equal(await found(), null);
  assert.equal((await found({ moved: true })).profileId, ADA.id);
});

test('a lost checkout on the old account can still be attached by staff', async () => {
  const unknown = await openTip();
  await movedWith(1);
  await q(
    `UPDATE payment_attempts SET status = 'UNKNOWN', provider_reference = NULL WHERE id = $1`,
    [unknown.attemptId],
  );
  const issue = await ops.openIssue(database.db, {
    dedupeKey: `payment_attempt_unresolved.${unknown.attemptId}`,
    kind: 'payment_attempt_unresolved',
    subject: { attemptId: unknown.attemptId },
    now: T0,
  });
  assert.equal(
    await ops.attachUnknownBachsCheckoutForOperations(database.db, {
      issueId: issue.id,
      attemptId: unknown.attemptId,
      environment: 'sandbox',
      providerReference: `${OLD}:cs_found`,
      accountReference: OLD,
      amountMinor: GROSS,
      currency: 'NGN',
      staffUserId: '00000000-0000-7000-8000-00000000f00d',
      reason: 'Found in the partner dashboard.',
    }),
    true,
  );
});

test('a payout nobody asked for on the old account still stops withdrawals', async () => {
  await movedWith(1);
  await ops.openUnexpectedPayout(database.db, {
    unmatchedId: randomUUID(),
    provider: 'bachs',
    accountReference: OLD,
    providerReference: 'po_unexpected',
    operationReference: null,
    now: new Date(),
  });
  const [issue] = await q(
    `SELECT subject FROM issues WHERE kind = 'payout_unexpected'`,
  );
  assert.equal(issue?.subject.profileId, ADA.id);
});

test('TipMe’s fee on a charged-back tip goes back to the account that lost the money', async () => {
  const [tip] = await movedWith(2);
  await account(ADA, NEW, { manual: true });
  await reverse(tip, 'dispute.dp_fee', GROSS);
  const sent = [];
  await ops.runShareTransfers(database.db, {
    provider: {
      name: 'bachs-sandbox',
      payoutBalance: async () => ({ availableMinor: 0n }),
      transferToAccount: async (input) => {
        sent.push([input.accountRef, input.amountMinor]);
        return { transferRef: 'tr_fee', status: 'paid' };
      },
    },
    now: new Date(Date.now() + MIN),
    settleWaitMs: 0,
  });
  assert.deepEqual(sent, [[OLD, GROSS - NET]]);
});

test('news about the old account has it asked again; the account itself is never taken up again', async () => {
  await movedWith(1);
  const soon = new Date(Date.now() + DAY);
  await sweepLater(soon);
  const now = new Date();
  const ask = (reference) =>
    ops.askOldAccountNow(database.db, {
      provider: 'bachs',
      environment: 'sandbox',
      reference,
      now,
    });
  assert.equal(await ask('acct_someone_else'), false);
  assert.deepEqual(await nextSweep(), soon);
  assert.equal(await ask(OLD), true);
  assert.deepEqual(await nextSweep(), now);
});
