import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  apiBalanceOf,
  apiCheckoutIntentKey,
  apiCheckoutPage,
  apiPayoutsByIds,
  apiTipsByIds,
  balanceOf,
  claimApiCheckout,
  createApiCheckout,
  createApiKey,
  createPaymentIntent,
  createQuote,
  createTestCheckout,
  decideTestCheckout,
  findApiCheckout,
  findApiEvent,
  findApiKeyByHash,
  findApiTip,
  findTestEvent,
  findTestTip,
  hashApiKey,
  listApiEvents,
  listApiPayouts,
  listApiTips,
  listTestEvents,
  listTestTips,
  markAttemptInitiated,
  purgeApiEvents,
  recordPayoutOutcome,
  recordProviderEvent,
  reverseTip,
  testAvailableMinor,
  testCheckoutPage,
} from '../../dist/index.js';
import { createPayout } from '../../dist/test-support.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Public developer API step 4 (reads): live events recorded where money becomes final, in the same
// transaction and never failing it; live reads of tips, balance, payouts and events; test reads of
// the test tables only. Pretend partner only.

const RETURN = 'https://shop.example.com/done';
const TIP = 500_000n;
const ALL_TYPES = [
  'checkout.expired',
  'checkout.paid',
  'tip.paid',
  'tip.refunded',
  'tip.reversed',
  'payout.paid',
  'payout.failed',
];
const LONG_AGO = new Date('2000-01-01T00:00:00Z');

async function setup(t, { liveKey = true } = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const q = (text, values = []) => pool.query(text, values).then((r) => r.rows);
  const [ada] = await q('SELECT user_id FROM profiles WHERE id = $1', [ADA]);
  const [tobi] = await q('SELECT user_id FROM profiles WHERE id = $1', [TOBI]);
  let apiKey = null;
  if (liveKey) {
    const { key } = await createApiKey(db, {
      userId: ada.user_id,
      name: 'Shop',
      mode: 'live',
      kind: 'secret',
      scopes: ['tips:read', 'checkouts:write'],
      returnUrls: [RETURN],
    });
    apiKey = await findApiKeyByHash(db, hashApiKey(key));
  }

  /** A tip on `handle`, paid on the pretend partner's verified event unless `pay` is false. */
  const tipOn = async (handle, { pay = true, quoteId } = {}) => {
    const quote =
      quoteId ??
      (await createQuote(db, { handle, tipMinor: TIP, currency: 'NGN' }))
        .quoteId;
    const intent = await createPaymentIntent(db, {
      quoteId: quote,
      idempotencyKey: randomUUID(),
    });
    const reference = `mock_pay_${randomUUID()}`;
    await markAttemptInitiated(db, {
      attemptId: intent.attemptId,
      provider: 'mock',
      providerReference: reference,
    });
    const succeed = () =>
      recordProviderEvent(db, {
        provider: 'mock',
        providerEventId: `evt_${randomUUID()}`,
        eventType: 'payment.succeeded',
        attemptId: intent.attemptId,
        providerReference: reference,
        amountMinor: TIP,
        currency: 'NGN',
        providerFeeMinor: 10_000n,
        signatureVerified: true,
        payload: {},
      });
    if (pay) await succeed();
    return { tipId: intent.tipId, succeed };
  };
  const events = (type) =>
    q(
      'SELECT type, object_id, user_id, tip_id, payout_id, checkout_id FROM api_events WHERE type = $1',
      [type],
    );
  return { database, db, q, ada, tobi, apiKey, tipOn, events };
}

const payoutOutcome = (db, payoutId, outcome) =>
  recordPayoutOutcome(db, {
    payoutId,
    provider: 'mock',
    providerEventId: randomUUID(),
    providerReference: `out-${payoutId}`,
    outcome,
    signatureVerified: true,
    payload: {},
  });

test('a verified payment records tip.paid once for an account with a live key', async (t) => {
  const { db, ada, tipOn, events } = await setup(t);
  const { tipId, succeed } = await tipOn('ada');
  const [event] = await events('tip.paid');
  assert.equal(event.user_id, ada.user_id);
  assert.equal(event.tip_id, tipId);
  assert.match(event.object_id, /^tip_[0-9A-Za-z]{24}$/);
  // The partner sends it again: nothing new.
  await succeed();
  assert.equal((await events('tip.paid')).length, 1);
  // The same id names the tip in reads.
  const tip = await findApiTip(db, ada.user_id, event.object_id, {
    withMessage: false,
  });
  assert.equal(tip.uuid, tipId);
  assert.equal(tip.status, 'paid');
});

