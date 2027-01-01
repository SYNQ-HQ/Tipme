import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHandler } from './abroad-sandbox.mjs';
import { SANDBOX_API, SCRIPT_ORIGIN } from './own-checkout-sandbox.mjs';

// Run by the owner, never by CI or an agent. These tests use a pretend partner: no network.
const KEY = 'sk_sandbox_TESTONLY_n0t_real';
const HOST = '127.0.0.1:4791';
const MADE = {
  conversion_id: 'cvt_1',
  status: 'completed',
  from_currency: 'USD',
  to_currency: 'NGN',
  from_amount: '10.00',
  to_amount: '14850.00',
  exchange_rate: '1485.00',
  created_at: '2026-12-28T20:59:00Z',
  quote_id: 'cqt_1',
};

function app(overrides = {}) {
  const calls = [];
  const lines = [];
  const answers = {
    'POST /v1/checkout-sessions': {
      checkout_id: 'chk_1',
      client_secret: 'secret1',
      checkout_url: null,
      status: 'open',
    },
    'GET /v1/checkout-sessions/chk_1': {
      checkout_id: 'chk_1',
      status: 'completed',
      payment_status: 'succeeded',
      amount: '11.16',
      currency: 'USD',
      client_secret: 'secret1',
      charge: { id: 'ch_1' },
    },
    'GET /v1/payments/ch_1': {
      payment_id: 'ch_1',
      status: 'succeeded',
      amount: '11.16',
      amount_paid: '11.16',
      currency: 'USD',
      settlement_currency: 'USD',
      fees: { amount: '0.96', currency: 'USD' },
      fee_usd: '0.96',
      fee_paid_by: 'platform',
      payment_method: 'USD_CARD',
      payment_method_details: { type: 'card', card: { last4: '4242' } },
      customer: { email: 'someone@example.com' },
    },
    'GET /v1/balances': {
      balances: [
        {
          currency: 'USD',
          available_balance: '10.20',
          pending_balance: '0.00',
        },
      ],
    },
    'POST /v1/conversions/quotes': {
      quote_id: 'cqt_1',
      from_currency: 'USD',
      to_currency: 'NGN',
      from_amount: '10.00',
      to_amount: '14850.00',
      exchange_rate: '1485.00',
      expires_at: '2026-12-28T21:00:00Z',
    },
    'POST /v1/conversions': MADE,
    'GET /v1/conversions/cvt_1': MADE,
    'GET /v1/conversions': { total: 1, limit: 100, offset: 0, items: [MADE] },
    'POST /v1/refunds': {
      refund_id: 'rfnd_1',
      status: 'processing',
      currency: 'USD',
      requested_amount: '9.50',
    },
    ...overrides,
  };
  const fetchImpl = async (url, init = {}) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, SANDBOX_API);
    const name = `${init.method ?? 'GET'} ${pathname}`;
    calls.push({
      name,
      headers: init.headers ?? {},
      body: init.body ? JSON.parse(init.body) : null,
    });
    const answer = answers[name];
    if (typeof answer === 'number')
      return new Response('{"error_code":"REFUSED","detail":"Not for you"}', {
        status: answer,
      });
    return new Response(JSON.stringify(answer ?? {}), {
      status: answer ? 200 : 404,
    });
  };
  const handler = createHandler({
    apiKey: KEY,
    fetchImpl,
    log: (line) => lines.push(line),
  });
  const ask = (path, body, host = HOST) =>
    handler({
      method: body ? 'POST' : 'GET',
      path,
      host,
      body: body && JSON.stringify(body),
    });
  return { ask, calls, lines, said: () => lines.join('\n') };
}

test('a dollar price: dollars only, card only, on TipMe’s own account', async () => {
  const { ask, calls, said } = app();
  const made = await ask('/session', { kind: 'dollars' });
  assert.equal(made.status, 200);
  const { body, headers } = calls.find(
    (c) => c.name === 'POST /v1/checkout-sessions',
  );
  assert.deepEqual(body.pricing, { amount: '11.16', currency: 'USD' });
  assert.deepEqual(body.payment_method_types, ['USD_CARD']);
  assert.equal(body.ui_mode, 'embedded');
  assert.ok(!('X-Account-Id' in headers));
  assert.match(said(), /PASS +A1/);
});

test('the same price with a fixed naira amount beside it', async () => {
  const { ask, calls } = app();
  await ask('/session', { kind: 'naira-option' });
  const { body } = calls.find((c) => c.name === 'POST /v1/checkout-sessions');
  assert.deepEqual(body.pricing, {
    amount: '11.16',
    currency: 'USD',
    currency_options: { NGN: '16500.00' },
  });
});

test('the result says what was charged, what it cost and where it landed', async () => {
  const { ask, said } = app();
  await ask('/session', { kind: 'dollars' });
  const read = await ask('/result', {});
  assert.equal(read.status, 200);
  assert.match(said(), /PASS +A2.*11\.16 USD/);
  assert.match(said(), /A3.*0\.96 USD/);
  assert.match(said(), /A4.*settlement_currency USD/);
  assert.match(said(), /A5.*USD available 10\.20/);
});

