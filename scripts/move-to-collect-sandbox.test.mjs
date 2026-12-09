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
// Built at run time so no live-looking key sits in the source for secret scanners to match.
const LIVE_LOOKING_KEY = ['sk', 'live', 'abcdefgh12345678'].join('_');
const BANK_NUMBER = '0001112223';
const TODAY = 'acct_movecheck1';
const OLD = 'acct_movecheck2';
const PERSON = 'acct_movecheck3';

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
 * A fake partner sandbox with just enough behaviour for the check: accounts (a recipient-less one
 * gets `payouts` and `transfers` only when asked), checkouts paid on their first read, balances in
 * three buckets, transfers and payout destinations.
 */
function fakeSandbox(options = {}) {
  const calls = [];
  const state = {
    accounts: new Map(),
    balances: new Map(),
    platform: { available: 1_000_000n, pending: 0n, reserve: 0n },
    checkouts: new Map(),
    destinations: [],
    transfers: 0,
  };
  const capability = (status) => ({
    status,
    requested: status !== 'unrequested',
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
      redirect: init.redirect,
      signal: init.signal,
    });
    if (options.transportFailsOn?.(method, url.pathname))
      throw new TypeError('fetch failed');
    const asAccount = headers['X-Account-Id'];
    const path = url.pathname;
    const accountPath = /^\/v1\/accounts\/([^/]+)$/.exec(path);

    if (method === 'POST' && path === '/v1/accounts') {
      // /connect/accounts: a contact_email is refused if "It has a `+` alias, or it is your email, a
      // teammate's, or on your company domain".
      const email = String(body.contact_email ?? '');
      if (email.includes('+') || /@(.*\.)?usetipme\.xyz$/i.test(email))
        return json(400, {
          error_code: 'email_not_persons_own',
          detail: `${email} is not the person's own`,
        });
      if (options.createRefused)
        return json(400, {
          error_code:
            options.createRefused === true
              ? 'VALIDATION_ERROR'
              : options.createRefused,
          detail: 'x',
        });
      const id = `acct_movecheck${state.accounts.size + 1}`;
      const recipient = Boolean(body.configuration?.recipient);
      const merchant = Boolean(body.configuration?.merchant);
      // A receive-only person owes a name and a payout destination (/connect/requirements).
      const person = recipient && !merchant;
      const account = {
        id,
        country: body.country,
        is_active: true,
        balance_currencies: ['USD'],
        configuration: body.configuration,
        capabilities: {
          ...(merchant
            ? {
                ngn_card_collection: capability('active'),
                bank_transfer: capability('active'),
              }
            : {}),
          payouts: capability(
            recipient
              ? 'active'
              : (options.merchantOnlyPayouts ?? 'unrequested'),
          ),
          transfers: capability(
            recipient
              ? (options.transfersInitially ?? 'active')
              : (options.merchantOnlyTransfers ?? 'unrequested'),
          ),
        },
        responsibilities: { fees: { collector: 'platform' } },
        requirements: {
          currently_due: person
            ? [
                'payout_destination',
                'persons.per_1.name',
                ...(options.personAlsoOwes ?? []),
              ]
            : [],
          eventually_due: [],
          past_due: [],
          entries: [],
        },
      };
      state.accounts.set(id, account);
      state.balances.set(id, {
        available: 0n,
        pending: options.pending ?? 0n,
        reserve: options.reserve ?? 0n,
      });
      return json(201, account);
    }
    if (accountPath && state.accounts.has(accountPath[1])) {
      const account = state.accounts.get(accountPath[1]);
      if (method === 'GET') return json(200, account);
      if (body.balance_currencies) {
        account.balance_currencies.push('NGN');
        return json(200, account);
      }
      if (body.fields?.persons) {
        account.requirements.currently_due =
          account.requirements.currently_due.filter(
            (f) => f !== 'persons.per_1.name',
          );
        return json(200, account);
      }
      if (body.fields?.payout_destination) {
        if (options.payoutFieldOtherRefusal)
          return json(options.payoutFieldOtherRefusal.status, {
            error_code: options.payoutFieldOtherRefusal.code,
            detail: 'refused for Ada Okafor',
            errors: options.payoutFieldOtherRefusal.errors ?? [],
          });
        if (options.payoutFieldRefused)
          return json(400, {
            error_code: 'INVALID_REQUIREMENT_FIELD',
            detail: 'refused for Ada Okafor',
            errors: [
              {
                field: 'payout_destination',
                code: 'account_name_mismatch',
                reason: 'ADA OKAFOR does not match',
              },
            ],
          });
        account.requirements.currently_due =
          account.requirements.currently_due.filter(
            (f) => f !== 'payout_destination',
          );
        return json(200, options.envelope ? { data: account } : account);
      }
      if (body.configuration) {
        if (options.requestRefused)
          return json(400, { error_code: 'capability_disabled', detail: 'x' });
        if (options.requestUnanswered) return json(503, { detail: 'x' });
        account.configuration = {
          ...account.configuration,
          ...body.configuration,
        };
        account.capabilities.payouts = capability('active');
        account.capabilities.transfers = capability(
          options.transfersAfterRequest ?? 'active',
        );
        account.requirements.eventually_due.push(
          ...(options.addsEventuallyDue ?? ['individual.id_number']),
        );
        if (options.addsCurrentlyDue)
          account.requirements.currently_due.push(...options.addsCurrentlyDue);
        // What recipient most likely asks of an account with no bank yet (the sandbox's never has one).
        if (options.requestAddsPayoutDestination) {
          account.requirements.currently_due.push('payout_destination');
          account.requirements.entries.push({
            field: options.requestRestrictingField ?? 'payout_destination',
            status: 'currently_due',
            restricts_capabilities: options.requestRestrictsTransfers
              ? ['payouts', 'transfers']
              : ['payouts'],
          });
        }
        if (options.switchesOffCardCollection)
          account.capabilities.ngn_card_collection = capability('restricted');
        return json(200, account);
      }
    }
    const closure = /^\/v1\/accounts\/([^/]+)\/closure-check$/.exec(path);
    if (method === 'GET' && closure)
      return json(200, {
        organization_id: closure[1],
        can_close: false,
        closed_at: null,
        blockers: options.blockers ?? [
          { code: 'nonzero_balance', detail: 'NGN 100.00 for Ada Okafor' },
        ],
      });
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
        account: asAccount,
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
      if (!checkout.paid && !options.neverPaid) {
        checkout.paid = true;
        const amount = BigInt(Math.round(Number(checkout.amount) * 100));
        const fee = BigInt(Math.round(Number(checkout.fee) * 100));
        state.balances.get(checkout.account).available +=
          amount - fee - (options.processingFeeFromAccount ?? 0n);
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
        balancesBody(
          asAccount ? state.balances.get(asAccount) : state.platform,
        ),
      );
    if (method === 'POST' && path === '/v1/transfers' && asAccount) {
      // Back to the platform, acting as the account (destination "self").
      const account = state.accounts.get(asAccount);
      if (
        account.capabilities.transfers?.status !== 'active' &&
        !options.sweepWithoutTransfers
      )
        return json(403, { error_code: 'FORBIDDEN', detail: 'transfers' });
      if (options.sweepRefusal)
        return json(options.sweepRefusal.status, {
          error_code: options.sweepRefusal.code,
          detail: 'refused',
        });
      const amount = BigInt(Math.round(Number(body.amount) * 100));
      state.balances.get(asAccount).available -= amount;
      state.platform.available += amount;
      state.sweeps = (state.sweeps ?? 0) + 1;
      return json(201, {
        id: `tr_sweep${state.sweeps}`,
        status: 'paid',
        amount: body.amount,
        currency: body.currency,
      });
    }
    if (method === 'POST' && path === '/v1/transfers') {
      if (options.transferRefusal)
        return json(options.transferRefusal.status, {
          error_code: options.transferRefusal.code,
          detail: 'refused',
        });
      state.transfers += 1;
      const amount = BigInt(Math.round(Number(body.amount) * 100));
      const pending = Boolean(options.transferStaysPending);
      if (!pending) {
        state.platform.available -= amount;
        state.balances.get(body.destination).available += amount;
        if (options.transferMovesPending)
          state.balances.get(body.destination).pending += 100n;
      }
      return json(201, {
        id: `tr_movecheck${state.transfers}`,
        status: pending ? 'pending' : 'paid',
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
const configurationPosts = (calls, account) =>
  calls.filter(
    (c) =>
      c.method === 'POST' &&
      c.path === `/v1/accounts/${account}` &&
      c.body?.configuration,
  );

test('it refuses to run without --sandbox or --dry-run, before any request', async () => {
  const sandbox = fakeSandbox();
  const run = await runCheck({ argv: [], sandbox });
  assert.equal(run.code, 2);
  assert.match(run.err, /opt-in only/);
  assert.equal(sandbox.calls.length, 0);
});

test('it refuses a live, missing or malformed key, and never prints it', async () => {
  for (const key of [
    LIVE_LOOKING_KEY,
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

test('it refuses a production-looking environment, or TLS checks turned off', async () => {
  for (const [env, reason] of [
    [{ NODE_ENV: 'production' }, /production/],
    [{ RELEASE_KIND: 'live' }, /production/],
    [{ RELEASE_KIND: 'production' }, /production/],
    [{ PAYMENT_PROVIDER: 'bachs-live' }, /production/],
    [{ PAYMENTS_LIVE_ENABLED: 'true' }, /production/],
    [{ NODE_TLS_REJECT_UNAUTHORIZED: '0' }, /NODE_TLS_REJECT_UNAUTHORIZED/],
  ]) {
    const sandbox = fakeSandbox();
    const run = await runCheck({ env, sandbox });
    assert.equal(run.code, 2, JSON.stringify(env));
    assert.match(run.err, reason);
    assert.equal(sandbox.calls.length, 0);
  }
});

test('every request goes to the sandbox host or not at all, with no redirects and a timeout', async () => {
  const sent = [];
  const guarded = sandboxOnlyFetch(async (url, init) => {
    sent.push(init);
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
  assert.equal(sent.length, 0);
  // Whatever the caller asked for, redirects are refused and a timeout is set.
  await guarded(new URL('/v1/balances', SANDBOX_ORIGIN), {
    method: 'GET',
    headers: {},
    redirect: 'follow',
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].redirect, 'error');
  assert.ok(sent[0].signal instanceof AbortSignal);
  // Nothing is ever deleted: DELETE is refused before it is sent, however it is spelled.
  for (const method of ['DELETE', 'delete'])
    await assert.rejects(
      () =>
        guarded(new URL('/v1/accounts/acct_1', SANDBOX_ORIGIN), {
          method,
          headers: {},
        }),
      /DELETE is refused/,
    );
  await assert.rejects(
    () =>
      guarded(
        new Request(new URL('/v1/accounts/acct_1', SANDBOX_ORIGIN), {
          method: 'DELETE',
        }),
      ),
    /DELETE is refused/,
  );
  assert.equal(sent.length, 1);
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

test('Q1-today passes when transfers is active from the start: no capability request, balances move by the transfer only', async () => {
  const run = await runCheck();
  assert.equal(run.code, 0, run.err);
  const q1 = question(run.result, 'Q1-today');
  assert.equal(q1.outcome, 'PASS', JSON.stringify(q1));
  assert.equal(q1.facts.reads.afterPayments.capabilities.transfers, 'active');
  assert.equal(q1.facts.reads.afterPayments.recipientApplied, true);
  assert.deepEqual(q1.facts.reads.afterPayments.configurations.sort(), [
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
  assert.equal(configurationPosts(run.sandbox.calls, TODAY).length, 0);
  assert.match(run.out, /PASS\s+Q1-today/);
});

test('both accounts report what the two payments put in the available balance, against ₦1,900 expected', async () => {
  const run = await runCheck();
  for (const id of ['Q1-today', 'Q1-old'])
    assert.deepEqual(question(run.result, id).facts.paymentsCredit, {
      availableMinor: '190000',
      expectedMinor: '190000',
      matches: true,
    });
  // Fees taken from the account make it differ: reported, never a failure on its own.
  const fees = await runCheck({
    sandbox: fakeSandbox({ processingFeeFromAccount: 1_500n }),
  });
  const q1 = question(fees.result, 'Q1-today');
  assert.deepEqual(q1.facts.paymentsCredit, {
    availableMinor: '187000',
    expectedMinor: '190000',
    matches: false,
  });
  assert.equal(q1.outcome, 'PASS');
  assert.match(fees.out, /expected \+1900\.00/);
});

test('Q1-old makes a merchant-only account as TipMe did before recipient was added at creation (ddd3f566)', async () => {
  const run = await runCheck();
  const creates = run.sandbox.calls.filter(
    (c) => c.method === 'POST' && c.path === '/v1/accounts',
  );
  assert.equal(creates.length, 3);
  const old = creates[1];
  assert.match(
    old.headers['Idempotency-Key'],
    /^tipme-move-check-.*\.old\.account$/,
  );
  assert.deepEqual(Object.keys(old.body).sort(), [
    'configuration',
    'contact_email',
    'country',
    'display_name',
    'entity_type',
    'responsibilities',
  ]);
  assert.deepEqual(old.body.configuration, {
    merchant: {
      capabilities: {
        ngn_card_collection: { requested: true },
        bank_transfer: { requested: true },
      },
    },
  });
  assert.deepEqual(old.body.responsibilities, {
    fees: { collector: 'platform' },
  });
  assert.equal(old.body.entity_type, 'individual');
  assert.equal(old.body.country, 'NG');
  assert.match(old.body.display_name, /^tipme-move-check-.*-old$/);
});

test('Q1-old takes the same two payments, then gets recipient with POST /v1/accounts/{id}, then the transfer', async () => {
  const run = await runCheck();
  const q1old = question(run.result, 'Q1-old');
  assert.equal(q1old.outcome, 'PASS', JSON.stringify(q1old));
  assert.equal(q1old.facts.accountId, OLD);
  assert.equal(q1old.facts.reads.afterSetup.recipientApplied, false);
  assert.equal(
    q1old.facts.reads.afterPayments.capabilities.transfers,
    'unrequested',
  );
  assert.equal(q1old.facts.payoutCapabilityBefore, 'missing');
  // Two checkouts on each account: four links for the owner.
  const checkouts = run.sandbox.calls.filter(
    (c) => c.method === 'POST' && c.path === '/v1/checkout-sessions',
  );
  assert.deepEqual(
    checkouts.map((c) => c.headers['X-Account-Id']),
    [TODAY, TODAY, OLD, OLD],
  );
  assert.match(run.out, /4 links/);
  // TipMe's own request, after the payments, then the transfer.
  const posts = configurationPosts(run.sandbox.calls, OLD);
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body, {
    configuration: {
      recipient: {
        capabilities: {
          payouts: { requested: true },
          transfers: { requested: true },
        },
      },
    },
  });
  const order = run.sandbox.calls.map((c) => `${c.method} ${c.path}`);
  const lastOldCheckoutRead = order.findLastIndex((c) =>
    c.startsWith('GET /v1/checkout-sessions/cs_4'),
  );
  const request = order.indexOf(
    `POST /v1/accounts/${OLD}`,
    lastOldCheckoutRead,
  );
  assert.ok(request > lastOldCheckoutRead);
  const oldTransfer = run.sandbox.calls.findIndex(
    (c) => c.path === '/v1/transfers' && c.body.destination === OLD,
  );
  assert.ok(oldTransfer > request);
  const cr = q1old.facts.capabilityRequest;
  assert.equal(cr.httpOutcome, 'accepted');
  assert.deepEqual(cr.newEventuallyDue, ['individual.id_number']);
  assert.deepEqual(cr.newCurrentlyDue, []);
  assert.deepEqual(cr.switchedOff, []);
  assert.equal(cr.balancesUnchanged, true);
  assert.equal(q1old.facts.reads.afterRequest.recipientApplied, true);
  assert.equal(q1old.facts.reads.afterRequest.capabilities.transfers, 'active');
  assert.equal(q1old.facts.balanceChange.availableMinor, '5000');
  assert.match(run.out, /PASS\s+Q1-old/);
});

test('Q1-today asks for transfers when it is not active, and reports what was added', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ transfersInitially: 'restricted' }),
  });
  const q1 = question(run.result, 'Q1-today');
  assert.equal(q1.outcome, 'PASS', JSON.stringify(q1));
  assert.equal(configurationPosts(run.sandbox.calls, TODAY).length, 1);
  assert.equal(q1.facts.capabilityRequest.httpOutcome, 'accepted');
  assert.deepEqual(q1.facts.capabilityRequest.newEventuallyDue, [
    'individual.id_number',
  ]);
  assert.equal(q1.facts.reads.afterRequest.capabilities.transfers, 'active');
});

test('asking for transfers fails the check when it adds due-now fields, switches a capability off, or is refused', async () => {
  for (const options of [
    { addsCurrentlyDue: ['individual.address'] },
    { switchesOffCardCollection: true },
    { requestRefused: true },
  ]) {
    const run = await runCheck({ sandbox: fakeSandbox(options) });
    assert.equal(
      question(run.result, 'Q1-old').outcome,
      'FAIL',
      JSON.stringify(options),
    );
  }
});

test('Q1-old reports a new payout_destination due and restricting payouts, without failing on it', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ requestAddsPayoutDestination: true }),
  });
  const old = question(run.result, 'Q1-old');
  assert.equal(old.outcome, 'PASS', JSON.stringify(old.summary));
  assert.deepEqual(old.facts.capabilityRequest.newCurrentlyDue, [
    'payout_destination',
  ]);
  assert.deepEqual(old.facts.capabilityRequest.expectedNew, [
    'payout_destination (due now)',
    'payout_destination restricts payouts',
  ]);
  assert.match(
    old.summary,
    /expected for an account with no bank: payout_destination \(due now\), payout_destination restricts payouts/,
  );

  // Restricting transfers, restricting payouts on a field beyond name and destination, or a
  // due-now field beyond them, still fails.
  for (const options of [
    { requestAddsPayoutDestination: true, requestRestrictsTransfers: true },
    {
      requestAddsPayoutDestination: true,
      requestRestrictingField: 'individual.id_number',
    },
    {
      requestAddsPayoutDestination: true,
      addsCurrentlyDue: ['individual.address'],
    },
  ]) {
    const failed = await runCheck({ sandbox: fakeSandbox(options) });
    assert.equal(
      question(failed.result, 'Q1-old').outcome,
      'FAIL',
      JSON.stringify(options),
    );
  }
});

test('Q1-old asks for payouts and transfers only when the payout capability is missing, as ensurePayoutSetup does', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      merchantOnlyPayouts: 'active',
      merchantOnlyTransfers: 'active',
    }),
  });
  assert.equal(configurationPosts(run.sandbox.calls, OLD).length, 0);
  const old = question(run.result, 'Q1-old');
  assert.equal(old.facts.payoutCapabilityBefore, 'active');
  assert.equal(old.facts.capabilityRequest, null);
  assert.match(
    run.out,
    /Q1-old: payout capability active: no request \(as ensurePayoutSetup\)/,
  );
  assert.equal(old.outcome, 'PASS', old.summary);
});

