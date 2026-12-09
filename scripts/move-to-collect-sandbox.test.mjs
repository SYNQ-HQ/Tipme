import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SANDBOX_ORIGIN,
  main,
  sandboxOnlyFetch,
} from './move-to-collect-sandbox.mjs';

// The move-to-You-collect sandbox check is run by the owner, never by CI or an agent. These tests
// drive it end to end against a fake partner (a mocked fetch): nothing here touches the network.

const KEY = 'sk_sandbox_TESTONLY_k3y_n0t_real_9f8e7d';
const BANK_NUMBER = '0001112223';

/** Minor units to the partner's decimal string. */
const dec = (minor) => {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  return `${negative ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
};
const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/**
 * A fake partner sandbox with just enough behaviour for the check: accounts, checkouts that are
 * paid after a poll, balances in three buckets, transfers and payout destinations.
 */
function fakeSandbox(options = {}) {
  const calls = [];
  const state = {
    account: null,
    platform: { available: 1_000_000n, pending: 0n, reserve: 0n },
    accountBalance: {
      available: 0n,
      pending: options.pending ?? 0n,
      reserve: options.reserve ?? 0n,
    },
    checkouts: new Map(),
    destinations: [],
    polls: 0,
  };
  const capability = (status) => ({
    status,
    requested: true,
    status_details:
      status === 'active' ? null : [{ code: 'platform_disabled' }],
  });
  const balancesBody = (b) => ({
    balances: [
      {
        currency: 'NGN',
        available_balance: dec(b.available),
        pending_balance: dec(b.pending),
        reserve_balance: dec(b.reserve),
      },
    ],
  });

  async function fetchImpl(input, init = {}) {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const method = init.method ?? 'GET';
    const headers = { ...(init.headers ?? {}) };
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({
      method,
      origin: url.origin,
      path: `${url.pathname}${url.search}`,
      headers,
      body,
    });
    const asAccount = headers['X-Account-Id'];
    const path = url.pathname;

    if (method === 'POST' && path === '/v1/accounts') {
      state.account = {
        id: 'acct_movecheck1',
        country: body.country,
        is_active: true,
        balance_currencies: ['USD'],
        configuration: body.configuration,
        capabilities: {
          ngn_card_collection: capability('active'),
          bank_transfer: capability('active'),
          payouts: capability('active'),
          transfers: capability(options.transfersInitially ?? 'active'),
        },
        responsibilities: { fees: { collector: 'platform' } },
        requirements: {
          currently_due: [],
          eventually_due: [],
          past_due: [],
          entries: [],
        },
      };
      return json(201, state.account);
    }
    if (path === `/v1/accounts/${state.account?.id}`) {
      if (method === 'GET') return json(200, state.account);
      if (body.balance_currencies) {
        state.account.balance_currencies.push('NGN');
        return json(200, state.account);
      }
      if (body.configuration) {
        if (options.requestRefused)
          return json(400, { error_code: 'capability_disabled', detail: 'x' });
        state.account.configuration = {
          ...state.account.configuration,
          ...body.configuration,
        };
        state.account.capabilities.transfers = capability(
          options.transfersAfterRequest ?? 'active',
        );
        state.account.requirements.eventually_due.push(
          ...(options.addsEventuallyDue ?? ['individual.id_number']),
        );
        if (options.addsCurrentlyDue)
          state.account.requirements.currently_due.push(
            ...options.addsCurrentlyDue,
          );
        if (options.switchesOffCardCollection)
          state.account.capabilities.ngn_card_collection =
            capability('restricted');
        return json(200, state.account);
      }
    }
    if (method === 'POST' && path === '/v1/balance_settings')
      return json(200, {
        schedule_by_currency: { NGN: { interval: 'manual' } },
      });
    if (method === 'POST' && path === '/v1/payouts/destinations') {
      if (options.destinationRefused)
        return json(400, { error_code: 'VALIDATION_ERROR', detail: 'x' });
      const existing = state.destinations.find(
        (d) => d.account_number === body.account_number,
      );
      if (existing && options.dedupeDestinations) return json(201, existing);
      const destination = {
        id: `pd_${state.destinations.length + 1}`,
        status: 'approved',
        is_usable: true,
        account_number: body.account_number,
      };
      state.destinations.push(destination);
      return json(201, destination);
    }
    if (method === 'GET' && path === '/v1/payouts/destinations')
      return json(200, {
        items: state.destinations.map((d) => ({ id: d.id, status: d.status })),
      });
    if (method === 'POST' && path === '/v1/checkout-sessions') {
      const id = `cs_${state.checkouts.size + 1}`;
      state.checkouts.set(id, {
        paid: false,
        amount: body.pricing.amount,
        fee: body.platform_fee,
      });
      return json(201, {
        checkout_id: id,
        checkout_url: `https://checkout.sandbox.bachs.io/c/${id}`,
        status: 'open',
      });
    }
    if (method === 'GET' && path.startsWith('/v1/checkout-sessions/')) {
      const id = path.split('/').pop();
      const checkout = state.checkouts.get(id);
      state.polls += 1;
      if (!checkout.paid && !options.neverPaid) {
        checkout.paid = true;
        const amount = BigInt(Math.round(Number(checkout.amount) * 100));
        const fee = BigInt(Math.round(Number(checkout.fee) * 100));
        state.accountBalance.available += amount - fee;
        state.platform.available += fee;
      }
      return json(200, {
        checkout_id: id,
        status: checkout.paid ? 'completed' : 'open',
        payment_status: checkout.paid ? 'paid' : 'unpaid',
        amount: checkout.amount,
        currency: 'NGN',
        charge: checkout.paid ? { payment_id: `pay_${id}` } : null,
      });
    }
    if (method === 'GET' && path.startsWith('/v1/payments/'))
      return json(200, {
        payment_id: path.split('/').pop(),
        status: 'succeeded',
        amount: '1000.00',
        currency: 'NGN',
        platform_fee: '50.00',
        fee_paid_by: 'platform',
        fees: { amount: '15.00', currency: 'NGN' },
      });
    if (method === 'GET' && path === '/v1/balances')
      return json(
        200,
        balancesBody(asAccount ? state.accountBalance : state.platform),
      );
    if (method === 'POST' && path === '/v1/transfers') {
      if (options.transferRefusal)
        return json(options.transferRefusal.status, {
          error_code: options.transferRefusal.code,
          detail: 'refused',
        });
      const amount = BigInt(Math.round(Number(body.amount) * 100));
      state.platform.available -= amount;
      state.accountBalance.available += amount;
      if (options.transferMovesPending) state.accountBalance.pending += 100n;
      return json(201, {
        id: 'tr_movecheck1',
        status: 'paid',
        amount: body.amount,
        currency: body.currency,
        destination: body.destination,
        transfer_group: body.transfer_group,
      });
    }
    return json(404, { error_code: 'NOT_FOUND', detail: `${method} ${path}` });
  }
  return { fetchImpl, calls, state };
}

