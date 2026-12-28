import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dollarTipHistory,
  dollarTipSettingsInForce,
  setDollarTips,
  setFeatureSwitch,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// Tips from abroad (ADR-0018): the settings are history, stored by staff with a reason, never seeded;
// `dollar_tips` can't go on without them, without TipMe's own payment page, or where real money moves
// while there is no way yet to exchange the dollars.

const SETTINGS = {
  cardRateBps: 650,
  cardFixedMinor: '43',
  minMinor: '500',
  cushionBps: 0,
};

async function start(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (text, values = []) =>
    database.pool.query(text, values).then((result) => result.rows);
  const [{ id: staff }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), 'fx.staff@example.com', now()) RETURNING id`,
  );
  const store = (more = {}) =>
    database.db.transaction((tx) =>
      setDollarTips(tx, {
        ...SETTINGS,
        ...more,
        actorId: staff,
        approvedBy: null,
        reason: 'Test settings',
      }),
    );
  const flip = (key, on, more = {}) =>
    database.db.transaction((tx) =>
      setFeatureSwitch(tx, {
        key,
        on,
        staffUserId: staff,
        approvedBy: null,
        reason: 'Test',
        production: false,
        livePaymentsPossible: false,
        now: new Date(),
        ...more,
      }),
    );
  return { ...database, q, staff, store, flip };
}

test('nothing is set until staff store it, and each set of settings is kept', async (t) => {
  const { db, q, store } = await start(t);
  assert.equal(await dollarTipSettingsInForce(db, new Date()), null);
  await store();
  await store({ cushionBps: 100, minMinor: '700' });
  const now = await dollarTipSettingsInForce(db, new Date());
  assert.deepEqual(
    [now.cardRateBps, now.cardFixedMinor, now.minMinor, now.cushionBps],
    [650, 43n, 700n, 100],
  );
  assert.equal((await dollarTipHistory(db, 10)).length, 2);
  const audits = await q(
    `SELECT reason FROM audit_events WHERE action = 'dollar_tips.changed' ORDER BY created_at`,
  );
  assert.equal(audits.length, 2);
  assert.match(audits[1].reason, /"minMinor":"500".*"minMinor":"700"/);
  for (const change of [
    `UPDATE dollar_tip_settings SET min_minor = 1`,
    `DELETE FROM dollar_tip_settings`,
    `TRUNCATE dollar_tip_settings CASCADE`,
  ])
    await assert.rejects(q(change));
});

test('the same settings can be stored again: that is how staff accept a rate that really jumped', async (t) => {
  const { db, store } = await start(t);
  await store();
  const first = await dollarTipSettingsInForce(db, new Date());
  await store();
  const second = await dollarTipSettingsInForce(db, new Date());
  assert.notEqual(first.id, second.id);
});

test('settings out of range are refused', async (t) => {
  const { store } = await start(t);
  for (const more of [
    { cardRateBps: -1 },
    { cardRateBps: 3001 },
    { cardRateBps: 6.5 },
    { cardFixedMinor: '-1' },
    { cardFixedMinor: '4.3' },
    { cardFixedMinor: 43 },
    { minMinor: '0' },
    { minMinor: '' },
    { cushionBps: 501 },
    { cushionBps: -1 },
  ])
    await assert.rejects(
      store(more),
      { code: 'INVALID_INPUT' },
      JSON.stringify(more),
    );
});

test('dollar_tips goes on only with settings, own_checkout, and no real money', async (t) => {
  const { store, flip } = await start(t);
  await assert.rejects(flip('dollar_tips', true), {
    code: 'DOLLAR_TIPS_NOT_SET',
  });
  await store();
  await assert.rejects(flip('dollar_tips', true), {
    code: 'SWITCH_NEEDS_ANOTHER_ON',
  });
  await flip('own_checkout', true);
  await assert.rejects(
    flip('dollar_tips', true, { livePaymentsPossible: true }),
    { code: 'DOLLAR_EXCHANGE_NOT_READY' },
  );
  // A caller that doesn't say is read as one where real money moves.
  await assert.rejects(
    flip('dollar_tips', true, { livePaymentsPossible: undefined }),
    { code: 'DOLLAR_EXCHANGE_NOT_READY' },
  );
  await flip('dollar_tips', true);
  await assert.rejects(flip('own_checkout', false), {
    code: 'SWITCH_NEEDED_BY_ANOTHER',
  });
  // Off always works, wherever it is.
  await flip('dollar_tips', false, { livePaymentsPossible: true });
  await flip('own_checkout', false);
});

test('a dollar charge is refused unless it is exactly its naira quote at the rate read', async (t) => {
  const { q, store, db } = await start(t);
  await store({ cushionBps: 100 });
  const { id: settingId } = await dollarTipSettingsInForce(db, new Date());
  const reading = async (rate, used = true) =>
    (
      await q(
        `INSERT INTO dollar_rate_readings (id, provider, environment, rate_minor, used, read_at)
         VALUES (gen_random_uuid(), 'mock', 'sandbox', $1, $2, now()) RETURNING id`,
        [rate, used],
      )
    )[0].id;
  // ₦1,371.79 less 1% is ₦1,358.07 (135807 kobo); $10.00 is worth ₦13,580.
  const good = await reading('137179');
  const wild = await reading('137179', false);
  const charge = async ({
    mode = 'collect',
    tip = '1358000',
    app = null,
    dollars = 1000,
    fee = 116,
    total = dollars + fee,
    rate = '135807',
    readingId = good,
    currency = 'USD',
  } = {}) => {
    const [{ id }] = await q(
      `INSERT INTO tip_quotes (id, profile_id, currency, tip_minor, platform_fee_minor, provider_fee_minor,
         payer_total_minor, recipient_net_minor, fee_policy_version, collection_mode, expires_at, app_id)
       VALUES (gen_random_uuid(), $1, 'NGN', $2, 0, 0, $2, $2, 'test', $3, now() + interval '1 hour', $4) RETURNING id`,
      [ADA, tip, mode, app],
    );
    await q(
      `INSERT INTO tip_dollar_charges (quote_id, currency, tip_minor, card_fee_minor, total_minor, rate_minor, setting_id, reading_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, currency, dollars, fee, total, rate, settingId, readingId],
    );
    return id;
  };
  const refused = (constraint) => (error) => error.constraint === constraint;
  const id = await charge();
  await assert.rejects(
    q(`UPDATE tip_dollar_charges SET tip_minor = 1 WHERE quote_id = $1`, [id]),
  );
  await assert.rejects(
    charge({ mode: 'direct' }),
    refused('tip_dollar_charges_quote'),
  );
  await assert.rejects(
    charge({ rate: '137179' }),
    refused('tip_dollar_charges_rate'),
  );
  await assert.rejects(
    charge({ readingId: wild }),
    refused('tip_dollar_charges_rate'),
  );
  await assert.rejects(
    charge({ tip: '1358007' }),
    refused('tip_dollar_charges_value'),
  );
  await assert.rejects(
    charge({ total: 1117 }),
    refused('tip_dollar_charges_total'),
  );
  await assert.rejects(
    charge({ currency: 'NGN' }),
    refused('tip_dollar_charges_currency'),
  );
});
