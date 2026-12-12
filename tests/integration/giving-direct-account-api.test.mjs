import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  ensureOwnerRole,
  registerRealSeriousActions,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { seedOrganisation } from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  GivingDirectAccountService,
  DIRECT_ACCOUNT_PORT,
} from '../../apps/api/dist/giving/giving-direct-account.service.js';
import { WEB, browserHeaders, signIn, startStack } from './helpers.mjs';

// Giving phase 2, slice 2 (Task 4): the owner sets up the organisation's merchant account with the
// payment partner (the pretend one here), through the API with the `giving` switch on.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
const HQ_PHONE = '+2348031295131';
let database;
let stack;
let owner;
let hq;
let hqUser;

const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const json = async (response) => {
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text) };
};

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await ensureOwnerRole(database.db);
  registerRealSeriousActions();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_HANDLES_PER_MIN: '1000',
    },
  });
  owner = await signIn(stack.api, ADA.phone);
  hq = await signIn(stack.api, HQ_PHONE);
  // The partner is given the owner's verified address (made-up).
  await q(
    `UPDATE users SET email = 'ada.okafor@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  [{ id: hqUser }] = await q(`SELECT id FROM users WHERE phone_e164 = $1`, [
    HQ_PHONE,
  ]);
});
after(async () => {
  await stack.stop();
  await database.close();
});

const seed = async (options = {}) => {
  const org = await seedOrganisation(database.pool, {
    ownerId: ADA.userId,
    merchantAccount: false,
    ...options,
  });
  await q(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, 'hq_admin')`,
    [org.organisationId, hqUser],
  );
  return org;
};
const path = (org, tail = '') =>
  `/v1/me/giving/organisations/${org.organisationId}/route${tail}`;
const get = async (org, cookie = owner.cookie) =>
  json(
    await fetch(`${stack.api}${path(org)}`, {
      headers: browserHeaders(cookie),
    }),
  );
const post = async (org, tail, cookie = owner.cookie) =>
  json(
    await fetch(`${stack.api}${path(org, tail)}`, {
      method: 'POST',
      headers: browserHeaders(cookie),
      body: '{}',
    }),
  );
const accounts = (org) =>
  q(`SELECT * FROM payment_accounts WHERE organisation_id = $1`, [
    org.organisationId,
  ]);

test("the owner sets up the organisation's account on the pretend provider", async () => {
  const org = await seed();
  const before = await get(org);
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.equal(before.body.data.route, 'direct');
  assert.equal(before.body.data.directAccount.state, 'none');
  assert.equal(before.body.data.takingGifts, false);
  assert.equal(before.body.data.canSetUp, true);

  const started = await post(org, '/direct-account');
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.data.state, 'setting_up');
  assert.match(
    started.body.data.onboardingUrl,
    /^\/mock-onboarding\/mock_acct_[0-9a-f-]{36}\?return=/,
  );
  const url = new URL(started.body.data.onboardingUrl, 'http://web.test');
  assert.equal(
    url.searchParams.get('return'),
    `/dashboard/giving?org=${org.organisationId}&direct-account=return#route`,
  );
  const reference = url.pathname.split('/').pop();
  const [row] = await accounts(org);
  assert.equal(row.provider, 'mock');
  assert.equal(row.provider_account_reference, reference);
  assert.equal(row.status, 'ONBOARDING');
  assert.notEqual(row.manual_payouts_at, null);
  const audit = await q(
    `SELECT actor_user_id FROM giving_audit_events WHERE organisation_id = $1 AND action = 'direct_account.started'`,
    [org.organisationId],
  );
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_user_id, ADA.userId);

  // The pretend page reads the account, then the owner finishes there.
  const page = await json(
    await fetch(`${stack.api}/v1/mock-provider/accounts/${reference}`),
  );
  assert.equal(page.status, 200);
  assert.equal(page.body.data.state, 'onboarding');
  const finished = await json(
    await fetch(`${stack.api}/v1/mock-provider/accounts/${reference}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'finish' }),
    }),
  );
  assert.equal(finished.status, 200, JSON.stringify(finished.body));

  const refreshed = await post(org, '/direct-account/refresh');
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
  assert.equal(refreshed.body.data.directAccount.state, 'ready');
  assert.equal(refreshed.body.data.takingGifts, true);
  assert.equal(refreshed.body.data.notTakingReason, null);
  const notices = await q(
    `SELECT user_id FROM notifications WHERE kind = 'giving_direct_account_ready' AND giving_organisation_id = $1`,
    [org.organisationId],
  );
  assert.deepEqual(
    notices.map((n) => n.user_id),
    [ADA.userId],
  );
  // Pressing again changes nothing and tells nobody twice, and an active account gets no link.
  const again = await post(org, '/direct-account');
  assert.equal(again.status, 200);
  assert.equal(again.body.data.state, 'ready');
  assert.equal(again.body.data.onboardingUrl, undefined);
  assert.equal(
    (
      await q(
        `SELECT 1 FROM notifications WHERE kind = 'giving_direct_account_ready' AND giving_organisation_id = $1`,
        [org.organisationId],
      )
    ).length,
    1,
  );
  assert.equal((await accounts(org)).length, 1);
});

test('the pretend partner page refuses anything that is not a pretend account', async () => {
  for (const reference of ['acct_1234', 'mock_acct_xyz', 'mock_pay_1']) {
    const read = await fetch(
      `${stack.api}/v1/mock-provider/accounts/${reference}`,
    );
    assert.equal(read.status, 404, reference);
    const write = await fetch(
      `${stack.api}/v1/mock-provider/accounts/${reference}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ outcome: 'finish' }),
      },
    );
    assert.equal(write.status, 404, reference);
  }
});

