import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SANDBOX_API,
  refusal,
  run,
  sandboxOnlyFetch,
} from './old-money-sandbox.mjs';

// Run by the owner, never by CI or an agent. These tests use a pretend partner: no network.
const KEY = 'sk_sandbox_TESTONLY_n0t_real';
const LIVE_LOOKING_KEY = ['sk', 'live', 'abcdefgh12345678'].join('_');
const TIPME = 'tipme';

/** A pretend partner that keeps real balances. `change` may answer a request its own way. */
function partner({ paid = true, change = () => null } = {}) {
  const calls = [];
  const balances = new Map([[TIPME, 5000]]);
  const sent = new Map();
  let payments = 0;
  const fetchImpl = async (url, init) => {
    const { pathname: path, searchParams } = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    const as = init.headers['X-Account-Id'];
    const call = { method: init.method, path, body, as, headers: init.headers };
    calls.push(call);
    const answer = (status, value) =>
      new Response(JSON.stringify(value), { status });
    const add = (account, naira) =>
      balances.set(account, (balances.get(account) ?? 0) + naira);
    const own = change(call, { answer, add, balances });
    if (own) return own;
    if (path === '/v1/balances')
      return answer(200, {
        balances: [
          {
            currency: 'NGN',
            available_balance: String(balances.get(as ?? TIPME) ?? 0),
          },
        ],
      });
    if (path === '/v1/accounts') {
      const id = `acct_${balances.size}`;
      balances.set(id, 0);
      return answer(201, { id });
    }
    if (path.startsWith('/v1/accounts/'))
      return answer(200, {
        capabilities: {
          payouts: { status: 'active' },
          platform_transfers: { status: 'active' },
        },
        requirements: { currently_due: [] },
      });
    if (path === '/v1/payouts/destinations')
      return answer(201, { id: `pd_${as}`, is_usable: true });
    if (path === '/v1/transfers' && init.method === 'GET') {
      const account = searchParams.get('connected_account_id');
      return answer(200, {
        items: [...sent.values()].filter((t) => t.account === account),
      });
    }
    if (path === '/v1/transfers') {
      const key = init.headers['Idempotency-Key'];
      if (sent.has(key)) return answer(201, sent.get(key));
      const from = as ?? TIPME;
      const to = body.destination === 'self' ? TIPME : body.destination;
      const naira = Number(body.amount);
      if (naira > balances.get(from))
        return answer(400, { error_code: 'INSUFFICIENT_BALANCE' });
      add(from, -naira);
      add(to, naira);
      const transfer = {
        id: `tr_${sent.size + 1}`,
        status: 'paid',
        transfer_group: body.transfer_group,
        account: as ?? to,
      };
      sent.set(key, transfer);
      return answer(201, transfer);
    }
    if (path === '/v1/payouts') {
      add(as, -Number(body.amount));
      return answer(201, { id: 'po_1', status: 'processing' });
    }
    if (path === '/v1/refunds') {
      if (Number(body.amount) > balances.get(as))
        return answer(400, { error_code: 'INSUFFICIENT_BALANCE' });
      add(as, -Number(body.amount));
      return answer(201, { refund_id: 're_1', status: 'processing' });
    }
    if (path === '/v1/checkout-sessions')
      return answer(201, {
        checkout_id: 'chk_1',
        checkout_url: 'https://sandbox-checkout.bachs.io/chk_1',
      });
    if (path === '/v1/checkout-sessions/chk_1') {
      if (!paid) return answer(200, { payment_status: 'unpaid' });
      if (payments === 0) add(as, 950);
      payments += 1;
      return answer(200, {
        payment_status: 'succeeded',
        charge: { payment_id: 'ch_1' },
      });
    }
    return answer(200, {});
  };
  return { calls, fetchImpl, balances };
}

async function go(options) {
  const { calls, fetchImpl, balances } = partner(options);
  const lines = [];
  let clock = 0;
  const count = await run({
    apiKey: KEY,
    fetchImpl,
    log: (line) => lines.push(line),
    wait: async (ms) => void (clock += ms),
    now: () => clock,
  });
  return { calls, count, balances, text: lines.join('\n') };
}

