import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SANDBOX_ORIGIN,
  checkPaidDirectRead,
  main,
  sandboxOnlyFetch,
} from './giving-direct-sandbox.mjs';

// The direct route's sandbox check is run by the owner, never by CI or an agent. These tests drive
// it end to end against a fake partner (a mocked fetch): nothing here touches the network.

const KEY = 'sk_sandbox_TESTONLY_k3y_n0t_real_9f8e7d';
const EMAIL = 'ada.okafor.check@example.com';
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
 * A fake partner sandbox with just enough behaviour: accounts (the same idempotency key returns
 * the same one), hosted links, balance settings, connected checkouts and the payment read.
 */
function fakeSandbox({
  ready = true,
  paid = true,
  paidPlatformFee = '300.00',
  linkRefusedAsSeller = false,
  // A fresh sandbox account holds only USD and has not asked for payouts yet.
  holdsNgn = false,
  payoutsRequested = false,
  holdRefused = false,
} = {}) {
  const held = new Set(holdsNgn ? ['USD', 'NGN'] : ['USD']);
  let payouts = payoutsRequested;
  const calls = [];
  const accountsByKey = new Map();
  const checkoutsByKey = new Map();
  const checkouts = new Map();
  const accountBody = (id) => ({
    id,
    country: 'NG',
    is_active: ready,
    balance_currencies: [...held],
    capabilities: {
      ngn_card_payments: { status: ready ? 'active' : 'pending' },
      ngn_bank_transfer_payments: { status: ready ? 'active' : 'pending' },
      ...(payouts
        ? {
            payouts: { status: 'active' },
            platform_transfers: { status: 'active' },
          }
        : {}),
    },
    responsibilities: { fees: { collector: 'platform' } },
    requirements: { currently_due: ready ? [] : ['business_details'] },
  });
  return {
    calls,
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
      const idem = headerOf(init.headers, 'Idempotency-Key');
      if (method === 'POST' && u.pathname === '/v1/accounts') {
        if (!accountsByKey.has(idem))
          accountsByKey.set(idem, `acct_fake_${accountsByKey.size + 1}`);
        return json(201, accountBody(accountsByKey.get(idem)));
      }
      const link = /^\/v1\/accounts\/([^/]+)\/account-links$/.exec(u.pathname);
      if (method === 'POST' && link) {
        if (linkRefusedAsSeller && body.type === 'onboarding')
          return json(400, { error_code: 'onboarding_link_is_for_sellers' });
        return json(201, { url: `https://connect.bachs.io/set-up/${link[1]}` });
      }
      const account = /^\/v1\/accounts\/([^/]+)$/.exec(u.pathname);
      if (method === 'GET' && account)
        return json(200, accountBody(account[1]));
      if (method === 'POST' && account) {
        if (body.balance_currencies) {
          if (holdRefused) return json(400, { error_code: 'invalid_request' });
          held.add('NGN');
        } else payouts = true;
        return json(200, accountBody(account[1]));
      }
      if (method === 'POST' && u.pathname === '/v1/balance_settings')
        return json(200, {
          schedule_by_currency: { NGN: { interval: 'manual' } },
        });
      if (method === 'POST' && u.pathname === '/v1/checkout-sessions') {
        const accountId = headerOf(init.headers, 'X-Account-Id');
        const slot = `${accountId}|${idem}`;
        if (!checkoutsByKey.has(slot)) {
          const id = `cs_fake_${checkoutsByKey.size + 1}`;
          checkoutsByKey.set(slot, id);
          checkouts.set(id, {
            checkout_id: id,
            checkout_url: `https://checkout.bachs.io/c/${id}`,
            status: 'open',
            amount: body.pricing.amount,
            currency: 'NGN',
          });
        }
        return json(201, {
          ...checkouts.get(checkoutsByKey.get(slot)),
          status: 'open',
        });
      }
      const session = /^\/v1\/checkout-sessions\/([^/]+)$/.exec(u.pathname);
      if (method === 'GET' && session) {
        const found = checkouts.get(session[1]);
        if (!found) return json(404, { error_code: 'NOT_FOUND' });
        return json(
          200,
          paid
            ? {
                ...found,
                status: 'completed',
                payment_status: 'paid',
                charge: { payment_id: 'pay_fake_1' },
              }
            : found,
        );
      }
      if (u.pathname === '/v1/payments/pay_fake_1')
        return json(200, {
          payment_id: 'pay_fake_1',
          status: 'succeeded',
          amount: '10000.00',
          amount_paid: '10000.00',
          currency: 'NGN',
          platform_fee: paidPlatformFee,
          fee_paid_by: 'platform',
          fees: { amount: '150.00', currency: 'NGN' },
        });
      return json(404, { error_code: 'NOT_FOUND' });
    },
  };
}

