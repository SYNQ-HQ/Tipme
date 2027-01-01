import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { createMockProvider } from '../../packages/payments/dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  REDIS_URL,
  Redis,
  WEB,
  browserHeaders,
  phoneCodeFrom,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving slice 3a, Task 6: an organisation's bank over HTTP, checked against its registered
// name, on the pretend provider and on the Bachs adapter. The adapter's `fetch` is stubbed below:
// every partner request is answered here, and one this file does not expect fails the test, so
// nothing can reach api.bachs.io or sandbox-api.bachs.io.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
// A copy wired to the partner refuses a local web address, so its callers use this origin.
const TUNNEL = 'https://tipme-tunnel.example.com';
const REGISTERED = 'Grace Assembly Ltd';
const STRANGER_PHONE = '+2348031295002';
const HQ_PHONE = '+2348031295003';
// What the bank says each pretend account number is held in the name of.
const NAMES = {
  '0123456789': 'GRACE ASSEMBLY',
  '0123456781': 'GRACE ASSEMBLY LEKKI',
  '0123456780': 'PETER OKORO',
};
const BANKS = [
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '101', name: 'Providus Bank' },
];

let database;
let pretend;
let bachs;
let adaPretend;
let adaBachs;
let strangerPretend;
let hqPretend;
let redis;
let mock;
let realFetch;
/** Every request a stubbed partner answered, then every one it refused to. */
const partner = [];
const unstubbed = [];

const q = (sql, params) => database.pool.query(sql, params).then((r) => r.rows);

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** One partner account per key, as the partner makes them: the first is `acct_org_receive`. */
const madeAccounts = new Map();
const madeAccount = (key) => {
  if (!madeAccounts.has(key))
    madeAccounts.set(
      key,
      madeAccounts.size === 0
        ? 'acct_org_receive'
        : `acct_org_receive_${madeAccounts.size + 1}`,
    );
  return madeAccounts.get(key);
};

/**
 * What the partner hasn't settled yet: a bank's read answers 404 (a lagging read) and an account's
 * payouts are still pending, while these are on.
 */
const lagging = { destinations: false, accounts: false };
/** The partner saves a bank in dollars: `fixes` says whether a correction to naira is taken. */
const inDollars = { on: false, fixes: true };

/** The partner's answers for what an organisation's bank asks of it: nothing else is served. */
function partnerAnswer(input, init) {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const method = init?.method ?? 'GET';
  const headers = init?.headers ?? {};
  const body = init?.body ? JSON.parse(init.body) : undefined;
  const call = {
    method,
    path: `${url.pathname}${url.search}`,
    host: url.hostname,
    key: headers['Idempotency-Key'],
    account: headers['X-Account-Id'],
    body,
  };
  const account = (id) => ({
    id,
    country: 'NG',
    balance_currencies: ['NGN', 'USD'],
    is_active: true,
    capabilities: {
      payouts: { status: lagging.accounts ? 'pending' : 'active' },
      platform_transfers: { status: 'active' },
    },
    responsibilities: { fees: { collector: 'platform' } },
    requirements: { currently_due: [] },
  });
  const destination = (id, currency = inDollars.on ? 'USD' : 'NGN') => ({
    id,
    status: 'approved',
    is_usable: true,
    currency,
  });
  const answer = (() => {
    if (method === 'GET' && call.path === '/v1/reference/banks?country=NG')
      return json({ banks: BANKS });
    if (
      method === 'POST' &&
      url.pathname === '/v1/misc/bank-accounts/resolve'
    ) {
      const name = NAMES[body.account_number];
      return json(
        name ? { resolved: true, account_name: name } : { resolved: false },
      );
    }
    if (method === 'POST' && url.pathname === '/v1/accounts')
      return json(account(madeAccount(call.key)), 201);
    if (method === 'GET' && /^\/v1\/accounts\/[\w-]+$/.test(url.pathname))
      return json(account(url.pathname.split('/').pop()));
    if (method === 'POST' && url.pathname === '/v1/balance_settings')
      return json({ schedule_by_currency: { NGN: { interval: 'manual' } } });
    if (method === 'POST' && url.pathname === '/v1/payouts/destinations')
      return json(
        destination(`dest_${call.account}_${body.account_number.slice(-4)}`),
        201,
      );
    if (
      method === 'PATCH' &&
      url.pathname.startsWith('/v1/payouts/destinations/')
    ) {
      if (inDollars.fixes) inDollars.on = false;
      return json(destination(url.pathname.split('/').pop()));
    }
    if (
      method === 'GET' &&
      url.pathname.startsWith('/v1/payouts/destinations/')
    )
      return lagging.destinations
        ? json(
            { error: { type: 'not_found', message: 'No such destination' } },
            404,
          )
        : json(destination(url.pathname.split('/').pop()));
    return null;
  })();
  if (!answer) {
    unstubbed.push(`${method} ${url.origin}${call.path}`);
    throw new Error(`the partner must not be called: ${method} ${url}`);
  }
  partner.push(call);
  return answer;
}