test('it refuses a live key, a missing key and a live setup, and talks to the sandbox only', async () => {
  assert.equal(refusal({ BACHS_SANDBOX_API_KEY: KEY }), null);
  for (const env of [
    {},
    { BACHS_SANDBOX_API_KEY: LIVE_LOOKING_KEY },
    { BACHS_SANDBOX_API_KEY: KEY, NODE_ENV: 'production' },
    { BACHS_SANDBOX_API_KEY: KEY, RELEASE_KIND: 'live' },
    { BACHS_SANDBOX_API_KEY: KEY, PAYMENT_PROVIDER: 'bachs-live' },
    { BACHS_SANDBOX_API_KEY: KEY, PAYMENTS_LIVE_ENABLED: 'true' },
    { BACHS_SANDBOX_API_KEY: KEY, NODE_TLS_REJECT_UNAUTHORIZED: '0' },
  ]) {
    assert.equal(typeof refusal(env), 'string');
    assert.ok(!refusal(env).includes(LIVE_LOOKING_KEY));
  }
  await assert.rejects(
    sandboxOnlyFetch('https://api.bachs.io/v1/accounts'),
    /not the sandbox/,
  );
  assert.equal(SANDBOX_API, 'https://sandbox-api.bachs.io');
});

test('every step passes, each write has its own key, and nothing private is printed', async () => {
  const { calls, count, text, balances } = await go();
  assert.deepEqual(count, { passed: 11, look: 0 }, text);
  // 950 came in; 150 was paid to the bank and TipMe paid 200 for the refund.
  assert.equal(balances.get('acct_1'), 0);
  assert.equal(balances.get('acct_2'), 800);
  assert.equal(balances.get(TIPME), 4800);
  for (const secret of [KEY, '@example.com', '0001112223'])
    assert.ok(!text.includes(secret));
  const writes = calls.filter((c) => c.method === 'POST');
  const keys = writes.map((c) => c.headers['Idempotency-Key']);
  assert.ok(keys.every(Boolean));
  // Only the sweep is asked for twice, on purpose.
  assert.equal(new Set(keys).size, keys.length - 1);
  assert.ok(calls.every((c) => c.method !== 'DELETE'));
});

test('a repeated request that moves the money twice is a LOOK', async () => {
  let n = 0;
  const { text } = await go({
    change: ({ path, as, body, method }, { add, answer }) => {
      if (method !== 'POST' || path !== '/v1/transfers' || !as) return null;
      if (Number(body.amount) !== 950) return null;
      n += 1;
      add(as, -950);
      add(TIPME, 950);
      return answer(201, { id: `tr_x${n}`, status: 'paid' });
    },
  });
  assert.match(text, /PASS {2}5 /);
  assert.match(text, /LOOK {2}6 /);
});

test('a transfer from TipMe’s balance short of money says so', async () => {
  const { text } = await go({
    change: ({ path, as, method }, { answer }) =>
      method === 'POST' && path === '/v1/transfers' && !as
        ? answer(400, { error_code: 'INSUFFICIENT_BALANCE' })
        : null,
  });
  assert.match(text, /LOOK {2}7 .*TipMe's own sandbox balance/);
});

test('a lost answer is a LOOK, and nothing after the sweep runs without it', async () => {
  const { calls, text } = await go({
    change: ({ path, as, method, body }) => {
      if (
        method === 'POST' &&
        path === '/v1/transfers' &&
        as &&
        body.amount === '950.00'
      )
        throw new Error('timeout');
      return null;
    },
  });
  assert.match(text, /LOOK {2}5 .*no answer/);
  assert.match(text, /LOOK {2}6 to 11: not checked/);
  assert.ok(
    !calls.some(
      (c) => c.path === '/v1/transfers' && c.method === 'POST' && !c.as,
    ),
  );
});

test('a balance that cannot be read never passes a step', async () => {
  const { text } = await go({
    change: ({ path }, { answer }) =>
      path === '/v1/balances' ? answer(503, {}) : null,
  });
  // Step 8 reads the list of transfers, not a balance.
  assert.doesNotMatch(text, /PASS {2}([3-79]|1\d) /);
});

test('an unpaid link stops after 20 minutes and says what was not checked', async () => {
  const { count, text } = await go({ paid: false });
  assert.match(text, /LOOK {2}3 to 11: not checked/);
  assert.deepEqual(count, { passed: 2, look: 1 });
});
