import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  balancesOf,
  checkBooks,
  dollarSetup,
  openForDollars,
  paidDollarTip,
  webhooks,
} from './dollar-tips-support.mjs';
import { setSwitch } from './helpers.mjs';

/*
 * Tips from abroad (ADR-0018), the exchange: the worker turns paid dollars into naira at the partner. What
 * it asks for is written down first, one exchange at a time, and an answer it didn't get is looked up,
 * never asked for again.
 */

const NET = 1_410_750n; // Of a $10 tip, ₦14,850, on Free.
const HOUR = 3_600_000;
const [, TOBI] = ops.DEMO_PROFILES;

let database;
let setup;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await database.close();
});
beforeEach(async () => {
  await openForDollars(database);
  setup = dollarSetup(database);
});

/** The partner: its dollars, its rate, and what it remembers of the exchanges it made. */
function partner({ dollars = 100_000n, rate = 148_500n } = {}) {
  const state = {
    dollars,
    rate,
    made: new Map(),
    quoted: [],
    asked: 0,
    status: 'completed',
    lose: false,
    refuse: null,
    hide: false,
    refunds: [],
  };
  const provider = {
    name: 'bachs',
    environment: 'sandbox',
    async platformBalances() {
      return [
        { currency: 'NGN', availableMinor: 0n, pendingMinor: 0n },
        { currency: 'USD', availableMinor: state.dollars, pendingMinor: 0n },
      ];
    },
    async quoteExchange({ dollarsMinor }) {
      const quote = {
        quoteReference: `cqt_${state.quoted.length + 1}`,
        dollarsMinor,
        nairaMinor: (dollarsMinor * state.rate) / 100n,
        expiresAt: new Date(Date.now() + 60_000),
      };
      state.quoted.push(quote);
      return quote;
    },
    async makeExchange({ quoteReference, dollarsMinor }) {
      state.asked += 1;
      if (state.refuse) throw state.refuse;
      const quote = state.quoted.find(
        (one) => one.quoteReference === quoteReference,
      );
      assert.equal(quote.dollarsMinor, dollarsMinor);
      const answer = {
        exchangeReference: `cvt_${quoteReference.slice(4)}`,
        status: state.status,
        dollarsMinor,
        nairaMinor: quote.nairaMinor,
        exchangedAt: new Date(),
      };
      state.dollars -= dollarsMinor;
      state.made.set(quoteReference, answer);
      if (state.lose) throw new Error('the answer was lost');
      return answer;
    },
    async findExchange({ quoteReference }) {
      if (state.hide) throw new Error('unreadable');
      const answer = state.made.get(quoteReference);
      return answer ? { ...answer, status: state.status } : null;
    },
  };
  return { state, provider };
}
const run = (provider, now = new Date()) =>
  ops
    .runDollarExchange(database.db, { provider, providerName: 'bachs', now })
    .then((result) => result.outcome);
const requests = () =>
  q(
    `SELECT status, exchange_reference, dollars_minor FROM dollar_exchange_requests ORDER BY created_at, id`,
  );
const REFUSED = Object.assign(new Error('refused'), {
  name: 'ExchangeRefusedError',
  providerCode: 'VALIDATION_ERROR',
});

test('paid dollars become naira, and each creator’s share is on its way', async () => {
  const bank = partner();
  assert.equal(await run(bank.provider), 'none');
  assert.equal(bank.state.quoted.length, 0);

  await paidDollarTip(database, setup);
  await paidDollarTip(database, setup, '2000');
  assert.equal(await run(bank.provider), 'exchanged');
  assert.equal(bank.state.asked, 1);
  assert.equal(bank.state.dollars, 97_000n);
  const [exchange] = await q(`SELECT * FROM dollar_exchanges`);
  assert.deepEqual(
    [exchange.reference, exchange.dollars_minor, exchange.naira_minor],
    ['cvt_1', '3000', '4455000'],
  );
  const shares = await q(
    `SELECT sum(amount_minor)::text AS all FROM collect_transfers WHERE kind = 'share'`,
  );
  assert.equal(shares[0].all, String(NET * 3n));
  assert.equal(
    (await balancesOf(database))['currency_exchange USD'],
    undefined,
  );
  assert.deepEqual(await requests(), [
    { status: 'done', exchange_reference: 'cvt_1', dollars_minor: '3000' },
  ]);
  await checkBooks(database);
  // Nothing left to do.
  assert.equal(await run(bank.provider), 'none');
  assert.equal(bank.state.asked, 1);
});

