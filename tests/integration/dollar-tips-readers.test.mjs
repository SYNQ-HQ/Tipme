import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  dollarSetup,
  newDollarTip,
  openForDollars,
  paidDollarTip,
  SETTINGS,
  storeSettings,
  webhooks,
} from './dollar-tips-support.mjs';
import {
  browserHeaders,
  opsSignIn,
  setSwitch,
  startStack,
  WEB,
} from './helpers.mjs';

/*
 * Tips from abroad (ADR-0018), what each reader shows: the supporter their dollars, the creator naira
 * and only that it came from abroad, staff both. A naira tip reads exactly as before.
 */

const [ADA, TOBI] = ops.DEMO_PROFILES;
const CHARGE = {
  currency: 'USD',
  tipMinor: '1000',
  cardFeeMinor: '116',
  totalMinor: '1116',
};

let database;
let stack;
let setup;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
});
after(async () => {
  await stack?.stop();
  await database.close();
});
beforeEach(async () => {
  await openForDollars(database);
  await ops.ensureOwnerRole(database.db);
  setup = dollarSetup(database);
});

/** A naira tip to the same page, paid. */
async function nairaTip(amountMinor = '200000') {
  const quote = await setup.checkout.quote({
    handle: 'tobi',
    amountMinor,
    currency: 'NGN',
  });
  const { tipId } = await setup.checkout.createIntent(
    { quoteId: quote.quoteId },
    randomUUID(),
  );
  await setup.checkout.openPayment(tipId, 'embedded');
  const [attempt] = await q(
    `SELECT a.id, a.provider_reference AS reference FROM payment_attempts a
       JOIN tips t ON t.intent_id = a.intent_id WHERE t.id = $1`,
    [tipId],
  );
  const paid = {
    amountMinor: BigInt(quote.payerTotalMinor),
    currency: 'NGN',
    feeMinor: 3000n,
    chargeReference: `ch_${randomUUID().slice(0, 8)}`,
  };
  const outcome = await webhooks(database).applyBachs(
    {
      kind: 'payment',
      eventId: `evt_${randomUUID()}`,
      eventType: 'collection.succeeded',
      scope: 'platform',
      providerReference: attempt.reference,
      operationReference: attempt.id,
      accountReference: null,
      status: 'pending',
      feePaidBy: 'unknown',
      ...paid,
    },
    {
      environment: 'sandbox',
      verifyTransaction: async () => ({
        status: 'succeeded',
        feePaidBy: 'platform',
        method: 'NGN_CARD',
        ...paid,
      }),
    },
  );
  assert.equal(outcome, 'confirmed');
  return tipId;
}
const exchange = (tip, exchangedAt = new Date()) =>
  ops.recordDollarExchange(database.db, {
    provider: 'bachs',
    environment: 'sandbox',
    reference: 'fx_readers',
    tips: [{ tipId: tip.tipId, dollarsMinor: 1000n }],
    dollarsMinor: 1000n,
    nairaMinor: 1_485_000n,
    exchangedAt,
    now: new Date(),
  });
/** A $9.50 refund of the tip, asked and paid. */
async function refunded(tip) {
  await setSwitch(database.pool, 'tip_refunds', true);
  const [{ id: staffId }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`readers.${randomUUID().slice(0, 8)}@example.com`],
  );
  const now = new Date();
  await database.db.transaction((tx) =>
    ops.askTipRefund(tx, {
      tipId: tip.tipId,
      staffUserId: staffId,
      approvedBy: null,
      reason: 'The supporter paid twice.',
      now,
    }),
  );
  await ops.sendTipRefunds(database.db, {
    providerName: 'bachs',
    now,
    provider: {
      name: 'bachs-sandbox',
      environment: 'sandbox',
      verifyTransaction: async () => ({ method: 'USD_CARD' }),
      platformBalances: async () => [
        { currency: 'USD', availableMinor: 100_000n },
      ],
      refundPlatformCharge: async () => ({
        refundReference: 'rf_1',
        status: 'processing',
      }),
    },
  });
  const [refund] = await q(`SELECT id FROM tip_refunds WHERE tip_id = $1`, [
    tip.tipId,
  ]);
  const outcome = await webhooks(database).applyBachs(
    {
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
    },
    { environment: 'sandbox' },
  );
  assert.equal(outcome, 'tip_refund_refunded');
}
const status = (tipId) => ops.tipStatusView(database.db, tipId, new Date(), {});
const profile = async (handle) =>
  (await (await fetch(`${stack.api}/v1/profiles/${handle}`)).json()).data;

