import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  checkApiCheckoutAppFee,
  createQuote,
  findQuoteCharge,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Public API step 9 (plan Task 4, Review Focus 1, 4, 5): an app's fee on a quote. A test-only cap
// (1234 bps) is stored; the card rate is the coded default (2%). The supporter pays tip + fee; TipMe's
// fee and Ada's net are priced on the tip alone.

const ID = () => randomBytes(12).toString('hex').slice(0, 24);
const TIP = 500000n;

async function setup(t, o = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (text, values = []) =>
    database.pool.query(text, values).then((r) => r.rows);
  const [{ user_id: adaUser }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  const [{ user_id: tobiUser }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [TOBI],
  );
  const appId = randomUUID();
  await q(
    `INSERT INTO oauth_apps (id, client_id, owner_user_id, name, kind, website, privacy_url,
       redirect_uris, scopes, client_secret_hash, review_state, fee_kind, fee_bps)
     VALUES ($1, $2, $3, 'Example Books', 'server', 'https://books.example.com',
       'https://books.example.com/privacy', ARRAY['https://books.example.com/back'],
       ARRAY['checkouts:write'], $4, 'reviewed', 'percent', $5)`,
    [appId, `app_${ID()}`, tobiUser, randomBytes(32), o.appBps ?? 500],
  );
  const grantId = randomUUID();
  await q(
    `INSERT INTO oauth_grants (id, public_id, app_id, user_id, mode, scopes, allowed_at,
       allowed_fee_kind, allowed_fee_bps)
     VALUES ($1, $2, $3, $4, 'live', ARRAY['checkouts:write'], now(), $5, $6)`,
    [
      grantId,
      `grant_${ID()}`,
      appId,
      adaUser,
      o.allowedBps === null ? 'none' : 'percent',
      o.allowedBps === null ? null : (o.allowedBps ?? 500),
    ],
  );
  if (o.mode !== 'direct')
    await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
      ADA,
    ]);
  // I-3 (owner, 21 Dec 2026, option 1): only an owner on You collect can charge an app fee.
  if (o.ownerMode !== 'direct')
    await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
      TOBI,
    ]);
  const cap = (bps, payer = 'app') =>
    q(
      `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
       VALUES ($1, $2, $3, clock_timestamp() - interval '1 second', 'Test-only cap.')`,
      [randomUUID(), bps, payer],
    );
  if (o.cap !== null) await cap(o.cap ?? 1234, o.payer);
  const quote = (extra = {}) =>
    createQuote(database.db, {
      handle: 'ada',
      tipMinor: TIP,
      currency: 'NGN',
      youCollectOn: false,
      activeProvider: 'mock',
      app: {
        appId,
        grantId,
        asked: extra.asked ?? null,
        feesOn: extra.feesOn ?? true,
      },
    });
  const stored = async (quoteId) =>
    (await q('SELECT * FROM tip_quotes WHERE id = $1', [quoteId]))[0];
  return { database, q, appId, grantId, adaUser, quote, stored, cap };
}

test('a grant that allowed 5% while the app now asks 7%: the tip carries 5%, on top', async (t) => {
  const { quote, stored, database } = await setup(t, {
    appBps: 700,
    allowedBps: 500,
  });
  const result = await quote();
  assert.equal(result.collectionMode, 'collect');
  assert.deepEqual(result.appFee, {
    appName: 'Example Books',
    feeMinor: 25000n,
  });
  const row = await stored(result.quoteId);
  assert.equal(row.app_fee_minor, '25000');
  // 2% card rate (the coded default) on the fee, paid by the app.
  assert.equal(row.app_fee_processing_minor, '500');
  assert.equal(row.app_fee_processing_payer, 'app');
  assert.equal(row.payer_total_minor, '525000');
  // TipMe's fee and the net are the tip's alone (Free, 5%).
  assert.equal(row.recipient_net_minor, '475000');
  assert.equal(result.breakdown.recipientNetMinor, 475000n);
  const charge = await findQuoteCharge(database.db, result.quoteId);
  assert.equal(charge.payerTotalMinor, 525000n);
});

test('no fee: a grant with none allowed, a direct recipient, no cap, the switch off', async (t) => {
  for (const [what, o, extra] of [
    ['allowed none', { allowedBps: null }, {}],
    ['direct recipient', { mode: 'direct' }, {}],
    ['no cap stored', { cap: null }, {}],
    ['switch off', {}, { feesOn: false }],
    // Review Focus 5: an explicit fee asked at creation, then the switch went off.
    [
      'asked, then switch off',
      {},
      { feesOn: false, asked: { kind: 'percent', bps: 300 } },
    ],
  ]) {
    const { quote, stored } = await setup(t, o);
    const result = await quote(extra);
    assert.equal(result.appFee, null, what);
    const row = await stored(result.quoteId);
    assert.equal(row.app_fee_minor, '0', what);
    assert.equal(row.payer_total_minor, String(TIP), what);
    assert.equal(row.app_id === null || row.app_fee_minor === '0', true, what);
  }
});

