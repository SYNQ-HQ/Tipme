import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { postLedgerTransaction } from '../../packages/database/dist/operations/ledger.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  balancesOf,
  booksOf,
  checkBooks,
  dollarSetup,
  openForDollars,
  paidDollarTip,
  webhooks,
} from './dollar-tips-support.mjs';
import { directHelpers } from './collect-direct-cases.mjs';
import { setSwitch } from './helpers.mjs';

/*
 * Tips from abroad (ADR-0018), money back. A $10 tip on Free: ₦14,850 promised, ₦14,107.50 of it the
 * creator's, $11.16 charged. A refund gives back $9.50, booked only when the partner says so in
 * dollars; a dispute is compared in cents. The creator only ever gives back naira, at most their own
 * share, and TipMe bears the rest.
 */

const [, TOBI] = ops.DEMO_PROFILES;
const NET = 1_410_750n;
const FEE_PART = 74_250n; // What was promised beyond the creator's share.
const DAY = 86_400_000;
const HOUR = 3_600_000;

let database;
let setup;
let staffId;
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
  await setSwitch(database.pool, 'tip_refunds', true);
  setup = dollarSetup(database);
  [{ id: staffId }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`abroad.${randomUUID().slice(0, 8)}@example.com`],
  );
});

const { payoutRoute } = directHelpers(() => database);
const at = (ms) => new Date(Date.now() + ms);

/* Exchanges. */

const next = () =>
  ops.nextDollarExchange(database.db, {
    provider: 'bachs',
    environment: 'sandbox',
  });
const exchange = (tips, nairaMinor = 1_485_000n) =>
  ops.recordDollarExchange(database.db, {
    provider: 'bachs',
    environment: 'sandbox',
    reference: `fx_${randomUUID()}`,
    tips,
    dollarsMinor: tips.reduce((sum, t) => sum + t.dollarsMinor, 0n),
    nairaMinor,
    exchangedAt: new Date(),
    now: new Date(),
  });
const whole = (tip) => [{ tipId: tip.tipId, dollarsMinor: 1000n }];
async function exchangedTip() {
  const tip = await paidDollarTip(database, setup);
  await exchange(whole(tip));
  return tip;
}

/** The partner, as each test needs it: what it was asked, and how it answers. */
function partner() {
  const state = {
    refunds: [],
    backs: [],
    usd: 100_000n,
    refuse: null,
    moved: [],
  };
  const move = (input) => {
    const transferRef = `tr_${state.moved.length + 1}`;
    state.moved.push({ ...input, transferRef });
    return { transferRef, status: 'paid' };
  };
  return {
    state,
    provider: {
      name: 'bachs-sandbox',
      environment: 'sandbox',
      sendCollectTransfer: async (input) => move(input),
      async collectBack(input) {
        state.backs.push(input);
        return move(input);
      },
      listAccountTransfers: async () => [],
      payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
      verifyTransaction: async () => ({ method: 'USD_CARD' }),
      platformBalances: async () => [
        { currency: 'NGN', availableMinor: 0n },
        { currency: 'USD', availableMinor: state.usd },
      ],
      async refundPlatformCharge(input) {
        state.refunds.push(input);
        return { refundReference: 'rf_1', status: 'processing' };
      },
    },
  };
}
const transfers = (provider, now = new Date()) =>
  ops.runCollectTransfers(database.db, { provider, now });
/** An exchanged tip whose share is in Tobi's own account. */
async function movedTip(provider) {
  await payoutRoute(TOBI);
  await q(
    `UPDATE profiles SET collection_mode = 'collect', collect_verified_at = now() WHERE id = $1`,
    [TOBI.id],
  );
  const tip = await exchangedTip();
  await q(
    `UPDATE collect_transfers SET release_after = now() - interval '1 minute'`,
  );
  await ops.releaseWaitingTransfers(database.db, { now: new Date() });
  await transfers(provider);
  assert.equal((await shareOf(tip)).status, 'paid');
  return tip;
}
const spend = (amountMinor) =>
  q(
    `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, idempotency_key, request_fingerprint)
     VALUES (gen_random_uuid(), $1, 'NGN', $2, 'REQUESTED', $3, 'test')`,
    [TOBI.id, amountMinor, randomUUID()],
  );

/* What is there. */

const shareOf = async (tip) =>
  (
    await q(
      `SELECT status, review_reason AS reason, amount_minor AS amount FROM collect_transfers
        WHERE tip_id = $1 AND kind = 'share'`,
      [tip.tipId],
    )
  )[0];
