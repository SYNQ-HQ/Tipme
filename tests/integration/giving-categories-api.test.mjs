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

// TipMe Giving, Task 6: categories through the API, with the `giving` switch on. Someone who may
// not manage categories gets exactly an unknown organisation's answer.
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
const base = (id) => `/v1/me/giving/organisations/${id}/categories`;
const add = (id, body, cookie = ada.cookie) =>
  call('POST', base(id), { cookie, body });

test('listing is private and ordered; adding answers 201 and needs the CSRF header', async () => {
  const id = await register();
  const list = await call('GET', base(id), { cookie: ada.cookie });
  assert.equal(list.status, 200);
  assert.equal(list.cache, 'private, no-store');
  assert.equal(list.body.data.length, 6);
  assert.equal(list.body.data[0].slug, 'tithe');
  const noCsrf = await call('POST', base(id), {
    body: { name: 'X', slug: 'x', icon: 'heart' },
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
  });
  assert.equal(noCsrf.status, 403);
  await database.pool.query(
    `UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`,
    [id],
  );
  const created = await add(id, {
    name: 'Mission',
    slug: 'mission',
    icon: 'sun',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.slug, 'mission');
  assert.equal(created.body.data.position, 6);
});

test('the body is checked: strict, a plain slug, a known icon, a name', async () => {
  const id = await register();
  for (const body of [
    { name: 'X', slug: 'with space', icon: 'heart' },
    { name: 'X', slug: 'ok', icon: 'nope' },
    { name: '', slug: 'ok', icon: 'heart' },
    { name: 'X', slug: 'ok', icon: 'heart', extra: 1 },
    { name: 'X', slug: 'a'.repeat(31), icon: 'heart' },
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
  const repeated = randomUUID();
  const twice = await call('PUT', `${base(id)}/order`, {
    cookie: ada.cookie,
    body: { ids: [repeated, repeated] },
  });
  assert.equal(twice.status, 400);
});

test('the Free limit answers 409 with a plain message; hiding frees a place', async () => {
  const id = await register();
  const refused = await add(id, {
    name: 'Seventh',
    slug: 'seventh',
    icon: 'heart',
  });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'GIVING_CATEGORY_LIMIT');
  assert.ok(refused.body.error.message.length > 0);
  assert.doesNotMatch(
    refused.body.error.message,
    /paystack|flutterwave|monnify/i,
  );
  const [first] = (await call('GET', base(id), { cookie: ada.cookie })).body
    .data;
  const hidden = await call('PATCH', `${base(id)}/${first.id}`, {
    cookie: ada.cookie,
    body: { hidden: true },
  });
  assert.equal(hidden.status, 200);
  assert.equal(hidden.body.data.hidden, true);
  assert.equal(
    (await add(id, { name: 'Seventh', slug: 'seventh', icon: 'heart' })).status,
    201,
  );
  await database.pool.query(
    `UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`,
    [id],
  );
  const taken = await add(id, { name: 'Again', slug: 'tithe', icon: 'heart' });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.code, 'GIVING_SLUG_TAKEN');
});

test('reorder, archive and delete: 204, and a category with a gift stays', async () => {
  const id = await register();
  const rows = (await call('GET', base(id), { cookie: ada.cookie })).body.data;
  const ids = rows.map((row) => row.id).reverse();
  const reordered = await call('PUT', `${base(id)}/order`, {
    cookie: ada.cookie,
    body: { ids },
  });
  assert.equal(reordered.status, 204);
  assert.deepEqual(
    (await call('GET', base(id), { cookie: ada.cookie })).body.data.map(
      (r) => r.id,
    ),
    ids,
  );
  const missing = await call('PUT', `${base(id)}/order`, {
    cookie: ada.cookie,
    body: { ids: [ids[0], randomUUID()] },
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'GIVING_CATEGORY_NOT_FOUND');
  const archived = await call('POST', `${base(id)}/${ids[0]}/archive`, {
    cookie: ada.cookie,
  });
  assert.equal(archived.status, 204);
  await database.pool.query(
    `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency, source, provider, idempotency_key)
     VALUES ($1, $2, $3, $4, 100000, 'NGN', 'qr', 'mock', $5)`,
    [randomUUID(), id, ids[1], randomUUID(), randomUUID()],
  );
  const kept = await call('DELETE', `${base(id)}/${ids[1]}`, {
    cookie: ada.cookie,
  });
  assert.equal(kept.status, 409);
  assert.equal(kept.body.error.code, 'GIVING_CATEGORY_HAS_GIFTS');
  const gone = await call('DELETE', `${base(id)}/${ids[2]}`, {
    cookie: ada.cookie,
  });
  assert.equal(gone.status, 204);
  const unknown = await call('DELETE', `${base(id)}/${randomUUID()}`, {
    cookie: ada.cookie,
  });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'GIVING_CATEGORY_NOT_FOUND');
});

test('a slug is locked once verified: 409 GIVING_SLUG_LOCKED', async () => {
  const id = await register();
  const [first] = (await call('GET', base(id), { cookie: ada.cookie })).body
    .data;
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
    [id],
  );
  const locked = await call('PATCH', `${base(id)}/${first.id}`, {
    cookie: ada.cookie,
    body: { slug: 'new-slug' },
  });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.error.code, 'GIVING_SLUG_LOCKED');
  const renamed = await call('PATCH', `${base(id)}/${first.id}`, {
    cookie: ada.cookie,
    body: { name: 'Renamed' },
  });
  assert.equal(renamed.status, 200);
});

