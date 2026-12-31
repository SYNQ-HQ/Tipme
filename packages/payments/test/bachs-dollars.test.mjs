import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  BachsProtocolError,
  BachsRequestNotSentError,
  createBachsProvider,
} from '../dist/index.js';

/*
 * Tips from abroad (ADR-0018): a card is charged in dollars, on TipMe's own page only. Every request
 * gets a stubbed fetch: nothing here reaches the partner.
 */
const ATTEMPT = '0193f7a2-0000-7000-8000-00000000e00d';
const REFERENCE = 'platform:chk_usd_1';
const SECRET = 'webhook-secret-0123456789';

const json = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function fake(answer) {
  const calls = [];
  const provider = createBachsProvider({
    apiKey: 'sk_sandbox_test',
    environment: 'sandbox',
    webhookSecrets: [SECRET],
    platformOrganizationId: 'acct_platform',
    fetchImpl: async (url, init) => {
      calls.push({
        method: init.method,
        path: `${url.pathname}${url.search}`,
        headers: init.headers,
        body: init.body === undefined ? undefined : JSON.parse(init.body),
      });
      const next = typeof answer === 'function' ? answer(url, init) : answer;
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { provider, calls };
}

const input = {
  ui: 'embedded',
  attemptId: ATTEMPT,
  amountMinor: 1116n,
  currency: 'USD',
  successUrl: 'https://usetipme.xyz/tip/t1',
  cancelUrl: 'https://usetipme.xyz/tip/t1',
  idempotencyKey: `tipme-checkout-${ATTEMPT}`,
  paymentMethods: ['international_card'],
};
const created = {
  checkout_id: 'chk_usd_1',
  checkout_url: null,
  client_secret: 'chk_cs_pretend_1',
  status: 'open',
  expires_at: '2026-12-28T12:30:00Z',
};

test('a dollar tip opens on our page, priced in dollars, for a card from abroad only', async () => {
  const { provider, calls } = fake(json(created, 201));
  const opened = await provider.initializeCollectCheckout(input);
  assert.equal(opened.providerReference, REFERENCE);
  assert.equal(calls.length, 1);
  assert.equal('X-Account-Id' in calls[0].headers, false);
  assert.deepEqual(calls[0].body, {
    ui_mode: 'embedded',
    pricing: { amount: '11.16', currency: 'USD' },
    reference: ATTEMPT,
    success_url: input.successUrl,
    customer_creation: 'if_required',
    payment_method_types: ['USD_CARD'],
    customer_bears_fee: false,
    expires_in_minutes: 30,
  });
});

test('dollars go nowhere but our page, and never with naira’s ways to pay', async () => {
  for (const over of [
    { ui: 'hosted' },
    { ui: undefined },
    { paymentMethods: ['card'] },
    { paymentMethods: ['international_card', 'bank_transfer'] },
    { paymentMethods: undefined },
    { currency: 'GBP' },
    // And naira never takes the dollar card.
    { currency: 'NGN' },
  ]) {
    const { provider, calls } = fake(json(created, 201));
    await assert.rejects(
      async () => provider.initializeCollectCheckout({ ...input, ...over }),
      BachsRequestNotSentError,
      JSON.stringify(over),
    );
    assert.equal(calls.length, 0);
  }
});

const paid = (payment = {}, checkout = {}) =>
  fake((url) =>
    json(
      url.pathname.startsWith('/v1/checkout-sessions/')
        ? {
            checkout_id: 'chk_usd_1',
            checkout_url: null,
            status: 'completed',
            amount: '11.160000000000000000',
            currency: 'USD',
            payment_status: 'paid',
            charge: { payment_id: 'pay_1' },
            ...checkout,
          }
        : {
            payment_id: 'pay_1',
            status: 'succeeded',
            amount: '11.160000000000000000',
            amount_paid: '11.160000000000000000',
            currency: 'USD',
            fees: { amount: '1.16', currency: 'USD' },
            fee_paid_by: 'platform',
            settlement_currency: 'USD',
            payment_method: 'USD_CARD',
            payment_method_details: { type: 'card' },
            ...payment,
          },
    ),
  ).provider.verifyTransaction(REFERENCE);

test('a dollar payment reads back in cents, with its fee and charge', async () => {
  assert.deepEqual(await paid(), {
    status: 'succeeded',
    amountMinor: 1116n,
    currency: 'USD',
    feeMinor: 116n,
    feePaidBy: 'platform',
    method: 'USD_CARD',
    chargeReference: 'pay_1',
  });
});

test('dollars with no fee yet are held as collected, never succeeded', async () => {
  const read = await paid({ fees: null });
  assert.equal(read.status, 'pending');
  assert.equal(read.collected, true);
});

test('dollars that settled as another currency are held, never succeeded', async () => {
  const read = await paid({ settlement_currency: 'NGN' });
  assert.equal(read.status, 'pending');
  assert.equal(read.collected, true);
  assert.equal(read.settlementCurrency, 'NGN');
});

test('a dollar checkout paid in naira says naira, and a naira fee is refused', async () => {
  const read = await paid({
    currency: 'NGN',
    amount: '16500.00',
    amount_paid: '16500.00',
    fees: { amount: '330.00', currency: 'NGN' },
    payment_method: 'NGN_CARD',
  });
  assert.equal(read.currency, 'NGN');
  assert.equal(read.amountMinor, 0n);
  await assert.rejects(
    paid({ fees: { amount: '1650.00', currency: 'NGN' } }),
    BachsProtocolError,
  );
});

test('a dollar refund is sent in dollars; naira stays as it was', async () => {
  const send = async (over) => {
    const { provider, calls } = fake(
      json({ refund_id: 'rfnd_1', status: 'processing' }, 201),
    );
    await provider.refundPlatformCharge({
      chargeReference: 'pay_1',
      amountMinor: 950n,
      reference: 'tipme-tip-refund-1',
      idempotencyKey: 'tipme-tip-refund-1',
      ...over,
    });
    return calls[0].body;
  };
  assert.deepEqual(await send({ currency: 'USD' }), await send({}));
  assert.equal((await send({ currency: 'USD' })).amount, '9.50');
});

const rate = (over = {}) => ({
  quote_id: 'cqt_1',
  from_currency: 'USD',
  to_currency: 'NGN',
  from_amount: '100.00',
  to_amount: '137179.25',
  exchange_rate: '1371.7925',
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  ...over,
});

test('the rate is read from an exchange quote for $100, in kobo, rounded down', async () => {
  const { provider, calls } = fake(() => json(rate(), 201));
  assert.deepEqual(
    await provider.readExchangeRate({ from: 'USD', to: 'NGN' }),
    { rateMinor: 137179n },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/v1/conversions/quotes');
  assert.deepEqual(calls[0].body, {
    from_currency: 'USD',
    to_currency: 'NGN',
    amount: '100.00',
  });
  assert.match(calls[0].headers['Idempotency-Key'], /^tipme-rate-/);
  // Two readings are two questions: a repeated key could answer with an old rate.
  await provider.readExchangeRate({ from: 'USD', to: 'NGN' });
  assert.notEqual(
    calls[0].headers['Idempotency-Key'],
    calls[1].headers['Idempotency-Key'],
  );
});

test('a rate TipMe can’t trust is no rate', async () => {
  for (const over of [
    { from_currency: 'NGN', to_currency: 'USD' },
    { to_currency: 'GHS' },
    { exchange_rate: '0' },
    { exchange_rate: '0.00' },
    { exchange_rate: '-1371' },
    { exchange_rate: '1,371.79' },
    { exchange_rate: 'about 1371' },
    { exchange_rate: 1371.79 },
    { exchange_rate: null },
    { exchange_rate: '1'.repeat(30) },
    { expires_at: '2020-01-01T00:00:00Z' },
    { expires_at: 'soon' },
  ])
    await assert.rejects(
      fake(json(rate(over), 201)).provider.readExchangeRate({
        from: 'USD',
        to: 'NGN',
      }),
      JSON.stringify(over),
    );
  await assert.rejects(
    fake(json({ error_code: 'FORBIDDEN' }, 403)).provider.readExchangeRate({
      from: 'USD',
      to: 'NGN',
    }),
  );
  const { provider, calls } = fake(json(rate()));
  await assert.rejects(provider.readExchangeRate({ from: 'NGN', to: 'USD' }));
  assert.equal(calls.length, 0);
});

const refundEvent = (data, type = 'refund.paid') => {
  const body = Buffer.from(
    JSON.stringify({
      id: 'evt_1',
      type,
      organization_id: 'acct_platform',
      account: null,
      data: { refund_id: 'rfnd_1', charge_id: 'pay_1', ...data },
    }),
  );
  const at = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET)
    .update(`${at}.`)
    .update(body)
    .digest('hex');
  const read = fake(json({})).provider.verifyWebhook(body, {
    'x-bachs-signature-v2': `t=${at},v1=${signature}`,
  });
  assert.equal(read.ok, true);
  return read.event;
};

test('a refund event keeps its currency, or says it named none', () => {
  const dollars = refundEvent({ currency: 'USD', refunded_amount: '9.50' });
  assert.equal(dollars.currency, 'USD');
  assert.equal(dollars.refundedMinor, 950n);
  const silent = refundEvent({ refunded_amount: '9500.00' });
  assert.equal('currency' in silent, false);
  // Read in naira as always; a dollar tip never books it (the event didn't say dollars).
  assert.equal(silent.refundedMinor, 950000n);
  // Small letters are the same currency: an ordinary naira refund is never set aside for them.
  const small = refundEvent({ currency: 'ngn', refunded_amount: '9500.00' });
  assert.equal(small.currency, 'NGN');
  assert.equal(small.refundedMinor, 950000n);
});

// Turning the dollars into naira: https://docs.bachs.io/api-reference/conversions
const QUOTE = {
  quoteReference: 'cqt_1',
  dollarsMinor: 2_000n,
  nairaMinor: 2_743_585n,
};
const ASKED = { ...QUOTE, askedAt: new Date('2026-12-28T10:00:00Z') };
const conversion = (over = {}) => ({
  conversion_id: 'cvt_1',
  status: 'completed',
  from_currency: 'USD',
  to_currency: 'NGN',
  from_amount: '20.00',
  to_amount: '27435.85',
  exchange_rate: '1371.7925',
  created_at: '2026-12-31T21:00:00.000Z',
  quote_id: 'cqt_1',
  ...over,
});
const MADE = {
  exchangeReference: 'cvt_1',
  status: 'completed',
  dollarsMinor: 2_000n,
  nairaMinor: 2_743_585n,
  exchangedAt: new Date('2026-12-31T21:00:00.000Z'),
};
const make = (provider) =>
  provider.makeExchange({ ...QUOTE, idempotencyKey: 'tipme-exchange-1' });

test('an exchange is quoted for exact dollars, and says the naira and until when', async () => {
  const quoted = rate({ from_amount: '20.00', to_amount: '27435.85' });
  const { provider, calls } = fake(() => json(quoted, 201));
  assert.deepEqual(await provider.quoteExchange({ dollarsMinor: 2_000n }), {
    ...QUOTE,
    expiresAt: new Date(quoted.expires_at),
  });
  assert.equal(calls[0].path, '/v1/conversions/quotes');
  assert.equal(calls[0].body.amount, '20.00');
  for (const over of [
    { from_amount: '19.99' },
    { from_currency: 'NGN' },
    { to_currency: 'USD' },
    { to_amount: '0.00' },
    { to_amount: '-1' },
    { expires_at: '2020-01-01T00:00:00Z' },
    { quote_id: '' },
  ])
    await assert.rejects(
      fake(json({ ...quoted, ...over }, 201)).provider.quoteExchange({
        dollarsMinor: 2_000n,
      }),
      JSON.stringify(over),
    );
});

test('an exchange is made from its quote, once, under its own key', async () => {
  const { provider, calls } = fake(json(conversion(), 201));
  assert.deepEqual(await make(provider), MADE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/v1/conversions');
  assert.equal(calls[0].headers['Idempotency-Key'], 'tipme-exchange-1');
  assert.deepEqual(calls[0].body, {
    from_currency: 'USD',
    to_currency: 'NGN',
    amount: '20.00',
    quote_id: 'cqt_1',
  });
  for (const status of ['pending', 'failed'])
    assert.deepEqual(
      await make(fake(json(conversion({ status }), 201)).provider),
      { ...MADE, status },
    );
});

test('a refused exchange says so; any other bad answer leaves it unknown', async () => {
  for (const status of [400, 401, 403, 404])
    await assert.rejects(
      make(fake(json({ error_code: 'VALIDATION_ERROR' }, status)).provider),
      { name: 'ExchangeRefusedError', providerCode: 'VALIDATION_ERROR' },
    );
  for (const answer of [
    json({ error_code: 'CONFLICT' }, 409),
    json({ error_code: 'TOO_MANY_REQUESTS' }, 429),
    json({}, 500),
    json({ ok: true }, 201),
    json(conversion({ status: 'reversed' }), 201),
    json(conversion({ from_amount: '10.00' }), 201),
    json(conversion({ from_currency: 'NGN' }), 201),
    json(conversion({ quote_id: 'cqt_2' }), 201),
  ])
    await assert.rejects(make(fake(answer).provider), {
      name: 'UncertainProviderOutcomeError',
    });
});

test('an exchange is found again by its id, or by its quote on any page of the list', async () => {
  const one = fake(json(conversion()));
  assert.deepEqual(
    await one.provider.findExchange({ ...ASKED, exchangeReference: 'cvt_1' }),
    MADE,
  );
  assert.equal(one.calls[0].path, '/v1/conversions/cvt_1');

  const others = Array.from({ length: 100 }, (_, n) =>
    conversion({ conversion_id: `cvt_o${n}`, quote_id: `cqt_o${n}` }),
  );
  const pages = (last) =>
    fake((url) =>
      json(
        url.search.includes('offset=0')
          ? { total: 100 + last.length, limit: 100, offset: 0, items: others }
          : {
              total: 100 + last.length,
              limit: 100,
              offset: 100,
              items: last,
            },
      ),
    );
  const found = pages([conversion()]);
  assert.deepEqual(await found.provider.findExchange(ASKED), MADE);
  assert.equal(found.calls.length, 2);
  assert.match(
    found.calls[0].path,
    /^\/v1\/conversions\?from_currency=USD&to_currency=NGN&limit=100&offset=0$/,
  );
  // Not on any page: the partner never made it.
  assert.equal(await pages([]).provider.findExchange(ASKED), null);
  // A list that stops short of its own count is no answer.
  await assert.rejects(
    fake(
      json({ total: 5, limit: 100, offset: 0, items: [] }),
    ).provider.findExchange(ASKED),
  );
  // Two for one quote is never a pick.
  await assert.rejects(
    fake(
      json({
        total: 2,
        limit: 100,
        offset: 0,
        items: [conversion(), conversion({ conversion_id: 'cvt_2' })],
      }),
    ).provider.findExchange(ASKED),
  );
});

test('an exchange the partner lists without its quote is never taken for none', async () => {
  const list = (over) =>
    fake(
      json({
        total: 1,
        limit: 100,
        offset: 0,
        items: [conversion({ quote_id: null, ...over })],
      }),
    ).provider.findExchange(ASKED);
  // Made after it was asked for, and it says no quote: it may be ours.
  await assert.rejects(list({ created_at: '2026-12-28T10:00:05Z' }));
  // From long before, it can't be.
  assert.equal(await list({ created_at: '2026-12-27T10:00:00Z' }), null);
});
