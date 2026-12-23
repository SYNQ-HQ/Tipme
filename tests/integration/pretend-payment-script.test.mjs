import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { seedDemoProfiles } from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { setSwitch, startStack, WEB } from './helpers.mjs';

/*
 * The pretend partner's browser script (own checkout, step 2): what stands in for the real one in
 * development and tests. Its calls carry the payment's secret; success still comes only from a signed
 * webhook, as the real partner's does.
 */

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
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
beforeEach(async () => {
  for (const name of ['you_collect', 'own_checkout', 'live_payments'])
    await setSwitch(database.pool, name, true);
});

const post = (path, body, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    method: 'POST',
    headers: { origin: WEB, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const viewOf = async ({ tipId, statusToken }) => {
  const response = await fetch(`${stack.api}/v1/tips/${tipId}/payment`, {
    headers: { authorization: `Bearer ${statusToken}` },
  });
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).data;
};
async function opened(amountMinor = '200000') {
  await database.pool.query('UPDATE payment_intents SET address_key = NULL');
  const quote = await post('/v1/tip-quotes', {
    handle: 'tobi',
    amountMinor,
    currency: 'NGN',
  });
  const { quoteId } = (await quote.json()).data;
  const tip = (
    await (
      await post(
        '/v1/tip-intents',
        { quoteId },
        { 'idempotency-key': randomUUID() },
      )
    ).json()
  ).data;
  const payment = await post(
    `/v1/tips/${tip.tipId}/payment`,
    { ui: 'embedded' },
    { authorization: `Bearer ${tip.statusToken}` },
  );
  assert.equal(payment.status, 200, await payment.clone().text());
  return { ...tip, secret: (await payment.json()).data.clientSecret };
}
const call = async (action, body, status = 200) => {
  const response = await post(`/v1/mock-provider/browser/${action}`, body);
  assert.equal(response.status, status, await response.clone().text());
  return (await response.json()).data;
};
/** At most 25 reads: one tip is answered 30 times a minute. */
async function until(work, wanted) {
  let last;
  for (let i = 0; i < 25; i++) {
    last = await work();
    if (last === wanted) return last;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return last;
}

test('the view names the pretend script and the server’s time', async () => {
  const tip = await opened();
  const view = await viewOf(tip);
  assert.equal(view.scriptUrl, '/v1/mock-provider/browser/script.js');
  assert.ok(Math.abs(Date.parse(view.now) - Date.now()) < 60_000);
  assert.equal('returnUrl' in view, false);
});

test('the script and its frames: only TipMe’s site may frame them, and nothing is kept', async () => {
  const script = await fetch(`${stack.api}/v1/mock-provider/browser/script.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /^text\/javascript/);
  assert.equal(script.headers.get('cache-control'), 'no-store');
  const frame = await fetch(
    `${stack.api}/v1/mock-provider/browser/frame?part=cardNumber&color=%237a32f9`,
  );
  assert.equal(frame.status, 200);
  assert.match(frame.headers.get('content-type'), /^text\/html/);
  assert.match(
    frame.headers.get('content-security-policy'),
    new RegExp(`frame-ancestors ${new URL(WEB).origin}(;|$)`),
  );
  // Nothing from the address is echoed unless it is a known part or a colour.
  for (const query of [
    'part=%3Cscript%3E',
    'part=cardNumber&color=%22%3E%3Cscript%3Ealert(1)',
    'part=cardNumber&canvas=red%7D%3C/style%3E',
  ]) {
    const odd = await fetch(
      `${stack.api}/v1/mock-provider/browser/frame?${query}`,
    );
    assert.equal(odd.status, 400, query);
  }
});

test('an unknown secret opens nothing', async () => {
  for (const action of ['read', 'cancel'])
    await call(
      action,
      { secret: `mock_secret_pretend_${'0'.repeat(32)}` },
      404,
    );
  await call('read', { secret: 'x' }, 400);
});

test('a card: declined leaves the tip payable; then accepted, and paid by the signed webhook', async () => {
  const tip = await opened();
  const { secret } = tip;
  const fresh = await call('read', { secret });
  assert.deepEqual(fresh, {
    status: 'open',
    amount: '2000.000000000000000000',
    currency: 'NGN',
    paymentMethods: fresh.paymentMethods,
    email: null,
    instructions: null,
  });
  assert.ok(fresh.paymentMethods.includes('card'));
  await call('confirm', { secret, method: 'card', card: 'ok' }, 409); // no email yet
  await call('email', { secret, email: 'tobi@example.com' });
  await call('email', { secret, email: 'other@example.com' }, 409);
  assert.equal(
    (await call('confirm', { secret, method: 'card', card: 'declined' }))
      .result,
    'declined',
  );
  assert.equal((await viewOf(tip)).payment.open, true);
  for (const card of ['pin', 'otp'])
    assert.equal(
      (await call('confirm', { secret, method: 'card', card })).result,
      card,
    );
  assert.equal(
    (await call('verify', { secret, code: '000000' })).result,
    'declined',
  );
  await call('confirm', { secret, method: 'card', card: 'otp' });
  assert.equal(
    (await call('verify', { secret, code: '123456' })).result,
    'succeeded',
  );
  assert.equal(
    await until(async () => (await viewOf(tip)).state, 'paid'),
    'paid',
  );
  assert.equal((await call('read', { secret })).status, 'succeeded');
  await call('confirm', { secret, method: 'card', card: 'ok' }, 409);
  assert.equal(JSON.stringify(stack.logs).includes('tobi@example.com'), false);
  assert.equal(JSON.stringify(stack.logs).includes(secret), false);
});

test('a transfer: the same account until it is cancelled, and it arrives by itself', async () => {
  const waiting = await opened();
  await call('email', {
    secret: waiting.secret,
    email: 'tobi+never@example.com',
  });
  const details = async () =>
    (await call('confirm', { secret: waiting.secret, method: 'bank_transfer' }))
      .instructions;
  const first = await details();
  assert.equal(first.type, 'bank_transfer');
  assert.equal(first.amount, '2000.000000000000000000');
  // As the partner writes it: UTC, without saying so.
  assert.match(first.expiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}$/);
  assert.deepEqual(await details(), first);
  assert.deepEqual(
    (await call('read', { secret: waiting.secret })).instructions,
    first,
  );
  await call(
    'confirm',
    { secret: waiting.secret, method: 'card', card: 'ok' },
    409,
  );
  assert.deepEqual(await call('cancel', { secret: waiting.secret }), {
    cancelled: true,
  });
  assert.equal(
    (await call('read', { secret: waiting.secret })).instructions,
    null,
  );
  assert.notEqual((await details()).accountNumber, first.accountNumber);

  const stuck = await opened();
  await call('email', {
    secret: stuck.secret,
    email: 'tobi+never+nocancel@example.com',
  });
  await call('confirm', { secret: stuck.secret, method: 'bank_transfer' });
  assert.deepEqual(await call('cancel', { secret: stuck.secret }), {
    cancelled: false,
  });

  const arriving = await opened();
  await call('email', { secret: arriving.secret, email: 'tobi@example.com' });
  await call('confirm', { secret: arriving.secret, method: 'bank_transfer' });
  assert.equal((await viewOf(arriving)).state, 'waiting');
  assert.equal(
    await until(async () => (await viewOf(arriving)).state, 'paid'),
    'paid',
  );
});
