import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  registerOrganisation,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { WEB, browserHeaders, signIn, startStack } from './helpers.mjs';

// TipMe Giving, Task 7: branches through the API, with the `giving` switch on. Someone who may
// not manage branches gets exactly an unknown organisation's answer.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
const STRANGER_PHONE = '+2348031295002';
let database;
let stack;
let ada;
let stranger;
let strangerId;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await database.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_HANDLES_PER_MIN: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  stranger = await signIn(stack.api, STRANGER_PHONE);
  strangerId = (
    await database.pool.query(`SELECT id FROM users WHERE phone_e164 = $1`, [
      STRANGER_PHONE,
    ])
  ).rows[0].id;
});
after(async () => {
  await stack.stop();
  await database.close();
});

const call = async (method, path, { cookie, body, headers } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: headers ?? browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    body: text ? JSON.parse(text) : null,
  };
};
const withoutReference = ({ error }) => ({
  error: { code: error.code, message: error.message },
});
const register = async () =>
  (
    await registerOrganisation(database.db, ADA.userId, {
      name: 'Example Giving Trust Ltd',
      slug: `example-${randomUUID().slice(0, 8)}`,
      type: 'church',
      contactName: 'Example Contact',
      contactEmail: 'contact@example.com',
    })
  ).id;
const input = (slug, overrides = {}) => ({
  name: `Branch ${slug}`,
  slug,
  city: 'Lagos',
  ...overrides,
});
const base = (id) => `/v1/me/giving/organisations/${id}/branches`;
const on = (id, value, cookie = ada.cookie) =>
  call('PUT', `/v1/me/giving/organisations/${id}/branches-on`, {
    cookie,
    body: { on: value },
  });
const add = (id, body, cookie = ada.cookie) =>
  call('POST', base(id), { cookie, body });
const pro = (id) =>
  database.pool.query(
    `UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`,
    [id],
  );

test('Free: turning branches on is 409 GIVING_PRO_REQUIRED with plain words; Pro: on answers the organisation', async () => {
  const id = await register();
  const refused = await on(id, true);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'GIVING_PRO_REQUIRED');
  assert.doesNotMatch(
    refused.body.error.message,
    /paystack|flutterwave|monnify/i,
  );
  assert.equal((await add(id, input('ikeja'))).status, 409);
  await pro(id);
  const turned = await on(id, true);
  assert.equal(turned.status, 200);
  assert.equal(turned.cache, 'private, no-store');
  assert.equal(turned.body.data.id, id);
  assert.equal(turned.body.data.branchesOn, true);
  const off = await on(id, false);
  assert.equal(off.body.data.branchesOn, false);
});

test('add answers 201, list is private, update and close work; CSRF is required', async () => {
  const id = await register();
  await pro(id);
  await on(id, true);
  const noCsrf = await call('POST', base(id), {
    body: input('ikeja'),
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
  });
  assert.equal(noCsrf.status, 403);
  const created = await add(id, input('ikeja'));
  assert.equal(created.status, 201);
  assert.equal(created.body.data.slug, 'ikeja');
  assert.equal(created.body.data.closed, false);
  const list = await call('GET', base(id), { cookie: ada.cookie });
  assert.equal(list.status, 200);
  assert.equal(list.cache, 'private, no-store');
  assert.deepEqual(list.body.data, [created.body.data]);
  const changed = await call('PATCH', `${base(id)}/${created.body.data.id}`, {
    cookie: ada.cookie,
    body: { city: 'Abuja', slug: 'ikeja-north' },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.data.city, 'Abuja');
  assert.equal(changed.body.data.slug, 'ikeja-north');
  const closed = await call(
    'POST',
    `${base(id)}/${created.body.data.id}/close`,
    {
      cookie: ada.cookie,
    },
  );
  assert.equal(closed.status, 204);
  const after = await call('GET', base(id), { cookie: ada.cookie });
  assert.equal(after.body.data[0].closed, true);
  const slugRows = await database.pool.query(
    `SELECT 1 FROM giving_slugs WHERE organisation_id = $1 AND slug = 'ikeja-north'`,
    [id],
  );
  assert.equal(slugRows.rows.length, 1);
});

test('the body is checked: strict, a plain slug, a name, a city', async () => {
  const id = await register();
  await pro(id);
  for (const body of [
    input('with space'),
    input('ok', { name: '' }),
    input('ok', { city: '' }),
    input('a'.repeat(31)),
    { ...input('ok'), extra: 1 },
  ]) {
    const response = await add(id, body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal(response.body.error.code, 'VALIDATION_FAILED');
  }
  const empty = await call('PATCH', `${base(id)}/${randomUUID()}`, {
    cookie: ada.cookie,
    body: {},
  });
  assert.equal(empty.status, 400);
  const notBoolean = await on(id, 'yes');
  assert.equal(notBoolean.status, 400);
});

test('a category slug is taken (409), a verified organisation locks the slug (409), an unknown branch is 404', async () => {
  const id = await register();
  await pro(id);
  const taken = await add(id, input('tithe'));
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.code, 'GIVING_SLUG_TAKEN');
  const created = await add(id, input('yaba'));
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
    [id],
  );
  const locked = await call('PATCH', `${base(id)}/${created.body.data.id}`, {
    cookie: ada.cookie,
    body: { slug: 'lekki' },
  });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.error.code, 'GIVING_SLUG_LOCKED');
  const renamed = await call('PATCH', `${base(id)}/${created.body.data.id}`, {
    cookie: ada.cookie,
    body: { name: 'Yaba Hall', city: 'Yaba' },
  });
  assert.equal(renamed.status, 200);
  const unknown = await call('PATCH', `${base(id)}/${randomUUID()}`, {
    cookie: ada.cookie,
    body: { city: 'X' },
  });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'GIVING_BRANCH_NOT_FOUND');
  const unknownClose = await call('POST', `${base(id)}/not-a-uuid/close`, {
    cookie: ada.cookie,
  });
  assert.equal(unknownClose.status, 404);
  assert.equal(unknownClose.body.error.code, 'GIVING_BRANCH_NOT_FOUND');
});

test('a suspended organisation can still change branches (G-R32 ruling: allowed, like the profile)', async () => {
  const id = await register();
  await pro(id);
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', verified_at = now(), suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
    [id],
  );
  assert.equal((await add(id, input('ikeja'))).status, 201);
});

test('someone who does not administer the organisation gets exactly an unknown organisation’s answer; a Viewer reads only', async () => {
  const id = await register();
  await pro(id);
  const created = await add(id, input('ikeja'));
  const unknown = withoutReference(
    (await call('GET', base(randomUUID()), { cookie: ada.cookie })).body,
  );
  assert.equal(unknown.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  const attempts = () => [
    call('GET', base(id), { cookie: stranger.cookie }),
    add(id, input('x'), stranger.cookie),
    on(id, true, stranger.cookie),
    call('PATCH', `${base(id)}/${created.body.data.id}`, {
      cookie: stranger.cookie,
      body: { city: 'x' },
    }),
    call('POST', `${base(id)}/${created.body.data.id}/close`, {
      cookie: stranger.cookie,
    }),
  ];
  for (const response of await Promise.all(attempts())) {
    assert.equal(response.status, 404);
    assert.deepEqual(withoutReference(response.body), unknown);
  }
  await database.pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, 'viewer')`,
    [randomUUID(), id, strangerId],
  );
  const [read, ...writes] = await Promise.all(attempts());
  assert.equal(read.status, 200);
  for (const response of writes) {
    assert.equal(response.status, 404);
    assert.deepEqual(withoutReference(response.body), unknown);
  }
});
