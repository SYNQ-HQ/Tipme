import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SANDBOX_API,
  SCRIPT_ORIGIN,
  createHandler,
  refusal,
  sandboxOnlyFetch,
} from './own-checkout-sandbox.mjs';

// Run by the owner, never by CI or an agent. These tests use a pretend partner: no network.
const KEY = 'sk_sandbox_TESTONLY_n0t_real';
const LIVE_LOOKING_KEY = ['sk', 'live', 'abcdefgh12345678'].join('_');

function partner() {
  const calls = [];
  const byKey = new Map();
  const fetchImpl = async (url, init = {}) => {
    const call = {
      url: String(url),
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
      body: init.body ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    const answer = (status, body) =>
      new Response(JSON.stringify(body), { status });
    if (call.method === 'GET')
      return answer(200, {
        checkout_id: call.url.split('/').at(-1),
        status: 'completed',
        payment_status: 'succeeded',
        amount: '2000.00',
        currency: 'NGN',
      });
    const key = call.headers['idempotency-key'];
    if (!byKey.has(key)) {
      if ([...byKey.values()].some((s) => s.reference === call.body.reference))
        return answer(409, { error_code: 'DUPLICATE_REFERENCE' });
      byKey.set(key, {
        checkout_id: `chk_${byKey.size + 1}`,
        client_secret: `secret${byKey.size + 1}`,
        checkout_url: null,
        status: 'open',
        reference: call.body.reference,
      });
    }
    return answer(201, byKey.get(key));
  };
  return { calls, fetchImpl };
}

function app(options = {}) {
  const lines = [];
  const fake = partner();
  const handler = createHandler({
    apiKey: KEY,
    fetchImpl: fake.fetchImpl,
    log: (line) => lines.push(line),
    ...options,
  });
  const ask = (path, { method = 'GET', body, host = '127.0.0.1:4790' } = {}) =>
    handler({ method, path, host, body: body && JSON.stringify(body) });
  return { ask, lines, calls: fake.calls };
}

test('it refuses anything but a sandbox key on a test machine', () => {
  assert.equal(refusal({ BACHS_SANDBOX_API_KEY: KEY }), null);
  assert.match(refusal({}), /BACHS_SANDBOX_API_KEY/);
  assert.match(
    refusal({ BACHS_SANDBOX_API_KEY: LIVE_LOOKING_KEY }),
    /sk_sandbox_/,
  );
  for (const live of [
    { NODE_ENV: 'production' },
    { RELEASE_KIND: 'live' },
    { PAYMENT_PROVIDER: 'bachs-live' },
    { PAYMENTS_LIVE_ENABLED: 'true' },
  ])
    assert.match(refusal({ BACHS_SANDBOX_API_KEY: KEY, ...live }), /live/);
});

test('a request to any other address is refused before it is sent', async () => {
  await assert.rejects(
    sandboxOnlyFetch(new URL('https://api.bachs.io/v1/checkout-sessions')),
    /not the sandbox/,
  );
});

test('the page carries the strict policy we would ship', async () => {
  const { headers, body } = await app().ask('/');
  const policy = headers['content-security-policy'];
  assert.match(policy, new RegExp(`script-src 'self' ${SCRIPT_ORIGIN}(;|$)`));
  assert.match(policy, new RegExp(`frame-src ${SCRIPT_ORIGIN}(;|$)`));
  assert.match(policy, /connect-src 'self'(;|$)/);
  assert.ok(!/script-src[^;]*unsafe/.test(policy));
  assert.ok(body.includes(`${SCRIPT_ORIGIN}/v1/bachs.js`));
});

test('TipMe’s own account: embedded, naira only, no account header', async () => {
  const { ask, calls, lines } = app();
  const made = await ask('/session', {
    method: 'POST',
    body: { kind: 'collect' },
  });
  assert.equal(made.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(made.body)).sort(), [
    'checkoutId',
    'clientSecret',
  ]);
  const first = calls[0];
  assert.equal(first.url, `${SANDBOX_API}/v1/checkout-sessions`);
  assert.equal(first.body.ui_mode, 'embedded');
  // A localhost return address is refused by the partner.
  assert.match(first.body.success_url, /^https:\/\/usetipme\.xyz\//);
  assert.deepEqual(first.body.pricing, { amount: '2000.00', currency: 'NGN' });
  assert.deepEqual(first.body.payment_method_types, [
    'NGN_CARD',
    'NGN_BANK_TRANSFER',
  ]);
  assert.ok(!('X-Account-Id' in first.headers));
  assert.ok(!('customer' in first.body));
  const said = lines.join('\n');
  assert.match(said, /PASS +E1/); // embedded session, secret and no link
  assert.match(said, /PASS +E2/); // the same key gives the same secret
  assert.match(said, /E3.*DUPLICATE_REFERENCE/); // a second session for one tip
  assert.ok(!said.includes(KEY));
  assert.ok(!said.includes('secret1'));
});

test('a creator’s own account: the account header and TipMe’s fee', async () => {
  const { ask, calls } = app({ account: 'acct_test' });
  await ask('/session', { method: 'POST', body: { kind: 'direct' } });
  assert.equal(calls[0].headers['X-Account-Id'], 'acct_test');
  assert.equal(calls[0].body.platform_fee, '100.00');
});

test('without an account the creator check says what to pass', async () => {
  const { ask, calls } = app();
  const made = await ask('/session', {
    method: 'POST',
    body: { kind: 'direct' },
  });
  assert.equal(made.status, 400);
  assert.match(made.body, /--account=/);
  assert.equal(calls.length, 0);
});

test('the result is read from the partner, never from the page', async () => {
  const { ask, lines } = app();
  await ask('/session', { method: 'POST', body: { kind: 'collect' } });
  const read = await ask('/result', { method: 'POST' });
  assert.equal(JSON.parse(read.body).paymentStatus, 'succeeded');
  assert.match(lines.join('\n'), /PASS +E4/);
});

test('a refusal shows the partner’s reason, and finds the field at fault', async () => {
  const sent = [];
  const { ask, lines } = app({
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      sent.push(body);
      return 'customer_creation' in body
        ? new Response(
            JSON.stringify({
              detail: 'Not allowed here',
              error_code: 'VALIDATION_ERROR',
              errors: [{ field: 'customer_creation', message: 'Not allowed' }],
            }),
            { status: 400 },
          )
        : new Response(
            JSON.stringify({
              checkout_id: 'chk_9',
              client_secret: 'secret9',
              checkout_url: null,
              status: 'open',
            }),
            { status: 201 },
          );
    },
  });
  const made = await ask('/session', {
    method: 'POST',
    body: { kind: 'collect' },
  });
  assert.equal(made.status, 200);
  const said = lines.join('\n');
  assert.match(said, /Not allowed here/);
  assert.match(said, /customer_creation: Not allowed/);
  assert.match(said, /accepted without customer_creation/);
  assert.equal(new Set(sent.map((b) => b.reference)).size, 2);
});

