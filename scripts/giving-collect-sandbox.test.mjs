import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SANDBOX_ORIGIN,
  checkPaidBankRead,
  checkPaidCardRead,
  fieldNames,
  main,
  sandboxOnlyFetch,
} from './giving-collect-sandbox.mjs';

// The You collect gifts sandbox check is run by the owner, never by CI or an agent. These tests
// drive it end to end against a fake partner (a mocked fetch): nothing here touches the network.

const KEY = 'sk_sandbox_TESTONLY_k3y_n0t_real_9f8e7d';
// Built at run time so no live-looking key sits in the source for secret scanners to match.
const LIVE_LOOKING_KEY = ['sk', 'live', 'abcdefgh12345678'].join('_');

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const headerOf = (headers, name) => {
  const found = Object.keys(headers ?? {}).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  return found ? headers[found] : undefined;
};

/**
 * A fake partner sandbox with just enough behaviour: checkout sessions (the same idempotency key
 * returns the same one), payments made by the test through `pay`, and the platform balance.
 */
function fakeSandbox({
  echoMethods = true,
  paid = [],
  giveMethod = true,
  paymentReadStatus = 200,
  methodAt = 'payment_method_type',
} = {}) {
  const calls = [];
  const byKey = new Map();
  const sessions = new Map();
  const payByDefault = new Set(paid);
  const payments = new Map();
  const fake = {
    calls,
    sessions,
    pay(id, { method, amount }) {
      const payment = `pay_${id}`;
      payments.set(payment, {
        payment_id: payment,
        status: 'succeeded',
        amount,
        amount_paid: amount,
        currency: 'NGN',
        fees: { amount: '180.00', currency: 'NGN' },
        fee_paid_by: 'platform',
        // An odd shape the adapter must ignore; a test may replace it with a string.
        payment_method: { kind: method, card: { last4: '4242' } },
        ...(giveMethod === true
          ? { payment_method_type: method }
          : typeof giveMethod === 'string'
            ? { [methodAt]: giveMethod }
            : {}),
      });
      Object.assign(sessions.get(id), {
        status: 'completed',
        payment_status: 'paid',
        charge: { payment_id: payment },
      });
    },
    fetchImpl: async (url, init = {}) => {
      const u = new URL(String(url));
      const method = init.method ?? 'GET';
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
      calls.push({
        method,
        path: u.pathname,
        origin: u.origin,
        body,
        headers: init.headers,
      });
      if (method === 'POST' && u.pathname === '/v1/checkout-sessions') {
        const idem = headerOf(init.headers, 'Idempotency-Key');
        if (!byKey.has(idem)) {
          const id = `cs_fake_${byKey.size + 1}`;
          byKey.set(idem, id);
          sessions.set(id, {
            checkout_id: id,
            checkout_url: `https://checkout.bachs.io/c/${id}`,
            status: 'open',
            amount: body.pricing.amount,
            currency: 'NGN',
            ...(echoMethods
              ? { payment_method_types: body.payment_method_types }
              : {}),
          });
          // The create answers `open`; the gift is paid after it, as the payer would.
          const created = { ...sessions.get(id) };
          if (payByDefault.has(byKey.size))
            fake.pay(id, { method: 'card', amount: body.pricing.amount });
          return json(201, created);
        }
        return json(201, { ...sessions.get(byKey.get(idem)), status: 'open' });
      }
      const session = /^\/v1\/checkout-sessions\/([^/]+)$/.exec(u.pathname);
      if (session) return json(200, sessions.get(session[1]));
      const payment = /^\/v1\/payments\/([^/]+)$/.exec(u.pathname);
      if (payment) {
        // The adapter reads first; a later read is the script's own field listing.
        const reads = calls.filter((c) => c.path === u.pathname).length;
        if (reads > 1 && paymentReadStatus !== 200)
          return json(paymentReadStatus, { error_code: 'SERVER_ERROR' });
        return json(200, payments.get(payment[1]));
      }
      if (u.pathname === '/v1/balances')
        return json(200, {
          balances: [
            {
              currency: 'NGN',
              available_balance: '1000.00',
              pending_balance: '0.00',
              reserve_balance: '0.00',
            },
          ],
        });
      return json(404, { error_code: 'NOT_FOUND' });
    },
  };
  return fake;
}