test("an HQ admin sees the account but can't set it up", async () => {
  const org = await seed();
  const view = await get(org, hq.cookie);
  assert.equal(view.status, 200, JSON.stringify(view.body));
  assert.equal(view.body.data.directAccount.state, 'none');
  assert.equal(view.body.data.canSetUp, false);
  const refused = await post(org, '/direct-account', hq.cookie);
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
  assert.equal(refused.body.error.code, 'GIVING_OWNER_REQUIRED');
  assert.equal((await accounts(org)).length, 0);
  assert.equal(
    (
      await q(
        `SELECT 1 FROM giving_audit_events WHERE organisation_id = $1 AND action = 'direct_account.started'`,
        [org.organisationId],
      )
    ).length,
    0,
  );
  // A stranger reads it as an unknown organisation.
  const stranger = await get(
    org,
    (await signIn(stack.api, '+2348031295199')).cookie,
  );
  assert.equal(stranger.status, 404);
});

test('pressing again after an unknown creation finds the same account', async () => {
  const org = await seed();
  const port = stack.app.get(DIRECT_ACCOUNT_PORT, { strict: false });
  const original = port.createRecipientAccount;
  const made = [];
  let first = true;
  port.createRecipientAccount = async (input) => {
    if (first) {
      first = false;
      throw new Error('the connection dropped');
    }
    const account = await original(input);
    made.push(account.accountReference);
    return account;
  };
  try {
    const unknown = await post(org, '/direct-account');
    assert.equal(unknown.status, 503, JSON.stringify(unknown.body));
    assert.equal(unknown.body.error.code, 'PROVIDER_OUTCOME_UNKNOWN');
    const [stuck] = await accounts(org);
    assert.equal(stuck.status, 'UNKNOWN');
    assert.equal(stuck.provider_account_reference, null);

    const second = await post(org, '/direct-account');
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.match(
      second.body.data.onboardingUrl,
      /^\/mock-onboarding\/mock_acct_/,
    );
    const third = await post(org, '/direct-account');
    assert.equal(third.status, 200);
    const rows = await accounts(org);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].provider_account_reference, made[0]);
    assert.equal(new Set(made).size, 1);
  } finally {
    port.createRecipientAccount = original;
  }
});

test("a copy wired to the live partner can't set one up", async (t) => {
  const org = await seed();
  const service = stack.app.get(GivingDirectAccountService, { strict: false });
  const partnerCalls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (/bachs\.io/.test(url)) {
      partnerCalls.push(url);
      return Promise.reject(new Error('the partner must not be called'));
    }
    return realFetch(input, init);
  };
  const livePort = service.port;
  Object.defineProperty(service, 'port', { value: null, configurable: true });
  t.after(() => {
    globalThis.fetch = realFetch;
    Object.defineProperty(service, 'port', {
      value: livePort,
      configurable: true,
    });
  });
  const refused = await post(org, '/direct-account');
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(refused.body.error.code, 'GIVING_ROUTE_UNAVAILABLE');
  assert.deepEqual(partnerCalls, []);
  assert.equal((await accounts(org)).length, 0);
  const view = await get(org);
  assert.equal(view.body.data.canSetUp, false);
  assert.equal(view.body.data.directAccount.state, 'unavailable');
});

test('a restricted account needs action, and the owner is told once', async () => {
  const org = await seed();
  const started = await post(org, '/direct-account');
  const reference = new URL(started.body.data.onboardingUrl, WEB).pathname
    .split('/')
    .pop();
  await fetch(`${stack.api}/v1/mock-provider/accounts/${reference}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ outcome: 'restrict' }),
  });
  const refreshed = await post(org, '/direct-account/refresh', hq.cookie);
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
  assert.equal(refreshed.body.data.directAccount.state, 'needs_action');
  assert.equal(refreshed.body.data.takingGifts, false);
  await post(org, '/direct-account/refresh');
  assert.equal(
    (
      await q(
        `SELECT 1 FROM notifications WHERE kind = 'giving_direct_account_action_needed' AND giving_organisation_id = $1`,
        [org.organisationId],
      )
    ).length,
    1,
  );
});
