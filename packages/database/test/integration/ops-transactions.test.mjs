import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  askTipRefund,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  listOpsTransactions,
  markAttemptInitiated,
  invalidateFeatureSwitches,
  readOpsTransaction,
  recordPayoutOutcome,
  recordProviderEvent,
  requestWithdrawal,
  startRefusedEventId,
} from '../../dist/index.js';
import { opsTransactionsQuerySchema } from '../../../contracts/dist/index.js';
import { seedBusiness } from './business-fixtures.mjs';
import { AT_12_NOV_PLAN_FEES, useDatabase } from './helpers.mjs';

/*
 * Transactions (board batch 54): every tip, withdrawal, refund and Pro payment a page at a time for
 * staff, with filters, and one of them in full. Reading only.
 */
const [ADA, TOBI] = DEMO_PROFILES;
const DAY = 86_400_000;

const reader = {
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

async function setup(t) {
  const database = await useDatabase(t, AT_12_NOV_PLAN_FEES);
  await database.fresh();
  const { db, pool } = database;
  const sql = (text, params) => pool.query(text, params).then((r) => r.rows);
  const started = async (handle, tipMinor = 500_000n, label) => {
    const quote = await createQuote(db, { handle, tipMinor, currency: 'NGN' });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      ...(label ? { payerDisplayLabel: label } : {}),
    });
    const reference = `mock_pay_${randomUUID()}`;
    await markAttemptInitiated(db, {
      attemptId: intent.attemptId,
      provider: 'mock',
      providerReference: reference,
    });
    return { ...intent, reference, tipMinor };
  };
  const paid = async (handle, tipMinor, method = 'card') => {
    const tip = await started(handle, tipMinor);
    await recordProviderEvent(db, {
      provider: 'mock',
      providerEventId: `evt_${randomUUID()}`,
      eventType: 'payment.succeeded',
      attemptId: tip.attemptId,
      providerReference: tip.reference,
      amountMinor: tip.tipMinor,
      currency: 'NGN',
      providerFeeMinor: 3000n,
      signatureVerified: true,
      payload: {},
    });
    await sql('UPDATE payment_attempts SET method = $2 WHERE id = $1', [
      tip.attemptId,
      method,
    ]);
    return tip;
  };
  const bank = async (profileId, last4 = '4821') => {
    const id = randomUUID();
    await sql(
      `INSERT INTO payout_destinations
         (id, profile_id, provider, destination_reference, bank_code, bank_name, account_last4, status)
       VALUES ($1, $2, 'mock', $3, '058', 'GTBank', $4, 'usable')`,
      [id, profileId, `ba_${id.slice(0, 8)}`, last4],
    );
    return id;
  };
  const list = (query, input = {}) =>
    listOpsTransactions(db, opsTransactionsQuerySchema.parse(query), {
      now: new Date(),
      ...input,
    });
  return { ...database, sql, started, paid, bank, list };
}

const ids = (page) => page.items.map((row) => row.id);

test('tips: newest first, each with who it is for, its state and how it was paid', async (t) => {
  const s = await setup(t);
  const first = await s.paid('ada', 500_000n);
  const second = await s.paid('tobi', 200_000n, 'bank_transfer');
  const unpaid = await s.started('ada', 250_000n);
  const page = await s.list({ kind: 'tips' });
  assert.equal(page.kind, 'tips');
  assert.equal(page.total, 3);
  // A payment page opened and not finished: nobody has said it failed.
  assert.deepEqual(
    page.items.map((row) => [
      row.id,
      row.amountMinor,
      row.state,
      row.method,
      row.party.handle,
    ]),
    [
      [unpaid.tipId, '250000', 'unpaid', null, 'ada'],
      [second.tipId, '200000', 'paid', 'bank_transfer', 'tobi'],
      [first.tipId, '500000', 'paid', 'card', 'ada'],
    ],
  );
  assert.deepEqual(page.items[1].party, {
    kind: 'person',
    name: TOBI.displayName,
    handle: 'tobi',
    money: { userId: TOBI.userId },
  });
  assert.deepEqual(page.head, {
    amountMinor: '700000',
    count: 2,
    checking: 0,
    failed: 0,
  });
});