/** Runs the check against a fake sandbox and returns what it printed and wrote. */
async function runCheck({
  argv = ['--sandbox'],
  env = {},
  sandbox = fakeSandbox(),
} = {}) {
  const out = [];
  const err = [];
  const files = [];
  const code = await main({
    argv,
    env: { BACHS_SANDBOX_API_KEY: KEY, NODE_ENV: 'development', ...env },
    fetchImpl: sandbox.fetchImpl,
    sleep: async () => {},
    now: () => new Date('2026-12-09T10:00:00Z'),
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
    writeResultFile: (path, text) => files.push({ path, text }),
    outDir: '/notes',
  });
  const result = files.length ? JSON.parse(files[0].text) : null;
  return {
    code,
    out: out.join('\n'),
    err: err.join('\n'),
    files,
    result,
    sandbox,
  };
}
const question = (result, id) => result.questions.find((q) => q.id === id);

test('it refuses to run without --sandbox or --dry-run, before any request', async () => {
  const sandbox = fakeSandbox();
  const run = await runCheck({ argv: [], sandbox });
  assert.equal(run.code, 2);
  assert.match(run.err, /opt-in only/);
  assert.equal(sandbox.calls.length, 0);
});

test('it refuses a live, missing or malformed key, and never prints it', async () => {
  for (const key of [
    'sk_live_abcdefgh12345678',
    '',
    'sandbox_not_prefixed',
    'sk_sandbox_two\nlines',
  ]) {
    for (const argv of [['--sandbox'], ['--dry-run']]) {
      if (key === '' && argv[0] === '--dry-run') continue; // dry-run needs no key
      const sandbox = fakeSandbox();
      const run = await runCheck({
        argv,
        env: { BACHS_SANDBOX_API_KEY: key },
        sandbox,
      });
      assert.equal(run.code, 2, `${JSON.stringify(key)} ${argv}`);
      assert.match(run.err, /sk_sandbox_ key/);
      assert.equal(sandbox.calls.length, 0);
      if (key) assert.ok(!`${run.out}${run.err}`.includes(key));
    }
  }
});