before(async () => {
  realFetch = globalThis.fetch;
  // Any request to a bachs.io host is answered here or fails; everything else (this machine) is real.
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (/(^|\.)bachs\.io$/.test(url.hostname))
      return Promise.resolve().then(() => partnerAnswer(input, init));
    return realFetch(input, init);
  };
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await database.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  const env = {
    WEB_ORIGIN: WEB,
    GIVING: 'on',
    RATE_LIMIT_AUTH_PER_HOUR: '1000',
  };
  pretend = await startStack({ databaseUrl: database.url, apiEnv: env });
  bachs = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      ...env,
      WEB_ORIGIN: TUNNEL,
      PAYMENT_PROVIDER: 'bachs-sandbox',
      BACHS_SANDBOX_API_KEY: 'sk_sandbox_made_up_for_this_test',
      BACHS_WEBHOOK_SECRET: 'b'.repeat(32),
    },
  });
  adaPretend = await signIn(pretend.api, ADA.phone);
  pretend.origin = WEB;
  bachs.origin = TUNNEL;
  adaBachs = await signInFrom(bachs, ADA.phone);
  strangerPretend = await signIn(pretend.api, STRANGER_PHONE);
  hqPretend = await signIn(pretend.api, HQ_PHONE);
  redis = new Redis(REDIS_URL);
  mock = createMockProvider({ redis, prefix: pretend.prefix });
});
after(async () => {
  globalThis.fetch = realFetch;
  await redis?.quit();
  await pretend?.stop();
  await bachs?.stop();
  await database?.close();
});

/** `signIn` for a copy whose web origin is not the local one. */
async function signInFrom(stack, phone) {
  const headers = browserHeaders(undefined, { origin: stack.origin });
  await fetch(`${stack.api}/v1/auth/code`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ phone }),
  });
  const code = await phoneCodeFrom(stack.api, phone);
  const verify = await fetch(`${stack.api}/v1/auth/verify`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ phone, code, deviceLabel: 'Integration test' }),
  });
  assert.equal(verify.status, 200);
  return {
    cookie: verify.headers
      .getSetCookie()
      .find((c) => c.startsWith('tipme_session='))
      .split(';')[0],
  };
}

