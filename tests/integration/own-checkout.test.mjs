import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { WebhookService } from '../../apps/api/dist/webhooks/webhook.service.js';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  BachsApiError,
  createBachsProvider,
  UncertainProviderOutcomeError,
} from '../../packages/payments/dist/index.js';
import {
  recordingProviders,
  seedPages,
  services,
  WEB_ORIGIN,
} from './collect-checkout-support.mjs';
import { setSwitch } from './helpers.mjs';

/*
 * Paying on TipMe's own page, step 1 (spec 2026-12-22-own-checkout-design): with `own_checkout` on, a
 * tip TipMe collects opens nothing when it is made; its page opens the payment once, for whichever
 * page was asked first. Recording stand-ins answer for the partner. Tobi has no partner account, so
 * his tips are collected; Ada's are her own ("direct").
 */

let database;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await database.close();
});
async function fresh() {
  await seedPages(database);
  await setSwitch(database.pool, 'you_collect', true);
  await setSwitch(database.pool, 'own_checkout', true);
  await setSwitch(database.pool, 'live_payments', true);
}
beforeEach(fresh);

const QUOTE = (handle) => ({ handle, amountMinor: '200000', currency: 'NGN' });
const namesOf = (calls) => calls.map(([name]) => name);
const attemptOf = async (tipId) =>
  (
    await q(
      `SELECT a.id, a.status, a.provider, a.provider_reference AS reference, t.status AS tip
         FROM payment_attempts a JOIN tips t ON t.intent_id = a.intent_id WHERE t.id = $1`,
      [tipId],
    )
  )[0];
const codeOf = async (work) => {
  try {
    await work();
  } catch (error) {
    return error.code;
  }
  return 'none';
};
const setup = (options, more) => {
  const providers = recordingProviders(options);
  const { bachs, mock } = services(database.db, providers, more);
  return { providers, checkout: bachs, mock };
};
async function newTip(checkout, handle = 'tobi') {
  const quote = await checkout.quote(QUOTE(handle));
  const key = randomUUID();
  const again = () => checkout.createIntent({ quoteId: quote.quoteId }, key);
  return { ...(await again()), quoteId: quote.quoteId, again };
}
const pageOf = (tipId) => `${WEB_ORIGIN}/pay/${tipId}`;

test('on: a collected tip opens nothing until its page asks, then opens once', async () => {
  const { providers, checkout } = setup();
  const tip = await newTip(checkout);
  assert.equal(tip.checkoutUrl, pageOf(tip.tipId));
  assert.deepEqual(providers.calls, []);
  const before = await attemptOf(tip.tipId);
  assert.equal(before.status, 'CREATED');
  assert.equal(before.provider, null);

  const opened = await checkout.openPayment(tip.tipId, 'embedded');
  assert.deepEqual(Object.keys(opened).sort(), [
    'clientSecret',
    'expiresAt',
    'ui',
  ]);
  assert.equal(opened.ui, 'embedded');
  assert.match(opened.clientSecret, /^cs_secret_1_/);
  assert.ok(Date.parse(opened.expiresAt) > Date.now());
  assert.deepEqual(providers.calls, [
    [
      'bachs.initializeCollectCheckout',
      {
        attemptId: before.id,
        amountMinor: 200000n,
        currency: 'NGN',
        successUrl: `${WEB_ORIGIN}/tip/${tip.tipId}`,
        cancelUrl: `${WEB_ORIGIN}/tip/${tip.tipId}`,
        idempotencyKey: `tipme-checkout-${before.id}`,
        paymentMethods: ['bank_transfer', 'card'],
        ui: 'embedded',
      },
    ],
  ]);
  const after = await attemptOf(tip.tipId);
  assert.equal(after.status, 'INITIATED');
  assert.equal(after.reference, 'platform:cs_1');

  // The same request twice, and the tip form pressed again: the one payment.
  assert.deepEqual(await checkout.openPayment(tip.tipId, 'embedded'), opened);
  const replay = await tip.again();
  assert.equal(replay.tipId, tip.tipId);
  assert.equal(replay.checkoutUrl, pageOf(tip.tipId));
  assert.equal(
    namesOf(providers.calls).filter((n) => /initialize/.test(n)).length,
    1,
  );
});