test('Q6 sweeps and Q8 runs when the merchant-only account has transfers active from creation (no request made)', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      merchantOnlyPayouts: 'active',
      merchantOnlyTransfers: 'active',
    }),
  });
  assert.equal(configurationPosts(run.sandbox.calls, OLD).length, 0);
  assert.equal(question(run.result, 'Q6b').outcome, 'NOT TESTABLE');
  const q6 = question(run.result, 'Q6');
  assert.equal(q6.outcome, 'PASS', q6.summary);
  assert.ok(q6.facts.transfer?.id);
  const q8 = question(run.result, 'Q8');
  assert.equal(q8.outcome, 'PASS', q8.summary);
  assert.equal(
    run.sandbox.calls.filter((c) => c.path.endsWith('/closure-check')).length,
    1,
  );
});

test('an unanswered capability request is incomplete, not failed', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ requestUnanswered: true }),
  });
  const q1old = question(run.result, 'Q1-old');
  assert.equal(q1old.outcome, 'INCOMPLETE', JSON.stringify(q1old));
  assert.equal(q1old.facts.capabilityRequest.httpOutcome, 'unknown');
});

test('a documented refusal of the transfer fails, with the partner code and HTTP status', async () => {
  for (const [status, code] of [
    [403, 'FORBIDDEN'],
    [400, 'VALIDATION_ERROR'],
  ]) {
    const run = await runCheck({
      sandbox: fakeSandbox({ transferRefusal: { status, code } }),
    });
    const q1 = question(run.result, 'Q1-today');
    assert.equal(q1.outcome, 'FAIL', code);
    assert.equal(q1.facts.transfer.error.providerCode, code);
    assert.equal(q1.facts.transfer.httpStatus, status);
    assert.match(run.out, new RegExp(`FAIL\\s+Q1-today.*${code}`));
  }
});

