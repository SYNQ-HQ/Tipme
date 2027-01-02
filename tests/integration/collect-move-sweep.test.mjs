import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import {
  ADA,
  account,
  at,
  closeBench,
  database,
  DAY,
  freshBench,
  GROSS,
  HOUR,
  MIN,
  moved,
  movedWith,
  NET,
  NEW,
  nextSweep,
  OLD,
  openBench,
  openTip,
  owed,
  pay,
  pretendBank,
  q,
  reverse,
  where,
} from './collect-move-bench.mjs';

/*
 * The money of someone who moved to You collect, taken out of their old account, through TipMe's, to their
 * new one. A pretend bank keeps every account's real balance, so each test can ask the one question that
 * matters: do TipMe's books say the money is exactly where it is?
 */

before(openBench);
after(closeBench);
beforeEach(freshBench);

/** They have added their bank, and been checked. */
async function verified(now = at(HOUR)) {
  await q(
    `UPDATE profiles SET collect_verified_at = $2, collect_legal_name = 'Ada Example' WHERE id = $1`,
    [ADA.id, now],
  );
  await account(ADA, NEW, { manual: true });
  await q(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code, bank_name, account_last4, status, name_check)
     VALUES ($1, $2, 'bachs', 'dest_ada', '058', 'Pretend Guaranty Bank', '1234', 'usable', 'matched')`,
    [randomUUID(), ADA.id],
  );
}
/** One turn of the worker, as `collect.transfers` runs it. */
async function turn(bank, now) {
  const { db } = database;
  const planned = await ops.scheduleOldAccountSweeps(db, {
    provider: bank.provider,
    now,
  });
  await ops.releaseWaitingTransfers(db, { now });
  return {
    planned,
    ...(await ops.runCollectTransfers(db, { provider: bank.provider, now })),
  };
}
/** The books and the bank say the same of every account. */
async function agree(bank, why) {
  const b = await where();
  assert.deepEqual(
    { old: b.moving, tipme: b.onItsWay + b.kept, new: b.available },
    { old: bank.of(OLD), tipme: bank.of('tipme'), new: bank.of(NEW) },
    why,
  );
}
const rows = () =>
  q(
    `SELECT kind, status, amount_minor::bigint AS amount, account_reference AS account, attempts
       FROM collect_transfers ORDER BY created_at, kind DESC`,
  );
const stuck = () =>
  q(
    `SELECT subject, summary FROM issues WHERE kind = 'collect_transfer_stuck' AND status = 'open'`,
  );

test('the money goes through TipMe’s account to the new one, and the books follow it at every step', async () => {
  const bank = pretendBank();
  await movedWith(2, bank);
  await agree(bank, 'moved');
  // Nowhere to send it yet, so nothing is asked of the old account.
  await turn(bank, at(2 * HOUR));
  assert.deepEqual(bank.asked, []);
  await verified();
  await turn(bank, at(3 * HOUR));
  assert.equal(bank.of(OLD), 0n);
  await agree(bank, 'swept');
  await turn(bank, at(3 * HOUR + 2 * MIN));
  await agree(bank, 'passed on');
  assert.deepEqual(await where(), moved({ available: 2n * NET }));
  assert.equal(bank.of(NEW), 2n * NET);
  assert.equal(await owed(), 2n * NET);
  const [sweep] = await q(
    `SELECT id, idempotency_key AS key, account_reference AS account FROM collect_transfers WHERE kind = 'sweep'`,
  );
  assert.equal(sweep.key, `tipme-collect-sweep-${sweep.id}`);
  assert.equal(sweep.account, OLD);
  const [on] = await q(
    `SELECT sweep_id, idempotency_key AS key, account_reference AS account FROM collect_transfers WHERE kind = 'moved'`,
  );
  assert.deepEqual(on, {
    sweep_id: sweep.id,
    key: `tipme-collect-moved-${sweep.id}`,
    account: NEW,
  });
  // Nothing more, ever.
  for (let n = 1; n <= 5; n += 1) await turn(bank, at(3 * HOUR + n * DAY));
  assert.equal(bank.transfers.length, 2);
});

test('with both moves switched off later, money already booked as moving still arrives', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  await q(
    `UPDATE feature_switches SET enabled = false WHERE key IN ('collect_move_balances', 'collect_moves')`,
  );
  await turn(bank, at(3 * HOUR));
  await turn(bank, at(3 * HOUR + 2 * MIN));
  assert.deepEqual(await where(), moved({ available: NET }));
});

test('only what the old account can send now leaves it, and the rest follows', async () => {
  const bank = pretendBank();
  await movedWith(2, bank);
  await verified();
  bank.add(OLD, -NET - 1n); // One tip not settled there yet.
  await turn(bank, at(3 * HOUR));
  assert.deepEqual(bank.asked[0][1], NET - 1n);
  bank.add(OLD, NET + 1n);
  await turn(bank, at(3 * HOUR + 10 * MIN));
  assert.equal((await where()).moving, NET + 1n, 'not asked again for an hour');
  await turn(bank, at(5 * HOUR));
  await turn(bank, at(5 * HOUR + 2 * MIN));
  await agree(bank);
  assert.deepEqual(await where(), moved({ available: 2n * NET }));
});

test('more on the old account than TipMe knows of is never taken', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  bank.add(OLD, 5_000n);
  await turn(bank, at(3 * HOUR));
  await turn(bank, at(5 * HOUR));
  assert.equal(bank.of(OLD), 5_000n);
  assert.deepEqual(await where(), moved({ available: NET }));
});

test('an empty old account is asked again later, and told to staff after three days', async () => {
  const bank = pretendBank();
  await movedWith(1);
  await verified();
  await turn(bank, at(3 * HOUR));
  assert.deepEqual(bank.asked, []);
  assert.deepEqual(await nextSweep(), at(4 * HOUR));
  assert.deepEqual(await stuck(), []);
  const later = Date.now() + 4 * DAY;
  await turn(bank, new Date(later));
  await turn(bank, new Date(later + 2 * HOUR));
  const told = await stuck();
  assert.equal(told.length, 1);
  assert.equal(told[0].subject.profileId, ADA.id);
});

test('an old account the partner has stopped keeps its money, and staff hear once after a day', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  bank.capability.set(OLD, 'restricted');
  await turn(bank, at(3 * HOUR));
  assert.deepEqual(await nextSweep(), at(9 * HOUR));
  assert.deepEqual(await stuck(), []);
  await turn(bank, at(2 * DAY));
  await turn(bank, at(3 * DAY));
  assert.equal((await stuck()).length, 1);
  assert.deepEqual(bank.asked, []);
  await agree(bank);
  bank.capability.set(OLD, 'active');
  await turn(bank, at(4 * DAY));
  await turn(bank, at(4 * DAY + 2 * MIN));
  assert.deepEqual(await where(), moved({ available: NET }));
});

test('an answer that is lost is looked up, and the money never leaves twice', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  bank.answers.push('lost');
  await turn(bank, at(3 * HOUR));
  assert.equal(bank.of('tipme'), NET);
  assert.equal((await where()).moving, NET, 'not booked until it is known');
  await turn(bank, at(3 * HOUR + 30 * MIN));
  await turn(bank, at(3 * HOUR + 32 * MIN));
  await agree(bank);
  assert.equal(bank.transfers.length, 2);

  // And one that never arrived is asked again under the same key.
  const late = await openTipAndPay(bank);
  assert.ok(late);
  bank.answers.push('lost-unmoved');
  await turn(bank, new Date(Date.now() + HOUR));
  await turn(bank, new Date(Date.now() + 2 * HOUR));
  await turn(bank, new Date(Date.now() + 2 * HOUR + 5 * MIN));
  await agree(bank);
  assert.equal(bank.transfers.length, 4);
  const keys = bank.asked.map(([key]) => key);
  assert.equal(new Set(keys).size, 4);
});

/** A tip whose checkout was opened on the old account before they moved can only be paid there. */
async function openTipAndPay(bank) {
  await q(`UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`, [
    ADA.id,
  ]);
  const tip = await openTip();
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    ADA.id,
  ]);
  assert.equal((await pay(tip)).outcome, 'applied');
  bank.add(OLD, NET);
  return tip;
}

test('a lost answer with no word for over a day is read back before anything is sent again', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  bank.answers.push('lost');
  await turn(bank, at(3 * HOUR));
  await turn(bank, at(3 * DAY));
  await turn(bank, at(3 * DAY + 2 * MIN));
  assert.equal(bank.transfers.length, 2);
  await agree(bank);
});

test('a tip paid late into the old account follows by itself', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  await turn(bank, at(3 * HOUR));
  await turn(bank, at(3 * HOUR + 2 * MIN));
  await openTipAndPay(bank);
  await agree(bank, 'late');
  const now = Date.now() + MIN;
  await turn(bank, new Date(now));
  await turn(bank, new Date(now + 2 * MIN));
  await agree(bank, 'arrived');
  assert.deepEqual(await where(), moved({ available: 2n * NET }));
});

test('the old account short of what was asked: nothing moves, and the next try asks what is there', async () => {
  const bank = pretendBank();
  await movedWith(2, bank);
  await verified();
  // It says it has it all, and by the time of the move it hasn't.
  bank.onMove = () => {
    bank.add(OLD, -NET);
    bank.onMove = null;
  };
  await turn(bank, at(3 * HOUR));
  assert.deepEqual(
    (await rows()).map(({ kind, status }) => [kind, status]),
    [['sweep', 'cancelled']],
  );
  assert.equal((await where()).moving, 2n * NET);
  await turn(bank, at(5 * HOUR));
  assert.deepEqual(bank.asked[1][1], NET);
  bank.add(OLD, NET);
  await turn(bank, at(7 * HOUR));
  await turn(bank, at(7 * HOUR + 2 * MIN));
  await agree(bank);
  assert.deepEqual(await stuck(), []);
});

test('an old account in debt at the partner stops nothing but itself', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  bank.answers.push(
    Object.assign(new Error('in debt'), {
      name: 'PayoutRejectedError',
      failureReason: 'in_debt',
    }),
  );
  const run = await turn(bank, at(3 * HOUR));
  assert.equal(run.stopped, undefined);
  assert.equal((await stuck()).length, 1);
  assert.deepEqual(
    await q(`SELECT id FROM issues WHERE kind = 'collect_in_debt'`),
    [],
  );
  await turn(bank, at(10 * HOUR));
  await turn(bank, at(10 * HOUR + 2 * MIN));
  assert.deepEqual(await where(), moved({ available: NET }));
});

test('a refusal that is TipMe’s own key stops the run, and nothing is lost', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  bank.answers.push(
    Object.assign(new Error('key'), {
      name: 'PlatformRefusalError',
      refusal: 'provider_key',
    }),
  );
  assert.equal((await turn(bank, at(3 * HOUR))).stopped, 'platform');
  await turn(bank, at(4 * HOUR));
  await turn(bank, at(4 * HOUR + 2 * MIN));
  await agree(bank);
  assert.deepEqual(await where(), moved({ available: NET }));
});

test('the same refusal because the old account was stopped leaves its money there', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  bank.onMove = () => bank.capability.set(OLD, 'restricted');
  bank.answers.push(
    Object.assign(new Error('key'), {
      name: 'PlatformRefusalError',
      refusal: 'provider_key',
    }),
  );
  assert.equal((await turn(bank, at(3 * HOUR))).stopped, undefined);
  assert.equal((await rows())[0].status, 'cancelled');
  await agree(bank);
});

test('a tip refunded while the money is on its way: the books still end where the money is', async () => {
  for (const swept of [true, false]) {
    await freshBench();
    const bank = pretendBank();
    const [tip] = await movedWith(2, bank);
    await verified();
    bank.answers.push(swept ? 'lost' : 'lost-unmoved');
    await turn(bank, at(3 * HOUR));
    // The partner takes the refund from the old account, whatever is on it.
    await reverse(tip, 'refund.re_race');
    bank.add(OLD, -NET);
    // A refusal after an answer that was lost is believed only once the partner's list has been read, a day on.
    for (let n = 1; n <= 40; n += 1) await turn(bank, at((3 + n) * HOUR));
    const b = await where();
    assert.equal(await owed(), NET);
    assert.equal(b.available, NET, `swept ${swept}`);
    assert.equal(b.moving, 0n);
    assert.equal(b.onItsWay, 0n);
    // Refunded after it had all left, the old account owes the partner what the new one still has.
    assert.equal(bank.of(OLD) + bank.of(NEW) + bank.of('tipme'), NET);
  }
});

test('a tip the supporter’s bank is asking about stays on the old account until it is settled', async () => {
  const bank = pretendBank();
  const [tip] = await movedWith(3, bank);
  await verified();
  await ops.flagPaymentReversal(database.db, {
    attemptId: tip.attemptId,
    eventId: 'evt_dispute',
    eventType: 'dispute.created',
    partnerReversalId: 'dispute.dp_asked',
    currency: 'NGN',
  });
  await turn(bank, at(3 * HOUR));
  await turn(bank, at(3 * HOUR + 2 * MIN));
  assert.equal(bank.of(OLD), GROSS);
  await agree(bank);
  await q(
    `UPDATE issues SET status = 'resolved', resolved_at = now() WHERE kind = 'payment_reversed'`,
  );
  await turn(bank, at(5 * HOUR));
  await turn(bank, at(5 * HOUR + 2 * MIN));
  assert.deepEqual(await where(), moved({ available: 3n * NET }));
});

test('two workers at once move it once', async () => {
  const bank = pretendBank();
  await movedWith(2, bank);
  await verified();
  for (let n = 0; n < 3; n += 1)
    await Promise.all(
      Array.from({ length: 4 }, () => turn(bank, at(3 * HOUR + n * 5 * MIN))),
    );
  assert.equal(bank.transfers.length, 2);
  assert.deepEqual(await where(), moved({ available: 2n * NET }));
});

test('TipMe’s balance not holding it yet: it waits there, still theirs', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  await turn(bank, at(3 * HOUR));
  bank.add('tipme', -NET); // Pending at the partner.
  await turn(bank, at(3 * HOUR + 2 * MIN));
  assert.deepEqual(await where(), moved({ onItsWay: NET }));
  bank.add('tipme', NET);
  await turn(bank, at(4 * HOUR));
  await agree(bank);
  assert.deepEqual(await where(), moved({ available: NET }));
});

test('staff’s pause stops it', async () => {
  const bank = pretendBank();
  await movedWith(1, bank);
  await verified();
  await q(
    `INSERT INTO collect_settings (id, cap_minor, cap_days, reminder_days, delay_hours, delay_for_days,
       first_withdrawal_cap_minor, new_daily_limit_minor, new_daily_limit_days, reserve_warning_minor,
       reserve_critical_minor, allowance_minor, paused, effective_from, reason)
     VALUES ($1, 5000000, 30, '{7,21,28}', 24, 7, 5000000, 20000000, 30, 50000000, 25000000, 5000000,
             true, $2, 'Set by a test')`,
    [randomUUID(), at(2 * HOUR)],
  );
  const run = await turn(bank, at(3 * HOUR));
  assert.equal(run.stopped, 'paused');
  assert.deepEqual(await rows(), []);
});

/** Their old money has arrived on the new account. */
async function arrived(tips) {
  const bank = pretendBank();
  await movedWith(tips, bank);
  await verified();
  await turn(bank, at(3 * HOUR));
  await turn(bank, at(3 * HOUR + 2 * MIN));
  assert.deepEqual(await where(), moved({ available: BigInt(tips) * NET }));
  return bank;
}
const withdrew = (amount, when) =>
  q(
    `INSERT INTO payouts (id, profile_id, provider, amount_minor, user_fee_minor, currency, status,
            idempotency_key, request_fingerprint, created_at)
     VALUES ($1, $2, 'bachs', $3, 0, 'NGN', 'PAID', $4, 'x', $5)`,
    [randomUUID(), ADA.id, amount, randomUUID(), when],
  );

test('what they could already withdraw is not held to a new account’s limits', async () => {
  await arrived(8); // ₦76,000: more than a first withdrawal may be (₦50,000).
  const old = 8n * NET;
  const room = (now) => ops.collectWithdrawalRoom(database.db, ADA.id, now);
  let r = await room(at(4 * HOUR));
  assert.equal(r.firstCapMinor, 5_000_000n + old);
  assert.equal(r.dailyLeftMinor, 20_000_000n + old);
  // The old money is what leaves first: what is left of it stays on top of the next day's limit.
  await withdrew(7_000_000n, at(4 * HOUR));
  r = await room(at(4 * HOUR + MIN));
  assert.equal(r.firstCapMinor, null);
  assert.equal(r.dailyLeftMinor, 20_000_000n + old - 7_000_000n);
  r = await room(at(2 * DAY + 4 * HOUR));
  assert.equal(r.dailyLimitMinor, 20_000_000n + old - 7_000_000n);
  assert.equal(r.dailyLeftMinor, r.dailyLimitMinor);
  await withdrew(9_000_000n, at(2 * DAY + 4 * HOUR));
  r = await room(at(4 * DAY));
  assert.equal(r.dailyLimitMinor, 20_000_000n);
});

test('a page can’t be closed or reset while their money is still on the old account', async () => {
  await movedWith(1, pretendBank());
  await assert.rejects(
    database.db.transaction((tx) => ops.refuseWhileMoneyIsTheirs(tx, ADA.id)),
    (error) => error.code === 'HAS_BALANCE',
  );
});

test('the daily check knows both transfers, and whose old account a strange one is on', async () => {
  const bank = await arrived(1);
  const check = () =>
    ops.reconcileCollect(database.db, {
      provider: { ...bank.provider, listDisputes: async () => [] },
      day: new Date(),
    });
  assert.deepEqual(await check(), {
    checked: 2,
    mismatches: 0,
    unreadable: 0,
  });
  bank.transfers.push({
    transferRef: 'tr_strange',
    status: 'paid',
    amountMinor: 5_000n,
    currency: 'NGN',
    group: 'tipme-collect-sweep-nobody',
    accounts: [OLD, 'tipme'],
  });
  assert.equal((await check()).mismatches, 1);
  const [issue] = await q(
    `SELECT subject FROM issues WHERE kind = 'collect_recon_mismatch'`,
  );
  assert.equal(issue.subject.profileId, ADA.id);
});

test('staff see both transfers, and an old account is never shown as their new bank', async () => {
  await arrived(1);
  const seen = await ops.collectTransfersForStaff(database.db, {});
  assert.deepEqual(seen.map((t) => [t.kind, t.status, t.bankLast4]).sort(), [
    ['moved', 'paid', '1234'],
    ['sweep', 'paid', null],
  ]);
});

test('years after they close, the old account’s number goes and the record of the move stays', async () => {
  await arrived(1);
  await q(`UPDATE profiles SET page_state = 'deleted' WHERE id = $1`, [ADA.id]);
  await q(
    `UPDATE users SET deleted_at = now() - interval '6 years' WHERE id = $1`,
    [ADA.userId],
  );
  assert.deepEqual(await ops.deleteExpiredBankChecks(database.db, new Date()), {
    accounts: 1,
  });
  assert.deepEqual(await ops.deleteExpiredBankChecks(database.db, new Date()), {
    accounts: 0,
  });
  const text = JSON.stringify([
    await q('SELECT * FROM payment_account_archive'),
    await q('SELECT * FROM collect_transfers'),
  ]);
  assert.equal(text.includes(OLD) || text.includes(NEW), false);
  assert.equal((await q('SELECT id FROM collect_transfers')).length, 2);
});

test('until it arrives, old money is told as arriving everywhere, and never as theirs to withdraw', async () => {
  const bank = pretendBank();
  await movedWith(2, bank);
  await verified();
  const told = async () => {
    const { db } = database;
    const home = await ops.dashboardSummary(db, ADA.id, new Date());
    const withdraw = await ops.collectStatus(db, ADA.id, new Date());
    const api = await ops.apiBalanceOf(db, ADA.userId);
    return {
      ready: [home.availableMinor, String(api.availableMinor)],
      arriving: [
        home.onItsWayMinor,
        String(withdraw.onItsWayMinor),
        String(api.waitingMinor),
      ],
      by: home.arrivingReadyAt,
      has: (await ops.takeBackFacts(db, ADA.id)).hasBalance,
    };
  };
  const all = String(2n * NET);
  const coming = {
    ready: ['0', '0'],
    arriving: [all, all, all],
    by: null,
    has: true,
  };
  assert.deepEqual(await told(), coming, 'on the old account');
  await turn(bank, at(3 * HOUR));
  assert.equal(bank.of('tipme'), 2n * NET);
  assert.deepEqual(await told(), coming, 'with TipMe');
  await turn(bank, at(3 * HOUR + 2 * MIN));
  assert.deepEqual(await told(), {
    ready: [all, all],
    arriving: ['0', '0', '0'],
    by: null,
    has: true,
  });
});