test('two requests at once open one payment, whichever page each asked for', async () => {
  for (const pair of [
    ['embedded', 'embedded'],
    ['embedded', 'hosted'],
  ]) {
    await fresh();
    const { providers, checkout } = setup();
    const tip = await newTip(checkout);
    const answers = await Promise.allSettled(
      [...pair, ...pair].map((ui) => checkout.openPayment(tip.tipId, ui)),
    );
    const won = answers.filter((a) => a.status === 'fulfilled');
    assert.ok(won.length >= 1);
    // A loser that saw the opening in progress is told to ask again; it never opens another.
    for (const { reason } of answers.filter((a) => a.status === 'rejected'))
      assert.equal(reason.code, 'PROVIDER_OUTCOME_UNKNOWN');
    assert.equal(
      namesOf(providers.calls).filter((n) => /initialize/.test(n)).length,
      1,
    );
    const settled = await checkout.openPayment(tip.tipId, 'embedded');
    for (const { value } of won) assert.deepEqual(value, settled);
  }
});

test('the first page asked for wins, both ways', async () => {
  for (const [first, second] of [
    ['embedded', 'hosted'],
    ['hosted', 'embedded'],
  ]) {
    await fresh();
    const { providers, checkout } = setup();
    const tip = await newTip(checkout);
    const one = await checkout.openPayment(tip.tipId, first);
    assert.equal(one.ui, first);
    assert.deepEqual(await checkout.openPayment(tip.tipId, second), one);
    assert.equal(
      (await tip.again()).checkoutUrl,
      first === 'embedded' ? pageOf(tip.tipId) : one.checkoutUrl,
    );
    assert.equal(
      namesOf(providers.calls).filter((n) => /initialize/.test(n)).length,
      1,
    );
  }
});