test('anything else that stops the transfer is incomplete, with the balances read again', async () => {
  for (const [status, code] of [
    [400, 'INSUFFICIENT_BALANCE'],
    [400, 'ORGANIZATION_IN_DEBT'],
    [401, 'UNAUTHORIZED'],
    [429, 'TOO_MANY_REQUESTS'],
    [503, 'SERVICE_UNAVAILABLE'],
    [500, undefined],
  ]) {
    const run = await runCheck({
      sandbox: fakeSandbox({ transferRefusal: { status, code } }),
    });
    const q1 = question(run.result, 'Q1-today');
    assert.equal(q1.outcome, 'INCOMPLETE', `${status} ${code}`);
    assert.equal(q1.facts.transfer.httpStatus, status);
    assert.equal(q1.facts.transfer.balancesAfter.availableMinor, '190000');
  }
});

test('a transfer the network drops is incomplete, with the balances read again', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      transportFailsOn: (method, path) =>
        method === 'POST' && path === '/v1/transfers',
    }),
  });
  const q1 = question(run.result, 'Q1-today');
  assert.equal(q1.outcome, 'INCOMPLETE');
  assert.equal(q1.facts.transfer.error.error, 'UncertainProviderOutcomeError');
  assert.equal(q1.facts.transfer.balancesAfter.availableMinor, '190000');
});