test('only dollars that have settled are exchanged, oldest tips first and whole', async () => {
  const first = await paidDollarTip(database, setup);
  await paidDollarTip(database, setup, '2000');
  const bank = partner({ dollars: 900n });
  assert.equal(await run(bank.provider), 'waiting_dollars');
  assert.equal(bank.state.quoted.length, 0);
  bank.state.dollars = 2_999n;
  assert.equal(await run(bank.provider), 'exchanged');
  const taken = await q(`SELECT tip_id FROM dollar_exchange_tips`);
  assert.deepEqual(taken, [{ tip_id: first.tipId }]);
});

test('a lost answer is looked up and booked once, never asked for again', async () => {
  await paidDollarTip(database, setup);
  const bank = partner();
  bank.state.lose = true;
  assert.equal(await run(bank.provider), 'unknown');
  assert.equal((await q(`SELECT 1 FROM dollar_exchanges`)).length, 0);
  // Its own list can't be read: still unknown, and still not asked again.
  bank.state.hide = true;
  assert.equal(await run(bank.provider), 'unknown');
  bank.state.hide = false;
  assert.equal(await run(bank.provider), 'exchanged');
  assert.equal(bank.state.asked, 1);
  assert.equal((await q(`SELECT 1 FROM dollar_exchanges`)).length, 1);
  await checkBooks(database);
});

test('one the partner never made is tried afresh, but only an hour later', async () => {
  await paidDollarTip(database, setup);
  const bank = partner();
  const makeExchange = bank.provider.makeExchange;
  bank.provider.makeExchange = async () => {
    throw new Error('no answer');
  };
  assert.equal(await run(bank.provider), 'unknown');
  assert.equal(await run(bank.provider), 'unknown');
  bank.provider.makeExchange = makeExchange;
  const later = new Date(Date.now() + HOUR + 60_000);
  assert.equal(await run(bank.provider, later), 'refused');
  assert.equal(await run(bank.provider, later), 'exchanged');
  assert.deepEqual(
    (await requests()).map((row) => row.status),
    ['refused', 'done'],
  );
});

test('a pending exchange waits for the partner; a failed one is tried afresh', async () => {
  await paidDollarTip(database, setup);
  const bank = partner();
  bank.state.status = 'pending';
  assert.equal(await run(bank.provider), 'pending');
  assert.equal(await run(bank.provider), 'pending');
  assert.equal((await q(`SELECT 1 FROM collect_transfers`)).length, 0);
  bank.state.status = 'failed';
  assert.equal(await run(bank.provider), 'refused');
  bank.state.status = 'completed';
  assert.equal(await run(bank.provider), 'exchanged');
  assert.equal(bank.state.asked, 2);
  assert.equal((await q(`SELECT 1 FROM dollar_exchanges`)).length, 1);

  await paidDollarTip(database, setup);
  bank.state.refuse = REFUSED;
  assert.equal(await run(bank.provider), 'refused');
  assert.equal((await q(`SELECT 1 FROM dollar_exchanges`)).length, 1);
});

test('two workers at the same moment make one exchange', async () => {
  await paidDollarTip(database, setup);
  const bank = partner();
  await Promise.all([run(bank.provider), run(bank.provider)]);
  await run(bank.provider);
  assert.equal(bank.state.asked, 1);
  assert.equal((await q(`SELECT 1 FROM dollar_exchanges`)).length, 1);
});

test('a rate that jumped exchanges nothing and tells staff', async () => {
  await paidDollarTip(database, setup);
  const bank = partner({ rate: 120_000n });
  assert.equal(await run(bank.provider), 'rate_jumped');
  assert.equal(bank.state.asked, 0);
  const open = await q(
    `SELECT 1 FROM issues WHERE kind = 'dollar_rate_jump' AND status = 'open'`,
  );
  assert.equal(open.length, 1);
});

/* Money going back meanwhile. */

const askRefund = async (tipId) => {
  await setSwitch(database.pool, 'tip_refunds', true);
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`abroad.${randomUUID().slice(0, 8)}@example.com`],
  );
  await database.db.transaction((tx) =>
    ops.askTipRefund(tx, {
      tipId,
      staffUserId: id,
      approvedBy: null,
      reason: 'The supporter paid twice.',
      now: new Date(),
    }),
  );
};
/** Sends what refunds can go; says each refund's status after. */
const sendRefunds = async (bank) => {
  await ops.sendTipRefunds(database.db, {
    provider: {
      ...bank.provider,
      verifyTransaction: async () => ({ method: 'USD_CARD' }),
      refundPlatformCharge: async (input) => {
        bank.state.refunds.push(input);
        return { refundReference: 'rf_1', status: 'processing' };
      },
    },
    providerName: 'bachs',
    now: new Date(),
  });
  return (await q(`SELECT status FROM tip_refunds`)).map((row) => row.status);
};