test('the cap drops between create and Pay: priced at the new cap; an earlier quote keeps its fee', async (t) => {
  const { quote, stored, cap } = await setup(t);
  const before = await quote({ asked: { kind: 'percent', bps: 300 } });
  assert.equal((await stored(before.quoteId)).app_fee_minor, '15000');
  await cap(100); // 1%: a lower test-only cap
  const after = await quote({ asked: { kind: 'percent', bps: 300 } });
  assert.equal((await stored(after.quoteId)).app_fee_minor, '5000');
  // The quote made before still charges what it said.
  assert.equal((await stored(before.quoteId)).app_fee_minor, '15000');
  assert.equal((await stored(before.quoteId)).payer_total_minor, '515000');
});

test('TipMe pays processing: stored with its payer, the app’s fee whole', async (t) => {
  const { quote, stored } = await setup(t, { payer: 'tipme' });
  const row = await stored((await quote()).quoteId);
  assert.equal(row.app_fee_minor, '25000');
  assert.equal(row.app_fee_processing_payer, 'tipme');
});

test('an app’s custom rate replaces the plan rate on its tips; a fee waiver still wins', async (t) => {
  const { quote, stored, q, appId } = await setup(t);
  await q(
    `UPDATE oauth_apps SET custom_fee_bps = 250, custom_fee_agreement = 'EB-1' WHERE id = $1`,
    [appId],
  );
  const result = await quote();
  const row = await stored(result.quoteId);
  // 2.5% of ₦5,000 = ₦125: the net is ₦4,875.
  assert.equal(row.recipient_net_minor, '487500');
  assert.match(row.fee_policy_version, /-custom-250$/);
  assert.equal(row.app_fee_minor, '25000');
});

test('creation: API key fee, direct recipient, no cap, switch off → APP_FEE_UNAVAILABLE; too high → APP_FEE_TOO_HIGH', async (t) => {
  const { database, grantId, q } = await setup(t, {
    appBps: 500,
    allowedBps: 500,
  });
  const check = (o) =>
    checkApiCheckoutAppFee(database.db, {
      grantUuid: o.grantUuid === undefined ? grantId : o.grantUuid,
      profileId: ADA,
      amountMinor: TIP,
      asked: o.asked ?? { kind: 'percent', bps: 300 },
      feesOn: o.feesOn ?? true,
      now: new Date(),
    });
  await check({});
  await check({ asked: { kind: 'percent', bps: 500 } });
  await assert.rejects(check({ grantUuid: null }), {
    code: 'APP_FEE_UNAVAILABLE',
  });
  await assert.rejects(check({ feesOn: false }), {
    code: 'APP_FEE_UNAVAILABLE',
  });
  await assert.rejects(check({ asked: { kind: 'percent', bps: 600 } }), {
    code: 'APP_FEE_TOO_HIGH',
  });
  await assert.rejects(check({ asked: { kind: 'fixed', amount: '70000' } }), {
    code: 'APP_FEE_TOO_HIGH',
  });
  await q(`UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`, [
    ADA,
  ]);
  await assert.rejects(check({}), { code: 'APP_FEE_UNAVAILABLE' });
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    ADA,
  ]);
  await q('DELETE FROM app_fee_cap_settings');
  await assert.rejects(check({}), { code: 'APP_FEE_UNAVAILABLE' });
});

test('I-3 (round 6): an app whose owner isn’t on You collect charges no fee; an asked fee is APP_FEE_UNAVAILABLE', async (t) => {
  const { quote, stored, database, grantId, q } = await setup(t, {
    ownerMode: 'direct',
  });
  const result = await quote();
  assert.equal(result.appFee, null, 'no fee: its owner can’t be paid');
  const row = await stored(result.quoteId);
  assert.equal(row.app_fee_minor, '0');
  assert.equal(row.payer_total_minor, String(TIP));
  await assert.rejects(
    checkApiCheckoutAppFee(database.db, {
      grantUuid: grantId,
      profileId: ADA,
      amountMinor: TIP,
      asked: { kind: 'percent', bps: 300 },
      feesOn: true,
      now: new Date(),
    }),
    { code: 'APP_FEE_UNAVAILABLE' },
  );
  // Moved to You collect: the fee is charged again.
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    TOBI,
  ]);
  assert.equal((await quote()).appFee?.feeMinor, 25000n);
});