test('a read the network drops is incomplete, not failed, and the exit code says it broke', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      transportFailsOn: (method, path) =>
        method === 'GET' && path === '/v1/balances',
    }),
  });
  assert.equal(question(run.result, 'Q1-today').outcome, 'INCOMPLETE');
  assert.equal(run.code, 1);
});

test('a transfer still pending after the re-reads is incomplete, not failed', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ transferStaysPending: true }),
  });
  const q1 = question(run.result, 'Q1-today');
  assert.equal(q1.outcome, 'INCOMPLETE', JSON.stringify(q1));
  assert.match(q1.summary, /pending/);
});

test('Q1 fails when pending or reserve moves with the transfer', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ transferMovesPending: true }),
  });
  const q1 = question(run.result, 'Q1-today');
  assert.equal(q1.outcome, 'FAIL');
  assert.equal(q1.facts.balanceChange.pendingMinor, '100');
});

test('a refused account create is the check’s own setup: incomplete with the code, never FAIL, and the exit code is not zero', async () => {
  for (const code of ['email_not_persons_own', 'VALIDATION_ERROR']) {
    const run = await runCheck({
      sandbox: fakeSandbox({ createRefused: code }),
    });
    for (const id of ['Q1-today', 'Q1-old', 'Q5', 'Q3b']) {
      const q = question(run.result, id);
      assert.equal(q.outcome, 'INCOMPLETE', `${code} ${id}: ${q.summary}`);
    }
    for (const id of ['Q1-today', 'Q1-old', 'Q5'])
      assert.match(
        question(run.result, id).summary,
        new RegExp(`${code}.*not an answer`),
      );
    assert.doesNotMatch(run.out, /^FAIL/m);
    assert.notEqual(run.code, 0);
  }
});

