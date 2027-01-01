import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  aged,
  balancesOf,
  booksOf,
  checkBooks,
  dollarSetup,
  FEE,
  openedDollarTip,
  openForDollars,
  paidDollarTip,
  webhooks,
} from './dollar-tips-support.mjs';
import { directHelpers } from './collect-direct-cases.mjs';
import { setSwitch } from './helpers.mjs';

/*
 * Tips from abroad (ADR-0018), the books: a paid dollar tip is booked once, in dollars and in naira,
 * only on the partner's own word that the exact dollars were taken with a dollar fee. The creator's naira
 * waits until the dollars are exchanged; an exchange is for whole tips, once per reference.
 */

const [, TOBI] = ops.DEMO_PROFILES;
const NET = 1_410_750n; // Of ₦14,850, on Free.
const DAY = 86_400_000;

let database;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await database.close();
});
beforeEach(() => openForDollars(database));

const statusOf = async (tipId) =>
  (await q(`SELECT status FROM tips WHERE id = $1`, [tipId]))[0].status;
const PAYMENT = (tip) => ({
  [`payment.${tip.attemptId}`]: [
    'awaiting_exchange (person) debit 1410750 NGN',
    'currency_exchange debit 74250 NGN',
    'platform_fee_revenue credit 51975 NGN',
    'provider_fee_recovered credit 22275 NGN',
    'recipient_payable (person) credit 1410750 NGN',
  ],
  [`payment.${tip.attemptId}.usd`]: [
    'currency_exchange credit 1000 USD',
    'platform_clearing debit 1026 USD',
    'provider_fee_expense debit 90 USD',
    'provider_fee_recovered credit 116 USD',
  ],
});

test('a paid dollar tip is booked in dollars and in naira, once, and nothing is sent yet', async () => {
  const setup = dollarSetup(database);
  const tip = await openedDollarTip(database, setup);
  const event = tip.event();
  assert.equal(
    await webhooks(database).applyBachs(event, tip.reads()),
    'confirmed',
  );
  assert.equal(await statusOf(tip.tipId), 'SUCCEEDED');
  assert.deepEqual(await booksOf(database, tip.tipId), PAYMENT(tip));
  const [paid] = await q(`SELECT * FROM tip_dollar_payments`);
  assert.deepEqual(
    [
      paid.tip_id,
      paid.attempt_id,
      paid.provider,
      paid.environment,
      paid.charge_reference,
      paid.fee_minor,
    ],
    [tip.tipId, tip.attemptId, 'bachs', 'sandbox', tip.charge, String(FEE)],
  );
  assert.equal((await q(`SELECT 1 FROM collect_transfers`)).length, 0);
  const [attempt] = await q(
    `SELECT method FROM payment_attempts WHERE id = $1`,
    [tip.attemptId],
  );
  assert.equal(attempt.method, 'card');
  // What everyone is told stays naira.
  const [told] = await q(
    `SELECT payload FROM outbox_events WHERE event_type = 'tip.succeeded'`,
  );
  assert.deepEqual(told.payload, {
    tipId: tip.tipId,
    profileId: TOBI.id,
    currency: 'NGN',
    grossMinor: '1485000',
    recipientNetMinor: String(NET),
  });

  // The same event, another about it, the worker's own check, and one that is late and says failed.
  await webhooks(database).applyBachs(event, tip.reads());
  await webhooks(database).applyBachs(
    tip.event({ eventType: 'checkout.completed' }),
    tip.reads(),
  );
  await webhooks(database).applyBachs(
    tip.event(),
    tip.reads({ status: 'failed' }),
  );
  await ops.reconcileAttempts({
    db: database.db,
    provider: tip.reads(),
    now: new Date(),
    minAgeMs: 0,
    attemptId: tip.attemptId,
  });
  assert.deepEqual(await booksOf(database, tip.tipId), PAYMENT(tip));
  assert.equal(await statusOf(tip.tipId), 'SUCCEEDED');

  // Two deliveries at the same moment.
  const other = await openedDollarTip(database, setup);
  await Promise.all([other.pay(), other.pay()]);
  assert.deepEqual(await booksOf(database, other.tipId), PAYMENT(other));
  assert.equal((await q(`SELECT 1 FROM tip_dollar_payments`)).length, 2);
  await checkBooks(database);
});