test('the status says what the card was charged, before and after paying, and what came back', async () => {
  const waiting = await newDollarTip(setup.checkout);
  assert.deepEqual((await status(waiting.tipId)).charge, CHARGE);
  const tip = await paidDollarTip(database, setup);
  const paid = await status(tip.tipId);
  assert.equal(paid.state, 'paid');
  assert.deepEqual([paid.amountMinor, paid.currency], ['1485000', 'NGN']);
  assert.deepEqual(paid.charge, CHARGE);
  await refunded(tip);
  const after = await status(tip.tipId);
  // Naira stay naira, and the dollars are said beside them, never in their place.
  assert.deepEqual(after.refund, { refundedMinor: '1410750' });
  assert.deepEqual(after.charge, { ...CHARGE, refundedMinor: '950' });
  assert.equal('charge' in (await status(await nairaTip())), false);
});

test('the creator sees naira and that it came from abroad: no rate, no dollars', async () => {
  const naira = await nairaTip();
  const before = await ops.myTipTotals(database.db, TOBI.id);
  assert.equal('abroadCount' in before || 'hasAbroad' in before, false);
  const tip = await paidDollarTip(database, setup);
  const { items } = await ops.listMyTips(database.db, TOBI.id, {});
  const row = (id) => items.find((i) => i.tipId === id);
  assert.equal(items.length, 2);
  assert.equal(row(tip.tipId).fromAbroad, true);
  assert.equal(row(tip.tipId).grossMinor, '1485000');
  assert.equal(row(tip.tipId).netMinor, '1410750');
  assert.equal('fromAbroad' in row(naira), false);
  const only = await ops.listMyTips(database.db, TOBI.id, { from: 'abroad' });
  assert.deepEqual(
    only.items.map((i) => i.tipId),
    [tip.tipId],
  );
  const totals = await ops.myTipTotals(database.db, TOBI.id);
  assert.deepEqual([totals.abroadCount, totals.hasAbroad], [1, true]);
  assert.equal(totals.currency, 'NGN');
  assert.equal(totals.paidTipCount, 2);
  const detail = await ops.myTipDetail(database.db, TOBI.id, tip.tipId);
  assert.equal(detail.fromAbroad, true);
  assert.equal(detail.currency, 'NGN');
  assert.equal(detail.netMinor, '1410750');
  assert.equal(
    'fromAbroad' in (await ops.myTipDetail(database.db, TOBI.id, naira)),
    false,
  );
  // Nothing they are sent holds a dollar amount or the rate.
  assert.doesNotMatch(
    JSON.stringify([row(tip.tipId), detail]),
    /USD|"1000"|"1116"|"116"|148500"/,
  );
  // Another creator has none.
  assert.equal(
    'hasAbroad' in (await ops.myTipTotals(database.db, ADA.id)),
    false,
  );
});