const refundOf = async (tip) =>
  (
    await q(
      `SELECT * FROM tip_refunds WHERE tip_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [tip.tipId],
    )
  )[0];
const disputeRow = async (id) =>
  (await q(`SELECT * FROM disputes WHERE partner_dispute_id = $1`, [id]))[0];
const issue = async (key) =>
  (
    await q(`SELECT kind, status, summary FROM issues WHERE dedupe_key = $1`, [
      key,
    ])
  )[0];
/** What a tip posted besides its payment and its transfers. */
async function moneyBack(tip) {
  const books = await booksOf(database, tip.tipId);
  return Object.fromEntries(
    Object.entries(books).filter(
      ([key]) => !/^(payment|collect_transfer)\./.test(key),
    ),
  );
}
const balance = () => ops.balanceOf(database.db, TOBI.id);

/* Refunds. */

const ask = (tip, over = {}) =>
  database.db.transaction((tx) =>
    ops.askTipRefund(tx, {
      tipId: tip.tipId,
      staffUserId: staffId,
      approvedBy: null,
      reason: 'The supporter paid twice.',
      now: new Date(),
      ...over,
    }),
  );
const send = (provider, now = new Date()) =>
  ops.sendTipRefunds(database.db, { provider, providerName: 'bachs', now });
const refundEvent = (tip, refund, over = {}) => ({
  kind: 'reversal',
  eventId: `evt_${randomUUID()}`,
  eventType: 'refund.paid',
  scope: 'platform',
  accountReference: null,
  providerReference: tip.reference,
  chargeReference: tip.charge,
  operationReference: `tipme-tip-refund-${refund.id}`,
  partnerReversalId: 'refund.rf_1',
  disputeWon: false,
  refundState: 'paid',
  currency: 'USD',
  refundedMinor: 950n,
  refundFeeMinor: null,
  ...over,
});
const told = (event) =>
  webhooks(database).applyBachs(event, { environment: 'sandbox' });
/** Asked, sent and waiting for the partner's word. */
async function refundSent(tip, bank = partner(), over) {
  await ask(tip, over);
  await send(bank.provider);
  const refund = await refundOf(tip);
  assert.equal(refund.status, 'PROCESSING');
  return refund;
}

const USD_REFUND = [
  'currency_exchange debit 950 USD',
  'platform_clearing credit 950 USD',
];
const HELD_REFUND = [
  'currency_exchange credit 1410750 NGN',
  'held_for_recipients (person) credit 1410750 NGN',
  'platform_clearing debit 1410750 NGN',
  'recipient_payable (person) debit 1410750 NGN',
];

test('a refund before the exchange: the dollars go back, and the creator is no longer owed', async () => {
  const bank = partner();
  const tip = await paidDollarTip(database, setup);
  const facts = await ops.tipRefundFacts(database.db, tip.tipId);
  assert.equal(facts.refundable, true);
  assert.deepEqual(facts.collect, { plan: 'cancel_held', gapMinor: 0n });
  assert.deepEqual(facts.dollars, { tipMinor: 1000n, refundMinor: 950n });
  assert.match(facts.words, /\$9\.50/);

  const refund = await refundSent(tip, bank);
  assert.deepEqual(
    [refund.amount_minor, refund.currency, refund.dollar_minor],
    [String(NET), 'NGN', '950'],
  );
  assert.deepEqual(bank.state.refunds, [
    {
      chargeReference: tip.charge,
      amountMinor: 950n,
      currency: 'USD',
      reference: `tipme-tip-refund-${refund.id}`,
      idempotencyKey: `tipme-tip-refund-${refund.id}`,
    },
  ]);
  // Its dollars may go back: not in the next exchange, and shown as held for a refund.
  assert.equal(await next(), null);
  assert.equal((await balance()).refundHeldMinor, NET);
  assert.deepEqual(await moneyBack(tip), {});

  const event = refundEvent(tip, refund);
  assert.equal(await told(event), 'tip_refund_refunded');
  const books = {
    [`collect_refund.${refund.id}`]: [
      'awaiting_exchange (person) credit 1410750 NGN',
      'recipient_payable (person) debit 1410750 NGN',
    ],
    [`collect_refund.${refund.id}.usd`]: USD_REFUND,
  };
  assert.deepEqual(await moneyBack(tip), books);
  // Told again, by the same event and by another.
  await told(event);
  await told(refundEvent(tip, refund));
  await told(
    refundEvent(tip, refund, {
      eventType: 'refund.failed',
      refundState: 'failed',
    }),
  );
  assert.deepEqual(await moneyBack(tip), books);
  const paid = await refundOf(tip);
  assert.deepEqual(
    [paid.status, paid.refunded_minor, paid.dollar_refunded_minor],
    ['PAID', String(NET), '950'],
  );
  const after = await balance();
  assert.deepEqual(
    [after.availableMinor, after.keptMinor, after.refundHeldMinor],
    [0n, 0n, 0n],
  );
  // The 50 cents of TipMe's fee are still dollars, with nobody's share in them.
  const batch = await next();
  assert.deepEqual(batch.tips, [
    {
      tipId: tip.tipId,
      dollarsMinor: 50n,
      promisedMinor: FEE_PART,
      shareMinor: 0n,
    },
  ]);
  await exchange([{ tipId: tip.tipId, dollarsMinor: 50n }], 74_250n);
  assert.equal(await shareOf(tip), undefined);
  await checkBooks(database);
  const left = await balancesOf(database);
  for (const account of [
    'awaiting_exchange NGN',
    'currency_exchange NGN',
    'currency_exchange USD',
    'held_for_recipients NGN',
    'recipient_payable NGN',
  ])
    assert.equal(left[account], undefined, account);
});

test('a refund after the exchange takes the held share, and its naira stays with TipMe', async () => {
  const bank = partner();
  const tip = await exchangedTip();
  const refund = await refundSent(tip, bank);
  assert.deepEqual(await shareOf(tip), {
    status: 'review',
    reason: 'refund',
    amount: String(NET),
  });
  await told(refundEvent(tip, refund, { refundFeeMinor: 5n }));
  assert.deepEqual(await moneyBack(tip), {
    [`collect_refund.${refund.id}`]: HELD_REFUND,
    [`collect_refund.${refund.id}.usd`]: [
      'currency_exchange debit 950 USD',
      'platform_clearing credit 955 USD',
      'provider_fee_expense debit 5 USD',
    ],
  });
  assert.equal((await shareOf(tip)).status, 'cancelled');
  await checkBooks(database);
  const left = await balancesOf(database);
  assert.equal(left['held_for_recipients NGN'], undefined);
  // Every naira the exchange brought is TipMe's own now, against the dollars it gave back.
  assert.equal(left['platform_clearing NGN'], '1485000');
  assert.equal(left['currency_exchange USD'], '950');
  assert.equal(left['currency_exchange NGN'], `-${NET}`);
});

test('a refund of a share that moved takes it back first; what was withdrawn is TipMe’s to bear', async () => {
  const bank = partner();
  const tip = await movedTip(bank.provider);
  assert.equal((await balance()).availableMinor, NET);
  await ask(tip);
  assert.equal((await balance()).availableMinor, 0n);
  await send(bank.provider);
  assert.equal(bank.state.refunds.length, 0);
  await transfers(bank.provider);
  await send(bank.provider);
  assert.equal(bank.state.backs[0].amountMinor, NET);
  assert.equal(bank.state.backs[0].currency, 'NGN');
  assert.equal(bank.state.refunds[0].amountMinor, 950n);
  const refund = await refundOf(tip);
  await told(refundEvent(tip, refund));
  assert.deepEqual(
    (await moneyBack(tip))[`collect_refund.${refund.id}`],
    HELD_REFUND,
  );
  await checkBooks(database);

  // The next one was partly withdrawn: a second person decides that TipMe bears that part.
  const other = await movedTip2(bank.provider);
  await spend(1_000_000n);
  await assert.rejects(ask(other), {
    code: 'TIP_REFUND_REFUSED',
    detail: 'staff_decides',
  });
  // TipMe needs naira of its own for that, by its last reading at the partner.
  await q(
    `INSERT INTO collect_reserve_readings (id, provider, currency, available_minor, held_minor,
            own_minor, warning_minor, critical_minor, level, read_at)
     VALUES (gen_random_uuid(), 'bachs-sandbox', 'NGN', 100000000000, 0, 100000000000, 0, 0, 'ok', now())`,
  );
  await ask(other, { absorbGap: true });
  await send(bank.provider);
  await transfers(bank.provider);
  await send(bank.provider);
  const absorbed = await refundOf(other);
  assert.equal(absorbed.status, 'PROCESSING', absorbed.failure ?? '');
  await told(
    refundEvent(other, absorbed, { partnerReversalId: 'refund.rf_2' }),
  );
  assert.deepEqual(await moneyBack(other), {
    [`collect_refund.${absorbed.id}`]: [
      'currency_exchange credit 1410750 NGN',
      'held_for_recipients (person) credit 410750 NGN',
      'platform_clearing debit 410750 NGN',
      'recipient_payable (person) debit 410750 NGN',
      'refund_loss_expense debit 1000000 NGN',
    ],
    [`collect_refund.${absorbed.id}.usd`]: USD_REFUND,
  });
  await checkBooks(database);
});

/** A second moved tip, on the account `movedTip` already made. */
async function movedTip2(provider) {
  const tip = await exchangedTip();
  await q(
    `UPDATE collect_transfers SET release_after = now() - interval '1 minute' WHERE status = 'waiting'`,
  );
  await ops.releaseWaitingTransfers(database.db, { now: new Date() });
  await transfers(provider);
  return tip;
}
test('a paid refund in another currency, or of another amount, is never booked', async () => {
  const tip = await exchangedTip();
  const refund = await refundSent(tip);
  const key = `tip_refund_currency.${refund.id}`;
  for (const over of [
    { currency: 'NGN' },
    { currency: 'NGN', refundedMinor: NET },
    { currency: undefined },
    { currency: 'GBP' },
    { refundedMinor: null },
  ]) {
    assert.equal(
      await told(refundEvent(tip, refund, over)),
      'tip_refund_noted',
    );
    assert.deepEqual(await moneyBack(tip), {});
    assert.equal((await refundOf(tip)).status, 'PROCESSING');
    assert.equal((await issue(key)).kind, 'collect_recon_mismatch');
  }
  assert.equal((await shareOf(tip)).reason, 'refund');
  // The right word afterwards books it.
  assert.equal(await told(refundEvent(tip, refund)), 'tip_refund_refunded');
  assert.equal(Object.keys(await moneyBack(tip)).length, 2);

  // Dollars, but not the amount asked for: kept for staff, who record what really went back.
  for (const [cents, books] of [
    [
      475n,
      {
        ngn: [
          'awaiting_exchange (person) credit 705375 NGN',
          'recipient_payable (person) debit 705375 NGN',
        ],
        usd: [
          'currency_exchange debit 475 USD',
          'platform_clearing credit 475 USD',
        ],
        left: { dollarsMinor: 525n, shareMinor: 705_375n },
      },
    ],
    [
      1116n,
      {
        ngn: [
          'awaiting_exchange (person) credit 1410750 NGN',
          'recipient_payable (person) debit 1410750 NGN',
        ],
        usd: [
          'currency_exchange debit 950 USD',
          'platform_clearing credit 1116 USD',
          'refund_loss_expense debit 166 USD',
        ],
        left: { dollarsMinor: 50n, shareMinor: 0n },
      },
    ],
  ]) {
    const other = await paidDollarTip(database, setup);
    const wrong = await refundSent(other);
    assert.equal(
      await told(refundEvent(other, wrong, { refundedMinor: cents })),
      'tip_refund_noted',
    );
    assert.deepEqual(await moneyBack(other), {});
    assert.equal(
      (await issue(`tip_refund_unexpected.${wrong.id}`)).kind,
      'collect_recon_mismatch',
    );
    assert.equal(
      (await ops.tipRefundFacts(database.db, other.tipId)).refusal,
      'paid_unbooked',
    );
    await database.db.transaction((tx) =>
      ops.recordUnbookedRefund(tx, {
        tipId: other.tipId,
        staffUserId: staffId,
        reason: 'The partner shows this amount.',
        now: new Date(),
      }),
    );
    assert.deepEqual(await moneyBack(other), {
      [`collect_refund.${wrong.id}`]: books.ngn,
      [`collect_refund.${wrong.id}.usd`]: books.usd,
    });
    const batch = await next();
    const rest = batch.tips.find((t) => t.tipId === other.tipId);
    assert.deepEqual(
      { dollarsMinor: rest.dollarsMinor, shareMinor: rest.shareMinor },
      books.left,
    );
  }
  await checkBooks(database);
});

test('a refund that fails, or can’t be paid for in dollars, gives the tip its exchange back', async () => {
  const bank = partner();
  const tip = await paidDollarTip(database, setup);
  // Naira in the account doesn't pay for a dollar refund.
  bank.state.usd = 949n;
  await ask(tip);
  await send(bank.provider);
  assert.equal((await refundOf(tip)).failure, 'balance');
  assert.equal(bank.state.refunds.length, 0);
  assert.equal((await next()).dollarsMinor, 1000n);

  bank.state.usd = 950n;
  const refund = await refundSent(tip, bank);
  assert.equal(await next(), null);
  await told(
    refundEvent(tip, refund, {
      eventType: 'refund.failed',
      refundState: 'failed',
      currency: undefined,
      refundedMinor: null,
    }),
  );
  assert.equal((await refundOf(tip)).status, 'FAILED');
  assert.deepEqual(await moneyBack(tip), {});
  assert.equal((await next()).dollarsMinor, 1000n);

  // Paid after all, once TipMe had given up on it: held for staff, and out of the next exchange.
  await told(refundEvent(tip, refund));
  assert.deepEqual(await moneyBack(tip), {});
  assert.ok(await issue(`tip_refund_unexpected.${refund.id}`));
  assert.equal(await next(), null);
  await assert.rejects(ask(tip), { detail: 'paid_unbooked' });
});

test('an exchange made while a refund was on its way: the share is held for it', async () => {
  const tip = await paidDollarTip(database, setup);
  const refund = await refundSent(tip);
  await exchange(whole(tip));
  assert.deepEqual(await shareOf(tip), {
    status: 'review',
    reason: 'refund',
    amount: String(NET),
  });
  await told(refundEvent(tip, refund));
  assert.deepEqual(
    (await moneyBack(tip))[`collect_refund.${refund.id}`],
    HELD_REFUND,
  );
  // Refunded first, the dollars it held are fewer: the exchange as asked for no longer fits.
  const other = await paidDollarTip(database, setup);
  await told(refundEvent(other, await refundSent(other)));
  await assert.rejects(exchange(whole(other)), { detail: 'dollars_differ' });
  await checkBooks(database);
});

test('a naira tip’s refund told in dollars is never booked, on any path', async () => {
  // Collected by TipMe.
  await setSwitch(database.pool, 'dollar_tips', false);
  const naira = async () => {
    const quote = await setup.checkout.quote({
      handle: 'tobi',
      amountMinor: '1000000',
      currency: 'NGN',
    });
    const made = await setup.checkout.createIntent(
      { quoteId: quote.quoteId },
      randomUUID(),
    );
    await setup.checkout.openPayment(made.tipId, 'embedded');
    const [attempt] = await q(
      `SELECT a.id, a.provider_reference AS reference FROM payment_attempts a
         JOIN tips t ON t.intent_id = a.intent_id WHERE t.id = $1`,
      [made.tipId],
    );
    const charge = `ch_${randomUUID().slice(0, 8)}`;
    await ops.reconcileAttempts({
      db: database.db,
      provider: {
        environment: 'sandbox',
        verifyTransaction: async () => ({
          status: 'succeeded',
          amountMinor: 1_000_000n,
          currency: 'NGN',
          feeMinor: 20_000n,
          feePaidBy: 'platform',
          method: 'NGN_CARD',
          chargeReference: charge,
        }),
      },
      now: new Date(),
      minAgeMs: 0,
      attemptId: attempt.id,
    });
    return { tipId: made.tipId, reference: attempt.reference, charge };
  };
  const bank = partner();
  bank.provider.platformBalances = async () => [
    { currency: 'NGN', availableMinor: 5_000_000n },
  ];
  const tip = await naira();
  const refund = await refundSent(tip, bank);
  // The request is the one a naira refund always was: no currency on it.
  assert.deepEqual(Object.keys(bank.state.refunds[0]).sort(), [
    'amountMinor',
    'chargeReference',
    'idempotencyKey',
    'reference',
  ]);
  const usd = refundEvent(tip, refund, { refundedMinor: 950_000n });
  assert.equal(await told(usd), 'tip_refund_noted');
  assert.deepEqual(await moneyBack(tip), {});
  assert.ok(await issue(`tip_refund_currency.${refund.id}`));
  // Naira, or no currency named (as every naira refund event so far), books it.
  assert.equal(
    await told(
      refundEvent(tip, refund, {
        currency: undefined,
        refundedMinor: 950_000n,
      }),
    ),
    'tip_refund_refunded',
  );
  assert.deepEqual(await moneyBack(tip), {
    [`collect_refund.${refund.id}`]: [
      'held_for_recipients (person) credit 950000 NGN',
      'recipient_payable (person) debit 950000 NGN',
    ],
  });

  // Collected by the creator's own account, a refund made at the partner: alerted, never reversed.
  const { directTip } = directHelpers(() => database);
  const [ADA] = ops.DEMO_PROFILES;
  await directTip(ADA, 1_000_000n);
  const [paid] = await q(
    `SELECT a.id, t.id AS tip FROM payment_attempts a JOIN tips t ON t.intent_id = a.intent_id
      WHERE t.profile_id = $1`,
    [ADA.id],
  );
  const flag = (over) =>
    ops.flagPaymentReversal(database.db, {
      attemptId: paid.id,
      eventId: `evt_${randomUUID()}`,
      eventType: 'refund.paid',
      partnerReversalId: 'refund.rf_direct',
      refundState: 'paid',
      refundedMinor: 950_000n,
      refundFeeMinor: null,
      feeReturnOn: true,
      ...over,
    });
  await flag({ currency: 'USD' });
  const [open] = await q(
    `SELECT subject, summary FROM issues WHERE kind = 'payment_reversed'`,
  );
  assert.equal(open.subject.refundedMinor, undefined);
  assert.match(open.summary, /USD/);
  assert.equal(
    (
      await q(
        `SELECT 1 FROM ledger_transactions WHERE operation_type = 'reversal' AND tip_id = $1`,
        [paid.tip],
      )
    ).length,
    0,
  );
  await flag({});
  assert.equal(
    (
      await q(
        `SELECT 1 FROM ledger_transactions WHERE operation_type = 'reversal' AND tip_id = $1`,
        [paid.tip],
      )
    ).length,
    1,
  );
});

/* Disputes. */

const disputeEvent = (tip, over = {}) => ({
  kind: 'dispute',
  eventId: `evt_${randomUUID()}`,
  eventType: 'dispute.created',
  scope: 'platform',
  partnerDisputeId: `dp_${tip.tipId.slice(-8)}`,
  chargeReference: tip.charge,
  providerReference: null,
  operationReference: null,
  status: 'open',
  amountMinor: 1116n,
  currency: 'USD',
  reason: 'fraudulent',
  respondBy: null,
  feeMinor: null,
  feeCurrency: null,
  occurredAt: new Date(),
  ...over,
});
const ruled = (tip, status, over = {}) =>
  disputeEvent(tip, {
    eventType: 'dispute.updated',
    status,
    occurredAt: at(HOUR),
    ...over,
  });
const disputed = (tip) => disputeRow(`dp_${tip.tipId.slice(-8)}`);
const LOST_USD = [
  'currency_exchange debit 1000 USD',
  'dispute_loss_expense debit 116 USD',
  'platform_clearing credit 1116 USD',
];
const LOST_HELD = [
  'currency_exchange credit 1485000 NGN',
  'dispute_loss_expense debit 74250 NGN',
  'held_for_recipients (person) credit 1410750 NGN',
  'platform_clearing debit 1410750 NGN',
  'recipient_payable (person) debit 1410750 NGN',
];

test('a dispute before the exchange: compared in cents, held, then lost or won', async () => {
  const lost = await paidDollarTip(database, setup);
  const won = await paidDollarTip(database, setup);
  for (const tip of [lost, won]) {
    const event = disputeEvent(tip);
    assert.equal(await told(event), 'dispute_opened');
    assert.equal(await told(event), 'dispute_duplicate');
    const row = await disputed(tip);
    assert.deepEqual(
      [row.amount_minor, row.currency, row.dollar_minor],
      [String(NET), 'NGN', '1116'],
    );
    assert.match(
      (await issue(`dispute_opened.${row.id}`)).summary,
      /\$11\.16 of the \$11\.16/,
    );
    assert.deepEqual(await moneyBack(tip), {});
  }
  assert.equal(await next(), null);
  assert.equal((await balance()).disputeHeldMinor, 2n * NET);
  assert.equal(
    await ops.collectDisputeHeldMinor(database.db, TOBI.id),
    2n * NET,
  );

  await told(ruled(lost, 'lost'));
  const { id, settled_at: settled } = await disputed(lost);
  assert.ok(settled);
  assert.deepEqual(await moneyBack(lost), {
    [`dispute_loss.${id}`]: [
      'awaiting_exchange (person) credit 1410750 NGN',
      'currency_exchange credit 74250 NGN',
      'dispute_loss_expense debit 74250 NGN',
      'recipient_payable (person) debit 1410750 NGN',
    ],
    [`dispute_loss.${id}.usd`]: LOST_USD,
  });
  // Late and repeated news changes nothing; a refund of it is refused.
  await told(disputeEvent(lost, { occurredAt: at(-HOUR) }));
  await told(ruled(lost, 'won', { occurredAt: at(2 * HOUR) }));
  assert.equal(Object.keys(await moneyBack(lost)).length, 2);
  await assert.rejects(ask(lost), { detail: 'already' });

  await told(ruled(won, 'won'));
  const batch = await next();
  assert.deepEqual(
    batch.tips.map((t) => [t.tipId, t.dollarsMinor, t.shareMinor]),
    [[won.tipId, 1000n, NET]],
  );
  await exchange(whole(won));
  assert.equal((await shareOf(won)).status, 'waiting');
  assert.equal((await balance()).keptMinor, NET);
  await checkBooks(database);
});

test('part of a tip disputed and lost before the exchange: the rest is exchanged and sent', async () => {
  const tip = await paidDollarTip(database, setup);
  await told(disputeEvent(tip, { amountMinor: 558n }));
  assert.equal((await disputed(tip)).amount_minor, '705375');
  await told(ruled(tip, 'lost', { amountMinor: 558n }));
  const { id } = await disputed(tip);
  assert.deepEqual(await moneyBack(tip), {
    [`dispute_loss.${id}`]: [
      'awaiting_exchange (person) credit 705375 NGN',
      'currency_exchange credit 37125 NGN',
      'dispute_loss_expense debit 37125 NGN',
      'recipient_payable (person) debit 705375 NGN',
    ],
    [`dispute_loss.${id}.usd`]: [
      'currency_exchange debit 500 USD',
      'dispute_loss_expense debit 58 USD',
      'platform_clearing credit 558 USD',
    ],
  });
  const batch = await next();
  assert.deepEqual(batch.tips, [
    {
      tipId: tip.tipId,
      dollarsMinor: 500n,
      promisedMinor: 742_500n,
      shareMinor: 705_375n,
    },
  ]);
  await exchange([{ tipId: tip.tipId, dollarsMinor: 500n }], 742_500n);
  assert.deepEqual(await shareOf(tip), {
    status: 'waiting',
    reason: null,
    amount: '705375',
  });
  await checkBooks(database);
});

test('a dispute after the exchange, with the share held, moved, or withdrawn', async () => {
  const bank = partner();
  // Still held by TipMe.
  const held = await exchangedTip();
  await told(disputeEvent(held));
  assert.equal((await shareOf(held)).reason, 'dispute');
  await told(ruled(held, 'lost'));
  let row = await disputed(held);
  assert.deepEqual(await moneyBack(held), {
    [`dispute_loss.${row.id}`]: LOST_HELD,
    [`dispute_loss.${row.id}.usd`]: LOST_USD,
  });
  assert.equal((await shareOf(held)).status, 'cancelled');

  // In the creator's account: a transfer back first.
  const moved = await movedTip(bank.provider);
  await told(disputeEvent(moved));
  assert.equal((await disputed(moved)).held_minor, String(NET));
  assert.equal((await balance()).availableMinor, 0n);
  await told(ruled(moved, 'lost'));
  assert.deepEqual(await moneyBack(moved), {});
  await transfers(bank.provider);
  await ops.runDisputeSteps(database.db, { now: new Date() });
  row = await disputed(moved);
  assert.ok(row.settled_at);
  assert.deepEqual(
    (await moneyBack(moved))[`dispute_loss.${row.id}`],
    LOST_HELD,
  );

  // Withdrawn: nobody is taken below zero, TipMe bears all of it.
  const gone = await movedTip2(bank.provider);
  await spend(NET);
  await told(disputeEvent(gone));
  await told(ruled(gone, 'lost'));
  row = await disputed(gone);
  assert.deepEqual(await moneyBack(gone), {
    [`dispute_loss.${row.id}`]: [
      'currency_exchange credit 1485000 NGN',
      'dispute_loss_expense debit 1485000 NGN',
    ],
    [`dispute_loss.${row.id}.usd`]: LOST_USD,
  });
  assert.equal((await balance()).availableMinor, 0n);
  await checkBooks(database);
});

test('an exchange made while a dispute was open holds the share for it, and a win lets it go', async () => {
  const tip = await paidDollarTip(database, setup);
  await told(disputeEvent(tip));
  await exchange(whole(tip));
  assert.deepEqual(await shareOf(tip), {
    status: 'review',
    reason: 'dispute',
    amount: String(NET),
  });
  await told(ruled(tip, 'won'));
  assert.equal((await shareOf(tip)).status, 'waiting');
  assert.deepEqual(await moneyBack(tip), {});
});

test('a dispute closed without a ruling keeps the tip out of an exchange, then lets it go', async () => {
  const tip = await paidDollarTip(database, setup);
  await told(disputeEvent(tip));
  await told(ruled(tip, 'closed'));
  const { id } = await disputed(tip);
  assert.ok(await issue(`dispute_closed.${id}`));
  assert.equal(await next(), null);
  assert.equal((await balance()).refundHeldMinor, NET);
  await ops.runDisputeSteps(database.db, { now: at(15 * DAY) });
  assert.ok((await disputed(tip)).settled_at);
  assert.equal((await next()).dollarsMinor, 1000n);
});

test('a dispute in another currency than the charge holds the whole share and books nothing', async () => {
  const tip = await exchangedTip();
  await told(disputeEvent(tip, { currency: 'NGN', amountMinor: 5000n }));
  const row = await disputed(tip);
  assert.deepEqual(
    [row.amount_minor, row.currency, row.dollar_minor],
    [String(NET), 'NGN', null],
  );
  assert.equal((await shareOf(tip)).reason, 'dispute');
  await told(ruled(tip, 'lost', { currency: 'NGN', amountMinor: 5000n }));
  await ops.runDisputeSteps(database.db, { now: at(HOUR) });
  assert.equal((await disputed(tip)).settled_at, null);
  assert.deepEqual(await moneyBack(tip), {});
  assert.equal(
    (await issue(`dispute_currency.${row.id}`)).kind,
    'collect_recon_mismatch',
  );
});

test('a refund and a lost dispute on one tip, in both orders, before and after the exchange', async () => {
  for (const exchanged of [false, true]) {
    // Refunded, then the dispute is lost too.
    const first = exchanged
      ? await exchangedTip()
      : await paidDollarTip(database, setup);
    const refund = await refundSent(first);
    await told(refundEvent(first, refund));
    await told(disputeEvent(first));
    await told(ruled(first, 'lost'));
    let row = await disputed(first);
    assert.ok(row.settled_at);
    assert.deepEqual((await moneyBack(first))[`dispute_loss.${row.id}`], [
      'currency_exchange credit 74250 NGN',
      'dispute_loss_expense debit 74250 NGN',
    ]);
    assert.deepEqual((await moneyBack(first))[`dispute_loss.${row.id}.usd`], [
      'currency_exchange debit 50 USD',
      'dispute_loss_expense debit 1066 USD',
      'platform_clearing credit 1116 USD',
    ]);
    const both = await issue(`tip_refund_and_dispute.${first.tipId}`);
    assert.match(both.summary, /\$9\.50.*\$11\.16/);

    // The dispute is lost while the refund is on its way: the loss waits for the refund's end.
    const second = exchanged
      ? await exchangedTip()
      : await paidDollarTip(database, setup);
    const sent = await refundSent(second);
    await told(disputeEvent(second));
    await told(ruled(second, 'lost'));
    assert.deepEqual(await moneyBack(second), {});
    await told(refundEvent(second, sent));
    await ops.runDisputeSteps(database.db, { now: new Date() });
    row = await disputed(second);
    assert.ok(row.settled_at);
    assert.equal(Object.keys(await moneyBack(second)).length, 4);

    // Asked but never sent: the dispute stops it. Paid all the same, staff record TipMe's loss.
    const third = exchanged
      ? await exchangedTip()
      : await paidDollarTip(database, setup);
    await ask(third);
    await told(disputeEvent(third));
    await told(ruled(third, 'lost'));
    const stopped = await refundOf(third);
    assert.equal(stopped.status, 'FAILED');
    await told(refundEvent(third, stopped));
    assert.equal(Object.keys(await moneyBack(third)).length, 2);
    await database.db.transaction((tx) =>
      ops.recordUnbookedRefund(tx, {
        tipId: third.tipId,
        staffUserId: staffId,
        reason: 'The partner shows both.',
        now: new Date(),
      }),
    );
    assert.deepEqual(
      (await moneyBack(third))[`collect_refund.${stopped.id}.usd`],
      ['platform_clearing credit 950 USD', 'refund_loss_expense debit 950 USD'],
    );
    await assert.rejects(
      database.db.transaction((tx) =>
        ops.recordUnbookedRefund(tx, {
          tipId: third.tipId,
          staffUserId: staffId,
          reason: 'Again.',
          now: new Date(),
        }),
      ),
      { detail: 'booked' },
    );
  }
  await checkBooks(database);
  const left = await balancesOf(database);
  assert.equal(left['awaiting_exchange NGN'], undefined);
  assert.equal(left['held_for_recipients NGN'], undefined);
  assert.equal(left['recipient_payable NGN'], undefined);
  assert.equal(await next(), null);
});

test('the daily check compares a dollar dispute in dollars, and finds money back that was not booked', async () => {
  const tip = await paidDollarTip(database, setup);
  await told(disputeEvent(tip));
  const listed = [
    {
      partnerDisputeId: `dp_${tip.tipId.slice(-8)}`,
      status: 'open',
      amountMinor: 1116n,
      currency: 'USD',
      chargeReference: tip.charge,
    },
  ];
  const check = () =>
    ops.reconcileCollect(database.db, {
      provider: {
        name: 'bachs-sandbox',
        listAccountTransfers: async () => [],
        listDisputes: async () => listed,
      },
      day: new Date(),
    });
  assert.equal((await check()).mismatches, 0);
  listed[0].amountMinor = 1115n;
  assert.equal((await check()).mismatches, 1);
  assert.match(
    (await issue(`collect_recon.dispute.dp_${tip.tipId.slice(-8)}.amount`))
      .summary,
    /11\.16 USD.*11\.15 USD/,
  );
  listed[0].amountMinor = 1116n;
  // The payment is booked; its share isn't there until the dollars are exchanged.
  const other = await paidDollarTip(database, setup);
  assert.deepEqual(
    await ops.collectTipReconciliation(database.db, other.tipId),
    { reconciled: false, waiting: ['share'] },
  );
  const wrong = await refundSent(other);
  await told(refundEvent(other, wrong, { refundedMinor: 900n }));
  assert.equal((await check()).mismatches, 1);
  assert.match(
    (await issue(`collect_recon.refund_unbooked.${wrong.id}`)).summary,
    /9\.00 USD/,
  );
});

test('the database refuses a reversal of a dollar tip that takes more than it gave', async () => {
  const tip = await exchangedTip();
  const [payment] = await q(
    `SELECT id FROM ledger_transactions WHERE operation_key = $1`,
    [`payment.${tip.attemptId}`],
  );
  const post = (lines) =>
    database.db.transaction((tx) =>
      postLedgerTransaction(tx, {
        operationType: 'reversal',
        operationKey: `test.${randomUUID()}`,
        currency: 'NGN',
        tipId: tip.tipId,
        reversesTransactionId: payment.id,
        traceId: null,
        lines,
      }),
    );
  const person = (account, side, amountMinor) => ({
    account,
    side,
    amountMinor,
    profileId: TOBI.id,
  });
  const own = (account, side, amountMinor) => ({ account, side, amountMinor });
  const refused = [
    // A kobo more than the creator was owed.
    [
      person('recipient_payable', 'debit', NET + 1n),
      person('held_for_recipients', 'credit', NET + 1n),
      own('platform_clearing', 'debit', NET + 1n),
      own('currency_exchange', 'credit', NET + 1n),
    ],
    // Naira for TipMe that nobody gave back.
    [
      own('platform_clearing', 'debit', 100n),
      own('currency_exchange', 'credit', 100n),
    ],
    // More than the tip was.
    [
      own('dispute_loss_expense', 'debit', 1_485_001n),
      own('currency_exchange', 'credit', 1_485_001n),
    ],
    // TipMe's fee is never given back this way.
    [
      own('platform_fee_revenue', 'debit', 100n),
      own('currency_exchange', 'credit', 100n),
    ],
    // Nothing goes to a creator.
    [
      own('refund_loss_expense', 'debit', 100n),
      person('recipient_payable', 'credit', 100n),
    ],
  ];
  for (const lines of refused)
    await assert.rejects(
      post(lines),
      (error) =>
        (error.cause ?? error).constraint === 'ledger_reversal_within_payment',
    );
  assert.deepEqual(await moneyBack(tip), {});
});