test('a hosted fallback sends exactly today’s hosted request', async () => {
  const today = setup();
  await setSwitch(database.pool, 'own_checkout', false);
  const hosted = await newTip(today.checkout);
  assert.match(hosted.checkoutUrl, /^https:\/\/checkout\.bachs\.test\//);
  const [, sent] = today.providers.calls[0];
  assert.equal('ui' in sent, false);

  await fresh();
  const ours = setup();
  const tip = await newTip(ours.checkout);
  await ours.checkout.openPayment(tip.tipId, 'hosted');
  assert.deepEqual(Object.keys(ours.providers.calls[0][1]), Object.keys(sent));
});

test('switched off after opening: it finishes where it started, and nothing new opens on our page', async () => {
  const { providers, checkout } = setup();
  const opened = await newTip(checkout);
  const secret = await checkout.openPayment(opened.tipId, 'embedded');
  const waiting = await newTip(checkout);
  const pressedAgain = await newTip(checkout);
  await setSwitch(database.pool, 'own_checkout', false);

  assert.equal((await opened.again()).checkoutUrl, pageOf(opened.tipId));
  assert.deepEqual(
    await checkout.openPayment(opened.tipId, 'embedded'),
    secret,
  );
  // Never opened: the page is sent to the partner's page, and the tip form goes there itself.
  assert.equal(
    (await checkout.openPayment(waiting.tipId, 'embedded')).ui,
    'hosted',
  );
  assert.match(
    (await pressedAgain.again()).checkoutUrl,
    /^https:\/\/checkout\.bachs\.test\//,
  );
  assert.deepEqual(
    providers.calls
      .filter(([name]) => name === 'bachs.initializeCollectCheckout')
      .map(([, input]) => input.ui),
    ['embedded', undefined, undefined],
  );
});

test('a tip on the creator’s own account is unchanged with the switch on', async () => {
  const { providers, checkout } = setup();
  const tip = await newTip(checkout, 'ada');
  assert.equal(tip.checkoutUrl, 'https://checkout.bachs.test/cs_1');
  assert.deepEqual(namesOf(providers.calls), ['bachs.initializePayment']);
  // Asked for our page anyway, it is still the partner's.
  assert.deepEqual(await checkout.openPayment(tip.tipId, 'embedded'), {
    ui: 'hosted',
    checkoutUrl: 'https://checkout.bachs.test/cs_1',
  });
  assert.deepEqual(namesOf(providers.calls), [
    'bachs.initializePayment',
    'bachs.getCheckoutUrl',
  ]);
});

test('the hold closes a payment not opened yet; one already open still answers', async () => {
  const { providers, checkout } = setup();
  const open = await newTip(checkout);
  const secret = await checkout.openPayment(open.tipId, 'embedded');
  const waiting = await newTip(checkout);
  const calls = providers.calls.length;
  await setSwitch(database.pool, 'live_payments', false);

  assert.equal(
    await codeOf(() => checkout.openPayment(waiting.tipId, 'embedded')),
    'TIPPING_NOT_OPEN',
  );
  assert.equal(await codeOf(waiting.again), 'TIPPING_NOT_OPEN');
  assert.equal((await attemptOf(waiting.tipId)).status, 'CREATED');
  assert.equal(providers.calls.length, calls);
  assert.deepEqual(await checkout.openPayment(open.tipId, 'embedded'), secret);
  await setSwitch(database.pool, 'live_payments', true);
  assert.equal(
    (await checkout.openPayment(waiting.tipId, 'embedded')).ui,
    'embedded',
  );
});

test('a live copy that closed since the tip opens nothing, and answers nothing', async () => {
  const live = setup();
  const tip = await newTip(live.checkout);
  const closed = services(database.db, live.providers, {
    config: {
      PAYMENT_PROVIDER: 'bachs-live',
      PAYMENTS_LIVE_ENABLED: false,
      LIVE_CHECKOUT_HANDLES: [],
    },
  }).bachs;
  assert.equal(
    await codeOf(() => closed.openPayment(tip.tipId, 'embedded')),
    'TIPPING_NOT_OPEN',
  );
  assert.deepEqual(live.providers.calls, []);
});

test('a quote that expired between the tip and the payment is refused, opening nothing', async () => {
  const { providers, checkout, mock } = setup();
  for (const service of [checkout, mock]) {
    const tip = await newTip(service);
    assert.equal(tip.checkoutUrl, pageOf(tip.tipId));
    await q(
      `UPDATE tip_quotes SET expires_at = now() - interval '1 second' WHERE id = $1`,
      [tip.quoteId],
    );
    for (const ui of ['embedded', 'hosted'])
      assert.equal(
        await codeOf(() => service.openPayment(tip.tipId, ui)),
        'QUOTE_EXPIRED',
      );
    assert.equal(await codeOf(tip.again), 'QUOTE_EXPIRED');
    assert.equal((await attemptOf(tip.tipId)).status, 'CREATED');
  }
  assert.deepEqual(providers.calls, []);
});

test('a page paused since the tip takes no new payment; one already open still answers', async () => {
  const { checkout, providers } = setup();
  const open = await newTip(checkout);
  await checkout.openPayment(open.tipId, 'embedded');
  const waiting = await newTip(checkout);
  const calls = providers.calls.length;
  for (const change of [
    `UPDATE profiles SET status = 'suspended' WHERE handle = 'tobi'`,
    `UPDATE profiles SET status = 'active', page_state = 'not_live' WHERE handle = 'tobi'`,
  ]) {
    await q(change);
    assert.equal(
      await codeOf(() => checkout.openPayment(waiting.tipId, 'embedded')),
      'PAGE_PAUSED',
    );
  }
  assert.equal(providers.calls.length, calls);
  assert.equal(
    (await checkout.openPayment(open.tipId, 'embedded')).ui,
    'embedded',
  );
});

test('a direct tip whose account changed before it opened is refused', async () => {
  const { providers, checkout } = setup();
  const quote = await checkout.quote(QUOTE('ada'));
  const { tipId } = await ops.createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  await q(`UPDATE payment_accounts SET status = 'RESTRICTED'`);
  assert.equal(
    await codeOf(() => checkout.openPayment(tipId, 'embedded')),
    'PAYMENT_ACCOUNT_REQUIRED',
  );
  assert.deepEqual(providers.calls, []);
});

test('a paid, failed or cancelled tip, or a payment the partner has closed, takes no more money', async () => {
  const { providers, checkout } = setup();
  const tip = await newTip(checkout);
  await checkout.openPayment(tip.tipId, 'embedded');
  const session = providers.sessions.get('platform:cs_1');
  // Closed at the partner before TipMe has heard: no secret, and the page can still say so.
  const { clientSecret } = session;
  Object.assign(session, { open: false, clientSecret: null });
  assert.equal(
    await codeOf(() => checkout.openPayment(tip.tipId, 'embedded')),
    'TIP_NOT_PAYABLE',
  );
  assert.deepEqual((await checkout.payment(tip.tipId)).payment, {
    open: false,
    ui: 'embedded',
    expiresAt: session.expiresAt.toISOString(),
  });
  Object.assign(session, { open: true, clientSecret });
  // Taken, with its details still being confirmed.
  await q(`UPDATE payment_attempts SET collected_at = now()`);
  assert.equal(
    await codeOf(() => checkout.openPayment(tip.tipId, 'embedded')),
    'TIP_NOT_PAYABLE',
  );
  for (const status of ['SUCCEEDED', 'FAILED', 'CANCELLED']) {
    await fresh();
    const { providers, checkout } = setup();
    const tip = await newTip(checkout);
    await checkout.openPayment(tip.tipId, 'embedded');
    const calls = providers.calls.length;
    await q(
      `UPDATE tips SET status = $1::tip_status, completed_at = CASE WHEN $1 = 'SUCCEEDED' THEN now() END`,
      [status],
    );
    assert.equal(
      await codeOf(() => checkout.openPayment(tip.tipId, 'embedded')),
      'TIP_NOT_PAYABLE',
      status,
    );
    assert.equal(providers.calls.length, calls);
  }
});

test('a hosted payment the partner has closed is refused, not sent to a dead page', async () => {
  const { providers, checkout } = setup();
  const tip = await newTip(checkout);
  await checkout.openPayment(tip.tipId, 'hosted');
  providers.sessions.get('platform:cs_1').open = false;
  assert.equal(
    await codeOf(() => checkout.openPayment(tip.tipId, 'hosted')),
    'TIP_NOT_PAYABLE',
  );
});

test('after a declined card the same payment is still given back, to try again', async () => {
  const { checkout } = setup();
  const tip = await newTip(checkout);
  const opened = await checkout.openPayment(tip.tipId, 'embedded');
  const { id, reference } = await attemptOf(tip.tipId);
  await ops.recordProviderEvent(database.db, {
    provider: 'bachs',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.pending',
    attemptId: id,
    providerReference: reference,
    signatureVerified: true,
    payload: {},
  });
  assert.equal((await attemptOf(tip.tipId)).status, 'PENDING');
  assert.deepEqual(await checkout.openPayment(tip.tipId, 'embedded'), opened);
});

test('an uncertain answer stays UNKNOWN and is never retried, from either route', async () => {
  const { providers, checkout } = setup({
    collectError: new UncertainProviderOutcomeError('a', 'no response'),
  });
  const tip = await newTip(checkout);
  for (const ui of ['embedded', 'embedded', 'hosted'])
    assert.equal(
      await codeOf(() => checkout.openPayment(tip.tipId, ui)),
      'PROVIDER_OUTCOME_UNKNOWN',
    );
  assert.equal(await codeOf(tip.again), 'PROVIDER_OUTCOME_UNKNOWN');
  const attempt = await attemptOf(tip.tipId);
  assert.equal(attempt.status, 'UNKNOWN');
  assert.equal(attempt.tip, 'AWAITING_PAYMENT');
  assert.deepEqual(namesOf(providers.calls), [
    'bachs.initializeCollectCheckout',
  ]);
});

test('a definite refusal fails the tip, and is not asked again', async () => {
  const { providers, checkout } = setup({
    collectError: new BachsApiError(400, 'VALIDATION_ERROR'),
  });
  const tip = await newTip(checkout);
  assert.equal(
    await codeOf(() => checkout.openPayment(tip.tipId, 'embedded')),
    'PAYMENT_START_REJECTED',
  );
  assert.equal(
    await codeOf(() => checkout.openPayment(tip.tipId, 'hosted')),
    'TIP_NOT_PAYABLE',
  );
  assert.equal((await attemptOf(tip.tipId)).tip, 'FAILED');
  assert.equal(providers.calls.length, 1);
});

test('an unknown tip is not found', async () => {
  const { checkout } = setup();
  for (const work of [
    () => checkout.payment(randomUUID()),
    () => checkout.openPayment(randomUUID(), 'embedded'),
  ])
    await assert.rejects(work(), (error) => error.getStatus() === 404);
});

test('the page reads the tip, the total and the ways to pay, before and after opening, with no secret', async () => {
  const { providers, checkout } = setup();
  providers.bachs.checkoutScriptUrl = 'https://partner.test/v1/script.js';
  const quote = await checkout.quote(QUOTE('tobi'));
  const { tipId } = await checkout.createIntent(
    {
      quoteId: quote.quoteId,
      payerDisplayLabel: 'Bola',
      message: 'A private note',
    },
    randomUUID(),
  );
  const before = await checkout.payment(tipId);
  assert.deepEqual(before, {
    state: 'waiting',
    recipient: before.recipient,
    currency: 'NGN',
    amountMinor: '200000',
    totalMinor: '200000',
    // TipMe's 5% of the tip, which a refund doesn't give back.
    refundFeeMinor: '10000',
    supporterLabel: 'Bola',
    methods: ['bank_transfer', 'card'],
    now: before.now,
    payment: { open: false, ui: null, expiresAt: null },
    scriptUrl: 'https://partner.test/v1/script.js',
  });
  assert.equal(before.recipient.handle, 'tobi');
  assert.deepEqual(providers.calls, []);

  const opened = await checkout.openPayment(tipId, 'embedded');
  const after = await checkout.payment(tipId);
  assert.deepEqual(after.payment, {
    open: true,
    ui: 'embedded',
    expiresAt: opened.expiresAt,
  });
  const text = JSON.stringify(after);
  assert.equal(text.includes(opened.clientSecret), false);
  assert.equal(text.includes('private note'), false);

  // The partner can't be asked: the page still reads, and says what TipMe itself knows.
  providers.sessions.clear();
  assert.deepEqual((await checkout.payment(tipId)).payment, {
    open: true,
    ui: null,
    expiresAt: null,
  });
  await q(`UPDATE tips SET status = 'CANCELLED'`);
  const done = await checkout.payment(tipId);
  assert.equal(done.state, 'cancelled');
  assert.equal(done.payment.open, false);
});

// ---- The real adapter with a stubbed fetch: what reaches the logs, the database and the ledger.

const SECRET = 'chk_cs_Never_Store_Or_Log_This_41c7';
function partner() {
  let paid = false;
  let ui = null;
  const adapter = createBachsProvider({
    apiKey: 'sk_sandbox_test',
    environment: 'sandbox',
    webhookSecrets: ['current-secret-0123456789'],
    platformOrganizationId: 'acct_platform',
    fetchImpl: async (url, init) => {
      const id = 'chk_real_1';
      if (init.method === 'POST')
        ui = JSON.parse(init.body).ui_mode ?? 'hosted';
      const body = url.pathname.startsWith('/v1/payments/')
        ? {
            payment_id: 'pay_real_1',
            status: 'succeeded',
            amount: '2000.000000000000000000',
            currency: 'NGN',
            fees: { amount: '30.00', currency: 'NGN' },
            payment_method: 'NGN_CARD',
          }
        : {
            checkout_id: id,
            checkout_url:
              ui === 'embedded' ? null : `https://checkout.bachs.io/c/${id}`,
            ...(ui === 'embedded' ? { client_secret: SECRET } : {}),
            status: paid ? 'completed' : 'open',
            payment_status: paid ? 'succeeded' : 'requires_payment_method',
            amount: '2000.000000000000000000',
            currency: 'NGN',
            expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
            charge: paid ? { payment_id: 'pay_real_1' } : null,
          };
      return new Response(JSON.stringify(body), { status: 200 });
    },
  });
  return { adapter, pay: () => (paid = true) };
}

/** Every value in every table, as text. */
async function everythingStored() {
  const tables = await q(
    `SELECT table_schema AS s, table_name AS t FROM information_schema.tables
      WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')`,
  );
  assert.ok(tables.length > 50);
  let text = '';
  for (const { s, t } of tables)
    text += (
      await q(
        `SELECT coalesce(string_agg(x::text, ' '), '') AS v FROM "${s}"."${t}" x`,
      )
    )[0].v;
  return text;
}

const lines = (tipId) =>
  q(
    `SELECT a.code, e.side::text AS side, e.amount_minor::text AS amount
       FROM ledger_entries e
       JOIN ledger_transactions x ON x.id = e.transaction_id
       JOIN ledger_accounts a ON a.id = e.account_id
      WHERE x.tip_id = $1 ORDER BY 1, 2, 3`,
    [tipId],
  );

test('the signed event settles an embedded payment exactly as a hosted one, and the secret is in no log and no column', async () => {
  const booked = {};
  for (const ui of ['hosted', 'embedded']) {
    await seedPages(database);
    await setSwitch(database.pool, 'you_collect', true);
    await setSwitch(database.pool, 'own_checkout', true);
    const logs = [];
    const log = (line) => logs.push(line);
    const { adapter, pay } = partner();
    const providers = { ...recordingProviders(), bachs: adapter };
    const checkout = services(database.db, providers, {
      logger: { info: log, warn: log, error: log },
    }).bachs;
    const tip = await newTip(checkout);
    const opened = await checkout.openPayment(tip.tipId, ui);
    assert.equal(opened.ui, ui);
    if (ui === 'embedded') assert.equal(opened.clientSecret, SECRET);
    await checkout.payment(tip.tipId);
    pay();
    const attempt = await attemptOf(tip.tipId);
    const event = {
      kind: 'payment',
      eventId: `evt_${randomUUID()}`,
      eventType: 'collection.succeeded',
      scope: 'platform',
      chargeReference: 'pay_real_1',
      providerReference: attempt.reference,
      operationReference: attempt.id,
      accountReference: null,
      status: 'pending',
      amountMinor: 200000n,
      currency: 'NGN',
      feeMinor: 3000n,
      feePaidBy: 'unknown',
    };
    const webhooks = new WebhookService(
      { db: database.db },
      ops.mailSealing(Buffer.alloc(32, 9)),
      { warn: log },
    );
    assert.equal(await webhooks.applyBachs(event, adapter), 'confirmed');
    await webhooks.applyBachs(event, adapter);
    const settled = await attemptOf(tip.tipId);
    booked[ui] = {
      tip: settled.tip,
      attempt: settled.status,
      lines: await lines(tip.tipId),
    };
    assert.equal(
      await codeOf(() => checkout.openPayment(tip.tipId, ui)),
      'TIP_NOT_PAYABLE',
    );
    assert.equal((await everythingStored()).includes(SECRET), false);
    assert.equal(JSON.stringify(logs).includes(SECRET), false);
  }
  assert.equal(booked.embedded.tip, 'SUCCEEDED');
  assert.ok(booked.embedded.lines.length >= 4);
  assert.deepEqual(booked.embedded, booked.hosted);
});
