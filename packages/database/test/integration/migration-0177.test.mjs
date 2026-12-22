import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ADA, useDatabase } from './helpers.mjs';

// 0177 (public API step 9, app fees): the app's fee setting and custom rate, the grant's allowed fee,
// the checkout's asked fee, the quote's priced fee, App earnings as a fourth payable owner, and the
// cap settings table with no seed row.

const ID = () => randomBytes(12).toString('hex').slice(0, 24);

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (text, values = []) =>
    database.pool.query(text, values).then((r) => r.rows);
  const [{ user_id: userId }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  const appId = randomUUID();
  await q(
    `INSERT INTO oauth_apps (id, client_id, owner_user_id, name, kind, website, privacy_url,
       redirect_uris, scopes, client_secret_hash)
     VALUES ($1, $2, $3, 'Example Books', 'server', 'https://books.example.com',
       'https://books.example.com/privacy', ARRAY['https://books.example.com/back'],
       ARRAY['checkouts:write'], $4)`,
    [appId, `app_${ID()}`, userId, randomBytes(32)],
  );
  return { q, userId, appId };
}

const quote = (q, extra = {}) =>
  q(
    `INSERT INTO tip_quotes (id, profile_id, currency, tip_minor, platform_fee_minor,
       provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version,
       collection_mode, app_id, app_fee_minor, app_fee_processing_minor,
       app_fee_processing_payer, expires_at)
     VALUES ($1, $2, 'NGN', 500000, 25000, 0, $3, 475000, 'test', $4, $5, $6, $7, $8,
       now() + interval '10 minutes') RETURNING *`,
    [
      randomUUID(),
      ADA,
      extra.payerTotal ?? 500000 + Number(extra.fee ?? 0),
      extra.mode ?? 'collect',
      extra.appId ?? null,
      extra.fee ?? 0,
      extra.processing ?? 0,
      extra.payer ?? null,
    ],
  );

test('existing rows read no fee; the cap table starts empty', async (t) => {
  const { q, appId } = await setup(t);
  const [app] = await q('SELECT * FROM oauth_apps WHERE id = $1', [appId]);
  assert.equal(app.fee_kind, 'none');
  assert.equal(app.fee_bps, null);
  assert.equal(app.custom_fee_bps, null);
  const [row] = await quote(q, { mode: 'direct' });
  assert.equal(row.app_fee_minor, '0');
  assert.equal(row.app_fee_processing_minor, '0');
  assert.equal(row.app_id, null);
  assert.equal(
    (await q('SELECT count(*)::int AS n FROM app_fee_cap_settings'))[0].n,
    0,
  );
});

test('a quote with a fee: collect only, with an app and a payer, and the total is tip + fee', async (t) => {
  const { q, appId } = await setup(t);
  const [row] = await quote(q, {
    appId,
    fee: 25000,
    processing: 400,
    payer: 'app',
  });
  assert.equal(row.payer_total_minor, '525000');
  // A direct recipient's quote can never carry one.
  await assert.rejects(
    quote(q, {
      appId,
      fee: 25000,
      processing: 0,
      payer: 'app',
      mode: 'direct',
    }),
    { code: '23514' },
  );
  await assert.rejects(quote(q, { fee: 25000, payer: 'app' }), {
    code: '23514',
  });
  await assert.rejects(quote(q, { appId, fee: 25000 }), { code: '23514' });
  // Processing above the fee, a total that isn't tip + fee, an unknown payer.
  await assert.rejects(
    quote(q, { appId, fee: 100, processing: 101, payer: 'app' }),
    { code: '23514' },
  );
  await assert.rejects(
    quote(q, { appId, fee: 100, payer: 'tipme', payerTotal: 500000 }),
    { code: '23514' },
  );
  await assert.rejects(quote(q, { appId, fee: 100, payer: 'supporter' }), {
    code: '23514',
  });
});

test('app fee settings: one shape per kind; a custom rate 200–1000 bps with its agreement', async (t) => {
  const { q, appId } = await setup(t);
  await q(
    `UPDATE oauth_apps SET fee_kind = 'percent', fee_bps = 500 WHERE id = $1`,
    [appId],
  );
  await q(
    `UPDATE oauth_apps SET fee_kind = 'fixed', fee_bps = NULL, fee_amount_minor = 10000 WHERE id = $1`,
    [appId],
  );
  for (const sql of [
    `UPDATE oauth_apps SET fee_kind = 'percent', fee_bps = NULL WHERE id = $1`,
    `UPDATE oauth_apps SET fee_kind = 'none' WHERE id = $1`,
    `UPDATE oauth_apps SET fee_kind = 'fixed', fee_amount_minor = 0 WHERE id = $1`,
    `UPDATE oauth_apps SET fee_kind = 'percent', fee_bps = 10001, fee_amount_minor = NULL WHERE id = $1`,
    `UPDATE oauth_apps SET custom_fee_bps = 150, custom_fee_agreement = 'EB-1' WHERE id = $1`,
    `UPDATE oauth_apps SET custom_fee_bps = 1001, custom_fee_agreement = 'EB-1' WHERE id = $1`,
    `UPDATE oauth_apps SET custom_fee_bps = 250 WHERE id = $1`,
  ])
    await assert.rejects(q(sql, [appId]), { code: '23514' }, sql);
  await q(
    `UPDATE oauth_apps SET custom_fee_bps = 250, custom_fee_agreement = 'EB-1' WHERE id = $1`,
    [appId],
  );
});