test('every contact email is the run’s own: no + alias, no TipMe domain, one per account', async () => {
  const run = await runCheck();
  const emails = run.sandbox.calls
    .filter((c) => c.method === 'POST' && c.path === '/v1/accounts')
    .map((c) => c.body.contact_email);
  assert.equal(emails.length, 3);
  for (const email of emails) {
    assert.ok(!email.includes('+'), email);
    assert.doesNotMatch(email.split('@')[1], /tipme/i);
    assert.match(
      email,
      /^tipme-move-check-\d{8}T\d{6}Z-(today|old|person)@example\.com$/,
    );
  }
  assert.equal(new Set(emails).size, 3);
  // All three accounts were made.
  assert.equal(run.result.created.accounts.length, 3);
});

test('Q1 is incomplete when the checkouts are not paid in time, and no transfer is sent', async () => {
  const sandbox = fakeSandbox({ neverPaid: true });
  const run = await runCheck({
    argv: ['--sandbox', '--wait-minutes=1'],
    sandbox,
  });
  assert.equal(question(run.result, 'Q1-today').outcome, 'INCOMPLETE');
  assert.equal(question(run.result, 'Q1-old').outcome, 'INCOMPLETE');
  assert.ok(!sandbox.calls.some((c) => c.path === '/v1/transfers'));
});