test('tips: nothing a supporter wrote leaves here', async (t) => {
  const s = await setup(t);
  const tip = await s.started('ada', 250_000n, 'Secret Supporter');
  assert.doesNotMatch(JSON.stringify(await s.list({ kind: 'tips' })), /Secret/);
  assert.doesNotMatch(
    JSON.stringify(
      await readOpsTransaction(s.db, {
        kind: 'tips',
        id: tip.tipId,
        now: new Date(),
      }),
    ),
    /Secret/,
  );
});

test('tips: by status, by how they were paid and by Lagos day, both ends included', async (t) => {
  const s = await setup(t);
  const card = await s.paid('ada', 500_000n);
  const transfer = await s.paid('ada', 200_000n, 'bank_transfer');
  const open = await s.started('ada', 250_000n);
  const checking = await s.started('tobi', 300_000n);
  await s.sql(`UPDATE tips SET status = 'PENDING_VERIFICATION' WHERE id = $1`, [
    checking.tipId,
  ]);
  const failed = await s.started('tobi', 300_000n);
  await s.sql(`UPDATE tips SET status = 'FAILED' WHERE id = $1`, [
    failed.tipId,
  ]);
  const only = async (query) => ids(await s.list({ kind: 'tips', ...query }));
  assert.deepEqual(await only({ status: 'paid' }), [
    transfer.tipId,
    card.tipId,
  ]);
  assert.deepEqual(await only({ status: 'checking' }), [checking.tipId]);
  assert.deepEqual(await only({ status: 'unpaid' }), [open.tipId]);
  assert.deepEqual(await only({ status: 'failed' }), [failed.tipId]);
  assert.deepEqual(await only({ status: 'cancelled' }), []);
  assert.deepEqual(await only({ method: 'bank_transfer' }), [transfer.tipId]);
  // The last second of a Lagos day is 22:59:59 UTC; the next one starts the next day.
  await s.sql(`UPDATE tips SET created_at = $2 WHERE id = $1`, [
    card.tipId,
    '2026-12-30T22:59:59Z',
  ]);
  await s.sql(`UPDATE tips SET created_at = $2 WHERE id = $1`, [
    transfer.tipId,
    '2026-12-30T23:00:00Z',
  ]);
  assert.deepEqual(await only({ from: '2026-12-30', to: '2026-12-30' }), [
    card.tipId,
  ]);
  assert.deepEqual(await only({ from: '2026-12-31', to: '2026-12-31' }), [
    transfer.tipId,
  ]);
  assert.equal((await s.list({ kind: 'tips' })).head.checking, 1);
});

test('tips: found by @username, by name and by the end of a reference, never by part of one', async (t) => {
  const s = await setup(t);
  const one = await s.paid('ada', 500_000n);
  await s.paid('tobi', 200_000n);
  const found = async (q) => ids(await s.list({ kind: 'tips', q }));
  assert.deepEqual(await found('@ada'), [one.tipId]);
  assert.deepEqual(await found('ADA'), [one.tipId]);
  assert.deepEqual(await found(ADA.displayName.toUpperCase()), [one.tipId]);
  const end = one.reference.slice(-6);
  assert.deepEqual(await found(end), [one.tipId]);
  assert.deepEqual(await found(`…${end.toUpperCase()}`), [one.tipId]);
  assert.deepEqual(await found(one.reference.slice(-5)), []);
  assert.deepEqual(await found(one.reference.slice(-12)), []);
  // % and _ mean themselves.
  assert.deepEqual(await found('%'), []);
  assert.deepEqual(await found('_'), []);
});

test('a username that exists is that person only, not everyone it begins', async (t) => {
  const s = await setup(t);
  const one = await s.paid('ada', 500_000n);
  await s.sql(
    `UPDATE profiles SET handle = 'adaeze', handle_lower = 'adaeze' WHERE id = $1`,
    [TOBI.id],
  );
  const other = await s.paid('adaeze', 200_000n);
  const found = async (q) => ids(await s.list({ kind: 'tips', q }));
  assert.deepEqual(await found('@ada'), [one.tipId]);
  assert.deepEqual(await found('ada'), [other.tipId, one.tipId]);
  assert.deepEqual(await found('@adae'), [other.tipId]);
});

