import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  consentFeeOf,
  createOAuthApp,
  findAppByClientId,
  mailSealing,
  startGrant,
  updateOAuthApp,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Public API step 9 (plan Task 7, decisions 2 and 3; boards F1 and F5): the app's fee is saved on the
// app; the consent screen asks for it; Allow stores it on the grant. Raising it shows the screen
// again with the fee New (the grant keeps the lower one until then); lowering needs no screen. A
// direct recipient sees "No fee on tips to you". A test-only cap (1234 bps) is stored.

const sealing = mailSealing(Buffer.alloc(32, 3));

async function setup(t) {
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
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    ADA,
  ]);
  // I-3 (owner, 21 Dec 2026, option 1): the app's owner is on You collect, so it can charge a fee.
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    TOBI,
  ]);
  await q(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('developer_app_fees', true, 'staff', now(), 'Set by a test')
     ON CONFLICT (key) DO UPDATE SET enabled = true`,
  );
  await q(
    `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
     VALUES ($1, 1234, 'app', clock_timestamp() - interval '1 second', 'Test-only cap.')`,
    [randomUUID()],
  );
  await q('DELETE FROM developer_limits');
  const input = (fee) => ({
    name: 'Example Books',
    logoUploadId: null,
    kind: 'public',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris: ['https://books.example.com/back'],
    returnUrls: [],
    scopes: ['checkouts:write'],
    webhookUrlTest: null,
    webhookUrlLive: null,
    description: '',
    ...(fee ? { fee } : {}),
  });
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: tobiUser,
    input: input({ kind: 'percent', bps: 500 }),
  });
  const record = await findAppByClientId(database.db, made.app.clientId);
  const consent = (userId = adaUser, mode = 'live') =>
    consentFeeOf(database.db, { appUuid: record.uuid, userId, mode });
  const setFee = (fee) =>
    updateOAuthApp(database.db, sealing, {
      ownerUserId: tobiUser,
      clientId: made.app.clientId,
      patch: { fee },
    });
  const allow = async () => {
    const c = await consent();
    return startGrant(database.db, {
      app: record,
      userId: adaUser,
      mode: 'live',
      scopes: ['checkouts:write'],
      allowedFee: c.allow,
    });
  };
  const allowedOf = async () =>
    (
      await q(
        `SELECT allowed_fee_kind, allowed_fee_bps FROM oauth_grants WHERE app_id = $1 AND revoked_at IS NULL`,
        [record.uuid],
      )
    )[0];
  return {
    database,
    q,
    made,
    record,
    consent,
    setFee,
    allow,
    allowedOf,
    tobiUser,
  };
}

test('the app’s fee is saved and shown on its view; the consent asks for it, then stores it', async (t) => {
  const { made, consent, allow, allowedOf } = await setup(t);
  assert.deepEqual(made.app.fee, { kind: 'percent', bps: 500 });
  assert.equal(made.app.feesOpen, true);
  const first = await consent();
  assert.deepEqual(first.fee, { kind: 'percent', bps: 500, isNew: false });
  assert.equal(first.raised, true);
  await allow();
  assert.deepEqual(await allowedOf(), {
    allowed_fee_kind: 'percent',
    allowed_fee_bps: 500,
  });
  // Nothing new now: no screen needed.
  assert.equal((await consent()).raised, false);
});

test('raising the fee keeps the grant’s 5% and asks again with New; lowering needs nothing', async (t) => {
  const { consent, allow, setFee, allowedOf } = await setup(t);
  await allow();
  await setFee({ kind: 'percent', bps: 700 });
  const raised = await consent();
  assert.equal(raised.raised, true);
  assert.deepEqual(raised.fee, {
    kind: 'percent',
    bps: 700,
    isNew: true,
    was: { kind: 'percent', bps: 500 },
  });
  assert.equal((await allowedOf()).allowed_fee_bps, 500);
  await setFee({ kind: 'percent', bps: 300 });
  assert.equal((await consent()).raised, false);
  // A fixed fee a ₦5,000 tip would pay more under (₦300 > 5% of ₦5,000) is a raise.
  await setFee({ kind: 'fixed', amount: '30000' });
  assert.equal((await consent()).raised, true);
  // Review I-1: so is a fixed ₦200, less on ₦5,000 but 10% of a ₦2,000 tip: another kind.
  await setFee({ kind: 'fixed', amount: '20000' });
  assert.equal((await consent()).raised, true);
});

test('a direct recipient: no fee on tips to them, and nothing allowed', async (t) => {
  const { q, consent } = await setup(t);
  await q(`UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`, [
    ADA,
  ]);
  assert.deepEqual(await consent(), {
    fee: { none: 'route' },
    raised: false,
    allow: { kind: 'none' },
    token: null,
  });
});

test('app fees closed, or no fee set: nothing to ask; test mode shows the fee (board F5, round 4)', async (t) => {
  const { q, consent, setFee } = await setup(t);
  // Round 4: test checkouts carry the fee as test money, so the test screen shows it as live does.
  assert.deepEqual((await consent(undefined, 'test')).fee, {
    kind: 'percent',
    bps: 500,
    isNew: false,
  });
  await q(
    `UPDATE feature_switches SET enabled = false WHERE key = 'developer_app_fees'`,
  );
  const { invalidateFeatureSwitches } = await import('../../dist/index.js');
  invalidateFeatureSwitches();
  assert.equal((await consent()).fee, null);
  await q(
    `UPDATE feature_switches SET enabled = true WHERE key = 'developer_app_fees'`,
  );
  invalidateFeatureSwitches();
  await setFee({ kind: 'none' });
  assert.equal((await consent()).fee, null);
});

test('I-3 (round 6): only an owner on You collect can save a fee; the consent shows none once they aren’t', async (t) => {
  const { q, consent, setFee, made } = await setup(t);
  assert.equal(made.app.ownerOnCollect, true);
  await q(`UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`, [
    TOBI,
  ]);
  // The fee saved before still sits on the app, but no fee line shows and nothing is allowed.
  assert.deepEqual(await consent(), {
    fee: null,
    raised: false,
    allow: { kind: 'none' },
    token: null,
  });
  await assert.rejects(setFee({ kind: 'percent', bps: 300 }), {
    code: 'APP_FEE_OWNER_NOT_COLLECT',
  });
  await assert.rejects(setFee({ kind: 'fixed', amount: '20000' }), {
    code: 'APP_FEE_OWNER_NOT_COLLECT',
  });
  const none = await setFee({ kind: 'none' });
  assert.deepEqual(none.app.fee, { kind: 'none' });
  assert.equal(none.app.ownerOnCollect, false);
  // An owner never decided (null) reads as direct: the same.
  await q(`UPDATE profiles SET collection_mode = NULL WHERE id = $1`, [TOBI]);
  await assert.rejects(setFee({ kind: 'percent', bps: 300 }), {
    code: 'APP_FEE_OWNER_NOT_COLLECT',
  });
});