test('no events for an account without a live key, or with only a revoked one', async (t) => {
  const { q, tipOn, events, apiKey } = await setup(t);
  await tipOn('tobi');
  assert.equal((await events('tip.paid')).length, 0);
  await q('UPDATE api_keys SET revoked_at = now() WHERE id = $1', [
    apiKey.uuid,
  ]);
  await tipOn('ada');
  assert.equal((await events('tip.paid')).length, 0);
});

test('a hosted checkout’s tip records tip.paid with the checkout’s tip id, and checkout.paid', async (t) => {
  const { db, ada, apiKey, tipOn, events } = await setup(t);
  const page = await apiCheckoutPage(db, ada.user_id, 'ada');
  const checkout = await createApiCheckout(db, {
    userId: ada.user_id,
    keyUuid: apiKey.uuid,
    profileId: page.profileId,
    amountMinor: TIP,
    supporterName: 'Bola',
    message: null,
    returnUrl: RETURN,
    metadata: {},
    now: new Date(),
  });
  const { quoteId } = await createQuote(db, {
    handle: 'ada',
    tipMinor: TIP,
    currency: 'NGN',
  });
  const { record } = await claimApiCheckout(
    db,
    checkout.publicId,
    quoteId,
    new Date(),
  );
  const intent = await createPaymentIntent(db, {
    quoteId,
    idempotencyKey: apiCheckoutIntentKey(record),
  });
  const reference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await recordProviderEvent(db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: TIP,
    currency: 'NGN',
    providerFeeMinor: 10_000n,
    signatureVerified: true,
    payload: {},
  });
  const paid = await findApiCheckout(db, checkout.publicId);
  assert.equal(paid.status, 'paid');
  const [tipEvent] = await events('tip.paid');
  assert.equal(tipEvent.object_id, paid.tipPublicId);
  const [checkoutEvent] = await events('checkout.paid');
  assert.equal(checkoutEvent.object_id, checkout.publicId);
  assert.equal(checkoutEvent.checkout_id, checkout.uuid);
  const tip = await findApiTip(db, ada.user_id, paid.tipPublicId, {
    withMessage: false,
  });
  assert.equal(tip.uuid, intent.tipId);
  assert.equal(tip.checkoutPublicId, checkout.publicId);
  assert.equal(tip.keyPublicId, apiKey.publicId);
  void tipOn;
});

test('a refund records tip.refunded, a chargeback tip.reversed; the tip’s status follows', async (t) => {
  const { db, ada, tipOn, events } = await setup(t);
  const refunded = await tipOn('ada');
  const charged = await tipOn('ada');
  await db.transaction((tx) =>
    reverseTip(tx, {
      tipId: refunded.tipId,
      partnerReversalId: 'refund.r1',
      refundedMinor: 100_000n,
    }),
  );
  await db.transaction((tx) =>
    reverseTip(tx, {
      tipId: charged.tipId,
      partnerReversalId: 'dispute.d1',
      refundedMinor: TIP,
    }),
  );
  assert.deepEqual(
    (await events('tip.refunded')).map((e) => e.tip_id),
    [refunded.tipId],
  );
  assert.deepEqual(
    (await events('tip.reversed')).map((e) => e.tip_id),
    [charged.tipId],
  );
  const byId = new Map(
    (
      await apiTipsByIds(db, ada.user_id, [refunded.tipId, charged.tipId], {
        withMessage: false,
      })
    ).map((tip) => [tip.uuid, tip.status]),
  );
  assert.equal(byId.get(refunded.tipId), 'refunded');
  assert.equal(byId.get(charged.tipId), 'reversed');
});