test('the dollars a refund still has to give back are never exchanged', async () => {
  const back = await paidDollarTip(database, setup);
  await paidDollarTip(database, setup);
  await askRefund(back.tipId);
  // $10 for the other tip, and $9.50 the refund needs.
  const bank = partner({ dollars: 1_949n });
  assert.equal(await run(bank.provider), 'waiting_dollars');
  bank.state.dollars = 1_950n;
  assert.equal(await run(bank.provider), 'exchanged');
  assert.equal(bank.state.dollars, 950n);
  assert.deepEqual(await sendRefunds(bank), ['PROCESSING']);
});

test('a refund asked for while its dollars are being exchanged waits until that is booked', async () => {
  const tip = await paidDollarTip(database, setup);
  const bank = partner();
  bank.state.lose = true;
  assert.equal(await run(bank.provider), 'unknown');
  await askRefund(tip.tipId);
  assert.deepEqual(await sendRefunds(bank), ['REQUESTED']);
  assert.equal(bank.state.refunds.length, 0);
  assert.equal(await run(bank.provider), 'exchanged');
  // Its share is held for the refund from the start, and the refund then goes.
  const [share] = await q(
    `SELECT status, review_reason FROM collect_transfers`,
  );
  assert.deepEqual(share, { status: 'review', review_reason: 'refund' });
  assert.deepEqual(await sendRefunds(bank), ['PROCESSING']);
  assert.equal(bank.state.refunds[0].amountMinor, 950n);
  await checkBooks(database);
});

test('a dispute lost while its dollars are being exchanged is booked only after', async () => {
  const tip = await paidDollarTip(database, setup);
  const bank = partner();
  bank.state.lose = true;
  assert.equal(await run(bank.provider), 'unknown');
  const event = (over) => ({
    kind: 'dispute',
    eventId: `evt_${randomUUID()}`,
    eventType: 'dispute.updated',
    scope: 'platform',
    partnerDisputeId: 'dp_exchange',
    chargeReference: tip.charge,
    providerReference: null,
    operationReference: null,
    status: 'lost',
    amountMinor: 1116n,
    currency: 'USD',
    reason: 'fraudulent',
    respondBy: null,
    feeMinor: null,
    feeCurrency: null,
    occurredAt: new Date(),
    ...over,
  });
  const told = (over) =>
    webhooks(database).applyBachs(event(over), { environment: 'sandbox' });
  await told({ eventType: 'dispute.created', status: 'open' });
  await told({ occurredAt: new Date(Date.now() + 1_000) });
  const settled = async () =>
    (await q(`SELECT settled_at FROM disputes`))[0].settled_at !== null;
  await ops.runDisputeSteps(database.db, { now: new Date() });
  assert.equal(await settled(), false);

  assert.equal(await run(bank.provider), 'exchanged');
  await ops.runDisputeSteps(database.db, { now: new Date() });
  assert.equal(await settled(), true);
  // Nothing of it reaches the creator.
  assert.equal((await ops.balanceOf(database.db, TOBI.id)).keptMinor, 0n);
  await checkBooks(database);
});

test('an exchange nobody can find for a day is told to staff once, and stays open', async () => {
  await paidDollarTip(database, setup);
  const bank = partner();
  bank.state.lose = true;
  await run(bank.provider);
  bank.state.hide = true;
  const tomorrow = new Date(Date.now() + 25 * HOUR);
  assert.equal(await run(bank.provider, tomorrow), 'unknown');
  assert.equal(await run(bank.provider, tomorrow), 'unknown');
  const told = await q(
    `SELECT kind, status FROM issues WHERE dedupe_key LIKE 'dollar_exchange.%'`,
  );
  assert.deepEqual(told, [{ kind: 'collect_recon_mismatch', status: 'open' }]);
  assert.equal((await requests())[0].status, 'asked');
  assert.equal(bank.state.asked, 1);
});

test('what was asked, and how it ended, can never be changed', async () => {
  await paidDollarTip(database, setup);
  const bank = partner();
  bank.state.lose = true;
  await run(bank.provider);
  await assert.rejects(
    q(`UPDATE dollar_exchange_requests SET dollars_minor = 1`),
    /never changes/,
  );
  await run(bank.provider);
  await assert.rejects(
    q(
      `UPDATE dollar_exchange_requests SET status = 'asked', finished_at = NULL`,
    ),
    /never changes/,
  );
  await assert.rejects(q(`DELETE FROM dollar_exchange_request_tips`));
});