test('the tips list takes from=abroad and refuses anything else', async () => {
  const tip = await paidDollarTip(database, setup);
  await nairaTip();
  const phone = `+23486${String(Date.now()).slice(-8)}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  await q(
    `UPDATE profiles SET user_id = (SELECT id FROM users WHERE phone_e164 = $2) WHERE id = $1`,
    [TOBI.id, phone],
  );
  const list = (query) =>
    fetch(`${stack.api}/v1/me/tips${query}`, {
      headers: browserHeaders(session.cookie),
    });
  const { data } = await (await list('?from=abroad')).json();
  assert.deepEqual(
    data.items.map((i) => i.tipId),
    [tip.tipId],
  );
  assert.equal((await list('?from=mars')).status, 400);
  assert.equal((await (await list('')).json()).data.items.length, 2);
});

test('a page offers dollars only while a tip in dollars could be quoted there', async () => {
  // The smallest tip, twice it and five times it.
  const OFFER = { minMinor: '500', amountsMinor: ['500', '1000', '2500'] };
  assert.deepEqual((await profile('tobi')).dollars, OFFER);
  // Tips Ada collects herself never reach TipMe's account, so they can't be in dollars.
  await q(`UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`, [
    ADA.id,
  ]);
  assert.equal('dollars' in (await profile('ada')), false);
  for (const key of [
    'dollar_tips',
    'own_checkout',
    'public_redesign',
    'live_payments',
  ]) {
    await setSwitch(database.pool, key, false);
    assert.equal('dollars' in (await profile('tobi')), false, key);
    await setSwitch(database.pool, key, true);
  }
  assert.deepEqual((await profile('tobi')).dollars, OFFER);
  // The settings in force decide, read on each view.
  await storeSettings(database, { minMinor: '700' });
  assert.deepEqual((await profile('tobi')).dollars.amountsMinor, [
    '700',
    '1400',
    '3500',
  ]);
});

test('no settings stored: no page offers dollars', async () => {
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  const page = await profile('ada');
  assert.equal(page.handle, 'ada');
  assert.equal('dollars' in page, false);
});

test('staff see the dollars of one tip, the rate it had and its exchange', async () => {
  const session = await opsSignIn(
    stack.api,
    database.db,
    `+23487${String(Date.now()).slice(-8)}`,
  );
  const read = async (tipId, path = 'dollars') => {
    const response = await fetch(`${stack.api}/v1/ops/tips/${tipId}/${path}`, {
      headers: browserHeaders(session.cookie),
    });
    return { status: response.status, data: (await response.json()).data };
  };
  const tip = await paidDollarTip(database, setup);
  const seen = {
    charge: CHARGE,
    rateMinor: '148500',
    readingMinor: '148500',
    exchangedAt: null,
    exchangeReference: null,
    returnedMinor: '0',
  };
  assert.deepEqual(await read(tip.tipId), { status: 200, data: seen });
  const exchangedAt = new Date();
  await exchange(tip, exchangedAt);
  assert.deepEqual((await read(tip.tipId)).data, {
    ...seen,
    exchangedAt: exchangedAt.toISOString(),
    exchangeReference: 'fx_readers',
  });
  await setSwitch(database.pool, 'tip_refunds', true);
  // What a refund would give back, in the currency it goes back in.
  const facts = (await read(tip.tipId, 'refund')).data;
  assert.equal(facts.currency, 'NGN');
  assert.deepEqual(facts.dollars, { refundMinor: '950', unbookedMinor: '0' });
  const naira = await nairaTip();
  assert.deepEqual(await read(naira), { status: 200, data: null });
  assert.equal('dollars' in (await read(naira, 'refund')).data, false);
  assert.equal((await read(randomUUID())).status, 404);
  assert.equal((await read('nonsense')).status, 404);
  const other = await paidDollarTip(database, setup);
  await refunded(other);
  assert.equal((await read(other.tipId)).data.returnedMinor, '950');
  // Ops doesn't show itself to anyone who isn't staff.
  const stranger = await fetch(`${stack.api}/v1/ops/tips/${tip.tipId}/dollars`);
  assert.equal(stranger.status, 404);
  assert.doesNotMatch(await stranger.text(), /1116/);
});

test('staff see a dollar dispute in dollars, beside the naira at stake', async () => {
  const tip = await paidDollarTip(database, setup);
  await webhooks(database).applyBachs(
    {
      kind: 'dispute',
      eventId: `evt_${randomUUID()}`,
      eventType: 'dispute.created',
      scope: 'platform',
      partnerDisputeId: 'dp_readers',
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
    },
    { environment: 'sandbox' },
  );
  const [dispute] = await ops.collectDisputesForStaff(database.db);
  assert.deepEqual(
    [dispute.amountMinor, dispute.currency, dispute.dollarMinor],
    ['1410750', 'NGN', '1116'],
  );
});

test('staff read and change the settings; the rate is shown, never taken', async () => {
  const session = await opsSignIn(
    stack.api,
    database.db,
    `+23488${String(Date.now()).slice(-8)}`,
  );
  const url = `${stack.api}/v1/ops/dollar-tips`;
  const headers = browserHeaders(session.cookie);
  const read = async () => (await (await fetch(url, { headers })).json()).data;
  const first = await read();
  assert.equal(first.current.cardRateBps, 650);
  assert.equal(first.current.minMinor, '500');
  assert.equal(first.history.length, 1);
  assert.equal(first.waitingRequestId, null);
  assert.equal(first.switchOn, true);
  assert.equal(first.latestRate, null);
  await newDollarTip(setup.checkout);
  const { latestRate } = await read();
  assert.deepEqual([latestRate.rateMinor, latestRate.used], ['148500', true]);
  const change = (body) =>
    fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const body = {
    ...SETTINGS,
    cushionBps: 100,
    reason: 'The cushion the owner chose',
  };
  assert.equal((await change({ ...body, rateMinor: '148500' })).status, 400);
  const done = await change(body);
  assert.equal(done.status, 200);
  const { data } = await done.json();
  // The only person who can approve it: done alone, and told to the team.
  assert.equal(data.actedAlone, true);
  assert.equal(data.current.cushionBps, 100);
  assert.equal(data.history.length, 2);
  // Someone without the permission reads nothing.
  await q(`INSERT INTO roles (id, name) VALUES ('no_fees', 'No fees')`);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT 'no_fees', permission FROM role_permissions
      WHERE role_id = 'owner' AND permission <> 'fees.manage'`,
  );
  await q(`UPDATE staff SET role_id = 'no_fees'`);
  const refused = await fetch(url, { headers });
  assert.equal(refused.status, 403);
});