test('payout.paid and payout.failed for a person with a live key; reads show the payouts', async (t) => {
  const { db, ada, tipOn, events } = await setup(t);
  const one = await tipOn('ada');
  const two = await tipOn('ada');
  const paid = await createPayout(db, {
    profileId: ADA,
    tipIds: [one.tipId],
    idempotencyKey: randomUUID(),
  });
  await payoutOutcome(db, paid.payoutId, 'paid');
  const failed = await createPayout(db, {
    profileId: ADA,
    tipIds: [two.tipId],
    idempotencyKey: randomUUID(),
  });
  await payoutOutcome(db, failed.payoutId, 'failed');
  const [paidEvent] = await events('payout.paid');
  const [failedEvent] = await events('payout.failed');
  assert.equal(paidEvent.payout_id, paid.payoutId);
  assert.equal(failedEvent.payout_id, failed.payoutId);
  assert.match(paidEvent.object_id, /^po_[0-9A-Za-z]{24}$/);

  const page = await listApiPayouts(db, ada.user_id, { limit: 1 });
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].uuid, failed.payoutId);
  assert.equal(page.items[0].status, 'failed');
  const next = await listApiPayouts(db, ada.user_id, {
    limit: 1,
    cursor: page.nextCursor,
  });
  assert.equal(next.items[0].uuid, paid.payoutId);
  assert.equal(next.items[0].publicId, paidEvent.object_id);
  assert.equal(next.items[0].status, 'paid');
  assert.ok(next.items[0].paidAt instanceof Date);
  assert.equal(next.nextCursor, null);
  // Someone else's payout as a cursor is refused.
  assert.equal(
    await listApiPayouts(db, randomUUID(), {
      limit: 1,
      cursor: paidEvent.object_id,
    }),
    null,
  );
  assert.equal(
    (await apiPayoutsByIds(db, ada.user_id, [paid.payoutId]))[0].amountMinor,
    paid.amountMinor,
  );
});

test('a failure to record an event is logged and never fails the payment it follows', async (t) => {
  const { q, tipOn, events } = await setup(t);
  const warn = t.mock.method(console, 'warn', () => {});
  await q(`CREATE OR REPLACE FUNCTION api_events_refuse() RETURNS trigger AS $$
           BEGIN RAISE EXCEPTION 'refused for the test'; END $$ LANGUAGE plpgsql`);
  await q('DROP TRIGGER IF EXISTS api_events_refuse ON api_events');
  await q(`CREATE TRIGGER api_events_refuse BEFORE INSERT ON api_events
           FOR EACH ROW EXECUTE FUNCTION api_events_refuse()`);
  try {
    const { tipId } = await tipOn('ada');
    const [tip] = await q('SELECT status FROM tips WHERE id = $1', [tipId]);
    assert.equal(tip.status, 'SUCCEEDED');
    const [posting] = await q(
      `SELECT count(*)::int AS n FROM ledger_transactions WHERE tip_id = $1 AND operation_type = 'payment'`,
      [tipId],
    );
    assert.equal(posting.n, 1);
    assert.equal((await events('tip.paid')).length, 0);
    // Logged once, with the type, the tip's id and the database error code; no message.
    const logged = warn.mock.calls
      .map((c) => c.arguments)
      .filter(([text]) => text === '[api-events] not recorded');
    assert.deepEqual(logged, [
      [
        '[api-events] not recorded',
        { type: 'tip.paid', objectId: tipId, code: 'P0001' },
      ],
    ]);
  } finally {
    await q('DROP TRIGGER IF EXISTS api_events_refuse ON api_events');
    await q('DROP FUNCTION IF EXISTS api_events_refuse()');
  }
});

test('tips: newest first, paged by id, only the account’s own paid tips, messages on request', async (t) => {
  const { db, q, ada, tobi, tipOn } = await setup(t);
  const first = await tipOn('ada');
  const second = await tipOn('ada');
  await tipOn('ada', { pay: false });
  await tipOn('tobi');
  await q(
    `INSERT INTO tip_messages (tip_id, body) VALUES ($1, 'Lovely stream'), ($2, 'Hidden note')`,
    [first.tipId, second.tipId],
  );
  await q(`INSERT INTO message_flags (tip_id, hidden_at) VALUES ($1, now())`, [
    second.tipId,
  ]);
  const page = await listApiTips(db, ada.user_id, {
    limit: 1,
    withMessage: true,
  });
  assert.deepEqual(
    page.items.map((tip) => tip.uuid),
    [second.tipId],
  );
  assert.equal(page.items[0].message, null);
  const next = await listApiTips(db, ada.user_id, {
    limit: 1,
    cursor: page.nextCursor,
    withMessage: true,
  });
  assert.deepEqual(
    next.items.map((tip) => tip.uuid),
    [first.tipId],
  );
  assert.equal(next.items[0].message, 'Lovely stream');
  assert.equal(next.nextCursor, null);
  const tip = next.items[0];
  assert.equal(tip.amountMinor, TIP);
  assert.equal(tip.amountMinor, tip.feeMinor + tip.shareMinor + tip.netMinor);
  assert.equal(tip.handle, 'ada');
  assert.equal(tip.checkoutPublicId, null);
  // Without the scope's flag, no message is read.
  const plain = await listApiTips(db, ada.user_id, {
    limit: 5,
    withMessage: false,
  });
  assert.equal(plain.items.length, 2);
  assert.ok(plain.items.every((item) => item.message === null));
  // Another account: none of Ada's, and her ids are refused as its cursor or lookup.
  const tobis = await listApiTips(db, tobi.user_id, {
    limit: 5,
    withMessage: false,
  });
  assert.equal(tobis.items.length, 1);
  assert.equal(
    await listApiTips(db, tobi.user_id, {
      limit: 5,
      cursor: tip.publicId,
      withMessage: false,
    }),
    null,
  );
  assert.equal(
    await findApiTip(db, tobi.user_id, tip.publicId, { withMessage: false }),
    null,
  );
});

