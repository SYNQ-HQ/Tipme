import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createQuote,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { CheckoutService } from '../../apps/api/dist/checkout/checkout.service.js';
import { BachsWebhookController } from '../../apps/api/dist/webhooks/bachs-webhook.controller.js';
import { WebhookService } from '../../apps/api/dist/webhooks/webhook.service.js';
import { setSwitch, startStack } from './helpers.mjs';

startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const WEB = 'http://localhost:3000';
let database;
let stack;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  // Generous limits for the functional tests; the limit itself is tested on its own stack.
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_QUOTES_PER_MIN: '1000',
      RATE_LIMIT_INTENTS_PER_MIN: '1000',
    },
  });
});
after(async () => {
  await stack.stop();
  await database.close();
});

async function post(api, path, body, headers = {}) {
  const response = await fetch(`${api}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    headers: response.headers,
    body: await response.json(),
  };
}

const quote = (api, amountMinor = '200000', handle = 'ada') =>
  post(api, '/v1/tip-quotes', { handle, amountMinor, currency: 'NGN' });
const intent = (api, body, key = randomUUID()) =>
  post(api, '/v1/tip-intents', body, { 'idempotency-key': key });

test('a quote shows what the recipient receives', async () => {
  const { status, body } = await quote(stack.api);
  assert.equal(status, 201);
  assert.equal(body.data.recipientNetMinor, '190000');
  assert.equal(body.data.tipMinor, '200000');
  assert.equal(body.data.payerTotalMinor, '200000');
  assert.equal(body.data.displayName.length > 0, true);
  assert.equal(body.data.handle, 'ada');
  assert.equal(body.data.currency, 'NGN');
});

test('quotes for unknown profiles and invalid amounts are refused', async () => {
  const unknown = await quote(stack.api, '200000', 'nobody-here');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'PROFILE_NOT_FOUND');
  const small = await quote(stack.api, '50');
  assert.equal(small.status, 400);
  assert.equal(small.body.error.code, 'VALIDATION_FAILED');
});

test('an intent needs a UUID Idempotency-Key', async () => {
  const { body: q } = await quote(stack.api);
  const missing = await post(stack.api, '/v1/tip-intents', {
    quoteId: q.data.quoteId,
  });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.code, 'VALIDATION_FAILED');
  const bad = await intent(
    stack.api,
    { quoteId: q.data.quoteId },
    'not-a-uuid',
  );
  assert.equal(bad.status, 400);
});

test('a double tap creates one tip with the same token and checkout URL', async () => {
  const { body: q } = await quote(stack.api);
  const key = randomUUID();
  const body = {
    quoteId: q.data.quoteId,
    message: 'Lovely coffee, secret-words',
  };
  const [a, b] = await Promise.all([
    intent(stack.api, body, key),
    intent(stack.api, body, key),
  ]);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(a.body.data.tipId, b.body.data.tipId);
  assert.equal(a.body.data.statusToken, b.body.data.statusToken);
  assert.equal(a.body.data.checkoutUrl, b.body.data.checkoutUrl);
  assert.match(
    a.body.data.checkoutUrl,
    /^http:\/\/localhost:3000\/mock-checkout\/mock_pay_/,
  );
  assert.doesNotMatch(JSON.stringify(a.body), /secret-words/);
  const { rows } = await database.pool.query(
    `SELECT a.status, a.provider_reference FROM payment_attempts a
       JOIN tips t ON t.intent_id = a.intent_id WHERE t.id = $1`,
    [a.body.data.tipId],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'INITIATED');
  assert.match(rows[0].provider_reference, /^mock_pay_/);
  assert.equal(
    a.body.data.checkoutUrl.endsWith(rows[0].provider_reference),
    true,
  );
});

test('a tip link’s tag is kept beside the tip; a malformed one is dropped (public API step 7)', async () => {
  const tagged = await intent(stack.api, {
    quoteId: (await quote(stack.api)).body.data.quoteId,
    tag: 'menu',
  });
  assert.equal(tagged.status, 201);
  // Lenient like `campaign`: a tag that breaks the rule never refuses the tip.
  const bad = await intent(stack.api, {
    quoteId: (await quote(stack.api)).body.data.quoteId,
    tag: 'Menu page!',
  });
  assert.equal(bad.status, 201);
  const { rows } = await database.pool.query(
    `SELECT tip_id, tag FROM tip_link_tags WHERE tip_id = ANY($1::uuid[])`,
    [[tagged.body.data.tipId, bad.body.data.tipId]],
  );
  assert.deepEqual(rows, [{ tip_id: tagged.body.data.tipId, tag: 'menu' }]);
  // Never in the supporter's answer.
  assert.doesNotMatch(JSON.stringify(tagged.body), /menu/);
});

test('the same key with a different body is a conflict', async () => {
  const { body: q } = await quote(stack.api);
  const key = randomUUID();
  assert.equal(
    (await intent(stack.api, { quoteId: q.data.quoteId, message: 'one' }, key))
      .status,
    201,
  );
  const second = await intent(
    stack.api,
    { quoteId: q.data.quoteId, message: 'two' },
    key,
  );
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'IDEMPOTENCY_CONFLICT');
});

test('expired and used quotes are refused', async () => {
  const { body: q } = await quote(stack.api);
  await database.pool.query(
    `UPDATE tip_quotes SET expires_at = now() - interval '1 minute' WHERE id = $1`,
    [q.data.quoteId],
  );
  const expired = await intent(stack.api, { quoteId: q.data.quoteId });
  assert.equal(expired.status, 409);
  assert.equal(expired.body.error.code, 'QUOTE_EXPIRED');

  const { body: fresh } = await quote(stack.api);
  assert.equal(
    (await intent(stack.api, { quoteId: fresh.data.quoteId })).status,
    201,
  );
  const used = await intent(stack.api, { quoteId: fresh.data.quoteId });
  assert.equal(used.status, 409);
  assert.equal(used.body.error.code, 'QUOTE_ALREADY_USED');
});

test('CORS allows only the web origin', async () => {
  const preflight = (origin) =>
    fetch(`${stack.api}/v1/tip-intents`, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,idempotency-key',
      },
    });
  const ok = await preflight(WEB);
  assert.equal(ok.headers.get('access-control-allow-origin'), WEB);
  assert.match(
    ok.headers.get('access-control-allow-headers') ?? '',
    /idempotency-key/,
  );
  assert.equal(ok.headers.get('access-control-allow-credentials'), null);
  const evil = await preflight('https://evil.example');
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  const health = await fetch(`${stack.api}/health/live`, {
    headers: { origin: WEB },
  });
  assert.equal(health.headers.get('access-control-allow-origin'), null);
});

test('the 31st quote in a minute from one address is rate limited', async () => {
  const limited = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB },
  });
  try {
    // Until Redis connects the limiter fails open by design; count only once it is ready.
    const deadline = Date.now() + 5000;
    while ((await fetch(`${limited.api}/health/ready`)).status !== 200) {
      if (Date.now() > deadline) throw new Error('API never became ready');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // A fixed window must not roll over mid-test.
    const intoMinute = Date.now() % 60_000;
    if (intoMinute > 55_000)
      await new Promise((resolve) => setTimeout(resolve, 60_500 - intoMinute));
    for (let i = 0; i < 30; i += 1)
      assert.equal((await quote(limited.api)).status, 201);
    const refused = await quote(limited.api);
    assert.equal(refused.status, 429);
    assert.equal(refused.body.error.code, 'RATE_LIMITED');
    assert.ok(Number(refused.headers.get('retry-after')) >= 1);
    // The web app (another origin) waits for Retry-After before its one retry of a refused read,
    // so CORS must let it read the header.
    const fromWeb = await post(
      limited.api,
      '/v1/tip-quotes',
      { handle: 'ada', amountMinor: '200000', currency: 'NGN' },
      { origin: WEB },
    );
    assert.equal(fromWeb.status, 429);
    assert.match(
      fromWeb.headers.get('access-control-expose-headers') ?? '',
      /retry-after/i,
    );
  } finally {
    await limited.stop();
  }
});

const statusOf = (api, tipId, token) =>
  fetch(`${api}/v1/tips/${tipId}/status`, {
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });

test('tip status needs the tip’s own token and never shows the message', async () => {
  const { body: q } = await quote(stack.api);
  const { body: a } = await intent(stack.api, {
    quoteId: q.data.quoteId,
    message: 'hidden-note',
  });
  const { body: other } = await intent(stack.api, {
    quoteId: (await quote(stack.api)).body.data.quoteId,
  });
  const ok = await statusOf(stack.api, a.data.tipId, a.data.statusToken);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  const text = await ok.text();
  assert.doesNotMatch(text, /hidden-note/);
  const view = JSON.parse(text).data;
  assert.equal(view.state, 'waiting');
  assert.equal(view.recipient.handle, 'ada');
  // The photo her public page shows (the seeded demo portrait).
  assert.equal(view.recipient.avatarPath, '/portraits/ada.webp');
  for (const token of ['wrong', undefined, other.data.statusToken]) {
    const refused = await statusOf(stack.api, a.data.tipId, token);
    assert.equal(refused.status, 404);
    assert.equal((await refused.json()).error.code, 'NOT_FOUND');
  }
  assert.equal((await statusOf(stack.api, 'not-a-uuid', 'x')).status, 404);
});

const tipFor = async (api) => {
  const { body: q } = await quote(api);
  const { body } = await intent(api, { quoteId: q.data.quoteId });
  return {
    ...body.data,
    reference: body.data.checkoutUrl.split('/mock-checkout/')[1],
  };
};
const pretend = (api, reference, outcome) =>
  post(api, `/v1/mock-provider/checkout/${reference}`, { outcome });
const stateOf = async (api, tipId, token) =>
  (await (await statusOf(api, tipId, token)).json()).data.state;

test('a supporter’s consent for their note is kept, and the paid receipt says so without the note', async () => {
  const { body: q } = await quote(stack.api);
  const created = await intent(stack.api, {
    quoteId: q.data.quoteId,
    message: 'consented-note',
    noteMayShow: true,
  });
  assert.equal(created.status, 201);
  const { tipId, statusToken, checkoutUrl } = created.body.data;
  const { rows } = await database.pool.query(
    'SELECT may_show FROM tip_messages WHERE tip_id = $1',
    [tipId],
  );
  assert.equal(rows[0].may_show, true);
  await pretend(stack.api, checkoutUrl.split('/mock-checkout/')[1], 'succeed');
  const receipt = await statusOf(stack.api, tipId, statusToken);
  const text = await receipt.text();
  assert.doesNotMatch(text, /consented-note/);
  assert.equal(JSON.parse(text).data.noteMayShow, true);
  // Consent is only ever true: false is not a value the form sends.
  const refused = await intent(stack.api, {
    quoteId: (await quote(stack.api)).body.data.quoteId,
    message: 'x',
    noteMayShow: false,
  });
  assert.equal(refused.status, 400);
});

test('the pretend checkout shows what is being paid', async () => {
  const tip = await tipFor(stack.api);
  const response = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${tip.reference}`,
  );
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.amountMinor, '200000');
  assert.equal(data.currency, 'NGN');
  assert.ok(data.recipientDisplayName.length > 0);
  const unknown = await fetch(
    `${stack.api}/v1/mock-provider/checkout/mock_pay_${randomUUID()}`,
  );
  assert.equal(unknown.status, 404);
  assert.equal(
    (await pretend(stack.api, `mock_pay_${randomUUID()}`, 'succeed')).status,
    404,
  );
});