test('grants keep the allowed fee; checkouts the asked one, only with a grant', async (t) => {
  const { q, appId, userId } = await setup(t);
  const grantId = randomUUID();
  await q(
    `INSERT INTO oauth_grants (id, public_id, app_id, user_id, mode, scopes, allowed_at)
     VALUES ($1, $2, $3, $4, 'live', ARRAY['checkouts:write'], now())`,
    [grantId, `grant_${ID()}`, appId, userId],
  );
  const [grant] = await q('SELECT * FROM oauth_grants WHERE id = $1', [
    grantId,
  ]);
  assert.equal(grant.allowed_fee_kind, 'none');
  await q(
    `UPDATE oauth_grants SET allowed_fee_kind = 'percent', allowed_fee_bps = 500 WHERE id = $1`,
    [grantId],
  );
  await assert.rejects(
    q(`UPDATE oauth_grants SET allowed_fee_bps = NULL WHERE id = $1`, [
      grantId,
    ]),
    { code: '23514' },
  );
  const checkout = (extra) =>
    q(
      `INSERT INTO api_checkouts (id, public_id, user_id, key_id, grant_id, profile_id, amount_minor,
         currency, app_fee_kind, app_fee_bps, app_fee_amount_minor, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, 500000, 'NGN', $7, $8, $9, now() + interval '1 hour')`,
      [
        randomUUID(),
        `chk_${ID()}`,
        userId,
        extra.keyId ?? null,
        extra.grantId ?? null,
        ADA,
        extra.kind ?? null,
        extra.bps ?? null,
        extra.amount ?? null,
      ],
    );
  await checkout({ grantId, kind: 'percent', bps: 300 });
  await checkout({ grantId, kind: 'fixed', amount: 5000 });
  await checkout({ grantId });
  await assert.rejects(checkout({ grantId, kind: 'fixed', amount: 0 }), {
    code: '23514',
  });
  const keyId = randomUUID();
  await q(
    `INSERT INTO api_keys (id, public_id, user_id, name, mode, kind, secret_hash, last4, scopes)
     VALUES ($1, $2, $3, 'Server', 'live', 'secret', $4, 'abcd', ARRAY['checkouts:write'])`,
    [keyId, `key_${ID()}`, userId, randomBytes(32)],
  );
  // An API key's checkout can never ask for an app fee.
  await assert.rejects(checkout({ keyId, kind: 'percent', bps: 300 }), {
    code: '23514',
  });
});

test('App earnings: app_payable needs an app, an app holds only that, one owner each', async (t) => {
  const { q, appId } = await setup(t);
  const account = (code, owner = {}) =>
    q(
      `INSERT INTO ledger_accounts (id, code, kind, currency, profile_id, oauth_app_id)
       VALUES ($1, $2, 'liability', 'NGN', $3, $4) RETURNING id`,
      [randomUUID(), code, owner.profileId ?? null, owner.appId ?? null],
    );
  const [{ id: accountId }] = await account('app_payable', { appId });
  await assert.rejects(account('app_payable'), { code: '23514' });
  await assert.rejects(account('recipient_payable', { appId }), {
    code: '23514',
  });
  await assert.rejects(account('app_payable', { appId, profileId: ADA }), {
    code: '23514',
  });
  // One app_payable per app and currency.
  await assert.rejects(account('app_payable', { appId }), { code: '23505' });
  // An entry's app is its account's.
  const txId = randomUUID();
  const client = await (async () => q)();
  await assert.rejects(
    client(
      `WITH t AS (INSERT INTO ledger_transactions (id, operation_type, operation_key, currency)
         VALUES ($1, 'payout', $2, 'NGN') RETURNING id)
       INSERT INTO ledger_entries (id, transaction_id, account_id, oauth_app_id, side, amount_minor, currency)
       SELECT $3, t.id, $4, NULL, 'debit', 100, 'NGN' FROM t`,
      [txId, `test.${txId}`, randomUUID(), accountId],
    ),
    /app does not match/,
  );
});

test('a payout has exactly one of four owners', async (t) => {
  const { q, appId } = await setup(t);
  const payout = (owner) =>
    q(
      `INSERT INTO payouts (id, profile_id, oauth_app_id, currency, amount_minor, status,
         idempotency_key, request_fingerprint)
       VALUES ($1, $2, $3, 'NGN', 200000, 'REQUESTED', $4, 'fp')`,
      [
        randomUUID(),
        owner.profileId ?? null,
        owner.appId ?? null,
        randomUUID(),
      ],
    );
  await payout({ appId });
  await assert.rejects(payout({ appId, profileId: ADA }), { code: '23514' });
  await assert.rejects(payout({}), { code: '23514' });
});

test('the cap settings: 1–10,000 bps, app or tipme, a reason', async (t) => {
  const { q } = await setup(t);
  const cap = (bps, payer, reason = 'Test-only cap.') =>
    q(
      `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
       VALUES ($1, $2, $3, now(), $4)`,
      [randomUUID(), bps, payer, reason],
    );
  await cap(1234, 'app');
  await cap(1234, 'tipme');
  await assert.rejects(cap(0, 'app'), { code: '23514' });
  await assert.rejects(cap(10001, 'app'), { code: '23514' });
  await assert.rejects(cap(1234, 'supporter'), { code: '23514' });
  await assert.rejects(cap(1234, 'app', ''), { code: '23514' });
});