async function runCheck({
  argv = ['--sandbox'],
  env = {},
  sandbox = fakeSandbox(),
  loadPayments,
} = {}) {
  const out = [];
  const err = [];
  const files = [];
  const code = await main({
    argv,
    env: {
      BACHS_SANDBOX_API_KEY: KEY,
      GIVING_CHECK_CONTACT_EMAIL: EMAIL,
      NODE_ENV: 'development',
      ...env,
    },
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
    { GIVING_CHECK_CONTACT_EMAIL: '' },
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
    () => guarded(new URL('https://api.bachs.io/v1/accounts'), {}),
    /not the sandbox/,
  );
  await guarded(new URL('/v1/accounts', SANDBOX_ORIGIN), {
    redirect: 'follow',
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].redirect, 'error');
  assert.ok(sent[0].signal instanceof AbortSignal);
});

test('--dry-run prints every request and sends none', async () => {
  const sandbox = fakeSandbox();
  for (const env of [
    {},
    { BACHS_SANDBOX_API_KEY: undefined, GIVING_CHECK_CONTACT_EMAIL: undefined },
  ]) {
    const run = await runCheck({ argv: ['--dry-run'], env, sandbox });
    assert.equal(run.code, 0, run.err);
    assert.equal(sandbox.calls.length, 0);
    assert.equal(run.files.length, 0);
    for (const line of [
      'POST /v1/accounts',
      'POST /v1/accounts/acct_DRYRUN_1/account-links',
      'GET /v1/accounts/acct_DRYRUN_1',
      'POST /v1/balance_settings',
      'balance_currencies',
      'POST /v1/checkout-sessions',
      'GET /v1/checkout-sessions/',
    ])
      assert.ok(run.out.includes(line), `missing ${line}`);
    assert.match(run.out, /Idempotency-Key: tipme-org-acct-check-directcheck-/);
    assert.match(run.out, /"platform_fee":"300.00"/);
    assert.match(run.out, /sent nothing/);
    assert.ok(!run.out.includes(KEY));
    assert.ok(!run.out.includes(EMAIL));
    assert.ok(!run.out.includes('Grace Assembly'), 'names are redacted');
  }
});