test('a page past the end is the last one, and the count is of everything that matches', async (t) => {
  const s = await setup(t);
  for (let i = 0; i < 27; i += 1) await s.started('ada', 250_000n);
  const first = await s.list({ kind: 'tips' });
  assert.equal(first.items.length, 25);
  assert.equal(first.total, 27);
  const last = await s.list({ kind: 'tips', page: '9' });
  assert.equal(last.page, 2);
  assert.equal(last.items.length, 2);
  assert.equal(new Set([...ids(first), ...ids(last)]).size, 27);
});

test('a release check’s page is in no list and no figure', async (t) => {
  const s = await setup(t);
  const real = await s.paid('ada', 500_000n);
  await s.paid('tobi', 200_000n);
  await s.sql(`UPDATE profiles SET rehearsal_run_id = $2 WHERE id = $1`, [
    TOBI.id,
    randomUUID(),
  ]);
  const page = await s.list({ kind: 'tips' });
  assert.deepEqual(ids(page), [real.tipId]);
  assert.equal(page.head.amountMinor, '500000');
});

test('withdrawals: the bank’s last four, its state, and why one was refused', async (t) => {
  const s = await setup(t);
  await s.paid('ada', 5_000_000n);
  await s.bank(ADA.id);
  const ask = (amountMinor) =>
    requestWithdrawal(s.db, {
      profileId: ADA.id,
      amountMinor,
      currency: 'NGN',
      idempotencyKey: randomUUID(),
      providers: { active: reader, withdrawOnly: [] },
    });
  const sent = await ask(200_000n);
  const refused = await ask(300_000n);
  await s.sql(`UPDATE payouts SET status = 'PROCESSING' WHERE id = $1`, [
    sent.payoutId,
  ]);
  await recordPayoutOutcome(s.db, {
    payoutId: refused.payoutId,
    provider: 'mock',
    providerEventId: startRefusedEventId(refused.payoutId),
    providerReference: null,
    outcome: 'failed',
    signatureVerified: true,
    payload: { refusedCode: 'BANK_NOT_IN_NAIRA' },
  });
  const page = await s.list({ kind: 'withdrawals' });
  assert.deepEqual(
    page.items.map((row) => [row.id, row.state, row.party.kind, row.bank]),
    [
      [
        refused.payoutId,
        'failed',
        'person',
        { bankName: 'GTBank', last4: '4821' },
      ],
      [
        sent.payoutId,
        'sending',
        'person',
        { bankName: 'GTBank', last4: '4821' },
      ],
    ],
  );
  assert.equal(page.items[0].refusedCode, 'BANK_NOT_IN_NAIRA');
  assert.equal(page.items[1].refusedCode, null);
  assert.deepEqual(page.head, {
    // What goes to the bank: the ₦50 fee they pay comes out of the amount they asked for.
    amountMinor: '195000',
    count: 1,
    checking: 0,
    failed: 1,
  });
  const only = async (query) =>
    ids(await s.list({ kind: 'withdrawals', ...query }));
  assert.deepEqual(await only({ status: 'failed' }), [refused.payoutId]);
  assert.deepEqual(await only({ who: 'business' }), []);
  assert.equal((await only({ who: 'person' })).length, 2);
});