test('Q2 is not testable in the sandbox and sends nothing for it', async () => {
  const run = await runCheck();
  const q2 = question(run.result, 'Q2');
  assert.equal(q2.outcome, 'NOT TESTABLE');
  assert.match(q2.facts.docs.join('\n'), /docs\.bachs\.io/);
  // Three accounts: Q1-today's, Q1-old's and Q5's. None for Q2.
  assert.equal(
    run.sandbox.calls.filter(
      (c) => c.method === 'POST' && c.path === '/v1/accounts',
    ).length,
    3,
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
  assert.equal(adds[0].headers['X-Account-Id'], TODAY);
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

test('every write carries an idempotency key, and the run id is on what can carry it', async () => {
  const run = await runCheck();
  const writes = run.sandbox.calls.filter((c) => c.method !== 'GET');
  assert.ok(writes.length >= 12);
  for (const write of writes) {
    assert.ok(
      write.headers['Idempotency-Key'],
      `${write.method} ${write.path} has no key`,
    );
    assert.equal(write.origin, SANDBOX_ORIGIN);
  }
  const creates = writes.filter((c) => c.path === '/v1/accounts');
  for (const create of creates)
    assert.match(create.headers['Idempotency-Key'], /^tipme-move-check-/);
  // The two Q1 accounts carry it as their display name; createReceiveOnlyPersonAccount sends none.
  for (const create of creates.slice(0, 2))
    assert.match(create.body.display_name, /^tipme-move-check-/);
  assert.equal(creates[2].body.display_name, undefined);
  for (const sweep of writes.filter(
    (c) => c.path === '/v1/transfers' && c.headers['X-Account-Id'],
  ))
    assert.match(sweep.body.transfer_group, /^tipme-move-check-/);
  for (const checkout of writes.filter(
    (c) => c.path === '/v1/checkout-sessions',
  ))
    assert.match(checkout.headers['Idempotency-Key'], /^tipme-move-check-/);
  for (const transfer of writes.filter((c) => c.path === '/v1/transfers'))
    assert.match(transfer.body.transfer_group, /^tipme-move-check-/);
  assert.deepEqual(run.result.created.accounts, [TODAY, OLD, PERSON]);
  // Q6b's sweep is refused (transfers not active yet); Q6's goes through.
  assert.deepEqual(run.result.created.transfers, [
    'tr_movecheck1',
    'tr_movecheck2',
    'tr_sweep1',
  ]);
  assert.equal(run.result.created.checkouts.length, 4);
  assert.deepEqual(run.result.created.payoutDestinations, ['pd_1', 'pd_2']);
  assert.equal(
    run.files[0].path,
    '/notes/sandbox-move-check-20261209T100000Z.json',
  );
  assert.match(run.out, /acct_movecheck1/);
  // The made-list says exactly what carries the run id, and what cannot.
  assert.match(run.out, /payout destinations \(Q3b.s and Q7.s\) carry no tag/i);
  assert.doesNotMatch(run.out, /all tagged/);
});

test('no key, contact email or bank number in anything it prints or writes', async () => {
  const run = await runCheck();
  const everything = `${run.out}\n${run.err}\n${run.files.map((f) => f.text).join('\n')}`;
  assert.ok(!everything.includes(KEY));
  assert.ok(!everything.includes('sk_sandbox_TESTONLY'));
  assert.ok(!/@usetipme\.xyz|@example\.com/.test(everything));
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
    // All three accounts, and the old one's capability request.
    assert.equal(
      run.out.match(/DRY RUN {2}POST \/v1\/accounts {2}/g)?.length,
      3,
    );
    assert.match(run.out, /"recipient":\{"capabilities":\{"payouts"/);
    assert.ok(!run.out.includes(KEY));
    assert.ok(!/@usetipme\.xyz|@example\.com/.test(run.out));
    assert.ok(!run.out.includes(BANK_NUMBER));
    assert.match(run.out, /DRY RUN/);
  }
});

test('Q5 makes a receive-only person account with TipMe’s own call and passes when it owes only a name and a payout destination', async () => {
  const run = await runCheck();
  const creates = run.sandbox.calls.filter(
    (c) => c.method === 'POST' && c.path === '/v1/accounts',
  );
  const person = creates[2];
  assert.equal(person.body.entity_type, 'individual');
  assert.deepEqual(person.body.configuration, {
    recipient: {
      capabilities: {
        payouts: { requested: true },
        transfers: { requested: true },
      },
    },
  });
  assert.match(
    person.headers['Idempotency-Key'],
    /^tipme-move-check-.*\.person\.account$/,
  );
  // Then the person's name, as createReceiveOnlyPersonAccount sends it.
  assert.ok(
    run.sandbox.calls.some(
      (c) =>
        c.method === 'POST' &&
        c.path === `/v1/accounts/${PERSON}` &&
        c.body?.fields?.persons,
    ),
  );
  const q5 = question(run.result, 'Q5');
  assert.equal(q5.outcome, 'PASS', JSON.stringify(q5));
  assert.equal(q5.facts.accountId, PERSON);
  assert.deepEqual(q5.facts.owed, ['payout_destination']);
  assert.deepEqual(q5.facts.beyondNameAndDestination, []);
  assert.equal(q5.facts.read.capabilities.transfers, 'active');
  assert.equal(q5.facts.read.capabilities.ngn_card_collection, undefined);
  assert.match(run.out, /PASS\s+Q5/);
});

test('Q5 fails when the person account owes more than a name and a payout destination', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ personAlsoOwes: ['persons.per_1.bvn'] }),
  });
  const q5 = question(run.result, 'Q5');
  assert.equal(q5.outcome, 'FAIL');
  assert.deepEqual(q5.facts.beyondNameAndDestination, ['persons.per_1.bvn']);
});