test('refused every way: the page gets the reason', async () => {
  const { ask } = app({
    fetchImpl: async () =>
      new Response('{"detail":"Not enabled","error_code":"FORBIDDEN"}', {
        status: 403,
      }),
  });
  const made = await ask('/session', {
    method: 'POST',
    body: { kind: 'collect' },
  });
  assert.equal(made.status, 502);
  assert.match(made.body, /Not enabled/);
});

test('only this machine’s own address is answered', async () => {
  const { status } = await app().ask('/session', {
    method: 'POST',
    body: { kind: 'collect' },
    host: 'evil.example',
  });
  assert.equal(status, 403);
});

test('a payment started before a restart can still be checked', async () => {
  const { ask, calls } = app();
  const read = await ask('/result', {
    method: 'POST',
    body: { id: 'chk_9', kind: 'collect' },
  });
  assert.equal(read.status, 200);
  assert.equal(calls[0].url, `${SANDBOX_API}/v1/checkout-sessions/chk_9`);
  const odd = await app().ask('/result', {
    method: 'POST',
    body: { id: '../x' },
  });
  assert.equal(odd.status, 400);
});

test('the plain start sends only what the partner’s example sends', async () => {
  const { ask, calls } = app();
  await ask('/session', { method: 'POST', body: { kind: 'plain' } });
  assert.deepEqual(Object.keys(calls[0].body).sort(), [
    'customer',
    'payment_method_types',
    'pricing',
    'reference',
    'success_url',
    'ui_mode',
  ]);
});