/** Every sum a creator or staff read of Tobi's tips, without ids or times. */
async function sums() {
  const now = new Date();
  const { db } = database;
  const {
    abroadCount,
    hasAbroad = false,
    ...totals
  } = await ops.myTipTotals(db, TOBI.id, now);
  assert.equal(hasAbroad, abroadCount !== undefined);
  const { csv } = await ops.exportMyTipsCsv(db, TOBI.id);
  // Its moments are not sums, and the worker beside this test adds the first tip's when it gets there.
  const { moments: _moments, ...report } = await ops.buildWeeklyReport(
    db,
    TOBI.id,
    ops.isoWeekOf(now),
  );
  return {
    totals,
    // Who, the three amounts and the state: not the time or the reference.
    csv: csv.split('\n')[1].split(',').slice(1, 6),
    earnings: await ops.earningsSummary(db, TOBI.id, now),
    week: await ops.earningsPeriod(db, TOBI.id, { period: 'week', now }),
    figures: await ops.earningsFigures(db, TOBI.id, {
      unit: 'week',
      basis: 'free',
      now,
    }),
    report,
    savings: await ops.proSavings(db, {
      profileId: TOBI.id,
      basis: 'free',
      now,
    }),
    tipVolume: (await ops.healthMetrics(db, { now, includeStaff: true })).money,
  };
}

test('every sum of tips reads a $10 tip as a naira tip of what it is worth: cents are never added to kobo', async () => {
  await nairaTip('1485000');
  const naira = await sums();
  assert.equal(naira.totals.receivedNetMinor, '1410750');
  await openForDollars(database);
  const tip = await paidDollarTip(database, setup);
  assert.deepEqual(await sums(), naira);
  // The exchange moves money, and changes none of them.
  await exchange(tip);
  assert.deepEqual(await sums(), naira);
});

test('exports and the developer API stay in naira, with nothing new in them', async () => {
  const tip = await paidDollarTip(database, setup);
  const { csv } = await ops.exportMyTipsCsv(database.db, TOBI.id);
  assert.match(csv, /14,?850/);
  assert.doesNotMatch(csv, /USD|\$/);
  // The partner's fee was in dollars, so the naira breakdown names none: not cents, and not zero.
  const { breakdown } = await ops.tipProof(database.db, tip.tipId);
  assert.equal(breakdown.actualProviderFeeMinor, null);
  assert.equal(breakdown.recipientNetMinor, '1410750');
});