test('a pretend payment that succeeds returns to a paid receipt', async () => {
  const tip = await tipFor(stack.api);
  const { status, body } = await pretend(stack.api, tip.reference, 'succeed');
  assert.equal(status, 201);
  // The reference alone never yields the receipt token: the tab that tipped already holds it.
  assert.equal(body.data.returnUrl, `${WEB}/tip/${tip.tipId}`);
  assert.equal(await stateOf(stack.api, tip.tipId, tip.statusToken), 'paid');
});

test('the paid receipt carries the public tip id only while developer_api is on (public API step 7)', async () => {
  const minted = async (tipId) =>
    (
      await database.pool.query(
        'SELECT count(*)::int AS n FROM api_tip_ids WHERE tip_id = $1',
        [tipId],
      )
    ).rows[0].n;
  const view = async (tip) =>
    (await (await statusOf(stack.api, tip.tipId, tip.statusToken)).json()).data;
  const tip = await tipFor(stack.api);
  await pretend(stack.api, tip.reference, 'succeed');
  try {
    await setSwitch(database.pool, 'developer_api', false);
    const off = await view(tip);
    assert.equal(off.state, 'paid');
    assert.equal('publicId' in off, false);
    assert.equal(await minted(tip.tipId), 0);
    await setSwitch(database.pool, 'developer_api', true);
    const on = await view(tip);
    assert.match(on.publicId, /^tip_[0-9A-Za-z]{24}$/);
    assert.equal(await minted(tip.tipId), 1);
  } finally {
    await setSwitch(database.pool, 'developer_api', false);
  }
});