test('a full run gives PASS on D1 to D6 with the brief’s exact requests', async () => {
  const run = await runCheck();
  assert.equal(run.code, 0, run.err);
  for (const id of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6'])
    assert.equal(
      check(run.result, id).outcome,
      'PASS',
      `${id}: ${check(run.result, id).summary}`,
    );
  const create = run.sandbox.calls.find((c) => c.path === '/v1/accounts');
  assert.equal(create.origin, SANDBOX_ORIGIN);
  assert.equal(create.body.entity_type, 'company');
  assert.match(
    headerOf(create.headers, 'Idempotency-Key'),
    /^tipme-org-acct-check-directcheck-/,
  );
  const link = run.sandbox.calls.find((c) => /account-links$/.test(c.path));
  assert.equal(link.body.type, 'onboarding');
  const checkout = run.sandbox.calls.find(
    (c) => c.path === '/v1/checkout-sessions',
  );
  assert.equal(checkout.body.pricing.amount, '10000.00');
  assert.equal(checkout.body.platform_fee, '300.00');
  assert.equal(headerOf(checkout.headers, 'X-Account-Id'), 'acct_fake_1');
  const d6 = check(run.result, 'D6');
  assert.equal(d6.facts.amountMinor, '1000000');
  assert.equal(d6.facts.platformFeeMinor, '30000');
  assert.equal(d6.facts.feePaidBy, 'platform');
});

test('D4 holds naira and asks for payouts before setting them manual, as the app does', async () => {
  const run = await runCheck();
  const order = run.sandbox.calls
    .filter((c) => /^\/v1\/(accounts\/[^/]+$|balance_settings)/.test(c.path))
    .map(
      (c) =>
        `${c.method} ${c.path.split('/')[2] === 'balance_settings' ? 'balance_settings' : c.body?.balance_currencies ? 'hold' : c.method === 'POST' ? 'capabilities' : 'read'}`,
    );
  const holdAt = order.indexOf('POST hold');
  const capsAt = order.indexOf('POST capabilities');
  const manualAt = order.indexOf('POST balance_settings');
  assert.ok(holdAt >= 0, order.join(', '));
  assert.ok(capsAt > holdAt, order.join(', '));
  assert.ok(manualAt > capsAt, order.join(', '));
  const hold = run.sandbox.calls.find((c) => c.body?.balance_currencies);
  assert.deepEqual(hold.body, { balance_currencies: { NGN: true } });
  const d4 = check(run.result, 'D4');
  assert.equal(d4.outcome, 'PASS', d4.summary);
  assert.equal(d4.facts.localCurrencyHeld, true);
  assert.equal(d4.facts.localCurrencyHeldBefore, false);
  assert.equal(d4.facts.payoutCapability, 'missing');
  assert.equal(d4.facts.payoutCapabilitiesRequested, true);
});

test('D4 asks for nothing when naira is held and payouts are already requested', async () => {
  const sandbox = fakeSandbox({ holdsNgn: true, payoutsRequested: true });
  const run = await runCheck({ sandbox });
  assert.ok(!sandbox.calls.some((c) => c.body?.balance_currencies));
  assert.ok(
    !sandbox.calls.some(
      (c) => c.method === 'POST' && /^\/v1\/accounts\/[^/]+$/.test(c.path),
    ),
  );
  const d4 = check(run.result, 'D4');
  assert.equal(d4.outcome, 'PASS', d4.summary);
  assert.equal(d4.facts.localCurrencyHeldBefore, true);
  assert.equal(d4.facts.payoutCapability, 'active');
  assert.equal(d4.facts.payoutCapabilitiesRequested, false);
});

test('D4 reports a refused naira hold instead of going on to a gift that cannot confirm', async () => {
  const run = await runCheck({ sandbox: fakeSandbox({ holdRefused: true }) });
  const d4 = check(run.result, 'D4');
  assert.notEqual(d4.outcome, 'PASS');
  assert.equal(d4.facts.localCurrencyHeld, false);
  assert.ok(!run.sandbox.calls.some((c) => c.path === '/v1/balance_settings'));
});

test('D1 and D5 replay under the same key', async () => {
  const run = await runCheck();
  const accountPosts = run.sandbox.calls.filter(
    (c) => c.method === 'POST' && c.path === '/v1/accounts',
  );
  assert.equal(accountPosts.length, 2);
  assert.equal(
    headerOf(accountPosts[0].headers, 'Idempotency-Key'),
    headerOf(accountPosts[1].headers, 'Idempotency-Key'),
  );
  const checkoutPosts = run.sandbox.calls.filter(
    (c) => c.path === '/v1/checkout-sessions' && c.method === 'POST',
  );
  assert.equal(checkoutPosts.length, 2);
  assert.equal(
    headerOf(checkoutPosts[0].headers, 'Idempotency-Key'),
    headerOf(checkoutPosts[1].headers, 'Idempotency-Key'),
  );
  assert.equal(
    check(run.result, 'D1').facts.replayAccountReference,
    check(run.result, 'D1').facts.accountReference,
  );
  assert.equal(
    check(run.result, 'D5').facts.replayProviderReference,
    check(run.result, 'D5').facts.providerReference,
  );
  // A partner that answers a new account for the same key is a FAIL.
  const sandbox = fakeSandbox();
  let creates = 0;
  const real = sandbox.fetchImpl;
  sandbox.fetchImpl = async (url, init = {}) => {
    const response = await real(url, init);
    if (
      (init.method ?? 'GET') !== 'POST' ||
      new URL(String(url)).pathname !== '/v1/accounts'
    )
      return response;
    creates += 1;
    const body = await response.json();
    return json(201, { ...body, id: `${body.id}_${creates}` });
  };
  const different = await runCheck({ sandbox });
  assert.equal(check(different.result, 'D1').outcome, 'FAIL');
});

test('D2 fails when the link had to be requested as a payout destination', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ linkRefusedAsSeller: true }),
  });
  assert.equal(check(run.result, 'D2').outcome, 'FAIL');
});