test('only the exact dollars with a dollar fee are booked; naira for a dollar tip never is', async () => {
  const setup = dollarSetup(database);
  const wrong = [
    ['naira of the same number', { currency: 'NGN' }],
    ['its naira value', { currency: 'NGN', amountMinor: 1_485_000n }],
    ['a cent less', { amountMinor: 1_115n }],
    ['a cent more', { amountMinor: 1_117n }],
    ['the tip without the card fee', { amountMinor: 1_000n }],
    ['pounds', { currency: 'GBP' }],
    ['no fee at all', { feeMinor: undefined }],
    ['a fee above the payment', { feeMinor: 1_117n }],
  ];
  for (const [name, read] of wrong) {
    // One at a time: an unsettled tip counts towards what the page may hold.
    await openForDollars(database);
    const tip = await openedDollarTip(database, setup);
    await tip.pay(read);
    assert.deepEqual(await booksOf(database, tip.tipId), {}, name);
    assert.notEqual(await statusOf(tip.tipId), 'SUCCEEDED', name);
    assert.equal((await q(`SELECT 1 FROM tip_dollar_payments`)).length, 0);
    const [flag] = await q(
      `SELECT 1 FROM outbox_events WHERE event_type = 'payment.mismatch'`,
    );
    assert.ok(flag, name);
    // The right answer afterwards still books it.
    const checked = await ops.reconcileAttempts({
      db: database.db,
      provider: tip.reads(),
      now: new Date(),
      minAgeMs: 0,
      attemptId: tip.attemptId,
    });
    assert.equal(checked.errors, 0, name);
  }
});

test('an event books nothing by itself: the partner’s own answer does, about a payment that is ours', async () => {
  const setup = dollarSetup(database);
  const tip = await openedDollarTip(database, setup);
  const says = tip.event({ status: 'succeeded' });
  // It says paid, whoever sent it; the partner, asked, says it isn't.
  await webhooks(database).applyBachs(says, tip.reads({ status: 'pending' }));
  assert.deepEqual(await booksOf(database, tip.tipId), {});
  assert.notEqual(await statusOf(tip.tipId), 'SUCCEEDED');
  // It names a payment nobody here started.
  const stranger = await webhooks(database).applyBachs(
    tip.event({
      status: 'succeeded',
      providerReference: 'platform:cs_nobody',
      operationReference: randomUUID(),
      chargeReference: 'ch_nobody',
    }),
    tip.reads(),
  );
  assert.equal(stranger, 'unmatched');
  assert.equal((await q(`SELECT 1 FROM tip_dollar_payments`)).length, 0);
  assert.equal(await tip.pay(), 'confirmed');
  assert.deepEqual(await booksOf(database, tip.tipId), PAYMENT(tip));
});

test('collected but not final: held, never booked, never cancelled', async () => {
  const setup = dollarSetup(database);
  const tip = await openedDollarTip(database, setup);
  await tip.pay({
    status: 'pending',
    collected: true,
    settlementCurrency: 'NGN',
  });
  assert.deepEqual(await booksOf(database, tip.tipId), {});
  const [issue] = await q(
    `SELECT summary FROM issues WHERE kind = 'payment_settlement_currency'`,
  );
  assert.ok(issue);
  assert.equal(await tip.pay(), 'confirmed');
});

test('dollars never book a naira tip', async () => {
  await setSwitch(database.pool, 'dollar_tips', false);
  const setup = dollarSetup(database);
  const quote = await setup.checkout.quote({
    handle: 'tobi',
    amountMinor: '200000',
    currency: 'NGN',
  });
  const made = await setup.checkout.createIntent(
    { quoteId: quote.quoteId },
    randomUUID(),
  );
  await setup.checkout.openPayment(made.tipId, 'embedded');
  const [attempt] = await q(
    `SELECT id, provider_reference AS reference FROM payment_attempts`,
  );
  const result = await ops.recordProviderEvent(database.db, {
    provider: 'bachs',
    providerEventId: `reconcile.${attempt.id}.succeeded`,
    eventType: 'payment.succeeded',
    attemptId: attempt.id,
    providerReference: attempt.reference,
    amountMinor: BigInt(quote.payerTotalMinor),
    currency: 'USD',
    providerFeeMinor: 100n,
    environment: 'sandbox',
    signatureVerified: true,
    payload: {},
  });
  assert.equal(result.outcome, 'mismatch');
  assert.deepEqual(await booksOf(database, made.tipId), {});
});