test('balance is today’s balance in the API’s words', async (t) => {
  const { db, database, ada, tipOn } = await setup(t);
  const { pool } = database;
  const { tipId } = await tipOn('ada');
  // G1 item 3: `held` counts what a dispute holds, as the dashboard's On hold does. A dispute on
  // the tip holds ₦10 of the balance (raw: the row as the partner's events leave it).
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(
      `INSERT INTO disputes (id, provider, partner_dispute_id, tip_id, amount_minor, currency,
              status, held_minor, last_event_at)
       VALUES (gen_random_uuid(), 'mock', $1, $2, 1000, 'NGN', 'open', 1000, now())`,
      [`dsp_${randomUUID()}`, tipId],
    );
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  const balance = await apiBalanceOf(db, ada.user_id);
  const today = await balanceOf(db, ADA);
  assert.equal(today.disputeHeldMinor, 1000n);
  assert.equal(balance.availableMinor, today.availableMinor);
  assert.equal(
    balance.waitingMinor,
    today.confirmingMinor + today.onItsWayMinor,
  );
  // Everything the dashboard shows under On hold (or kept for them), each counted once.
  assert.equal(
    balance.heldMinor,
    today.keptMinor +
      today.refundHeldMinor +
      today.refundReservedMinor +
      today.disputeHeldMinor,
  );
  assert.equal(balance.heldMinor, 1000n);
  assert.deepEqual(await apiBalanceOf(db, randomUUID()), {
    availableMinor: 0n,
    waitingMinor: 0n,
    heldMinor: 0n,
  });
});

test('events: by type, newest first, paged, 30 days, and purged after', async (t) => {
  const { db, q, ada, tipOn } = await setup(t);
  await tipOn('ada');
  await tipOn('ada');
  const all = await listApiEvents(db, ada.user_id, {
    types: ALL_TYPES,
    since: LONG_AGO,
    limit: 1,
  });
  assert.equal(all.items.length, 1);
  const rest = await listApiEvents(db, ada.user_id, {
    types: ALL_TYPES,
    since: LONG_AGO,
    limit: 5,
    cursor: all.nextCursor,
  });
  assert.equal(rest.items.length, 1);
  assert.notEqual(rest.items[0].publicId, all.items[0].publicId);
  assert.equal(rest.nextCursor, null);
  // Types the key can't read are left out.
  const none = await listApiEvents(db, ada.user_id, {
    types: ['payout.paid'],
    since: LONG_AGO,
    limit: 5,
  });
  assert.equal(none.items.length, 0);
  assert.equal(
    await findApiEvent(db, ada.user_id, all.items[0].publicId, {
      types: ['payout.paid'],
      since: LONG_AGO,
    }),
    null,
  );
  assert.equal(
    (
      await findApiEvent(db, ada.user_id, all.items[0].publicId, {
        types: ALL_TYPES,
        since: LONG_AGO,
      })
    ).type,
    'tip.paid',
  );
  // Another account sees none of them.
  assert.equal(
    await findApiEvent(db, randomUUID(), all.items[0].publicId, {
      types: ALL_TYPES,
      since: LONG_AGO,
    }),
    null,
  );
  // Older than 30 days: not shown, then purged.
  await q(
    `UPDATE api_events SET created_at = now() - interval '31 days' WHERE public_id = $1`,
    [rest.items[0].publicId],
  );
  const recent = await listApiEvents(db, ada.user_id, {
    types: ALL_TYPES,
    since: new Date(Date.now() - 30 * 86_400_000),
    limit: 5,
  });
  assert.equal(recent.items.length, 1);
  // Not yet fanned out to webhooks (step 5): kept, however old, so a stuck fan-out loses nothing.
  assert.equal(
    await purgeApiEvents(db, new Date(Date.now() - 30 * 86_400_000)),
    0,
  );
  await q(`UPDATE api_events SET fanned_out_at = now() WHERE public_id = $1`, [
    rest.items[0].publicId,
  ]);
  assert.equal(
    await purgeApiEvents(db, new Date(Date.now() - 30 * 86_400_000)),
    1,
  );
  const [left] = await q('SELECT count(*)::int AS n FROM api_events');
  assert.equal(left.n, 1);
});