test('D3 is incomplete while the account is still onboarding, and D5 and D6 then wait on it', async () => {
  const run = await runCheck({ sandbox: fakeSandbox({ ready: false }) });
  assert.equal(check(run.result, 'D3').outcome, 'INCOMPLETE');
  assert.equal(check(run.result, 'D5').outcome, 'INCOMPLETE');
  assert.equal(check(run.result, 'D6').outcome, 'INCOMPLETE');
  assert.ok(!run.sandbox.calls.some((c) => c.path === '/v1/checkout-sessions'));
});

test('D6 is incomplete when the gift is not paid in time', async () => {
  const run = await runCheck({ sandbox: fakeSandbox({ paid: false }) });
  assert.equal(check(run.result, 'D5').outcome, 'PASS');
  assert.equal(check(run.result, 'D6').outcome, 'INCOMPLETE');
});

test('D6 fails when the platform fee differs', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ paidPlatformFee: '250.00' }),
  });
  const d6 = check(run.result, 'D6');
  assert.equal(d6.outcome, 'FAIL');
  assert.match(d6.summary, /platform fee is not 30000/);
  assert.equal(d6.facts.platformFeeMinor, '25000');

  const paid = {
    status: 'succeeded',
    amountMinor: 1_000_000n,
    currency: 'NGN',
    platformFeeMinor: 30_000n,
    feePaidBy: 'platform',
  };
  assert.equal(checkPaidDirectRead(paid)[0], 'PASS');
  for (const wrong of [
    { platformFeeMinor: 25_000n },
    { amountMinor: 900_000n },
    { feePaidBy: 'merchant' },
    { currency: 'USD' },
    { status: 'pending' },
  ])
    assert.equal(checkPaidDirectRead({ ...paid, ...wrong })[0], 'FAIL');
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

test('writes ids, statuses and amounts only', async () => {
  const run = await runCheck();
  assert.equal(run.files.length, 1);
  assert.match(
    run.files[0].path,
    /^\/notes\/sandbox-giving-direct-check-.*\.json$/,
  );
  const text = run.files[0].text;
  assert.ok(!text.includes(KEY));
  assert.ok(!text.includes(EMAIL));
  assert.ok(!text.includes('Grace Assembly'), 'no name in the result');
  assert.ok(!/@|https?:\/\//.test(text), 'no email or link in the result');
  assert.equal(run.result.environment, 'sandbox');
  assert.equal(run.result.checks.length, 6);
  for (const c of run.result.checks)
    assert.ok(
      ['PASS', 'FAIL', 'INCOMPLETE', 'NOT TESTABLE'].includes(c.outcome),
    );
});