test('refunds: a tip’s and a Pro month’s together, with who asked only as masked staff', async (t) => {
  const s = await setup(t);
  await s.sql(`UPDATE users SET email = 'staff@example.com' WHERE id = $1`, [
    TOBI.userId,
  ]);
  const tip = await s.paid('ada', 500_000n);
  const { refundId } = await s.db.transaction((tx) =>
    askTipRefund(tx, {
      tipId: tip.tipId,
      staffUserId: TOBI.userId,
      approvedBy: null,
      reason: 'Paid twice by mistake.',
      now: new Date(),
    }),
  );
  const purchase = await pro(s, { profileId: TOBI.id });
  const proRefund = randomUUID();
  await s.sql(
    `INSERT INTO pro_refunds (id, purchase_id, status, amount_minor, currency, requested_by, reason, created_at)
     VALUES ($1, $2, 'FAILED', 500000, 'NGN', $3, 'Asked within a day.', now() - interval '1 day')`,
    [proRefund, purchase, ADA.userId],
  );
  const page = await s.list({ kind: 'refunds' });
  assert.deepEqual(
    page.items.map((row) => [row.id, row.what, row.state, row.party.handle]),
    [
      [refundId, 'tip', 'asked', 'ada'],
      [proRefund, 'pro', 'failed', 'tobi'],
    ],
  );
  assert.deepEqual(page.head, {
    amountMinor: '465000',
    count: 1,
    checking: 0,
    failed: 0,
  });
  assert.deepEqual(ids(await s.list({ kind: 'refunds', what: 'pro' })), [
    proRefund,
  ]);
  assert.deepEqual(ids(await s.list({ kind: 'refunds', q: '@tobi' })), [
    proRefund,
  ]);
  const detail = await readOpsTransaction(s.db, {
    kind: 'refunds',
    id: refundId,
    now: new Date(),
  });
  assert.equal(detail.ofId, tip.tipId);
  assert.equal(detail.ofAmountMinor, '500000');
  assert.equal(detail.amountMinor, '465000');
  assert.equal(detail.keptMinor, '35000');
  assert.equal(detail.reason, 'Paid twice by mistake.');
  assert.equal(detail.askedBy, 's•••@example.com');
  assert.equal(detail.approvedBy, null);
});

/** One Pro payment, as its rows are written. */
async function pro(
  s,
  {
    profileId = null,
    businessId = null,
    status = 'PAID',
    method = 'card',
    endsInDays = 30,
    at = new Date(),
  } = {},
) {
  const id = randomUUID();
  await s.sql(
    `INSERT INTO pro_purchases (id, profile_id, business_id, method, price_id, amount_minor, currency,
       status, provider, provider_reference, idempotency_key, fingerprint, paid_at, created_at, bought_by)
     SELECT $1, $2, $3, $4, (SELECT id FROM pro_prices WHERE plan = $5 ORDER BY created_at DESC LIMIT 1),
            500000, 'NGN', $6, 'mock', $7, $8, 'x', $9, $10, $11`,
    [
      id,
      profileId,
      businessId,
      method,
      businessId ? 'business' : 'personal',
      status,
      `mock_pro_${randomUUID()}`,
      randomUUID(),
      status === 'PAID' ? at : null,
      at,
      businessId ? ADA.userId : null,
    ],
  );
  if (status === 'PAID') {
    const ends = new Date(Date.now() + endsInDays * DAY);
    await s.sql(
      `INSERT INTO pro_periods (id, profile_id, business_id, purchase_id, starts_at, ends_at,
         grace_ends_at, status, paid_by, amount_minor, currency)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 500000, 'NGN')`,
      [
        randomUUID(),
        profileId,
        businessId,
        id,
        new Date(ends.getTime() - 30 * DAY),
        ends,
        new Date(ends.getTime() + 3 * DAY),
        endsInDays > 0 ? 'ACTIVE' : 'ENDED',
        method,
      ],
    );
  }
  return id;
}

test('Pro payments: whose, which plan, and when the month ends', async (t) => {
  const s = await setup(t);
  const { businessId } = await seedBusiness(s);
  const mine = await pro(s, { profileId: ADA.id, endsInDays: 5 });
  const ended = await pro(s, {
    profileId: TOBI.id,
    endsInDays: -4,
    method: 'saved_card',
    at: new Date(Date.now() - 34 * DAY),
  });
  const business = await pro(s, { businessId, method: 'bank_transfer' });
  const failed = await pro(s, {
    profileId: ADA.id,
    status: 'FAILED',
    method: 'saved_card',
  });
  const page = await s.list({ kind: 'pro' });
  assert.equal(page.total, 4);
  const by = Object.fromEntries(page.items.map((row) => [row.id, row]));
  assert.deepEqual(by[business].party, {
    kind: 'business',
    name: 'The Yellow Chilli',
    handle: null,
    money: { businessId },
  });
  assert.equal(by[mine].method, 'card');
  // A failed renewal shows when the month they are on ends.
  assert.equal(by[failed].endsAt, by[mine].endsAt);
  assert.equal(by[failed].state, 'failed');
  const only = async (query) => ids(await s.list({ kind: 'pro', ...query }));
  assert.deepEqual(await only({ plan: 'business' }), [business]);
  assert.deepEqual(
    (await only({ ends: 'soon' })).sort(),
    [mine, failed].sort(),
  );
  assert.deepEqual(await only({ ends: 'ended' }), [ended]);
  assert.deepEqual(await only({ status: 'failed' }), [failed]);
  assert.equal(page.head.amountMinor, '1000000');
  assert.equal(page.head.count, 2);
  assert.equal(page.head.failed, 1);
});