test('it refuses a production-looking environment', async () => {
  for (const env of [
    { NODE_ENV: 'production' },
    { RELEASE_KIND: 'live' },
    { RELEASE_KIND: 'production' },
    { PAYMENT_PROVIDER: 'bachs-live' },
    { PAYMENTS_LIVE_ENABLED: 'true' },
  ]) {
    const sandbox = fakeSandbox();
    const run = await runCheck({ env, sandbox });
    assert.equal(run.code, 2, JSON.stringify(env));
    assert.match(run.err, /production/);
    assert.equal(sandbox.calls.length, 0);
  }
});

test('every request goes to the sandbox host or not at all', async () => {
  let sent = 0;
  const guarded = sandboxOnlyFetch(async () => {
    sent += 1;
    return json(200, {});
  });
  for (const url of [
    'https://api.bachs.io/v1/accounts',
    'http://sandbox-api.bachs.io/v1/accounts',
    'https://sandbox-api.bachs.io.example.com/v1/accounts',
    'https://example.com/v1/accounts',
  ])
    await assert.rejects(
      () => guarded(new URL(url), { method: 'GET', headers: {} }),
      /not the sandbox/,
    );
  assert.equal(sent, 0);
  await guarded(new URL('/v1/balances', SANDBOX_ORIGIN), {
    method: 'GET',
    headers: {},
  });
  assert.equal(sent, 1);
  assert.equal(SANDBOX_ORIGIN, 'https://sandbox-api.bachs.io');
});

test('it refuses when the payments package points somewhere other than the sandbox', async () => {
  const sandbox = fakeSandbox();
  const out = [];
  const err = [];
  const real = await import('../packages/payments/dist/index.js');
  const code = await main({
    argv: ['--sandbox'],
    env: { BACHS_SANDBOX_API_KEY: KEY },
    fetchImpl: sandbox.fetchImpl,
    loadPayments: async () => ({
      ...real,
      SANDBOX_API_ORIGIN: 'https://api.bachs.io',
    }),
    sleep: async () => {},
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    writeResultFile: () => {},
  });
  assert.equal(code, 2);
  assert.match(err.join('\n'), /not the sandbox/);
  assert.equal(sandbox.calls.length, 0);
});

test('Q1 passes when transfers is active from the start: no capability request, balances move by the transfer only', async () => {
  const run = await runCheck();
  assert.equal(run.code, 0, run.err);
  const q1 = question(run.result, 'Q1');
  assert.equal(q1.outcome, 'PASS', JSON.stringify(q1));
  assert.equal(q1.facts.account.afterPayments.capabilities.transfers, 'active');
  assert.equal(q1.facts.account.afterPayments.recipientApplied, true);
  assert.deepEqual(q1.facts.account.afterPayments.configurations.sort(), [
    'merchant',
    'recipient',
  ]);
  assert.equal(q1.facts.capabilityRequest, null);
  assert.equal(q1.facts.transfer.status, 'paid');
  assert.deepEqual(q1.facts.balanceChange, {
    availableMinor: '5000',
    pendingMinor: '0',
    reserveMinor: '0',
    expectedAvailableMinor: '5000',
  });
  // No POST /v1/accounts/{id} with a configuration was needed.
  assert.ok(
    !run.sandbox.calls.some(
      (c) =>
        c.method === 'POST' &&
        c.path.startsWith('/v1/accounts/') &&
        c.body?.configuration,
    ),
  );
  assert.match(run.out, /PASS\s+Q1/);
});