test('Q7 puts the test bank on the Q5 account as fields.payout_destination while Q1-today already has it', async () => {
  const run = await runCheck();
  const order = run.sandbox.calls.map((c, i) => ({ ...c, i }));
  const onToday = order.filter(
    (c) => c.method === 'POST' && c.path === '/v1/payouts/destinations',
  );
  const onPerson = order.find(
    (c) =>
      c.method === 'POST' &&
      c.path === `/v1/accounts/${PERSON}` &&
      c.body?.fields?.payout_destination,
  );
  assert.ok(onPerson.i > onToday[0].i);
  assert.deepEqual(onPerson.body.fields.payout_destination, {
    type: 'bank_account',
    currency: 'NGN',
    bank_code: '999',
    account_number: BANK_NUMBER,
    account_name: 'Sandbox Recipient',
  });
  assert.match(onPerson.headers['Idempotency-Key'], /^tipme-move-check-/);
  const q7 = question(run.result, 'Q7');
  assert.equal(q7.outcome, 'PASS', JSON.stringify(q7));
  assert.equal(q7.facts.accepted, true);
  assert.equal(q7.facts.httpStatus, 200);
  assert.equal(q7.facts.stillOwesPayoutDestination, false);
  assert.match(q7.summary, /name check.*not testable/i);
});

test('Q7 fails with the field code when the partner refuses the destination', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ payoutFieldRefused: true }),
  });
  const q7 = question(run.result, 'Q7');
  assert.equal(q7.outcome, 'FAIL');
  assert.equal(q7.facts.httpStatus, 400);
  assert.equal(q7.facts.errorCode, 'INVALID_REQUIREMENT_FIELD');
  assert.deepEqual(q7.facts.fieldErrors, [
    { field: 'payout_destination', code: 'account_name_mismatch' },
  ]);
  assert.match(run.out, /FAIL\s+Q7.*account_name_mismatch/);
  assert.ok(!`${run.out}${run.files[0].text}`.includes('Okafor'));
});

test('Q7 is incomplete, with the code, for a refusal that is not about payout_destination', async () => {
  for (const refusal of [
    { status: 400, code: 'VALIDATION_ERROR' },
    {
      status: 422,
      code: 'INVALID_REQUIREMENT_FIELD',
      errors: [{ field: 'persons.per_1.name', code: 'required' }],
    },
  ]) {
    const run = await runCheck({
      sandbox: fakeSandbox({ payoutFieldOtherRefusal: refusal }),
    });
    const q7 = question(run.result, 'Q7');
    assert.equal(q7.outcome, 'INCOMPLETE', JSON.stringify(refusal));
    assert.equal(q7.facts.httpStatus, refusal.status);
    assert.match(q7.summary, new RegExp(refusal.code));
    assert.ok(!run.out.includes('Okafor'));
  }
  // A field error on the destination's own fields is still a refusal of the destination.
  const nested = await runCheck({
    sandbox: fakeSandbox({
      payoutFieldOtherRefusal: {
        status: 400,
        code: 'INVALID_REQUIREMENT_FIELD',
        errors: [
          { field: 'payout_destination.account_number', code: 'invalid' },
        ],
      },
    }),
  });
  assert.equal(question(nested.result, 'Q7').outcome, 'FAIL');
});

test('Q7 reads an accepted reply inside a data envelope', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({
      envelope: true,
      personAlsoOwes: ['individual.dob'],
    }),
  });
  const q7 = question(run.result, 'Q7');
  assert.equal(q7.outcome, 'PASS');
  assert.deepEqual(q7.facts.owedAfter, ['individual.dob']);
  assert.equal(q7.facts.stillOwesPayoutDestination, false);
});

test('Q6 sweeps the Q1-old account back to TipMe as the account, keeping ₦100, and reports both balances', async () => {
  const run = await runCheck();
  const sweeps = run.sandbox.calls.filter(
    (c) =>
      c.method === 'POST' &&
      c.path === '/v1/transfers' &&
      c.headers['X-Account-Id'] === OLD,
  );
  // Q6b's try before the capabilities, then Q6's after Q1-old's transfer.
  assert.equal(sweeps.length, 2);
  const sweep = sweeps[1];
  assert.equal(sweep.body.destination, 'self');
  assert.equal(sweep.body.currency, 'NGN');
  // ₦1,900 from the payments + ₦50 transfer, less the ₦100 buffer.
  assert.equal(sweep.body.amount, '1850.00');
  assert.match(
    sweep.headers['Idempotency-Key'],
    /^tipme-move-check-.*\.old\.sweep$/,
  );
  const q6 = question(run.result, 'Q6');
  assert.equal(q6.outcome, 'PASS', JSON.stringify(q6));
  assert.equal(q6.facts.transfer.status, 'paid');
  assert.equal(q6.facts.balanceChange.availableMinor, '-185000');
  assert.equal(q6.facts.balanceChange.pendingMinor, '0');
  assert.equal(q6.facts.balances.after.availableMinor, '10000');
  assert.equal(q6.facts.platformChangeMinor, '185000');
  const q1old = question(run.result, 'Q1-old');
  assert.equal(q1old.outcome, 'PASS', JSON.stringify(q1old));
});

