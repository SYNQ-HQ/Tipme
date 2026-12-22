import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { test } from 'node:test';
import {
  BachsApiError,
  BachsProtocolError,
  BachsRequestNotSentError,
  UncertainProviderOutcomeError,
  createBachsProvider,
} from '../dist/index.js';

/*
 * TipMe's own payment page (spec 2026-12-22-own-checkout-design): the same collect checkout, opened
 * for our page. The answers below follow the sandbox run of 22 Dec 2026 recorded in the spec: a null
 * checkout_url, and a client_secret that a read returns again. Every request gets a stubbed fetch.
 */
const ATTEMPT = '0193f7a2-0000-7000-8000-00000000e001';
const SECRET = 'chk_cs_0nLy4Test_do_not_log_8f2e';
const REFERENCE = 'platform:chk_emb_1';

const json = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function fake(answer, environment = 'sandbox') {
  const calls = [];
  const provider = createBachsProvider({
    apiKey: environment === 'live' ? 'sk_live_test' : 'sk_sandbox_test',
    environment,
    webhookSecrets: ['current-secret-0123456789'],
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
  attemptId: ATTEMPT,
  amountMinor: 200000n,
  currency: 'NGN',
  successUrl: 'https://usetipme.xyz/tip/t1',
  cancelUrl: 'https://usetipme.xyz/tip/t1',
  idempotencyKey: `tipme-checkout-${ATTEMPT}`,
  paymentMethods: ['bank_transfer', 'card'],
};
const created = (over = {}) => ({
  checkout_id: 'chk_emb_1',
  checkout_url: null,
  client_secret: SECRET,
  status: 'open',
  expires_at: '2026-12-22T12:30:00Z',
  ...over,
});
const read = (over = {}) => ({
  ...created(),
  amount: '2000.000000000000000000',
  currency: 'NGN',
  payment_status: 'requires_payment_method',
  charge: null,
  ...over,
});

test('an embedded collect checkout asks for our page and returns its secret', async () => {
  const { provider, calls } = fake(json(created(), 201));
  const opened = await provider.initializeCollectCheckout({
    ...input,
    ui: 'embedded',
  });
  assert.deepEqual(opened, {
    providerReference: REFERENCE,
    checkoutUrl: null,
    clientSecret: SECRET,
    expiresAt: new Date('2026-12-22T12:30:00Z'),
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers['Idempotency-Key'], input.idempotencyKey);
  assert.equal('X-Account-Id' in calls[0].headers, false);
  // No cancel_url: our own page is where the supporter already is.
  assert.deepEqual(calls[0].body, {
    ui_mode: 'embedded',
    pricing: { amount: '2000.00', currency: 'NGN' },
    reference: ATTEMPT,
    success_url: input.successUrl,
    customer_creation: 'if_required',
    payment_method_types: ['NGN_BANK_TRANSFER', 'NGN_CARD'],
    customer_bears_fee: false,
    expires_in_minutes: 30,
  });
});

test('a hosted start sends exactly today’s request, asked for or left out', async () => {
  const sent = [];
  for (const extra of [{}, { ui: 'hosted' }]) {
    const { provider, calls } = fake(
      json(
        created({
          checkout_url: 'https://checkout.bachs.io/c/chk_emb_1',
          client_secret: undefined,
        }),
      ),
    );
    const opened = await provider.initializeCollectCheckout({
      ...input,
      ...extra,
    });
    assert.deepEqual(Object.keys(opened).sort(), [
      'checkoutUrl',
      'expiresAt',
      'providerReference',
    ]);
    sent.push(JSON.stringify(calls[0].body));
  }
  assert.equal(sent[0], sent[1]);
  assert.equal(
    sent[0],
    JSON.stringify({
      pricing: { amount: '2000.00', currency: 'NGN' },
      reference: ATTEMPT,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      customer_creation: 'if_required',
      payment_method_types: ['NGN_BANK_TRANSFER', 'NGN_CARD'],
      customer_bears_fee: false,
      expires_in_minutes: 30,
    }),
  );
});

test('an embedded answer without a usable secret is an unknown outcome', async () => {
  for (const client_secret of [undefined, null, '', ' ', 'has space', 7]) {
    const { provider } = fake(json(created({ client_secret }), 201));
    await assert.rejects(
      provider.initializeCollectCheckout({ ...input, ui: 'embedded' }),
      UncertainProviderOutcomeError,
      String(client_secret),
    );
  }
});

test('an unknown ui is refused before anything is sent', async () => {
  const { provider, calls } = fake(json(created()));
  await assert.rejects(
    provider.initializeCollectCheckout({ ...input, ui: 'popup' }),
    BachsRequestNotSentError,
  );
  assert.equal(calls.length, 0);
});

test('reading a checkout says how it was opened, whether it is open and until when', async () => {
  const embedded = fake(json(read()));
  assert.deepEqual(await embedded.provider.readCheckoutSession(REFERENCE), {
    ui: 'embedded',
    clientSecret: SECRET,
    open: true,
    expiresAt: new Date('2026-12-22T12:30:00Z'),
  });
  assert.equal(embedded.calls[0].method, 'GET');
  assert.equal(embedded.calls[0].path, '/v1/checkout-sessions/chk_emb_1');

  const url = 'https://checkout.bachs.io/c/chk_emb_1';
  // A hosted one is hosted even if the partner also sends a secret; the secret is dropped.
  const hosted = fake(json(read({ checkout_url: url, expires_at: null })));
  assert.deepEqual(await hosted.provider.readCheckoutSession(REFERENCE), {
    ui: 'hosted',
    checkoutUrl: url,
    open: true,
    expiresAt: null,
  });
  for (const status of ['completed', 'expired', 'cancelled', 'canceled'])
    assert.equal(
      (
        await fake(json(read({ status }))).provider.readCheckoutSession(
          REFERENCE,
        )
      ).open,
      false,
      status,
    );
});

test('a finished payment reads back as closed even when the partner no longer gives its secret', async () => {
  for (const status of ['completed', 'expired', 'cancelled', 'canceled'])
    for (const over of [{ client_secret: null }, { client_secret: undefined }])
      assert.deepEqual(
        await fake(
          json(read({ status, ...over })),
        ).provider.readCheckoutSession(REFERENCE),
        {
          ui: 'embedded',
          clientSecret: null,
          open: false,
          expiresAt: new Date('2026-12-22T12:30:00Z'),
        },
        status,
      );
});

test('a read with neither an address nor a usable secret, or an unsafe address, is refused', async () => {
  for (const over of [
    { client_secret: undefined },
    { client_secret: 'a b' },
    { checkout_url: 'https://evil.example/c/1' },
  ])
    await assert.rejects(
      fake(json(read(over))).provider.readCheckoutSession(REFERENCE),
      BachsProtocolError,
    );
});

// Without this an embedded payment could never be confirmed: its checkout_url is null on every read.
test('an embedded payment is verified like a hosted one', async () => {
  const { provider } = fake((url) =>
    url.pathname.startsWith('/v1/payments/')
      ? json({
          payment_id: 'pay_1',
          status: 'succeeded',
          amount: '2000.000000000000000000',
          currency: 'NGN',
          fees: { amount: '30.00', currency: 'NGN' },
          payment_method: 'NGN_CARD',
        })
      : json(
          read({
            status: 'completed',
            payment_status: 'succeeded',
            charge: { payment_id: 'pay_1' },
          }),
        ),
  );
  const verified = await provider.verifyTransaction(REFERENCE);
  assert.deepEqual(verified, {
    status: 'succeeded',
    amountMinor: 200000n,
    currency: 'NGN',
    feeMinor: 3000n,
    feePaidBy: 'platform',
    method: 'NGN_CARD',
    chargeReference: 'pay_1',
  });
  const open = fake(json(read()));
  const pending = await open.provider.verifyTransaction(REFERENCE);
  assert.equal(pending.status, 'pending');
  assert.equal(inspect(pending).includes(SECRET), false);
});

test('no error carries the answer’s body, so none can carry the secret', async () => {
  const answers = [
    json(created({ status: 'weird' }), 201),
    json(created({ checkout_id: 5 }), 201),
    json({ ...created(), error_code: 'BAD', detail: SECRET }, 400),
    json({ ...created(), detail: SECRET }, 409),
    json({ ...created(), detail: SECRET }, 500),
    new Response(`not json ${SECRET}`, { status: 200 }),
  ];
  for (const answer of answers) {
    const copy = answer.clone();
    const failures = await Promise.allSettled([
      fake(answer).provider.initializeCollectCheckout({
        ...input,
        ui: 'embedded',
      }),
      fake(copy).provider.readCheckoutSession(REFERENCE),
    ]);
    assert.equal(failures[0].status, 'rejected');
    for (const { reason } of failures) {
      if (!reason) continue;
      const shown = `${inspect(reason, { depth: 9, showHidden: true })} ${JSON.stringify(reason)}`;
      assert.equal(shown.includes(SECRET), false, reason.name);
    }
  }
  await assert.rejects(
    fake(json({ error_code: 'NOPE' }, 404)).provider.readCheckoutSession(
      REFERENCE,
    ),
    BachsApiError,
  );
});

test('the page’s script comes from this environment’s own address', () => {
  assert.equal(
    fake(json({})).provider.checkoutScriptUrl,
    'https://sandbox-checkout.bachs.io/v1/bachs.js',
  );
  assert.equal(
    fake(json({}), 'live').provider.checkoutScriptUrl,
    'https://checkout.bachs.io/v1/bachs.js',
  );
});