async function runCheck({
  argv = ['--sandbox'],
  env = {},
  sandbox = fakeSandbox({ paid: [1] }),
  loadPayments,
} = {}) {
  const out = [];
  const err = [];
  const files = [];
  const code = await main({
    argv,
    env: { BACHS_SANDBOX_API_KEY: KEY, NODE_ENV: 'development', ...env },
    fetchImpl: sandbox.fetchImpl,
    ...(loadPayments ? { loadPayments } : {}),
    sleep: async () => {},
    now: () => new Date('2026-12-11T10:00:00Z'),
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
    writeResultFile: (path, text) => files.push({ path, text }),
    outDir: '/notes',
  });
  return {
    code,
    out: out.join('\n'),
    err: err.join('\n'),
    files,
    result: files.length ? JSON.parse(files[0].text) : null,
    sandbox,
  };
}
const check = (result, id) => result.checks.find((c) => c.id === id);

test('refuses a live key, a production environment and TLS checks off, before any request', async () => {
  const sandbox = fakeSandbox();
  for (const env of [
    { BACHS_SANDBOX_API_KEY: LIVE_LOOKING_KEY },
    { BACHS_SANDBOX_API_KEY: '' },
    { NODE_ENV: 'production' },
    { RELEASE_KIND: 'live' },
    { PAYMENT_PROVIDER: 'bachs-live' },
    { PAYMENTS_LIVE_ENABLED: 'true' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
  ]) {
    const run = await runCheck({ env, sandbox });
    assert.equal(run.code, 2, JSON.stringify(env));
    assert.ok(!run.err.includes(LIVE_LOOKING_KEY));
  }
  assert.equal((await runCheck({ argv: [], sandbox })).code, 2);
  assert.equal(sandbox.calls.length, 0);
});

test('every request goes to the sandbox host or not at all, with no redirects and a timeout', async () => {
  const sent = [];
  const guarded = sandboxOnlyFetch(async (url, init) => {
    sent.push(init);
    return json(200, {});
  });
  await assert.rejects(
    () => guarded(new URL('https://api.bachs.io/v1/balances'), {}),
    /not the sandbox/,
  );
  await guarded(new URL('/v1/balances', SANDBOX_ORIGIN), {
    redirect: 'follow',
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].redirect, 'error');
  assert.ok(sent[0].signal instanceof AbortSignal);
});

test('--dry-run prints every request and sends none', async () => {
  const sandbox = fakeSandbox();
  for (const env of [{}, { BACHS_SANDBOX_API_KEY: undefined }]) {
    const run = await runCheck({ argv: ['--dry-run'], env, sandbox });
    assert.equal(run.code, 0, run.err);
    assert.equal(sandbox.calls.length, 0);
    assert.equal(run.files.length, 0);
    for (const line of ['POST /v1/checkout-sessions', 'GET /v1/balances'])
      assert.ok(run.out.includes(line), `missing ${line}`);
    assert.match(run.out, /Idempotency-Key: tipme-gift-giftcheck-/);
    assert.match(
      run.out,
      /"payment_method_types":\["NGN_BANK_TRANSFER","NGN_CARD"\]/,
    );
    assert.match(run.out, /sent nothing/);
    assert.ok(!run.out.includes(KEY));
  }
});

test('G1 and G2 send TipMe’s own checkout with the gift’s reference and key, and the same key returns the same checkout', async () => {
  const run = await runCheck();
  assert.equal(run.code, 0, run.err);
  const posts = run.sandbox.calls.filter((c) => c.method === 'POST');
  assert.ok(posts.length >= 3);
  const [first, again] = posts;
  const giftId = first.body.reference;
  assert.match(giftId, /^giftcheck-/);
  for (const post of [first, again]) {
    assert.equal(post.origin, SANDBOX_ORIGIN);
    assert.equal(
      headerOf(post.headers, 'Idempotency-Key'),
      `tipme-gift-${giftId}`,
    );
    assert.equal(headerOf(post.headers, 'X-Account-Id'), undefined);
    assert.equal(post.body.reference, giftId);
    assert.equal(post.body.pricing.amount, '6000.00');
    assert.deepEqual(post.body.payment_method_types, [
      'NGN_BANK_TRANSFER',
      'NGN_CARD',
    ]);
    assert.equal(post.body.customer_bears_fee, false);
  }
  assert.equal(check(run.result, 'G1').outcome, 'PASS');
  assert.equal(check(run.result, 'G2').outcome, 'PASS');
  assert.equal(run.result.created.checkouts.length, 2);
});

test('G3 passes when the session lists bank transfer only, and is not testable when the partner does not echo methods', async () => {
  const run = await runCheck();
  assert.equal(check(run.result, 'G3').outcome, 'PASS');
  const third = run.sandbox.calls.filter((c) => c.method === 'POST')[2];
  assert.equal(third.body.pricing.amount, '2000.00');
  assert.deepEqual(third.body.payment_method_types, ['NGN_BANK_TRANSFER']);
  const silent = await runCheck({
    sandbox: fakeSandbox({ echoMethods: false, paid: [1] }),
  });
  assert.equal(check(silent.result, 'G3').outcome, 'NOT TESTABLE');
});

test('G4 passes on a paid card read-back with fee and charge, and fails when the charge reference is missing', async () => {
  const run = await runCheck();
  const g4 = check(run.result, 'G4');
  assert.equal(g4.outcome, 'PASS');
  assert.equal(g4.facts.amountMinor, '600000');
  assert.equal(g4.facts.method, 'NGN_CARD');
  assert.equal(g4.facts.feeMinor, '18000');
  assert.ok(g4.facts.chargeReference);

  const paid = {
    status: 'succeeded',
    amountMinor: 600000n,
    currency: 'NGN',
    feeMinor: 18000n,
    method: 'NGN_CARD',
    chargeReference: 'pay_1',
  };
  assert.equal(checkPaidCardRead(paid)[0], 'PASS');
  for (const wrong of [
    { chargeReference: undefined },
    { feeMinor: 0n },
    { method: 'NGN_BANK_TRANSFER' },
    { amountMinor: 500000n },
    { currency: 'USD' },
  ])
    assert.equal(checkPaidCardRead({ ...paid, ...wrong })[0], 'FAIL');

  // Through main: a read-back without the charge reference is a FAIL, not a pass.
  const real = await import('../packages/payments/dist/index.js');
  const missing = await runCheck({
    loadPayments: async () => ({
      ...real,
      createBachsProvider: (options) => ({
        ...real.createBachsProvider(options),
        verifyTransaction: async () => ({
          ...paid,
          chargeReference: undefined,
        }),
      }),
    }),
  });
  assert.equal(check(missing.result, 'G4').outcome, 'FAIL');
});

test('G4 is incomplete when the gift is not paid in time, and G5 is not testable without a bank transfer', async () => {
  const run = await runCheck({ sandbox: fakeSandbox() });
  assert.equal(run.code, 0);
  assert.equal(check(run.result, 'G4').outcome, 'INCOMPLETE');
  assert.equal(check(run.result, 'G5').outcome, 'NOT TESTABLE');
});

test('G5 passes when the test bank transfer was paid, and G6 reports the balance before and after', async () => {
  const sandbox = fakeSandbox({ paid: [1] });
  const real = sandbox.fetchImpl;
  sandbox.fetchImpl = async (url, init) => {
    const response = await real(url, init);
    // Pay the bank gift as soon as it exists.
    const bank = [...sandbox.sessions.values()].find(
      (s) => s.amount === '2000.00',
    );
    if (bank && bank.status === 'open')
      sandbox.pay(bank.checkout_id, {
        method: 'bank_transfer',
        amount: '2000.00',
      });
    return response;
  };
  const run = await runCheck({ sandbox });
  assert.equal(check(run.result, 'G5').outcome, 'PASS');
  const g6 = check(run.result, 'G6');
  assert.equal(g6.outcome, 'PASS');
  assert.equal(g6.facts.before.availableMinor, '100000');
  assert.equal(g6.facts.after.availableMinor, '100000');
});

test('never prints the key', async () => {
  for (const argv of [['--sandbox'], ['--dry-run']]) {
    const run = await runCheck({ argv });
    assert.ok(!run.out.includes(KEY));
    assert.ok(!run.err.includes(KEY));
  }
  const refused = await runCheck({ env: { NODE_ENV: 'production' } });
  assert.ok(!refused.err.includes(KEY));
});

test('writes the result JSON with ids, statuses and amounts only', async () => {
  const run = await runCheck();
  assert.equal(run.files.length, 1);
  assert.match(run.files[0].path, /^\/notes\/sandbox-giving-check-.*\.json$/);
  const text = run.files[0].text;
  assert.ok(!text.includes(KEY));
  assert.ok(!/@|https?:\/\//.test(text), 'no email or link in the result');
  assert.equal(run.result.environment, 'sandbox');
  assert.equal(run.result.checks.length, 6);
  for (const c of run.result.checks)
    assert.ok(
      ['PASS', 'FAIL', 'INCOMPLETE', 'NOT TESTABLE'].includes(c.outcome),
    );
});

test('G4 passes with a warning when the partner gives no method, and still fails on a wrong one', async () => {
  const paid = {
    status: 'succeeded',
    amountMinor: 600000n,
    currency: 'NGN',
    feeMinor: 12000n,
    chargeReference: 'pay_1',
  };
  const [outcome, said, facts] = checkPaidCardRead(paid);
  assert.equal(outcome, 'PASS');
  assert.match(said, /no method/);
  assert.equal(facts.method, null);
  assert.equal(
    checkPaidCardRead({ ...paid, method: 'NGN_BANK_TRANSFER' })[0],
    'FAIL',
  );
  assert.equal(
    checkPaidCardRead({ ...paid, chargeReference: undefined })[0],
    'FAIL',
  );
});

test('G5 is not testable, not a failure, when a paid transfer reads back with no method', () => {
  const paid = {
    status: 'succeeded',
    amountMinor: 200000n,
    currency: 'NGN',
  };
  const [outcome, said] = checkPaidBankRead(paid);
  assert.equal(outcome, 'NOT TESTABLE');
  assert.match(said, /no method/);
  assert.equal(checkPaidBankRead({ ...paid, method: 'NGN_CARD' })[0], 'FAIL');
  assert.equal(checkPaidBankRead({ ...paid, amountMinor: 100000n })[0], 'FAIL');
});

test('fieldNames lists nested field names, never values, and skips names that look like data', () => {
  const names = fieldNames({
    payment_id: 'pay_1',
    payment_method: { kind: 'card', card: { last4: '4242' } },
    items: [{ amount: '1.00' }, { amount: '2.00', note: 'x' }],
    'ada@example.com': true,
    empty: null,
  });
  assert.deepEqual(names, [
    'empty',
    'items[]',
    'items[].amount',
    'items[].note',
    'payment_id',
    'payment_method',
    'payment_method.card',
    'payment_method.card.last4',
    'payment_method.kind',
  ]);
  assert.ok(!JSON.stringify(names).includes('4242'));
  assert.deepEqual(fieldNames(null), []);
  assert.deepEqual(fieldNames('text'), []);
});

test('when a paid gift reads back with no method, the result lists the payment record’s field names only', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ paid: [1], giveMethod: false }),
  });
  const g4 = check(run.result, 'G4');
  assert.equal(g4.outcome, 'PASS');
  const fields = run.result.paymentFields.G4;
  assert.ok(fields.includes('payment_method.kind'));
  assert.ok(fields.includes('payment_method.card.last4'));
  assert.ok(!fields.includes('payment_method_type'));
  assert.ok(!run.files[0].text.includes('4242'), 'no values in the result');
  assert.ok(!run.out.includes('4242'), 'no values printed');
  assert.match(run.out, /payment_method\.kind/);

  // With the method given, nothing extra is read.
  const given = await runCheck();
  assert.equal(given.result.paymentFields, undefined);
});