test('a Pro payment says whether it can be refunded, as the refund itself would answer', async (t) => {
  const s = await setup(t);
  const { businessId } = await seedBusiness(s);
  const now = new Date();
  const refundable = async (id) =>
    (await readOpsTransaction(s.db, { kind: 'pro', id, now })).refundable;
  const switchTo = async (on) => {
    await s.pool.query(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('pro_refunds', $1, 'default', now(), 'Test')
         ON CONFLICT (key) DO UPDATE SET enabled = $1`,
      [on],
    );
    invalidateFeatureSwitches();
  };
  const card = await pro(s, { profileId: ADA.id });
  // Our payment partner's record of the charge: what a refund gives back.
  await s.sql(
    `UPDATE pro_purchases SET charge_reference = 'mock_charge' WHERE id = $1`,
    [card],
  );
  const transfer = await pro(s, { businessId, method: 'bank_transfer' });
  const failed = await pro(s, { profileId: TOBI.id, status: 'FAILED' });
  await switchTo(true);
  assert.equal(await refundable(card), true);
  assert.equal(await refundable(transfer), false);
  assert.equal(await refundable(failed), false);
  // Switched off, nothing can be, so nothing is offered.
  await switchTo(false);
  assert.equal(await refundable(card), false);
});

test('one tip in full: TipMe’s fee, what they get, the end of its reference and what happened', async (t) => {
  const s = await setup(t);
  const tip = await s.paid('ada', 500_000n);
  const detail = await readOpsTransaction(s.db, {
    kind: 'tips',
    id: tip.tipId,
    now: new Date(),
  });
  assert.equal(detail.feeMinor, '35000');
  assert.equal(detail.netMinor, '465000');
  assert.equal(detail.appFeeMinor, '0');
  assert.equal(detail.businessShare, null);
  assert.equal(detail.collection, 'direct');
  assert.equal(detail.arriving, null);
  assert.equal(detail.fromAbroad, false);
  assert.equal(detail.referenceTail, tip.reference.slice(-6).toUpperCase());
  assert.deepEqual(
    detail.steps.map((step) => step.what),
    ['started', 'paid', 'added'],
  );
});

test('one withdrawal in full, and nothing for an id that is another kind', async (t) => {
  const s = await setup(t);
  const tip = await s.paid('ada', 5_000_000n);
  await s.bank(ADA.id);
  const asked = await requestWithdrawal(s.db, {
    profileId: ADA.id,
    amountMinor: 200_000n,
    currency: 'NGN',
    idempotencyKey: randomUUID(),
    providers: { active: reader, withdrawOnly: [] },
  });
  const detail = await readOpsTransaction(s.db, {
    kind: 'withdrawals',
    id: asked.payoutId,
    now: new Date(),
  });
  assert.equal(detail.amountMinor, '195000');
  assert.equal(detail.state, 'waiting');
  assert.equal(detail.feeMinor, '5000');
  assert.equal(detail.feePaidBy, 'user');
  assert.deepEqual(
    detail.steps.map((step) => step.what),
    ['asked'],
  );
  for (const [kind, id] of [
    ['withdrawals', tip.tipId],
    ['tips', asked.payoutId],
    ['refunds', tip.tipId],
    ['pro', tip.tipId],
  ])
    assert.equal(
      await readOpsTransaction(s.db, { kind, id, now: new Date() }),
      null,
    );
});

test('the query takes only what each list has', () => {
  const bad = [
    { kind: 'moves' },
    { kind: 'tips', who: 'person' },
    { kind: 'withdrawals', method: 'card' },
    { kind: 'tips', perPage: '10' },
    { kind: 'tips', from: 'yesterday' },
    {},
  ];
  for (const query of bad)
    assert.equal(opsTransactionsQuerySchema.safeParse(query).success, false);
});