test('a declined pretend payment shows declined', async () => {
  const tip = await tipFor(stack.api);
  assert.equal(
    (await pretend(stack.api, tip.reference, 'decline')).status,
    201,
  );
  assert.equal(
    await stateOf(stack.api, tip.tipId, tip.statusToken),
    'declined',
  );
});

test('a payment the provider never reports is found by reconciliation', async () => {
  const { reconcileAttempts } =
    await import('../../packages/database/dist/index.js');
  const { createMockProvider } =
    await import('../../packages/payments/dist/index.js');
  const { Redis } = await import('./helpers.mjs');
  const tip = await tipFor(stack.api);
  assert.equal(
    (await pretend(stack.api, tip.reference, 'no-reply')).status,
    201,
  );
  assert.equal(await stateOf(stack.api, tip.tipId, tip.statusToken), 'waiting');
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  try {
    const provider = createMockProvider({ redis, prefix: stack.prefix });
    await reconcileAttempts({
      db: database.db,
      provider,
      now: new Date(),
      minAgeMs: 0,
    });
  } finally {
    await redis.quit();
  }
  assert.equal(await stateOf(stack.api, tip.tipId, tip.statusToken), 'paid');
});

test('the outcome cannot be changed once chosen', async () => {
  const tip = await tipFor(stack.api);
  await pretend(stack.api, tip.reference, 'succeed');
  const again = await pretend(stack.api, tip.reference, 'decline');
  assert.equal(again.status, 201);
  assert.equal(await stateOf(stack.api, tip.tipId, tip.statusToken), 'paid');
  assert.equal((await pretend(stack.api, tip.reference, 'forged')).status, 400);
});