test('Q1 asks for transfers with POST /v1/accounts/{id} when it is not active, and reports what was added', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      transfersInitially: 'restricted',
      addsEventuallyDue: ['individual.id_number'],
    }),
  });
  const q1 = question(run.result, 'Q1');
  assert.equal(q1.outcome, 'PASS', JSON.stringify(q1));
  const request = run.sandbox.calls.find(
    (c) =>
      c.method === 'POST' &&
      c.path === '/v1/accounts/acct_movecheck1' &&
      c.body?.configuration,
  );
  assert.deepEqual(request.body, {
    configuration: {
      recipient: {
        capabilities: {
          payouts: { requested: true },
          transfers: { requested: true },
        },
      },
    },
  });
  assert.equal(q1.facts.capabilityRequest.httpOutcome, 'accepted');
  assert.deepEqual(q1.facts.capabilityRequest.newEventuallyDue, [
    'individual.id_number',
  ]);
  assert.deepEqual(q1.facts.capabilityRequest.newCurrentlyDue, []);
  assert.deepEqual(q1.facts.capabilityRequest.switchedOff, []);
  assert.equal(q1.facts.capabilityRequest.balancesUnchanged, true);
  assert.equal(q1.facts.account.afterRequest.capabilities.transfers, 'active');
});

test('Q1 fails when asking for transfers adds currently-due fields or switches a capability off', async () => {
  for (const options of [
    { addsCurrentlyDue: ['individual.address'] },
    { switchesOffCardCollection: true },
  ]) {
    const run = await runCheck({
      sandbox: fakeSandbox({ transfersInitially: 'restricted', ...options }),
    });
    const q1 = question(run.result, 'Q1');
    assert.equal(q1.outcome, 'FAIL', JSON.stringify(options));
  }
});

test('Q1 fails with the partner code when the transfer is refused', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      transferRefusal: { status: 403, code: 'FORBIDDEN' },
    }),
  });
  const q1 = question(run.result, 'Q1');
  assert.equal(q1.outcome, 'FAIL');
  assert.equal(q1.facts.transfer.error.providerCode, 'FORBIDDEN');
  assert.match(run.out, /FAIL\s+Q1.*FORBIDDEN/);
});

test('Q1 is incomplete, not failed, when TipMe’s own sandbox balance is too low', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      transferRefusal: { status: 400, code: 'INSUFFICIENT_BALANCE' },
    }),
  });
  assert.equal(question(run.result, 'Q1').outcome, 'INCOMPLETE');
});

test('Q1 fails when pending or reserve moves with the transfer', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ transferMovesPending: true }),
  });
  const q1 = question(run.result, 'Q1');
  assert.equal(q1.outcome, 'FAIL');
  assert.equal(q1.facts.balanceChange.pendingMinor, '100');
});

test('Q1 is incomplete when the checkouts are not paid in time, and no transfer is sent', async () => {
  const sandbox = fakeSandbox({ neverPaid: true });
  const run = await runCheck({
    argv: ['--sandbox', '--wait-minutes=1'],
    sandbox,
  });
  assert.equal(question(run.result, 'Q1').outcome, 'INCOMPLETE');
  assert.ok(!sandbox.calls.some((c) => c.path === '/v1/transfers'));
});

test('Q2 is not testable in the sandbox and sends nothing for it', async () => {
  const run = await runCheck();
  const q2 = question(run.result, 'Q2');
  assert.equal(q2.outcome, 'NOT TESTABLE');
  assert.match(q2.facts.docs.join('\n'), /docs\.bachs\.io/);
  // One account only: Q1's (Q3b reuses it). No second account for Q2.
  assert.equal(
    run.sandbox.calls.filter(
      (c) => c.method === 'POST' && c.path === '/v1/accounts',
    ).length,
    1,
  );
  assert.match(run.out, /NOT TESTABLE\s+Q2/);
});

