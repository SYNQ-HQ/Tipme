import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { GIVING_COPY } from '../../packages/contracts/dist/copy.js';
import { renderMail } from '../../packages/mail/dist/index.js';
import { giftTokenOf } from '../../apps/api/dist/giving/gift-token.js';
import { STATUS_TOKEN_SECRET, WEB, setSwitch, startStack } from './helpers.mjs';

// TipMe Giving, Task 12 (spec §6.1 "Receipts"): the giver's receipt, readable only with the gift's
// status token. A wrong or missing token is the same 404 as an unknown gift, and with the `giving`
// switch off the route is an unknown path.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = ops.DEMO_PROFILES;
let database;
let stack;
let giftId;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, GIVING: 'on' },
  });
  const org = await ops.registerOrganisation(database.db, ADA.userId, {
    name: 'Grace Assembly',
    slug: 'grace',
    type: 'church',
    contactName: 'Example Contact',
    contactEmail: 'contact@example.com',
  });
  await q(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
    [org.id],
  );
  const [category] = await q(
    `SELECT id FROM giving_categories WHERE organisation_id = $1 AND slug = 'offering'`,
    [org.id],
  );
  giftId = randomUUID();
  await q(
    `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency, status, source, giver_name, note, receipt_email_sealed, receipt_email_hint, provider, idempotency_key)
     VALUES ($1, $2, $3, 'GIFT-TESTREF', 1000000, 'NGN', 'pending', 'link', 'Example Giver', 'A private note', 'sealed-bytes', 'a***@example.com', 'mock', $4)`,
    [giftId, org.id, category.id, randomUUID()],
  );
});
after(async () => {
  await stack.stop();
  await database.close();
});

const read = async (id, token, extra = {}) => {
  const response = await fetch(`${stack.api}/v1/gifts/${id}/receipt`, {
    headers:
      token === null ? extra : { authorization: `Bearer ${token}`, ...extra },
  });
  const text = await response.text();
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    text,
    body: text ? JSON.parse(text) : null,
  };
};
// The error's `reference` is per request; everything else must match.
const withoutReference = ({ error }) => ({
  error: { code: error.code, message: error.message },
});
const token = () => giftTokenOf(STATUS_TOKEN_SECRET, giftId);

test('the token is the status HMAC over gift:<id>', () => {
  assert.equal(
    token(),
    createHmac('sha256', STATUS_TOKEN_SECRET)
      .update(`gift:${giftId}`)
      .digest('base64url'),
  );
});

test('with the right token the receipt reads, private and no-store, and still pending', async () => {
  const response = await read(giftId, token());
  assert.equal(response.status, 200, response.text);
  assert.equal(response.cache, 'private, no-store');
  const view = response.body.data;
  assert.equal(view.status, 'pending');
  assert.equal(view.reference, 'GIFT-TESTREF');
  assert.equal(view.amountMinor, '1000000');
  assert.equal(view.category, 'Offering');
  assert.equal(view.paidVia, 'Paid via TipMe for Grace Assembly');
  // §8: nothing about the giver.
  assert.deepEqual(Object.keys(view).sort(), [
    'amountMinor',
    'branch',
    'category',
    'createdAt',
    'organisation',
    'paidVia',
    'reference',
    'status',
  ]);
  for (const secret of [
    'Example Giver',
    'A private note',
    'sealed-bytes',
    'a***@',
  ])
    assert.ok(!response.text.includes(secret), secret);
});

test('a missing, wrong or borrowed token is the same 404 as an unknown gift', async () => {
  const unknown = await read(randomUUID(), token());
  assert.equal(unknown.status, 404);
  const tipStyle = createHmac('sha256', STATUS_TOKEN_SECRET)
    .update(giftId)
    .digest('base64url');
  const otherGift = giftTokenOf(STATUS_TOKEN_SECRET, randomUUID());
  for (const bad of [
    null,
    '',
    'not-a-token',
    // A tip's token shape (HMAC over the bare id, no `gift:` prefix) is refused.
    tipStyle,
    otherGift,
    `${token()}x`,
  ]) {
    const response = await read(giftId, bad);
    assert.equal(response.status, 404, String(bad));
    assert.deepEqual(
      withoutReference(response.body),
      withoutReference(unknown.body),
      String(bad),
    );
  }
  assert.equal((await read('not-a-uuid', token())).status, 404);
});

test('the web app may read the receipt from the browser: its origin, the token header, never credentials', async () => {
  const preflight = await fetch(`${stack.api}/v1/gifts/${giftId}/receipt`, {
    method: 'OPTIONS',
    headers: {
      origin: WEB,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization',
    },
  });
  assert.equal(preflight.headers.get('access-control-allow-origin'), WEB);
  assert.match(
    preflight.headers.get('access-control-allow-headers') ?? '',
    /authorization/i,
  );
  // A bearer token, not a session: the receipt is never credentialed.
  assert.equal(preflight.headers.get('access-control-allow-credentials'), null);
  const answer = await read(giftId, token(), { origin: WEB });
  assert.equal(answer.status, 200);
});

test('with the giving switch off the route is an unknown path', async (t) => {
  await setSwitch(database.pool, 'giving', false);
  t.after(() => setSwitch(database.pool, 'giving', true));
  const off = await read(giftId, token());
  assert.equal(off.status, 404);
  const path = await fetch(`${stack.api}/v1/no-such-thing-at-all`);
  assert.deepEqual(
    withoutReference(off.body),
    withoutReference(await path.json()),
  );
});

test('the receipt email says what the copy says', () => {
  const out = renderMail(
    'gift_receipt',
    {
      organisationName: 'Grace Assembly',
      branch: null,
      category: 'Offering',
      amount: '1000000',
      reference: 'GIFT-TESTREF',
      time: new Date().toISOString(),
      receiptPath: `/gift/${giftId}#t=${token()}`,
    },
    { webOrigin: WEB, unsubscribeUrl: null },
  );
  assert.ok(out.text.includes(GIVING_COPY.paidVia('Grace Assembly')));
});