test('Q6b tries a sweep while Q1-old’s transfers capability is not active and reports the answer', async () => {
  const refused = await runCheck();
  const q6b = question(refused.result, 'Q6b');
  assert.equal(q6b.outcome, 'PASS', JSON.stringify(q6b));
  assert.equal(q6b.facts.transfersStatus, 'unrequested');
  assert.equal(q6b.facts.accepted, false);
  assert.equal(q6b.facts.httpStatus, 403);
  assert.equal(q6b.facts.error.providerCode, 'FORBIDDEN');
  assert.match(q6b.summary, /refused.*FORBIDDEN/);

  // If the sandbox lets it through, that is the answer, and Q1-old still measures from after it.
  const allowed = await runCheck({
    sandbox: fakeSandbox({ sweepWithoutTransfers: true }),
  });
  const through = question(allowed.result, 'Q6b');
  assert.equal(through.outcome, 'PASS');
  assert.equal(through.facts.accepted, true);
  assert.match(through.summary, /ACCEPTED/);
  assert.equal(question(allowed.result, 'Q1-old').outcome, 'PASS');
});

test('Q6b is not testable, and sends no early sweep, when the merchant-only account already has transfers active', async () => {
  const run = await runCheck({
    sandbox: fakeSandbox({ merchantOnlyTransfers: 'active' }),
  });
  const q6b = question(run.result, 'Q6b');
  assert.equal(q6b.outcome, 'NOT TESTABLE', JSON.stringify(q6b));
  assert.match(q6b.summary, /already showed transfers active/);
  assert.equal(
    run.sandbox.calls.filter((c) =>
      String(c.headers['Idempotency-Key']).endsWith(
        '.old.sweep-before-capabilities',
      ),
    ).length,
    0,
  );
});

test('Q6 fails on a documented refusal and is incomplete when there is no answer', async () => {
  const refused = await runCheck({
    sandbox: fakeSandbox({
      sweepRefusal: { status: 400, code: 'INSUFFICIENT_BALANCE' },
    }),
  });
  const q6 = question(refused.result, 'Q6');
  assert.equal(q6.outcome, 'FAIL');
  assert.equal(q6.facts.transfer.httpStatus, 400);
  assert.equal(q6.facts.transfer.balancesAfter.availableMinor, '195000');

  const unanswered = await runCheck({
    sandbox: fakeSandbox({
      sweepRefusal: { status: 503, code: 'SERVICE_UNAVAILABLE' },
    }),
  });
  assert.equal(question(unanswered.result, 'Q6').outcome, 'INCOMPLETE');
});

test('Q8 reads the closure check on the Q1-old account after the sweep and never deletes anything', async () => {
  const run = await runCheck();
  const index = run.sandbox.calls.findIndex(
    (c) => c.method === 'GET' && c.path === `/v1/accounts/${OLD}/closure-check`,
  );
  const sweep = run.sandbox.calls.findLastIndex(
    (c) => c.path === '/v1/transfers' && c.headers['X-Account-Id'] === OLD,
  );
  assert.ok(index > sweep);
  assert.ok(!run.sandbox.calls.some((c) => c.method === 'DELETE'));
  const q8 = question(run.result, 'Q8');
  assert.equal(q8.outcome, 'PASS', JSON.stringify(q8));
  assert.equal(q8.facts.canClose, false);
  assert.deepEqual(q8.facts.blockers, ['nonzero_balance']);
  assert.ok(!`${run.out}${run.files[0].text}`.includes('Okafor'));
});

test('Q6, Q6b and Q8 are incomplete and send nothing when Q1-old was not paid', async () => {
  const sandbox = fakeSandbox({ neverPaid: true });
  const run = await runCheck({
    argv: ['--sandbox', '--wait-minutes=1'],
    sandbox,
  });
  for (const id of ['Q6', 'Q6b', 'Q8'])
    assert.equal(question(run.result, id).outcome, 'INCOMPLETE', id);
  assert.ok(!sandbox.calls.some((c) => c.path.endsWith('/closure-check')));
  // Q5 and Q7 need no payment.
  assert.equal(question(run.result, 'Q5').outcome, 'PASS');
  assert.equal(question(run.result, 'Q7').outcome, 'PASS');
});

test('--dry-run shows the person account, its payout destination, the sweeps and the closure check', async () => {
  const run = await runCheck({ argv: ['--dry-run'] });
  assert.equal(run.sandbox.calls.length, 0);
  assert.equal(run.out.match(/DRY RUN {2}POST \/v1\/accounts {2}/g)?.length, 3);
  assert.match(run.out, /"payout_destination":\{"type":"bank_account"/);
  assert.match(run.out, /"destination":"self"/);
  assert.match(run.out, /GET \/v1\/accounts\/acct_DRYRUN_2\/closure-check/);
  assert.ok(!run.out.includes(BANK_NUMBER));
  assert.doesNotMatch(run.out, /DELETE/);
});