test('test mode: a paid test checkout records tip.paid and checkout.paid; reads see test rows only', async (t) => {
  const { db, ada, tobi, tipOn } = await setup(t);
  await tipOn('ada'); // a live tip, which test reads never see
  const { key } = await createApiKey(db, {
    userId: ada.user_id,
    name: 'Test',
    mode: 'test',
    kind: 'secret',
    scopes: ['tips:read'],
  });
  const testKey = await findApiKeyByHash(db, hashApiKey(key));
  const page = await testCheckoutPage(db, ada.user_id, 'ada');
  const make = () =>
    createTestCheckout(db, {
      userId: ada.user_id,
      keyUuid: testKey.uuid,
      profileId: page.profileId,
      amountMinor: TIP,
      supporterName: 'Bola',
      message: 'Test note',
      returnUrl: null,
      metadata: {},
      now: new Date(),
    });
  const one = await decideTestCheckout(db, (await make()).publicId, 'pay');
  const two = await decideTestCheckout(db, (await make()).publicId, 'pay');
  const tips = await listTestTips(db, ada.user_id, {
    limit: 1,
    withMessage: false,
  });
  assert.deepEqual(
    tips.items.map((tip) => tip.publicId),
    [two.tipPublicId],
  );
  assert.equal(tips.items[0].message, null);
  assert.equal(tips.items[0].keyPublicId, testKey.publicId);
  const more = await listTestTips(db, ada.user_id, {
    limit: 1,
    cursor: tips.nextCursor,
    withMessage: true,
  });
  assert.deepEqual(
    more.items.map((tip) => tip.publicId),
    [one.tipPublicId],
  );
  assert.equal(more.items[0].message, 'Test note');
  assert.equal(
    (
      await findTestTip(db, ada.user_id, one.tipPublicId, {
        withMessage: false,
      })
    ).checkoutPublicId,
    one.publicId,
  );
  assert.equal(
    await findTestTip(db, tobi.user_id, one.tipPublicId, {
      withMessage: false,
    }),
    null,
  );
  assert.equal(
    await listTestTips(db, tobi.user_id, {
      limit: 1,
      cursor: one.tipPublicId,
      withMessage: false,
    }),
    null,
  );
  const fee = more.items[0].feeMinor;
  assert.equal(more.items[0].netMinor, TIP - fee);
  assert.equal(await testAvailableMinor(db, ada.user_id), 2n * (TIP - fee));

  const events = await listTestEvents(db, ada.user_id, {
    types: ALL_TYPES,
    since: LONG_AGO,
    limit: 10,
  });
  assert.deepEqual(events.items.map((event) => event.type).sort(), [
    'checkout.paid',
    'checkout.paid',
    'tip.paid',
    'tip.paid',
  ]);
  assert.equal(
    (
      await findTestEvent(db, ada.user_id, events.items[0].publicId, {
        types: ALL_TYPES,
        since: LONG_AGO,
      })
    ).publicId,
    events.items[0].publicId,
  );
  // The live events list never holds a test event, and the test list never a live one.
  const live = await listApiEvents(db, ada.user_id, {
    types: ALL_TYPES,
    since: LONG_AGO,
    limit: 10,
  });
  assert.deepEqual(
    live.items.map((event) => event.type),
    ['tip.paid'],
  );
  assert.equal(
    await findTestEvent(db, ada.user_id, live.items[0].publicId, {
      types: ALL_TYPES,
      since: LONG_AGO,
    }),
    null,
  );
});
