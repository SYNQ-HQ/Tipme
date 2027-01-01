#!/usr/bin/env node
// Can what is on someone's older account be moved to TipMe's account and on to their new one? A MANUAL
// check of what `collect_move_balances` depends on, against the payment partner's SANDBOX only, run by the
// owner on their own computer. Never run by CI, an agent or a server. Test money only.
// It prints one PASS or LOOK line per step, and never the key, an email or a bank number.
// PASS: the partner did what the code relies on. LOOK: it did something else, or didn't answer.
// Steps and what to send back: docs/runbooks/old-money-sandbox-check.md
//
//   node --env-file=.env scripts/old-money-sandbox.mjs
//
// One thing to do by hand: open the link it prints and pay it with a sandbox test card.
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const SANDBOX_API = 'https://sandbox-api.bachs.io';
const POLL_MS = 5_000;
const WAIT_MS = 20 * 60_000;
// The partner's own sandbox bank, whose payouts complete (its "Test payout outcomes" page).
const TEST_BANK = { bank_code: '999', account_number: '0001112223' };
// Naira. The tip is 1,000 and TipMe's share 50, so the old account gets 950.
const TIP = 1000;
const SHARE = 50;
const OLD_MONEY = TIP - SHARE;
const WITHDRAWN = 150;
const REFUND = 200;

/** Why this machine or key may not run it, or null. */
export function refusal(env) {
  if (
    env.NODE_ENV === 'production' ||
    env.RELEASE_KIND === 'live' ||
    env.PAYMENT_PROVIDER === 'bachs-live' ||
    env.PAYMENTS_LIVE_ENABLED === 'true'
  )
    return 'this looks like a live setup: run it only on your own computer.';
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    return 'NODE_TLS_REJECT_UNAUTHORIZED=0 turns off certificate checks. Unset it.';
  const key = env.BACHS_SANDBOX_API_KEY ?? '';
  if (!key) return 'BACHS_SANDBOX_API_KEY is not set in .env.';
  if (!/^sk_sandbox_\S+$/.test(key))
    return 'BACHS_SANDBOX_API_KEY must be an sk_sandbox_ key.';
  return null;
}

/** Every request goes to the sandbox, or not at all. */
export async function sandboxOnlyFetch(url, init = {}) {
  if (new URL(url).origin !== SANDBOX_API)
    throw new Error(`refused: ${new URL(url).origin} is not the sandbox`);
  return fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
}

const money = (naira) => `${naira}.00`;
const ok = ({ status }) => status >= 200 && status < 300;
/** What the partner said, as its status, code and field names only: its text can repeat details. */
const answerOf = ({ status, data }) =>
  [
    status ? `HTTP ${status}` : 'no answer',
    data.error_code,
    ...(Array.isArray(data.errors) ? data.errors : []).map(
      (e) => `${e.field}: ${e.code}`,
    ),
  ]
    .filter(Boolean)
    .join(' ');
const statusOf = (account, ...names) =>
  names.map((name) => account.capabilities?.[name]?.status).find(Boolean) ??
  'missing';
const describe = (account) =>
  `payouts ${statusOf(account, 'payouts')}, transfers ${statusOf(account, 'platform_transfers', 'transfers')}, owes ${account.requirements?.currently_due?.join(', ') || 'nothing'}`;
const canSend = (account) =>
  statusOf(account, 'platform_transfers', 'transfers') === 'active';

