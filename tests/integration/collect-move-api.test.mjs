import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import {
  openTestDatabase,
  queuedMail,
} from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  ensureOwnerRole,
  mailSealing,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Moving an older account to You collect, through the API (ADR-0016's amendment). The database tests
// prove the rules; this proves the routes, the switch, who may use them, and the bank form taking one up.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA, TOBI] = DEMO_PROFILES;
const REASON = 'Her page stopped and she never finished her details.';
const LIST = '/v1/ops/older-accounts';
const MINE = '/v1/me/collect/move';
const BANK = { bankCode: '', accountNumber: `${'7'.repeat(8)}31` };
const sealing = mailSealing(Buffer.alloc(32, 7));
let database;
let stack;
let ada;
let tobi;
let staff;
const q = (sql, params) =>
  database.pool.query(sql, params).then(({ rows }) => rows);
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  staff = await opsSignIn(stack.api, database.db, '+2348037772002');
});
beforeEach(async () => {
  for (const key of ['collect_moves', 'you_collect'])
    await setSwitch(database.pool, key, true);
  await q(
    `UPDATE users SET email = 'ada@example.test', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  await q(`DELETE FROM payment_account_archive`);
  await q(`DELETE FROM collect_moves`);
  // An account of her own at the pretend partner, never used.
  await q(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference, status, charges_enabled, created_at, updated_at)
     VALUES ($1, $2, 'mock', 'sandbox', 'acct_ada', 'ACTIVE', true, now(), now()) ON CONFLICT DO NOTHING`,
    [randomUUID(), ADA.id],
  );
});
after(async () => {
  await stack.stop();
  await database.close();
});

const call = (path, { method = 'GET', who = ada, body } = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(who.cookie),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const post = (path, body = {}, who = ada) =>
  call(path, { method: 'POST', body, who });
const code = async (response) => (await response.json()).error.code;
const data = async (response) => {
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).data;
};
const offer = (who = staff) =>
  post(`${LIST}/${ADA.id}/offer`, { reason: REASON }, who);

test('staff offer, she adds her bank, and her tips are collected from then on', async () => {
  const before = await data(await call(LIST, { who: staff }));
  assert.equal(before.total, 1);
  assert.equal(before.rows[0].handle, ADA.handle);
  assert.equal(before.rows[0].blocked, null);
  assert.equal(before.rows[0].offer, null);
  assert.deepEqual(await data(await call(MINE)), { state: 'none' });
  // Nobody outside the team, whoever owns the page.
  for (const answer of [await call(LIST), await offer(ada)])
    assert.ok([401, 403, 404].includes(answer.status), `${answer.status}`);
  assert.equal(
    (await post(`${LIST}/${ADA.id}/offer`, { reason: '' }, staff)).status,
    400,
  );

  // The only person who can offer is told they acted alone.
  const made = await data(await offer());
  assert.equal(made.actedAlone, true);
  const moveId = made.rows[0].offer.id;
  assert.equal(await code(await offer()), 'COLLECT_MOVE_OFFERED');
  const mine = await data(await call(MINE));
  assert.equal(mine.state, 'offered');
  assert.equal(mine.id, moveId);
  assert.equal(mine.blocked, null);
  assert.deepEqual(await data(await call(MINE, { who: tobi })), {
    state: 'none',
  });

  const [{ code: bankCode }] = await data(await call('/v1/payout-banks'));
  const bank = { ...BANK, bankCode };
  const lookup = (sent = {}) =>
    post('/v1/me/collect/bank/lookup', {
      ...bank,
      legalName: { first: 'Pretend', last: 'Holder' },
      ...sent,
    });
  // Without the offer's id she has nothing here, as before; with another's, the offer has ended.
  assert.equal((await lookup()).status, 404);
  assert.equal(
    await code(await lookup({ moveId: randomUUID() })),
    'COLLECT_MOVE_ENDED',
  );
  const { bankName } = await data(await lookup({ moveId }));
  assert.equal(bankName, 'PRETEND ACCOUNT HOLDER');

  const emailCode = async () => {
    await q(`DELETE FROM email_codes`);
    const sent = await post('/v1/me/payout-destination/code', bank);
    assert.ok(sent.status < 300, await sent.text());
    return (await queuedMail(database.db, sealing, { limit: 20 })).find(
      ({ type, userId }) =>
        type === 'payout_destination_code' && userId === ADA.userId,
    ).data.code;
  };
  const add = async (legalName, sent = {}) =>
    post('/v1/me/collect/bank', {
      ...bank,
      legalName,
      confirmed: true,
      moveId,
      emailCode: await emailCode(),
      ...sent,
    });
  const mode = async () =>
    (await q(`SELECT collection_mode FROM profiles WHERE id = $1`, [ADA.id]))[0]
      .collection_mode;
  // A wrong code, and then somebody else's account, move nothing.
  assert.equal(
    await code(
      await add({ first: 'Pretend', last: 'Holder' }, { emailCode: '000000' }),
    ),
    'CODE_INVALID',
  );
  assert.equal(
    await code(await add({ first: 'Somebody', last: 'Else' })),
    'NAME_MISMATCH',
  );
  assert.notEqual(await mode(), 'collect');
  assert.equal((await data(await call(MINE))).state, 'offered');

  const added = await data(await add({ first: 'Pretend', last: 'Holder' }));
  assert.ok(['verified', 'checking'].includes(added.state), added.state);
  assert.equal(await mode(), 'collect');
  assert.equal((await data(await call(MINE))).state, 'done');
  assert.equal((await data(await call('/v1/me/collect'))).mode, 'collect');
  assert.equal(
    (await q(`SELECT move_id FROM payment_account_archive`))[0].move_id,
    moveId,
  );
  assert.equal((await data(await call(LIST, { who: staff }))).total, 0);
  // The offer's id left in the form is nothing to refuse once they have moved.
  await data(await lookup({ moveId }));

  await q(
    `UPDATE profiles SET collection_mode = NULL, collect_legal_name = NULL, collect_verified_at = NULL WHERE id = $1`,
    [ADA.id],
  );
});

test('staff take an offer back, and a switch that is off closes it all', async () => {
  const made = await data(await offer());
  const { id } = made.rows[0].offer;
  const back = (who = staff) =>
    post(`${LIST}/${ADA.id}/offer/${id}/withdraw`, { reason: REASON }, who);
  assert.ok([401, 403, 404].includes((await back(ada)).status));
  const left = await data(await back());
  assert.equal(left.rows[0].offer, null);
  assert.deepEqual(await data(await call(MINE)), { state: 'ended' });
  assert.equal(await code(await back()), 'COLLECT_MOVE_ENDED');

  await setSwitch(database.pool, 'collect_moves', false);
  const off = await offer();
  assert.equal(off.status, 409);
  assert.equal(await code(off), 'COLLECT_MOVE_UNAVAILABLE');
  const closed = await data(await call(LIST, { who: staff }));
  assert.equal(closed.open, false);
  assert.equal(closed.total, 1);
  assert.deepEqual(await data(await call(MINE)), { state: 'none' });
});