test('a suspended organisation can be listed but not changed (403)', async () => {
  const id = await register();
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', verified_at = now(), suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
    [id],
  );
  assert.equal(
    (await call('GET', base(id), { cookie: ada.cookie })).status,
    200,
  );
  const refused = await add(id, { name: 'X', slug: 'x', icon: 'heart' });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'GIVING_ORGANISATION_SUSPENDED');
  // Only what the refusal covers: profile edits still work for a paused organisation.
  assert.match(
    refused.body.error.message,
    /admins and categories can.t change/,
  );
  assert.doesNotMatch(refused.body.error.message, /nothing/i);
});

test('a branch-only category on Free answers 409 GIVING_PRO_REQUIRED', async () => {
  const id = await register();
  const branchId = randomUUID();
  await database.pool.query(
    `INSERT INTO giving_branches (id, organisation_id, slug, name, city) VALUES ($1, $2, 'ikeja', 'Example Branch', 'Lagos')`,
    [branchId, id],
  );
  const refused = await add(id, {
    name: 'Hall',
    slug: 'hall',
    icon: 'home',
    branchId,
  });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'GIVING_PRO_REQUIRED');
});

test('someone who does not administer the organisation gets exactly an unknown organisation’s answer', async () => {
  const id = await register();
  const unknown = withoutReference(
    (await call('GET', base(randomUUID()), { cookie: ada.cookie })).body,
  );
  assert.equal(unknown.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  const [first] = (await call('GET', base(id), { cookie: ada.cookie })).body
    .data;
  for (const response of [
    await call('GET', base(id), { cookie: stranger.cookie }),
    await add(id, { name: 'X', slug: 'x', icon: 'heart' }, stranger.cookie),
    await call('PATCH', `${base(id)}/${first.id}`, {
      cookie: stranger.cookie,
      body: { name: 'x' },
    }),
    await call('DELETE', `${base(id)}/${first.id}`, {
      cookie: stranger.cookie,
    }),
  ]) {
    assert.equal(response.status, 404);
    assert.deepEqual(withoutReference(response.body), unknown);
  }
  // A Viewer reads, and may change nothing.
  await database.pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, 'viewer')`,
    [randomUUID(), id, strangerId],
  );
  assert.equal(
    (await call('GET', base(id), { cookie: stranger.cookie })).status,
    200,
  );
  const viewer = await add(
    id,
    { name: 'X', slug: 'x', icon: 'heart' },
    stranger.cookie,
  );
  assert.equal(viewer.status, 404);
  assert.deepEqual(withoutReference(viewer.body), unknown);
});