/** Runs every step in order. Returns the lines' outcomes: `{ passed, look }`. */
export async function run({
  apiKey,
  fetchImpl,
  log,
  wait = sleep,
  now = Date.now,
}) {
  const id = `old-money-${randomUUID()}`;
  const count = { passed: 0, look: 0 };
  const say = (good, step, seen) => {
    count[good ? 'passed' : 'look'] += 1;
    log(`${good ? 'PASS' : 'LOOK'}  ${step}: ${seen}`);
    return good;
  };

  /** One request. A lost answer is status 0; a write is never sent again by itself. */
  async function partner(method, path, { as, key, body } = {}) {
    try {
      const response = await fetchImpl(`${SANDBOX_API}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${apiKey}`,
          accept: 'application/json',
          'content-type': 'application/json',
          ...(as ? { 'X-Account-Id': as } : {}),
          ...(method === 'POST' ? { 'Idempotency-Key': `${id}.${key}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const parsed = await response.json().catch(() => null);
      return { status: response.status, data: parsed?.data ?? parsed ?? {} };
    } catch {
      return { status: 0, data: {} };
    }
  }

  /** Naira that can be used now, TipMe's own without an account; null when it can't be read. */
  async function balance(as) {
    const read = await partner('GET', '/v1/balances', { as });
    if (!ok(read) || !Array.isArray(read.data.balances)) return null;
    const naira = read.data.balances.find((b) => b.currency === 'NGN');
    return naira ? Number(naira.available_balance) : 0;
  }

  const accounts = {};
  /** Does one write, then says how much each of the three balances changed. */
  async function moved(write) {
    const read = () =>
      Promise.all([balance(accounts.old), balance(accounts.new), balance()]);
    const before = await read();
    const answer = await write();
    const after = await read();
    const [old, fresh, tipme] = before.map((b, i) =>
      b === null || after[i] === null
        ? null
        : Math.round((after[i] - b) * 100) / 100,
    );
    return {
      answer,
      is: (o, n, t) => old === o && fresh === n && tipme === t,
      seen: `${answerOf(answer)}; old account ${old ?? 'unread'}, new account ${fresh ?? 'unread'}, TipMe ${tipme ?? 'unread'}`,
    };
  }

  /** An account as TipMe opens one, holding naira and paying out only when TipMe asks. */
  async function open(name, capabilities) {
    const made = await partner('POST', '/v1/accounts', {
      key: `${name}.create`,
      body: {
        // The same person, so the same email on both. example.com reaches nobody.
        contact_email: `${id}@example.com`,
        country: 'NG',
        entity_type: 'individual',
        first_name: 'Test',
        last_name: 'Person',
        capabilities: Object.fromEntries(
          capabilities.map((c) => [c, { requested: true }]),
        ),
        responsibilities: { fees: { collector: 'platform' } },
        dashboard_features: { refunds: false },
      },
    });
    const ref = made.data.id;
    if (!ok(made) || !ref) return { ref: null, seen: answerOf(made) };
    await partner('POST', `/v1/accounts/${ref}`, {
      key: `${name}.naira`,
      body: { balance_currencies: { NGN: true } },
    });
    await partner('POST', '/v1/balance_settings', {
      as: ref,
      key: `${name}.manual`,
      body: { schedule_by_currency: { NGN: { interval: 'manual' } } },
    });
    const { data } = await partner('GET', `/v1/accounts/${ref}`);
    return { ref, good: canSend(data), seen: `${ref}; ${describe(data)}` };
  }

  /** TipMe's two calls: an account to TipMe (`self`), and TipMe to an account. */
  const transfer = ({ as, destination, naira, key, description }) =>
    partner('POST', '/v1/transfers', {
      as,
      key,
      body: {
        destination,
        amount: money(naira),
        currency: 'NGN',
        description,
        transfer_group: `${id}.${key}`,
      },
    });
  const sweep = (naira, key) =>
    transfer({
      as: accounts.old,
      destination: 'self',
      naira,
      key,
      description: 'TipMe account move',
    });
  const refund = (charge, key) =>
    partner('POST', '/v1/refunds', {
      as: accounts.old,
      key,
      body: {
        charge_id: charge,
        amount: money(REFUND),
        reference: `${id}.${key}`,
        idempotency_key: `${id}.${key}`,
      },
    });

  // 1. The two accounts one person has after the move.
  const old = await open('old', [
    'ngn_card_payments',
    'ngn_bank_transfer_payments',
    'payouts',
    'platform_transfers',
  ]);
  const fresh = old.ref
    ? await open('new', ['payouts', 'platform_transfers'])
    : old;
  if (
    !say(
      Boolean(old.good && fresh.good),
      '1 an old account and a new one open for the same person, and both can send money',
      `old ${old.seen}; new ${fresh.seen}`,
    )
  )
    return count;
  accounts.old = old.ref;
  accounts.new = fresh.ref;

  // 2 and 3. Money on the old account.
  const tip = await partner('POST', '/v1/checkout-sessions', {
    as: accounts.old,
    key: 'tip',
    body: {
      pricing: { amount: money(TIP), currency: 'NGN' },
      reference: randomUUID(),
      success_url: 'https://usetipme.xyz/tip/sandbox',
      cancel_url: 'https://usetipme.xyz/tip/sandbox',
      customer_creation: 'if_required',
      payment_method_types: ['NGN_CARD'],
      platform_fee: money(SHARE),
    },
  });
  const link = ok(tip) ? tip.data.checkout_url : null;
  if (!say(Boolean(link), '2 a tip to the old account starts', answerOf(tip)))
    return count;
  const start = await balance(accounts.old);
  log(
    `\nPay this with a sandbox test card (it waits up to 20 minutes):\n${link}\n`,
  );
  const until = now() + WAIT_MS;
  let charge = null;
  while (!charge && now() < until) {
    await wait(POLL_MS);
    const { data } = await partner(
      'GET',
      `/v1/checkout-sessions/${encodeURIComponent(tip.data.checkout_id)}`,
      { as: accounts.old },
    );
    if (['succeeded', 'paid'].includes(data.payment_status))
      charge = data.charge?.payment_id ?? data.charge?.id ?? null;
  }
  if (!charge) {
    say(false, '3 to 11', 'not checked: the link was not paid in time');
    return count;
  }
  await wait(POLL_MS);
  const end = await balance(accounts.old);
  say(
    start !== null && end !== null && end - start === OLD_MONEY,
    '3 the tip is on the old account',
    `${start ?? 'unread'} to ${end ?? 'unread'}`,
  );

  // 4. TipMe can never take more than is there.
  const tooMuch = await moved(() => sweep(OLD_MONEY + 1, 'too-much'));
  say(
    tooMuch.answer.data.error_code === 'INSUFFICIENT_BALANCE' &&
      tooMuch.is(0, 0, 0),
    '4 asking for more than the old account holds is refused and moves nothing',
    tooMuch.seen,
  );

  // 5 and 6. The whole balance to TipMe, once however often it is asked for.
  const swept = await moved(() => sweep(OLD_MONEY, 'sweep'));
  say(
    ok(swept.answer) && swept.is(-OLD_MONEY, 0, OLD_MONEY),
    '5 the old balance goes to TipMe’s account, all of it, with no charge',
    swept.seen,
  );
  if (!ok(swept.answer)) {
    say(false, '6 to 11', 'not checked: the old balance did not move');
    return count;
  }
  const again = await moved(() => sweep(OLD_MONEY, 'sweep'));
  say(
    ok(again.answer) &&
      again.answer.data.id === swept.answer.data.id &&
      again.is(0, 0, 0),
    '6 the same request again answers with the same transfer and moves nothing',
    again.seen,
  );

  // 7. On to the person's new account.
  const passedOn = await moved(() =>
    transfer({
      destination: accounts.new,
      naira: OLD_MONEY,
      key: 'moved',
      description: 'TipMe tip',
    }),
  );
  say(
    ok(passedOn.answer) && passedOn.is(0, OLD_MONEY, -OLD_MONEY),
    '7 TipMe sends it on, and all of it reaches the new account',
    passedOn.answer.data.error_code === 'INSUFFICIENT_BALANCE'
      ? `${passedOn.seen}. TipMe's own sandbox balance is too low: add test money and run again`
      : passedOn.seen,
  );

  // 8. Both can be found again, which is how a lost answer is settled.
  const listed = async (account, key) => {
    const read = await partner(
      'GET',
      `/v1/transfers?connected_account_id=${encodeURIComponent(account)}&limit=100`,
    );
    const list = read.data.items ?? read.data;
    return (
      Array.isArray(list) &&
      list.filter((t) => t.transfer_group === `${id}.${key}`).length === 1
    );
  };
  const found = {
    old: await listed(accounts.old, 'sweep'),
    new: await listed(accounts.new, 'moved'),
  };
  say(
    found.old && found.new,
    '8 each transfer is listed once, under its own account',
    `old ${found.old ? 'found' : 'not found'}, new ${found.new ? 'found' : 'not found'}`,
  );

  // 9. The person withdraws it from the new account.
  const bank = await partner('POST', '/v1/payouts/destinations', {
    as: accounts.new,
    key: 'bank',
    body: {
      type: 'bank_account',
      currency: 'NGN',
      account_name: 'Test Person',
      ...TEST_BANK,
    },
  });
  const paid = await moved(() =>
    partner('POST', '/v1/payouts', {
      as: accounts.new,
      key: 'payout',
      body: {
        destination: bank.data.id,
        amount: money(WITHDRAWN),
        reference: `${id}.payout`,
        narration: 'TipMe payout',
      },
    }),
  );
  say(
    ok(paid.answer) && paid.is(0, -WITHDRAWN, 0),
    '9 they can withdraw it from the new account',
    paid.seen,
  );

  // 10 and 11. An old tip refunded once the old account is empty: refused, until TipMe pays for it.
  const refused = await moved(() => refund(charge, 'refund-empty'));
  say(
    refused.answer.data.error_code === 'INSUFFICIENT_BALANCE' &&
      refused.is(0, 0, 0),
    '10 a refund of an old tip is refused once the old account is empty, and moves nothing',
    refused.seen,
  );
  await transfer({
    destination: accounts.old,
    naira: REFUND,
    key: 'top-up',
    description: 'TipMe refund',
  });
  const refunded = await moved(() => refund(charge, 'refund'));
  say(
    ok(refunded.answer) && refunded.is(-REFUND, 0, 0),
    '11 once TipMe adds the money, the refund goes through',
    refunded.seen,
  );
  return count;
}

/** What only live, small and supervised, can show. */
const NOT_SHOWN = [
  'an old account whose payouts are paused',
  'a dispute, opened or lost: the sandbox has no way to make one',
  'waiting for money to settle: the sandbox settles at once',
  'the partner’s real checks and reviews',
];

async function main() {
  const why = refusal(process.env);
  if (why) {
    console.error(`old-money-sandbox: ${why}`);
    process.exit(2);
  }
  const { passed, look } = await run({
    apiKey: process.env.BACHS_SANDBOX_API_KEY,
    fetchImpl: sandboxOnlyFetch,
    log: (line) => console.log(line),
  });
  console.log(`\n${passed} PASS, ${look} LOOK. The sandbox cannot show:`);
  for (const line of NOT_SHOWN) console.log(`- ${line}`);
  process.exitCode = look ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