test('Q3a is not testable; Q3b reports a new destination id or the same one', async () => {
  const fresh = await runCheck();
  assert.equal(question(fresh.result, 'Q3a').outcome, 'NOT TESTABLE');
  const q3b = question(fresh.result, 'Q3b');
  assert.equal(q3b.outcome, 'PASS');
  assert.equal(q3b.facts.sameDestinationId, false);
  assert.equal(q3b.facts.listedCount, 2);
  // Two adds, two different idempotency keys: the partner, not a replay, decides.
  const adds = fresh.sandbox.calls.filter(
    (c) => c.method === 'POST' && c.path === '/v1/payouts/destinations',
  );
  assert.equal(adds.length, 2);
  assert.notEqual(
    adds[0].headers['Idempotency-Key'],
    adds[1].headers['Idempotency-Key'],
  );
  assert.equal(adds[0].body.bank_code, '999');
  assert.equal(adds[0].body.account_number, BANK_NUMBER);

  const deduped = await runCheck({
    sandbox: fakeSandbox({ dedupeDestinations: true }),
  });
  const same = question(deduped.result, 'Q3b');
  assert.equal(same.outcome, 'PASS');
  assert.equal(same.facts.sameDestinationId, true);
  assert.match(deduped.out, /SAME destination id/);

  const refused = await runCheck({
    sandbox: fakeSandbox({ destinationRefused: true }),
  });
  assert.equal(question(refused.result, 'Q3b').outcome, 'FAIL');
});

test('every write carries an idempotency key, and everything created is tagged and listed', async () => {
  const run = await runCheck();
  const writes = run.sandbox.calls.filter((c) => c.method !== 'GET');
  assert.ok(writes.length >= 7);
  for (const write of writes) {
    assert.ok(
      write.headers['Idempotency-Key'],
      `${write.method} ${write.path} has no key`,
    );
    assert.equal(write.origin, SANDBOX_ORIGIN);
  }
  const accountCreate = writes.find((c) => c.path === '/v1/accounts');
  assert.match(accountCreate.body.display_name, /^tipme-move-check-/);
  assert.match(accountCreate.headers['Idempotency-Key'], /^tipme-move-check-/);
  const transfer = writes.find((c) => c.path === '/v1/transfers');
  assert.match(transfer.body.transfer_group, /^tipme-move-check-/);
  assert.deepEqual(run.result.created.accounts, ['acct_movecheck1']);
  assert.deepEqual(run.result.created.transfers, ['tr_movecheck1']);
  assert.equal(run.result.created.checkouts.length, 2);
  assert.deepEqual(run.result.created.payoutDestinations, ['pd_1', 'pd_2']);
  assert.equal(
    run.files[0].path,
    '/notes/sandbox-move-check-20261209T100000Z.json',
  );
  assert.match(run.out, /acct_movecheck1/);
});

test('no key, contact email or bank number in anything it prints or writes', async () => {
  const run = await runCheck();
  const everything = `${run.out}\n${run.err}\n${run.files.map((f) => f.text).join('\n')}`;
  assert.ok(!everything.includes(KEY));
  assert.ok(!everything.includes('sk_sandbox_TESTONLY'));
  assert.ok(!/@usetipme\.xyz/.test(everything));
  assert.ok(!everything.includes(BANK_NUMBER));
  assert.ok(!/authorization/i.test(everything));
});

test('--dry-run prints every request and sends none', async () => {
  const sandbox = fakeSandbox();
  for (const env of [{}, { BACHS_SANDBOX_API_KEY: undefined }]) {
    const run = await runCheck({ argv: ['--dry-run'], env, sandbox });
    assert.equal(run.code, 0, run.err);
    assert.equal(sandbox.calls.length, 0);
    assert.equal(run.files.length, 0);
    for (const line of [
      'POST /v1/accounts',
      'POST /v1/balance_settings',
      'POST /v1/payouts/destinations',
      'POST /v1/checkout-sessions',
      'GET /v1/balances',
      'POST /v1/transfers',
    ])
      assert.ok(run.out.includes(line), `missing ${line}`);
    assert.ok(!run.out.includes(KEY));
    assert.ok(!/@usetipme\.xyz/.test(run.out));
    assert.ok(!run.out.includes(BANK_NUMBER));
    assert.match(run.out, /DRY RUN/);
  }
});