test('fix: an expired tip can no longer be paid on the pretend checkout', async () => {
  const { expireStaleTips } =
    await import('../../packages/database/dist/index.js');
  const tip = await tipFor(stack.api);
  await database.pool.query(
    `UPDATE tip_quotes SET expires_at = now() - interval '2 hours'
       WHERE id = (SELECT i.quote_id FROM payment_intents i JOIN tips t ON t.intent_id = i.id WHERE t.id = $1)`,
    [tip.tipId],
  );
  const pending = async () => ({
    status: 'pending',
    amountMinor: 0n,
    currency: 'NGN',
    feeMinor: 0n,
  });
  await expireStaleTips({
    db: database.db,
    provider: { verifyTransaction: pending },
    now: new Date(),
  });
  const summary = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${tip.reference}`,
  );
  assert.equal(summary.status, 409);
  assert.equal((await summary.json()).error.code, 'TIP_NOT_PAYABLE');
  const paid = await pretend(stack.api, tip.reference, 'succeed');
  assert.equal(paid.status, 409);
  assert.equal(paid.body.error.code, 'TIP_NOT_PAYABLE');
  assert.equal(
    await stateOf(stack.api, tip.tipId, tip.statusToken),
    'cancelled',
  );
});

test('minor: replaying a tip that expired before reaching the provider is refused, not a 500', async () => {
  const { createPaymentIntent, createQuote, expireStaleTips } =
    await import('../../packages/database/dist/index.js');
  const quoted = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const key = randomUUID();
  // As if the first request crashed after creating the tip, before the provider was called.
  await createPaymentIntent(database.db, {
    quoteId: quoted.quoteId,
    idempotencyKey: key,
  });
  await database.pool.query(
    `UPDATE tip_quotes SET expires_at = now() - interval '2 hours' WHERE id = $1`,
    [quoted.quoteId],
  );
  const never = async () => {
    throw new Error(
      'the provider must not be asked about a payment it never saw',
    );
  };
  // Looked up by its attempt id, the provider has no such payment, so the tip is cancelled.
  await expireStaleTips({
    db: database.db,
    provider: {
      name: 'mock',
      findPayment: async () => null,
      verifyTransaction: never,
    },
    now: new Date(),
  });
  const replay = await intent(stack.api, { quoteId: quoted.quoteId }, key);
  assert.equal(replay.status, 409);
  assert.equal(replay.body.error.code, 'TIP_NOT_PAYABLE');
});

test('minor: behind a trusted proxy each supporter has their own rate limit', async () => {
  const proxied = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      TRUST_PROXY_HOPS: '1',
      RATE_LIMIT_QUOTES_PER_MIN: '1',
    },
  });
  try {
    const deadline = Date.now() + 5000;
    while ((await fetch(`${proxied.api}/health/ready`)).status !== 200) {
      if (Date.now() > deadline) throw new Error('API never became ready');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const intoMinute = Date.now() % 60_000;
    if (intoMinute > 55_000)
      await new Promise((resolve) => setTimeout(resolve, 60_500 - intoMinute));
    const from = (ip) =>
      post(
        proxied.api,
        '/v1/tip-quotes',
        { handle: 'ada', amountMinor: '200000', currency: 'NGN' },
        { 'x-forwarded-for': ip },
      );
    assert.equal((await from('203.0.113.7')).status, 201);
    assert.equal((await from('203.0.113.7')).status, 429);
    assert.equal((await from('198.51.100.9')).status, 201);
    // One IPv6 /64 (a single household or phone) shares a bucket.
    assert.equal((await from('2001:db8:1:2::1')).status, 201);
    assert.equal((await from('2001:db8:1:2:ffff::9')).status, 429);
  } finally {
    await proxied.stop();
  }
});

// A production copy may start on bachs-live with live payments switched off: checkout is closed.
// Built from a fake live adapter, so no production config and no request ever reaches Bachs.
const livePaymentsOff = {
  PAYMENT_PROVIDER: 'bachs-live',
  PAYMENTS_LIVE_ENABLED: false,
  WEB_ORIGIN: WEB,
  STATUS_TOKEN_SECRET: 'test-only-status-token-secret-32-characters',
};
const silentLogger = { info() {}, warn() {}, error() {} };
const checkoutRows = async () =>
  (
    await database.pool.query(
      `SELECT (SELECT count(*) FROM tip_quotes)::int AS quotes,
              (SELECT count(*) FROM payment_intents)::int AS intents,
              (SELECT count(*) FROM tips)::int AS tips,
              (SELECT count(*) FROM payment_attempts)::int AS attempts`,
    )
  ).rows[0];

test('with bachs-live and payments off, a new tip is refused as not open and nothing is written', async () => {
  const calls = [];
  const live = {
    name: 'bachs-live',
    environment: 'live',
    async initializePayment(input) {
      calls.push(input);
      throw new Error('a closed checkout must never reach Bachs');
    },
    async getCheckoutUrl() {
      throw new Error('a closed checkout must never reach Bachs');
    },
  };
  const service = new CheckoutService(
    livePaymentsOff,
    { db: database.db },
    live,
    null,
    live,
    silentLogger,
  );
  // A quote taken before checkout closed (or by hand): its intent is still refused.
  const { quoteId } = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const before = await checkoutRows();
  const notOpen = (error) => {
    assert.equal(error.code, 'TIPPING_NOT_OPEN');
    assert.equal(error.getStatus(), 409);
    return true;
  };
  await assert.rejects(
    service.quote({ handle: 'ada', amountMinor: '200000', currency: 'NGN' }),
    notOpen,
  );
  await assert.rejects(
    service.createIntent({ quoteId }, randomUUID()),
    notOpen,
  );
  assert.deepEqual(await checkoutRows(), before);
  assert.deepEqual(calls, []);
});

/** A live copy with payments on, limited to `handles`. The adapter records and never leaves here. */
function limitedStage(handles) {
  const calls = [];
  const live = {
    name: 'bachs-live',
    environment: 'live',
    async initializePayment(input) {
      calls.push(input);
      throw new Error('stop here: the gate let this through');
    },
    async getCheckoutUrl() {
      throw new Error('not reached');
    },
  };
  const service = new CheckoutService(
    {
      ...livePaymentsOff,
      PAYMENTS_LIVE_ENABLED: true,
      LIVE_CHECKOUT_HANDLES: handles,
    },
    { db: database.db },
    live,
    null,
    live,
    silentLogger,
  );
  return { service, calls };
}
const notOpenError = (error) => {
  assert.equal(error.code, 'TIPPING_NOT_OPEN');
  assert.equal(error.getStatus(), 409);
  return true;
};
const quoteFor = (handle) =>
  createQuote(database.db, { handle, tipMinor: 200000n, currency: 'NGN' });
const asks = (handle) => ({
  handle,
  amountMinor: '200000',
  currency: 'NGN',
});

test('limited stage: a named handle can quote and reach the provider, in any letter case', async () => {
  const { service, calls } = limitedStage(['ada']);
  assert.equal((await service.quote(asks('ada'))).handle.toLowerCase(), 'ada');
  assert.equal((await service.quote(asks('ADA'))).handle.toLowerCase(), 'ada');
  const { quoteId } = await quoteFor('ada');
  // Past the gate: the account check or the provider stops it, never TIPPING_NOT_OPEN.
  await service.createIntent({ quoteId }, randomUUID()).catch((error) => {
    assert.notEqual(error.code, 'TIPPING_NOT_OPEN');
  });
  assert.ok(calls.length <= 1);
});

test('limited stage: anyone else is refused on the server, even with a quote made by hand, writing nothing', async () => {
  const { service, calls } = limitedStage(['ada']);
  const { quoteId } = await quoteFor('tobi');
  const before = await checkoutRows();
  await assert.rejects(service.quote(asks('tobi')), notOpenError);
  await assert.rejects(
    service.createIntent({ quoteId }, randomUUID()),
    notOpenError,
  );
  await assert.rejects(service.quote(asks('nobody_here')), notOpenError);
  await assert.rejects(
    service.createIntent({ quoteId: randomUUID() }, randomUUID()),
    notOpenError,
  );
  assert.deepEqual(await checkoutRows(), before);
  assert.deepEqual(calls, []);
});

test('limited stage: a page is named by its current handle; an old one in the list opens nothing', async () => {
  const { rows } = await database.pool.query(
    `SELECT id FROM profiles WHERE handle_lower = 'tobi'`,
  );
  const alias = `tobi_old_${randomUUID().slice(0, 6).replaceAll('-', '')}`;
  await database.pool.query(
    `INSERT INTO handle_aliases (handle_lower, profile_id) VALUES ($1, $2)`,
    [alias, rows[0].id],
  );
  const { service: byOld } = limitedStage([alias]);
  await assert.rejects(byOld.quote(asks(alias)), notOpenError);
  await assert.rejects(byOld.quote(asks('tobi')), notOpenError);
});

test('limited stage: an empty list refuses everyone, and a star lets everyone through', async () => {
  const { service: none } = limitedStage([]);
  await assert.rejects(none.quote(asks('ada')), notOpenError);
  const { quoteId } = await quoteFor('ada');
  await assert.rejects(
    none.createIntent({ quoteId }, randomUUID()),
    notOpenError,
  );
  const { service: all } = limitedStage('*');
  assert.ok((await all.quote(asks('tobi'))).quoteId);
  assert.ok((await all.quote(asks('ada'))).quoteId);
});

test('limited stage: a setting left out of the config refuses everyone', async () => {
  const live = { name: 'bachs-live', environment: 'live' };
  const service = new CheckoutService(
    { ...livePaymentsOff, PAYMENTS_LIVE_ENABLED: true },
    { db: database.db },
    live,
    null,
    live,
    silentLogger,
  );
  await assert.rejects(service.quote(asks('ada')), notOpenError);
});

test('webhooks are still verified and recorded with payments off', async () => {
  const eventId = `evt_${randomUUID()}`;
  const live = {
    name: 'bachs-live',
    environment: 'live',
    verifyWebhook(body) {
      if (body.toString() !== 'signed')
        return { ok: false, reason: 'bad_signature' };
      return {
        ok: true,
        event: {
          kind: 'payment',
          eventId,
          eventType: 'collection.succeeded',
          providerReference: 'acct_unknown:chk_unknown',
          operationReference: randomUUID(),
          accountReference: 'acct_unknown',
          status: 'pending',
        },
      };
    },
  };
  const webhooks = new BachsWebhookController(
    live,
    silentLogger,
    new WebhookService({ db: database.db }),
  );
  await assert.rejects(
    webhooks.receive({ rawBody: Buffer.from('forged'), headers: {} }),
    { status: 401 },
  );
  const { data } = await webhooks.receive({
    rawBody: Buffer.from('signed'),
    headers: {},
  });
  assert.equal(data.outcome, 'unmatched');
  const { rows } = await database.pool.query(
    `SELECT provider FROM unmatched_provider_events WHERE provider_event_id = $1`,
    [eventId],
  );
  assert.deepEqual(rows, [{ provider: 'bachs' }]);
});

// Live payments hold (spec 2026-12-14): off, a tip can't start (the closed state tip pages show);
// a tip already started still finishes; on, everything is as before. Pretend provider only.
test('live payments held: quotes and intents refuse as closed; a tip already started still finishes', async (t) => {
  t.after(() => setSwitch(database.pool, 'live_payments', true));
  const started = await tipFor(stack.api);
  const { body: earlier } = await quote(stack.api);
  const tipsBefore = (
    await database.pool.query('SELECT count(*)::int AS n FROM tips')
  ).rows[0].n;

  await setSwitch(database.pool, 'live_payments', false);
  const refusedQuote = await quote(stack.api);
  assert.equal(refusedQuote.status, 409);
  assert.equal(refusedQuote.body.error.code, 'TIPPING_NOT_OPEN');
  const refusedIntent = await intent(stack.api, {
    quoteId: earlier.data.quoteId,
  });
  assert.equal(refusedIntent.status, 409);
  assert.equal(refusedIntent.body.error.code, 'TIPPING_NOT_OPEN');
  assert.doesNotMatch(JSON.stringify(refusedIntent.body), /bachs/i);
  assert.equal(
    (await database.pool.query('SELECT count(*)::int AS n FROM tips')).rows[0]
      .n,
    tipsBefore,
    'nothing was written',
  );
  // The payment started before the hold is confirmed as usual.
  const paid = await pretend(stack.api, started.reference, 'succeed');
  assert.equal(paid.status, 201);
  assert.equal(
    await stateOf(stack.api, started.tipId, started.statusToken),
    'paid',
  );

  await setSwitch(database.pool, 'live_payments', true);
  const reopened = await quote(stack.api);
  assert.equal(reopened.status, 201);
  const created = await intent(stack.api, {
    quoteId: reopened.body.data.quoteId,
  });
  assert.equal(created.status, 201);
});

// Review item 1: the hold closes new attempts only. A retry with the same key gets back the tip and
// checkout link it already has, so a payment started before the hold can finish.
test('live payments held: a retry with the same key replays the started tip and its checkout link', async (t) => {
  t.after(() => setSwitch(database.pool, 'live_payments', true));
  const { body: q } = await quote(stack.api);
  const key = randomUUID();
  const body = { quoteId: q.data.quoteId };
  const first = await intent(stack.api, body, key);
  assert.equal(first.status, 201);

  await setSwitch(database.pool, 'live_payments', false);
  const again = await intent(stack.api, body, key);
  assert.equal(again.status, 201);
  assert.equal(again.body.data.tipId, first.body.data.tipId);
  assert.equal(again.body.data.statusToken, first.body.data.statusToken);
  assert.equal(again.body.data.checkoutUrl, first.body.data.checkoutUrl);
  // A different key is a new attempt: still closed.
  const fresh = await intent(stack.api, body, randomUUID());
  assert.equal(fresh.status, 409);
  assert.equal(fresh.body.error.code, 'TIPPING_NOT_OPEN');
});

// Re-review minor 1: the PAYMENTS_LIVE gate stays as today, before the replay. A same-key retry on a
// copy with live payments off (or a page not on the list) is refused; only the hold lets it replay.
test('with PAYMENTS_LIVE off, a same-key retry of a tip that has its checkout is refused as not open', async () => {
  const { body: q } = await quote(stack.api);
  const key = randomUUID();
  const first = await intent(stack.api, { quoteId: q.data.quoteId }, key);
  assert.equal(first.status, 201);
  assert.ok(first.body.data.checkoutUrl);
  const live = { name: 'bachs-live', environment: 'live' };
  const closedCopy = new CheckoutService(
    livePaymentsOff,
    { db: database.db },
    live,
    null,
    live,
    silentLogger,
  );
  await assert.rejects(
    closedCopy.createIntent({ quoteId: q.data.quoteId }, key),
    notOpenError,
  );
  const { service: limited } = limitedStage(['tobi']);
  await assert.rejects(
    limited.createIntent({ quoteId: q.data.quoteId }, key),
    notOpenError,
  );
});

// Measurement (plan 2026-12-22, Task 2): amount choice, channel and device kept beside a tip.
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const measureRows = async (tipId) =>
  (
    await database.pool.query(
      'SELECT amount_choice, channel, device FROM tip_measures WHERE tip_id = $1',
      [tipId],
    )
  ).rows;
/** A fresh quote's intent, sent as a phone, with whatever else the test adds. */
async function measured(extra = {}, headers = {}, key = randomUUID()) {
  const { body: q } = await quote(stack.api);
  return post(
    stack.api,
    '/v1/tip-intents',
    { quoteId: q.data.quoteId, ...extra },
    { 'idempotency-key': key, 'user-agent': PHONE, ...headers },
  );
}
const BODY_SHAPE = ['checkoutUrl', 'statusToken', 'tipId'];

test('a tip keeps its choice, channel and device', async () => {
  const phone = await measured({
    measure: { amountChoice: 'typed', channel: 'qr' },
  });
  assert.equal(phone.status, 201);
  assert.deepEqual(await measureRows(phone.body.data.tipId), [
    { amount_choice: 'typed', channel: 'qr', device: 'mobile' },
  ]);
  const desktop = await measured(
    { measure: { amountChoice: 'tapped' } },
    { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
  );
  assert.deepEqual(await measureRows(desktop.body.data.tipId), [
    { amount_choice: 'tapped', channel: null, device: 'desktop' },
  ]);
});

test('privacy signals store nothing', async (t) => {
  t.after(() => setSwitch(database.pool, 'analytics', true));
  const measure = { amountChoice: 'typed', channel: 'qr' };
  const refused = async (headers) => {
    const made = await measured({ measure }, headers);
    assert.equal(made.status, 201);
    assert.deepEqual(Object.keys(made.body.data).sort(), BODY_SHAPE);
    assert.deepEqual(await measureRows(made.body.data.tipId), []);
  };
  await refused({ 'sec-gpc': '1' });
  await refused({ dnt: '1' });
  await setSwitch(database.pool, 'analytics', false);
  await refused({});
});

test('a bad measure never refuses a tip', async () => {
  for (const measure of [
    'x',
    null,
    [],
    {},
    { amountChoice: 'other' },
    { channel: 5, extra: 1 },
  ]) {
    const made = await measured({ measure });
    assert.equal(made.status, 201, JSON.stringify(measure));
    assert.deepEqual(await measureRows(made.body.data.tipId), []);
  }
  // One bad part is dropped alone; an unknown key is ignored.
  const half = await measured({
    measure: { amountChoice: 'preselected', channel: 'carrier', extra: 1 },
  });
  assert.equal(half.status, 201);
  assert.deepEqual(await measureRows(half.body.data.tipId), [
    { amount_choice: 'preselected', channel: null, device: 'mobile' },
  ]);
});

test('an older page still works', async () => {
  const made = await measured();
  assert.equal(made.status, 201);
  assert.deepEqual(await measureRows(made.body.data.tipId), []);
});

test('a replay keeps the first measure', async () => {
  const { body: q } = await quote(stack.api);
  const key = randomUUID();
  const send = (measure) =>
    post(
      stack.api,
      '/v1/tip-intents',
      { quoteId: q.data.quoteId, ...(measure ? { measure } : {}) },
      { 'idempotency-key': key, 'user-agent': PHONE },
    );
  const first = await send({ amountChoice: 'tapped', channel: 'link' });
  // Not in the request fingerprint: a different or missing measure is the same request.
  for (const measure of [{ amountChoice: 'typed', channel: 'qr' }, undefined]) {
    const again = await send(measure);
    assert.equal(again.status, 201);
    assert.equal(again.body.data.tipId, first.body.data.tipId);
  }
  assert.deepEqual(await measureRows(first.body.data.tipId), [
    { amount_choice: 'tapped', channel: 'link', device: 'mobile' },
  ]);
});

test('a measure that cannot be saved leaves the tip', async (t) => {
  await database.pool.query(
    'ALTER TABLE tip_measures ADD CONSTRAINT tip_measures_broken CHECK (false) NOT VALID',
  );
  t.after(() =>
    database.pool.query(
      'ALTER TABLE tip_measures DROP CONSTRAINT tip_measures_broken',
    ),
  );
  const logged = stack.logs.length;
  const made = await measured({ measure: { amountChoice: 'typed' } });
  assert.equal(made.status, 201);
  assert.deepEqual(Object.keys(made.body.data).sort(), BODY_SHAPE);
  assert.deepEqual(await measureRows(made.body.data.tipId), []);
  const warnings = stack.logs
    .slice(logged)
    .filter((line) => line.event === 'checkout.measure_failed');
  assert.equal(warnings.length, 1);
  // The event name only: no tip id, values or error text.
  assert.doesNotMatch(
    JSON.stringify(warnings[0]),
    new RegExp(`${made.body.data.tipId}|typed|tip_measures`),
  );
  const paid = await pretend(
    stack.api,
    made.body.data.checkoutUrl.split('/mock-checkout/')[1],
    'succeed',
  );
  assert.equal(paid.status, 201);
});