const call = async (stack, method, path, { cookie, body } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(cookie, { origin: stack.origin }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

/** A verified organisation Ada owns, its registered name approved (unless told not). */
async function organisation({ registered = REGISTERED, ...options } = {}) {
  const org = await seedOrganisation(database.pool, {
    ownerId: ADA.userId,
    merchantAccount: false,
    ...options,
  });
  if (registered)
    await q(
      `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, decided_at)
       VALUES ($1, $2, 'approved', $3, now())`,
      [randomUUID(), org.organisationId, registered],
    );
  return org;
}
const base = (org) =>
  `/v1/giving/organisations/${org.organisationId}/settlement`;

/** Asks for a bank code on the stack and reads it from its pretend inbox. */
async function emailCode(stack, session, org, bank) {
  // Each code request is limited per address, and every test here asks for its own.
  await q('DELETE FROM email_codes');
  const inbox = async () =>
    (await (await fetch(`${stack.api}/v1/dev/inbox`)).json()).data.filter(
      (mail) => mail.subject?.toLowerCase().includes('bank account'),
    );
  const seen = new Set((await inbox()).map((mail) => mail.body));
  const sent = await call(stack, 'POST', `${base(org)}/bank/code`, {
    cookie: session.cookie,
    body: bank,
  });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  for (let i = 0; i < 100; i++) {
    const mail = (await inbox()).find(
      (m) => !seen.has(m.body) && /\b\d{6}\b/.test(m.body),
    );
    if (mail) return /\b(\d{6})\b/.exec(mail.body)[1];
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no code arrived');
}

const putBank = async (stack, session, org, accountNumber, bankCode = '058') =>
  call(stack, 'PUT', `${base(org)}/bank`, {
    cookie: session.cookie,
    body: {
      bankCode,
      accountNumber,
      accountName: 'ANY NAME THE BROWSER SENDS',
      emailCode: await emailCode(stack, session, org, {
        bankCode,
        accountNumber,
      }),
    },
  });
const destinations = (org) =>
  q(
    `SELECT provider, bank_code, bank_name, account_last4, name_check, status,
            payment_account_id, destination_reference
       FROM payout_destinations
      WHERE organisation_id = $1 AND replaced_at IS NULL ORDER BY destination_reference`,
    [org.organisationId],
  );

test('without a session every route is 401, and only the owner passes', async () => {
  const org = await organisation();
  for (const [method, path] of [
    ['GET', '/bank'],
    ['POST', '/bank/resolve'],
    ['POST', '/bank/code'],
    ['PUT', '/bank'],
  ])
    assert.equal(
      (
        await call(pretend, method, `${base(org)}${path}`, {
          ...(method === 'GET' ? {} : { body: {} }),
        })
      ).status,
      401,
      `${method} ${path}`,
    );
  // Someone with no seat reads an unknown organisation; another admin is told it is not theirs to do.
  assert.equal(
    (
      await call(pretend, 'GET', `${base(org)}/bank`, {
        cookie: strangerPretend.cookie,
      })
    ).status,
    404,
  );
  const [{ id: hqUser }] = await q(
    `SELECT id FROM users WHERE phone_e164 = $1`,
    [HQ_PHONE],
  );
  await q(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, 'hq_admin')`,
    [randomUUID(), org.organisationId, hqUser],
  );
  // HQ admin, Finance and Viewer may look at the bank; only the owner changes it. A branch admin
  // has no sight of it.
  await mock.markResolvedName('0123456789', 'GRACE ASSEMBLY');
  await putBank(pretend, adaPretend, org, '0123456789');
  for (const role of ['hq_admin', 'finance', 'viewer', 'branch_admin']) {
    await q(
      `UPDATE giving_admins SET role = $3, branch_id = NULL WHERE organisation_id = $1 AND user_id = $2`,
      [org.organisationId, hqUser, role],
    ).catch(async () => {
      const [{ id: branch }] = await q(
        `INSERT INTO giving_branches (id, organisation_id, slug, name, city)
         VALUES ($1, $2, $3, 'Lekki', 'Lagos') RETURNING id`,
        [randomUUID(), org.organisationId, `lekki-${randomUUID().slice(0, 6)}`],
      );
      await q(
        `UPDATE giving_admins SET role = $3, branch_id = $4 WHERE organisation_id = $1 AND user_id = $2`,
        [org.organisationId, hqUser, role, branch],
      );
    });
    const read = await call(pretend, 'GET', `${base(org)}/bank`, {
      cookie: hqPretend.cookie,
    });
    if (role === 'branch_admin') {
      assert.equal(read.status, 403, role);
      assert.equal(read.body.error.code, 'GIVING_SETTLEMENT_NOT_ALLOWED');
    } else {
      assert.equal(read.status, 200, role);
      // The same view the owner has: the bank, last four, check and hold; never a name or number.
      assert.deepEqual(read.body.data, {
        bankName: 'Pretend Guaranty Bank',
        last4: '6789',
        nameCheck: 'matched',
        heldUntil: null,
        settingUp: false,
      });
      assert.doesNotMatch(JSON.stringify(read.body), /0123456789|GRACE/);
    }
    for (const [method, path, body] of [
      [
        'POST',
        '/bank/resolve',
        { bankCode: '058', accountNumber: '0123456789' },
      ],
      ['POST', '/bank/code', { bankCode: '058', accountNumber: '0123456789' }],
      [
        'PUT',
        '/bank',
        {
          bankCode: '058',
          accountNumber: '0123456789',
          accountName: 'X',
          emailCode: '123456',
        },
      ],
    ]) {
      const refused = await call(pretend, method, `${base(org)}${path}`, {
        cookie: hqPretend.cookie,
        body,
      });
      assert.equal(refused.status, 403, `${role} ${method} ${path}`);
      assert.equal(refused.body.error.code, 'GIVING_SETTLEMENT_NOT_ALLOWED');
    }
  }
  const owner = await call(pretend, 'GET', `${base(org)}/bank`, {
    cookie: adaPretend.cookie,
  });
  assert.equal(owner.status, 200);
  assert.equal(owner.body.data.last4, '6789');
});

test('an unverified organisation can’t add a bank', async () => {
  const org = await organisation({ status: 'pending', registered: null });
  const answer = await putBank(pretend, adaPretend, org, '0123456789');
  assert.equal(answer.status, 409, JSON.stringify(answer.body));
  assert.equal(answer.body.error.code, 'GIVING_REGISTERED_NAME_MISSING');
  assert.deepEqual(await destinations(org), []);
});

test('on the pretend provider a full add gives a matched row with no partner account', async () => {
  const org = await organisation();
  await mock.markResolvedName('0123456789', 'GRACE ASSEMBLY');
  const answer = await putBank(pretend, adaPretend, org, '0123456789');
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.deepEqual(answer.body.data, {
    bankName: 'Pretend Guaranty Bank',
    last4: '6789',
    nameCheck: 'matched',
    heldUntil: null,
    settingUp: false,
  });
  const rows = await destinations(org);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].provider, 'mock');
  assert.equal(rows[0].name_check, 'matched');
  assert.equal(rows[0].payment_account_id, null);
  // The pretend provider has no accounts: none was made.
  assert.equal(
    (
      await q(`SELECT id FROM payment_accounts WHERE organisation_id = $1`, [
        org.organisationId,
      ])
    ).length,
    0,
  );
  const audits = await q(
    `SELECT action FROM giving_audit_events WHERE organisation_id = $1 AND action = 'giving.bank_saved'`,
    [org.organisationId],
  );
  assert.equal(audits.length, 1);
  const seen = await call(pretend, 'GET', `${base(org)}/bank`, {
    cookie: adaPretend.cookie,
  });
  assert.equal(seen.body.data.nameCheck, 'matched');
  // No full number anywhere: the response and the row keep the last four only.
  assert.doesNotMatch(JSON.stringify([answer.body, rows]), /0123456789/);
  // A bank that replaces it is held 24 hours.
  await mock.markResolvedName('0123456788', 'GRACE ASSEMBLY');
  const replaced = await putBank(pretend, adaPretend, org, '0123456788', '101');
  assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
  assert.equal(replaced.body.data.last4, '6788');
  const held = new Date(replaced.body.data.heldUntil).getTime() - Date.now();
  assert.ok(held > 23.9 * 3_600_000 && held <= 24 * 3_600_000, `held ${held}`);
});

test('on the pretend provider a partial match is saved for review', async () => {
  const org = await organisation();
  await mock.markResolvedName('0123456781', 'GRACE ASSEMBLY LEKKI');
  const answer = await putBank(pretend, adaPretend, org, '0123456781');
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.equal(answer.body.data.nameCheck, 'review');
  const reviews = await q(
    `SELECT status, outcome FROM collect_bank_name_reviews WHERE organisation_id = $1`,
    [org.organisationId],
  );
  assert.deepEqual(reviews, [{ status: 'open', outcome: 'partial' }]);
  assert.deepEqual(
    (await destinations(org)).map((row) => row.name_check),
    ['review'],
  );
});

test('a bank in another name is refused with nothing written (pretend provider)', async () => {
  const org = await organisation();
  await mock.markResolvedName('0123456780', 'PETER OKORO');
  const answer = await putBank(pretend, adaPretend, org, '0123456780');
  assert.equal(answer.status, 409, JSON.stringify(answer.body));
  assert.equal(answer.body.error.code, 'GIVING_BANK_NAME_MISMATCH');
  assert.deepEqual(await destinations(org), []);
  assert.deepEqual(
    await q(
      `SELECT id FROM collect_bank_name_reviews WHERE organisation_id = $1`,
      [org.organisationId],
    ),
    [],
  );
});

test('a bank whose name doesn’t match is refused before the partner is written to', async () => {
  const org = await organisation();
  const merchant = await seedOrganisationAccount(
    database.pool,
    org.organisationId,
    {
      provider: 'bachs',
      reference: `acct_org_merchant_${org.organisationId.slice(0, 8)}`,
    },
  );
  partner.length = 0;
  const answer = await putBank(bachs, adaBachs, org, '0123456780');
  assert.equal(answer.status, 409, JSON.stringify(answer.body));
  assert.equal(answer.body.error.code, 'GIVING_BANK_NAME_MISMATCH');
  // The name was read (the bank list and the lookup) and nothing else reached the partner.
  assert.deepEqual(
    partner.map((c) => `${c.method} ${c.path}`),
    [
      'GET /v1/reference/banks?country=NG',
      'POST /v1/misc/bank-accounts/resolve',
    ],
  );
  assert.deepEqual(await destinations(org), []);
  assert.deepEqual(
    await q(
      `SELECT id FROM payment_accounts WHERE organisation_id = $1 AND id <> $2`,
      [org.organisationId, merchant],
    ),
    [],
  );
  assert.deepEqual(unstubbed, []);
});

test('the first bank makes the receive-only account once, and the bank goes on every account', async () => {
  const org = await organisation();
  const merchant = await seedOrganisationAccount(
    database.pool,
    org.organisationId,
    {
      provider: 'bachs',
      reference: `acct_org_merchant_${org.organisationId.slice(0, 8)}`,
    },
  );
  partner.length = 0;
  const first = await putBank(bachs, adaBachs, org, '0123456789');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.data.nameCheck, 'matched');
  const [made] = await q(
    `SELECT id, status, receive_only, provider_account_reference, manual_payouts_at
       FROM payment_accounts WHERE organisation_id = $1 AND receive_only`,
    [org.organisationId],
  );
  assert.equal(made.provider_account_reference, 'acct_org_receive');
  assert.equal(made.status, 'ACTIVE');
  assert.ok(made.manual_payouts_at, 'payouts are TipMe’s to make');
  // The same bank again, another code: the account is not made twice.
  const second = await putBank(bachs, adaBachs, org, '0123456789');
  assert.equal(second.status, 200, JSON.stringify(second.body));
  const creations = partner.filter(
    (c) => c.method === 'POST' && c.path === '/v1/accounts',
  );
  assert.equal(creations.length, 1);
  assert.equal(creations[0].key, `tipme-org-acct-${made.id}`);
  assert.equal(creations[0].body.display_name, REGISTERED);
  // One row per account (the receive-only one and the merchant one), one bank.
  const rows = await destinations(org);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    new Set(rows.map((row) => row.payment_account_id)),
    new Set([made.id, merchant]),
  );
  assert.deepEqual(
    new Set(
      rows.map(
        (row) =>
          `${row.provider}|${row.bank_name}|${row.account_last4}|${row.name_check}`,
      ),
    ),
    new Set(['bachs|Guaranty Trust Bank|6789|matched']),
  );
  const added = partner.filter(
    (c) => c.method === 'POST' && c.path === '/v1/payouts/destinations',
  );
  assert.deepEqual(
    new Set(added.map((c) => c.account)),
    new Set([
      'acct_org_receive',
      `acct_org_merchant_${org.organisationId.slice(0, 8)}`,
    ]),
  );
  assert.deepEqual(unstubbed, []);
});

test('a bank the partner saves in dollars is put right as it is added', async () => {
  const org = await organisation();
  partner.length = 0;
  Object.assign(inDollars, { on: true, fixes: true });
  const put = await putBank(bachs, adaBachs, org, '0123456789');
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const [fix] = partner.filter((c) => c.method === 'PATCH');
  assert.equal(fix.body.currency, 'NGN');
  assert.equal(fix.body.bank_code, '058');
  assert.deepEqual(
    (await destinations(org)).map((row) => row.account_last4),
    ['6789'],
  );
  assert.deepEqual(unstubbed, []);
});

test('an organisation’s bank that stays in dollars is refused, and staff are told', async (t) => {
  t.after(() => Object.assign(inDollars, { on: false, fixes: true }));
  const org = await organisation();
  Object.assign(inDollars, { on: true, fixes: false });
  const put = await putBank(bachs, adaBachs, org, '0123456789');
  assert.equal(put.status, 422, JSON.stringify(put.body));
  assert.equal(put.body.error.code, 'PAYOUT_DESTINATION_REFUSED');
  assert.deepEqual(await destinations(org), []);
  const [issue] = await q(
    `SELECT summary FROM issues WHERE kind = 'bank_not_in_naira' AND subject->>'organisationId' = $1`,
    [org.organisationId],
  );
  assert.match(issue.summary, /an organisation/);
});

test('only accounts in this copy’s environment get the bank', async () => {
  const org = await organisation();
  // A merchant account in the other environment (live) is not this sandbox copy's to write to.
  const live = await seedOrganisationAccount(
    database.pool,
    org.organisationId,
    {
      provider: 'bachs',
      environment: 'live',
      reference: `acct_org_live_${org.organisationId.slice(0, 8)}`,
    },
  );
  partner.length = 0;
  const answer = await putBank(bachs, adaBachs, org, '0123456789');
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  const rows = await destinations(org);
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].payment_account_id, live);
  assert.ok(
    partner.every(
      (c) => c.account !== `acct_org_live_${org.organisationId.slice(0, 8)}`,
    ),
    'the live account was never asked',
  );
  assert.deepEqual(unstubbed, []);
});

test('a bank the partner hadn’t settled when it was saved is read again when the bank is looked at', async () => {
  const org = await organisation();
  const ready = async () => {
    const [account] = await q(
      `SELECT status FROM payment_accounts WHERE organisation_id = $1 AND receive_only`,
      [org.organisationId],
    );
    return account?.status;
  };
  lagging.destinations = true;
  lagging.accounts = true;
  try {
    const saved = await putBank(bachs, adaBachs, org, '0123456789');
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    // Checked by name, but the partner hasn't finished: the owner is told it is being set up.
    assert.equal(saved.body.data.nameCheck, 'matched');
    assert.equal(saved.body.data.settingUp, true);
    assert.deepEqual(
      (await destinations(org)).map((row) => row.status),
      ['pending_review'],
    );
    assert.notEqual(await ready(), 'ACTIVE');
  } finally {
    lagging.destinations = false;
    lagging.accounts = false;
  }
  // The partner has caught up: the next look reads both again and the bank is ready.
  partner.length = 0;
  const seen = await call(bachs, 'GET', `${base(org)}/bank`, {
    cookie: adaBachs.cookie,
  });
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  assert.equal(seen.body.data.settingUp, false);
  assert.deepEqual(
    (await destinations(org)).map((row) => row.status),
    ['usable'],
  );
  assert.equal(await ready(), 'ACTIVE');
  assert.ok(
    partner.some((c) => c.path.startsWith('/v1/payouts/destinations/')),
  );
  // Looked at again at once: the partner isn't asked again.
  partner.length = 0;
  await call(bachs, 'GET', `${base(org)}/bank`, { cookie: adaBachs.cookie });
  assert.deepEqual(partner, []);
  assert.doesNotMatch(JSON.stringify(seen.body), /bachs/i);
  assert.deepEqual(unstubbed, []);
});

test('the web app may call the bank routes from the browser, with its session', async () => {
  const org = await organisation();
  for (const method of ['GET', 'PUT']) {
    // The browser asks first; the answer lets the web origin send its cookie.
    const preflight = await fetch(`${pretend.api}${base(org)}/bank`, {
      method: 'OPTIONS',
      headers: {
        origin: pretend.origin,
        'access-control-request-method': method,
        'access-control-request-headers': 'content-type,x-tipme-csrf',
      },
    });
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      pretend.origin,
      method,
    );
    assert.equal(
      preflight.headers.get('access-control-allow-credentials'),
      'true',
      method,
    );
    assert.match(
      preflight.headers.get('access-control-allow-methods') ?? '',
      new RegExp(method),
    );
  }
});

test('no request ever reached a partner host unanswered', () => {
  assert.deepEqual(unstubbed, []);
  assert.ok(partner.every((c) => c.host === 'sandbox-api.bachs.io'));
});