test('a method TipMe does not recognise fails G4 and G5, unlike a missing one', async () => {
  const paid = {
    status: 'succeeded',
    amountMinor: 600000n,
    currency: 'NGN',
    feeMinor: 12000n,
    chargeReference: 'pay_1',
  };
  const [outcome, said] = checkPaidCardRead(paid, { unrecognised: true });
  assert.equal(outcome, 'FAIL');
  assert.match(said, /does not recognise/);
  const bank = checkPaidBankRead(
    { status: 'succeeded', amountMinor: 200000n, currency: 'NGN' },
    { unrecognised: true },
  );
  assert.equal(bank[0], 'FAIL');
  assert.match(bank[1], /does not recognise/);

  const run = await runCheck({
    sandbox: fakeSandbox({ paid: [1], giveMethod: 'ussd' }),
  });
  assert.equal(check(run.result, 'G4').outcome, 'FAIL');
  assert.ok(!run.files[0].text.includes('ussd'), 'the value is not written');
});

test('a payment record that cannot be read is recorded as null, not left out', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      paid: [1],
      giveMethod: false,
      paymentReadStatus: 500,
    }),
  });
  assert.equal(run.result.paymentFields.G4, null);
  assert.match(run.out, /G4 payment record not read/);
  assert.equal(check(run.result, 'G4').outcome, 'PASS');
});

test('fieldNames skips long digit runs and the keys inside metadata', () => {
  assert.deepEqual(
    fieldNames({
      NG0123456789: 1,
      metadata: { ada: 'x', gift: 'y' },
      last4: '4242',
    }),
    ['last4', 'metadata'],
  );
});

test('an unrecognised method in the partner’s documented payment_method field also fails G4', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      paid: [1],
      giveMethod: 'MOMO_GHS',
      methodAt: 'payment_method',
    }),
  });
  assert.equal(check(run.result, 'G4').outcome, 'FAIL');
  assert.ok(!run.files[0].text.includes('MOMO'), 'the value is not written');
});