test('a payment that did not come back in dollars is not a pass', async () => {
  const { ask, said } = app({
    'GET /v1/payments/ch_1': {
      payment_id: 'ch_1',
      status: 'succeeded',
      amount: '16500.00',
      currency: 'NGN',
    },
  });
  await ask('/session', { kind: 'dollars' });
  await ask('/result', {});
  assert.match(said(), /LOOK +A2.*NGN/);
  assert.match(said(), /LOOK +A3.*none yet/);
});

test('it lists the names of the payment’s fields, never a customer’s details', async () => {
  const { ask, said } = app();
  await ask('/session', { kind: 'dollars' });
  await ask('/result', {});
  assert.match(said(), /A6.*settlement_currency/);
  assert.ok(!said().includes('someone@example.com'));
  assert.ok(!said().includes('4242'));
});

test('the rate comes from a quote, which moves no money', async () => {
  const { ask, calls, said } = app();
  await ask('/rate', {});
  assert.deepEqual(
    calls.map((c) => c.name),
    ['POST /v1/conversions/quotes'],
  );
  assert.deepEqual(calls[0].body, {
    from_currency: 'USD',
    to_currency: 'NGN',
    amount: '10.00',
  });
  assert.match(said(), /PASS +A7.*1485\.00/);
});

test('a refused rate gives the reason', async () => {
  const { ask, said } = app({ 'POST /v1/conversions/quotes': 403 });
  await ask('/rate', {});
  assert.match(said(), /LOOK +A7.*Not for you/);
});

test('$10 of test dollars is exchanged at its quote and found again', async () => {
  const { ask, calls, said } = app();
  assert.equal((await ask('/exchange', {})).status, 200);
  assert.deepEqual(
    calls.map((c) => c.name),
    [
      'POST /v1/conversions/quotes',
      'POST /v1/conversions',
      'GET /v1/conversions/cvt_1',
      'GET /v1/conversions',
      'GET /v1/balances',
    ],
  );
  assert.deepEqual(calls[1].body, {
    from_currency: 'USD',
    to_currency: 'NGN',
    amount: '10.00',
    quote_id: 'cqt_1',
  });
  assert.match(said(), /PASS +A9.*completed.*14850\.00 NGN/);
  assert.match(said(), /PASS +A10/);
});

test('an exchange that is refused, still pending, or listed without its quote is never a pass', async () => {
  const refused = app({ 'POST /v1/conversions': 403 });
  await refused.ask('/exchange', {});
  assert.match(refused.said(), /LOOK +A9.*Not for you/);
  assert.doesNotMatch(refused.said(), /A10/);

  const nameless = { ...MADE, status: 'pending', quote_id: null };
  const { ask, said } = app({
    'POST /v1/conversions': nameless,
    'GET /v1/conversions/cvt_1': nameless,
    'GET /v1/conversions': { total: 1, items: [nameless] },
  });
  await ask('/exchange', {});
  assert.match(said(), /LOOK +A9.*pending/);
  assert.match(said(), /LOOK +A10.*no quote/);
});

test('a refund gives back the tip less our fee, once', async () => {
  const { ask, calls, said } = app();
  await ask('/session', { kind: 'dollars' });
  await ask('/result', {});
  const back = await ask('/refund', {});
  assert.equal(back.status, 200);
  const { body } = calls.find((c) => c.name === 'POST /v1/refunds');
  assert.equal(body.charge_id, 'ch_1');
  assert.equal(body.amount, '9.50');
  assert.match(said(), /PASS +A8.*USD/);
  await ask('/refund', {});
  const keys = calls
    .filter((c) => c.name === 'POST /v1/refunds')
    .map((c) => c.body.idempotency_key);
  assert.equal(new Set(keys).size, 1);
});

test('a refund before a paid payment is refused here', async () => {
  const { ask, calls } = app();
  assert.equal((await ask('/refund', {})).status, 400);
  assert.equal(calls.length, 0);
});

test('nothing secret is printed, and only this machine is answered', async () => {
  const { ask, said } = app();
  await ask('/session', { kind: 'dollars' });
  await ask('/result', {});
  await ask('/rate', {});
  assert.ok(!said().includes(KEY));
  assert.ok(!said().includes('secret1'));
  assert.equal(
    (await ask('/session', { kind: 'dollars' }, 'evil.example')).status,
    403,
  );
});

test('the page uses the one card box and the strict policy', async () => {
  const { ask } = app();
  const { headers, body } = await ask('/');
  assert.match(
    headers['content-security-policy'],
    new RegExp(`frame-src ${SCRIPT_ORIGIN}(;|$)`),
  );
  assert.ok(body.includes('/page.js'));
  const script = await ask('/page.js');
  assert.match(script.body, /create\(['"]card['"]/);
  assert.ok(!script.body.includes('cardNumber'));
});