test('the pretend partner’s signed webhook books a dollar tip the same way', async () => {
  const setup = dollarSetup(database);
  setup.providers.mock.initializeCollectCheckout = async () => ({
    providerReference: 'platform:mock_collect_1',
    clientSecret: 'secret',
    checkoutUrl: null,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const quote = await setup.mock.quote({
    handle: 'tobi',
    chargeCurrency: 'USD',
    amountMinor: '1000',
  });
  const made = await setup.mock.createIntent(
    { quoteId: quote.quoteId },
    randomUUID(),
  );
  await setup.mock.openPayment(made.tipId, 'embedded');
  const send = (data) =>
    webhooks(database).apply({
      id: `mock_evt_${randomUUID()}`,
      type: 'payment.succeeded',
      data: { reference: 'platform:mock_collect_1', ...data },
    });
  assert.equal(
    await send({ amountMinor: '1116', currency: 'NGN', feeMinor: '116' }),
    'mismatch',
  );
  assert.equal(
    await send({ amountMinor: '1116', currency: 'USD', feeMinor: '116' }),
    'applied',
  );
  const [paid] = await q(
    `SELECT provider, environment, fee_minor FROM tip_dollar_payments`,
  );
  assert.deepEqual(paid, {
    provider: 'mock',
    environment: 'sandbox',
    fee_minor: '116',
  });
});

test('a waiting share is on its way, never available, and counts towards the holding cap', async () => {
  const setup = dollarSetup(database);
  await paidDollarTip(database, setup);
  const now = new Date();
  let balance = await ops.balanceOf(database.db, TOBI.id);
  assert.equal(balance.availableMinor, 0n);
  assert.equal(balance.keptMinor, NET);
  assert.equal(balance.onItsWayMinor, 0n);
  let status = await ops.collectStatus(database.db, TOBI.id, now);
  assert.equal(status.heldMinor, NET);
  // ₦14,107.50 held of the ₦50,000 cap: three more like it are too many.
  await openedDollarTip(database, setup);
  await openedDollarTip(database, setup).then((tip) => tip.pay());
  await assert.rejects(openedDollarTip(database, setup), {
    code: 'PAGE_PAUSED',
  });

  await q(`UPDATE profiles SET collect_verified_at = now() WHERE id = $1`, [
    TOBI.id,
  ]);
  balance = await ops.balanceOf(database.db, TOBI.id);
  assert.deepEqual(
    [balance.availableMinor, balance.keptMinor, balance.onItsWayMinor],
    [0n, 0n, 2n * NET],
  );
  status = await ops.collectStatus(database.db, TOBI.id, now);
  assert.equal(status.onItsWayMinor, 2n * NET);
  // The account holds money, so it can't be closed. The reserve rule counts naira really held.
  assert.equal(await ops.collectMoneyHeld(database.db, TOBI.id), true);
  assert.equal(await ops.heldTotal(database.db, 'NGN'), 0n);
  assert.equal(await ops.heldTotal(database.db, 'USD'), 0n);
});

const { payoutRoute, withdraw } = directHelpers(() => database);

const exchange = (over = {}) =>
  ops.recordDollarExchange(database.db, {
    provider: 'bachs',
    environment: 'sandbox',
    reference: `fx_${randomUUID()}`,
    exchangedAt: new Date(),
    now: new Date(),
    ...over,
  });
const next = (limit) =>
  ops.nextDollarExchange(database.db, {
    provider: 'bachs',
    environment: 'sandbox',
    ...(limit ? { limit } : {}),
  });
const askedOf = (batch) => ({
  tips: batch.tips.map(({ tipId, dollarsMinor }) => ({ tipId, dollarsMinor })),
  dollarsMinor: batch.dollarsMinor,
});

test('an exchange: whole tips, the creator’s naira held at last, the difference TipMe’s', async () => {
  const setup = dollarSetup(database);
  assert.equal(await next(), null);
  const first = await paidDollarTip(database, setup);
  const second = await paidDollarTip(database, setup, '500');
  // A naira tip, and an unpaid dollar one, are never in a batch.
  const batch = await next();
  assert.deepEqual(batch, {
    tips: [
      {
        tipId: first.tipId,
        dollarsMinor: 1000n,
        promisedMinor: 1_485_000n,
        shareMinor: NET,
      },
      {
        tipId: second.tipId,
        dollarsMinor: 500n,
        promisedMinor: 742_500n,
        shareMinor: BigInt(second.quote.recipientNetMinor),
      },
    ],
    dollarsMinor: 1500n,
    promisedMinor: 2_227_500n,
  });
  assert.deepEqual(
    (await next(1)).tips.map((t) => t.tipId),
    [first.tipId],
  );

  // $15.00 brought ₦22,200.00: ₦75.00 less than was promised.
  const reference = 'fx_1';
  const at = new Date();
  const done = await exchange({
    ...askedOf(batch),
    nairaMinor: 2_220_000n,
    reference,
    exchangedAt: at,
  });
  assert.equal(done.created, true);
  const nets = NET + BigInt(second.quote.recipientNetMinor);
  const books = await q(
    `SELECT t.operation_key AS key, a.code, e.side::text AS side, e.amount_minor AS amount, e.currency
       FROM ledger_transactions t JOIN ledger_entries e ON e.transaction_id = t.id
       JOIN ledger_accounts a ON a.id = e.account_id
      WHERE t.operation_type = 'currency_exchange' ORDER BY 1, 2, 3`,
  );
  const key = `currency_exchange.${done.exchangeId}`;
  assert.deepEqual(
    books.map((b) => Object.values(b).join(' ')),
    [
      `${key} awaiting_exchange credit ${nets} NGN`,
      `${key} currency_exchange credit ${2_227_500n - nets} NGN`,
      `${key} exchange_difference debit 7500 NGN`,
      `${key} held_for_recipients debit ${nets} NGN`,
      `${key} platform_clearing debit ${2_220_000n - nets} NGN`,
      `${key}.usd currency_exchange debit 1500 USD`,
      `${key}.usd platform_clearing credit 1500 USD`,
    ],
  );
  await checkBooks(database);
  const left = await balancesOf(database);
  assert.equal(left['awaiting_exchange NGN'], undefined);
  assert.equal(left['currency_exchange NGN'], undefined);
  assert.equal(left['currency_exchange USD'], undefined);
  assert.equal(left['held_for_recipients NGN'], String(nets));
  assert.equal(
    BigInt(left['held_for_recipients NGN']) +
      BigInt(left['platform_clearing NGN']),
    2_220_000n,
  );
  // Each share is scheduled now, by the usual rules, for the charge that paid it.
  const shares = await q(
    `SELECT tip_id, status, amount_minor, currency, charge_reference, provider, environment,
            idempotency_key, next_try_at
       FROM collect_transfers ORDER BY amount_minor DESC`,
  );
  assert.equal(shares.length, 2);
  assert.deepEqual(
    { ...shares[0], next_try_at: shares[0].next_try_at.getTime() },
    {
      tip_id: first.tipId,
      status: 'waiting',
      amount_minor: String(NET),
      currency: 'NGN',
      charge_reference: first.charge,
      provider: 'bachs',
      environment: 'sandbox',
      idempotency_key: `tipme-collect-${first.tipId}`,
      next_try_at: at.getTime(),
    },
  );
  const balance = await ops.balanceOf(database.db, TOBI.id);
  assert.deepEqual([balance.availableMinor, balance.keptMinor], [0n, nets]);
  assert.equal(await next(), null);

  // The same exchange told twice, and told differently.
  const again = await exchange({
    ...askedOf(batch),
    nairaMinor: 2_220_000n,
    reference,
    exchangedAt: at,
  });
  assert.deepEqual(again, { exchangeId: done.exchangeId, created: false });
  await assert.rejects(
    exchange({ ...askedOf(batch), nairaMinor: 2_220_001n, reference }),
    { code: 'INVALID_INPUT', detail: 'reference_used' },
  );
  await assert.rejects(
    exchange({ ...askedOf(batch), nairaMinor: 2_220_000n }),
    { code: 'INVALID_INPUT', detail: 'not_waiting' },
  );
  assert.equal(
    (await q(`SELECT 1 FROM ledger_transactions WHERE tip_id IS NULL`)).length,
    2,
  );
});

test('a creator can’t withdraw a dollar tip before its exchange, nor is told a time', async () => {
  const setup = dollarSetup(database);
  const first = await paidDollarTip(database, setup);
  await paidDollarTip(database, setup);
  await payoutRoute(TOBI);
  await q(`UPDATE profiles SET collect_verified_at = now() WHERE id = $1`, [
    TOBI.id,
  ]);
  const ask = () => withdraw(TOBI, 1_000_000n, new Date());
  const readyAt = async () =>
    (await ops.dashboardSummary(database.db, TOBI.id, new Date()))
      .arrivingReadyAt;
  await assert.rejects(ask());
  assert.equal(await readyAt(), null);
  await exchange({ ...askedOf(await next(1)), nairaMinor: 1_485_000n });
  await q(
    `UPDATE collect_transfers SET release_after = now() + interval '5 hours'`,
  );
  // One share has a time; the other's dollars are still waiting, so no time holds for all of it.
  assert.equal(await readyAt(), null);
  await assert.rejects(ask());
  await exchange({ ...askedOf(await next()), nairaMinor: 1_485_000n });
  await q(
    `UPDATE collect_transfers SET release_after = now() + interval '5 hours'`,
  );
  assert.notEqual(await readyAt(), null);
  await assert.rejects(ask());
  assert.equal((await q(`SELECT 1 FROM payouts`)).length, 0);
  // The transfer machine sends an exchanged share like any other: then it can be withdrawn.
  await q(
    `UPDATE collect_transfers SET release_after = now() - interval '1 minute' WHERE tip_id = $1`,
    [first.tipId],
  );
  assert.equal(
    await ops.releaseWaitingTransfers(database.db, { now: new Date() }),
    1,
  );
});

test('more naira than was promised is TipMe’s gain; a very poor rate still never touches a share', async () => {
  const setup = dollarSetup(database);
  await paidDollarTip(database, setup);
  await exchange({ ...askedOf(await next()), nairaMinor: 1_500_000n });
  assert.equal(
    (await balancesOf(database))['exchange_difference NGN'],
    '-15000',
  );
  await paidDollarTip(database, setup);
  // ₦5,000 for ₦14,850: less than the share. TipMe adds the rest.
  await exchange({ ...askedOf(await next()), nairaMinor: 500_000n });
  const left = await balancesOf(database);
  assert.equal(left['held_for_recipients NGN'], String(2n * NET));
  assert.equal(
    BigInt(left['held_for_recipients NGN']) +
      BigInt(left['platform_clearing NGN']),
    2_000_000n,
  );
  await checkBooks(database);
});

test('an exchange that doesn’t match its tips is refused, and two at once book one', async () => {
  const setup = dollarSetup(database);
  const tip = await paidDollarTip(database, setup);
  const unpaid = await openedDollarTip(database, setup);
  const one = { tipId: tip.tipId, dollarsMinor: 1000n };
  const refused = [
    ['dollars_differ', { tips: [one], dollarsMinor: 999n }],
    [
      'dollars_differ',
      { tips: [{ ...one, dollarsMinor: 900n }], dollarsMinor: 900n },
    ],
    ['same_tip_twice', { tips: [one, one], dollarsMinor: 2000n }],
    [
      'not_waiting',
      {
        tips: [{ tipId: unpaid.tipId, dollarsMinor: 1000n }],
        dollarsMinor: 1000n,
      },
    ],
    ['empty', { tips: [], dollarsMinor: 0n }],
    ['amount', { tips: [one], dollarsMinor: 1000n, nairaMinor: 0n }],
    ['other_partner', { tips: [one], dollarsMinor: 1000n, provider: 'mock' }],
    [
      'other_partner',
      { tips: [one], dollarsMinor: 1000n, environment: 'live' },
    ],
    [
      'time',
      {
        tips: [one],
        dollarsMinor: 1000n,
        exchangedAt: new Date(Date.now() + DAY),
      },
    ],
  ];
  for (const [detail, input] of refused)
    await assert.rejects(exchange({ nairaMinor: 1_485_000n, ...input }), {
      code: 'INVALID_INPUT',
      detail,
    });
  assert.equal((await q(`SELECT 1 FROM dollar_exchanges`)).length, 0);
  const results = await Promise.allSettled([
    exchange({ tips: [one], dollarsMinor: 1000n, nairaMinor: 1_485_000n }),
    exchange({ tips: [one], dollarsMinor: 1000n, nairaMinor: 1_485_000n }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [
    'fulfilled',
    'rejected',
  ]);
  assert.equal((await q(`SELECT 1 FROM collect_transfers`)).length, 1);
  await checkBooks(database);
});

test('the database itself refuses to send a share before its exchange, or to exchange a naira tip', async () => {
  const setup = dollarSetup(database);
  const tip = await paidDollarTip(database, setup);
  await assert.rejects(
    database.db.transaction((tx) =>
      ops.scheduleCollectTransfer(tx, {
        tipId: tip.tipId,
        profileId: TOBI.id,
        amountMinor: NET,
        currency: 'NGN',
        provider: 'bachs',
        chargeReference: tip.charge,
        settledAt: new Date(),
        environment: 'sandbox',
      }),
    ),
    (error) => error.cause?.constraint === 'collect_transfers_after_exchange',
  );
  const [{ id: exchangeId }] = await q(
    `INSERT INTO dollar_exchanges (id, provider, environment, reference, dollars_minor, naira_minor, promised_minor, exchanged_at)
     VALUES (gen_random_uuid(), 'bachs', 'sandbox', 'x', 1, 1, 1, now()) RETURNING id`,
  );
  const unpaid = await openedDollarTip(database, setup);
  await assert.rejects(
    q(
      `INSERT INTO dollar_exchange_tips (tip_id, exchange_id, dollars_minor, promised_minor, share_minor)
       VALUES ($1, $2, 1, 1, 1)`,
      [unpaid.tipId, exchangeId],
    ),
    /only a paid dollar tip is exchanged/,
  );
});

test('dollars waiting more than five days raise one issue, closed when they are exchanged', async () => {
  const setup = dollarSetup(database);
  await paidDollarTip(database, setup);
  await paidDollarTip(database, setup);
  const now = new Date();
  const open = () =>
    q(
      `SELECT severity, summary FROM issues WHERE kind = 'dollars_waiting' AND status = 'open'`,
    );
  await aged(database, 'tip_dollar_payments', 'paid_at', '4 days 23 hours');
  await ops.runIssueDetectors(database.db, now);
  assert.equal((await open()).length, 0);
  await aged(database, 'tip_dollar_payments', 'paid_at', '2 hours');
  await ops.runIssueDetectors(database.db, now);
  await ops.runIssueDetectors(database.db, now);
  const [issue, more] = await open();
  assert.equal(more, undefined);
  assert.equal(issue.severity, 'money');
  assert.match(issue.summary, /2 tips/);
  assert.match(issue.summary, /\$20\.00/);
  await ops.autoResolveIssues(database.db, now);
  assert.equal((await open()).length, 1);
  await exchange({ ...askedOf(await next()), nairaMinor: 2_970_000n });
  await ops.autoResolveIssues(database.db, now);
  assert.equal((await open()).length, 0);
});

test('staff can’t link another payment to a dollar tip whose start was never answered', async () => {
  const setup = dollarSetup(database);
  const tip = await openedDollarTip(database, setup);
  await q(
    `UPDATE payment_attempts SET status = 'UNKNOWN', provider_reference = NULL WHERE id = $1`,
    [tip.attemptId],
  );
  await q(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference, status, fee_collector, charges_enabled)
     VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', 'acct_tobi', 'ACTIVE', 'platform', true)`,
    [TOBI.id],
  );
  assert.equal(
    await ops.getUnknownBachsAttemptForOperations(
      database.db,
      tip.attemptId,
      'sandbox',
    ),
    null,
  );
});
