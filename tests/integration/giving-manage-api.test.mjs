import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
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

// TipMe Giving, Task 3: registering an organisation, its profile, logo and cover, through the API,
// with the `giving` switch on. Someone who isn't an admin gets exactly an unknown id's answer.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});
const sharp = createRequire(
  new URL('../../apps/api/package.json', import.meta.url),
)('sharp');

const [ADA, TOBI] = DEMO_PROFILES;
let database;
let stack;
let ada;
let tobi;
let stranger;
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
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  stranger = await signIn(stack.api, '+2348031295002');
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
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const withoutReference = ({ error }) => ({
  error: { code: error.code, message: error.message },
});
const registration = (overrides = {}) => ({
  name: 'Test Fellowship',
  slug: `fellowship-${randomUUID().slice(0, 8)}`,
  type: 'church',
  contactName: 'Test Contact',
  contactEmail: 'contact@example.com',
  ...overrides,
});
// Registering through the route is limited to 10 an hour per person (giving_apply), so the tests
// below that need an organisation make one directly; the route itself is tested first.
const register = (overrides) =>
  registerOrganisation(database.db, ADA.userId, registration(overrides));
const verify = (id) =>
  database.pool.query(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
    [id],
  );
const picture = (width, height) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 122, g: 50, b: 249 },
    },
  })
    .withExif({ IFD0: { Make: 'SecretCam' } })
    .jpeg()
    .toBuffer();
const upload = async (cookie, id, kind, body) =>
  fetch(`${stack.api}/v1/me/giving/organisations/${id}/${kind}`, {
    method: 'PUT',
    headers: { ...browserHeaders(cookie), 'content-type': 'image/jpeg' },
    body,
  });

test('registering answers 201 with the owner, and needs the CSRF header', async () => {
  const input = registration();
  const refused = await call('POST', '/v1/me/giving/organisations', {
    body: input,
    headers: {
      cookie: ada.cookie,
      'content-type': 'application/json',
    },
  });
  assert.equal(refused.status, 403);
  const created = await call('POST', '/v1/me/giving/organisations', {
    cookie: ada.cookie,
    body: input,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.role, 'owner');
  assert.equal(created.body.data.status, 'pending');
  assert.deepEqual(created.body.data.quickPicksMinor, [
    '200000',
    '500000',
    '1000000',
  ]);
  // Without a proven email.
  const unproven = await call('POST', '/v1/me/giving/organisations', {
    cookie: tobi.cookie,
    body: registration(),
  });
  assert.equal(unproven.status, 409);
  assert.equal(unproven.body.error.code, 'EMAIL_VERIFICATION_REQUIRED');
});

test('slug refusals: reserved word, taken, and bad shapes', async () => {
  const reserved = await call('POST', '/v1/me/giving/organisations', {
    cookie: ada.cookie,
    body: registration({ slug: 'give' }),
  });
  assert.equal(reserved.status, 409);
  assert.equal(reserved.body.error.code, 'GIVING_SLUG_RESERVED');
  const { slug } = await register();
  const taken = await call('POST', '/v1/me/giving/organisations', {
    cookie: ada.cookie,
    body: registration({ slug }),
  });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.code, 'GIVING_SLUG_TAKEN');
  for (const bad of ['ab', 'Has_Underscore', '-edge', 'x'.repeat(41)]) {
    const response = await call('POST', '/v1/me/giving/organisations', {
      cookie: ada.cookie,
      body: registration({ slug: bad }),
    });
    assert.equal(response.status, 400, bad);
    assert.equal(response.body.error.code, 'VALIDATION_FAILED', bad);
  }
  const badType = await call('POST', '/v1/me/giving/organisations', {
    cookie: ada.cookie,
    body: registration({ type: 'club' }),
  });
  assert.equal(badType.status, 400);
});

test('a stranger reads an organisation exactly as an unknown id', async () => {
  const { id } = await register();
  const mine = await call('GET', `/v1/me/giving/organisations/${id}`, {
    cookie: ada.cookie,
  });
  assert.equal(mine.status, 200);
  assert.equal(mine.body.data.id, id);
  const theirs = await call('GET', `/v1/me/giving/organisations/${id}`, {
    cookie: stranger.cookie,
  });
  const unknown = await call(
    'GET',
    `/v1/me/giving/organisations/${randomUUID()}`,
    { cookie: stranger.cookie },
  );
  assert.equal(theirs.status, 404);
  assert.equal(theirs.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  assert.deepEqual(
    withoutReference(theirs.body),
    withoutReference(unknown.body),
  );
  const patched = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: stranger.cookie,
    body: { description: 'Not mine' },
  });
  assert.deepEqual(
    withoutReference(patched.body),
    withoutReference(unknown.body),
  );
  const signedOut = await call('GET', `/v1/me/giving/organisations/${id}`);
  assert.equal(signedOut.status, 401);
});

test('PATCH: quick picks below the minimum, HQ admin slug, and locks after verification', async () => {
  const { id } = await register();
  const small = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: ada.cookie,
    body: { quickPicksMinor: ['199999', '500000', '1000000'] },
  });
  assert.equal(small.status, 400);
  assert.equal(small.body.error.code, 'GIVING_QUICK_PICK_TOO_SMALL');
  assert.deepEqual(small.body.error.fields, ['quickPicksMinor']);
  for (const quickPicksMinor of [
    ['2000.50', '500000', '1000000'],
    ['200000', '500000'],
    [200000, 500000, 1000000],
  ]) {
    const response = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
      cookie: ada.cookie,
      body: { quickPicksMinor },
    });
    assert.equal(response.status, 400, JSON.stringify(quickPicksMinor));
    assert.equal(response.body.error.code, 'VALIDATION_FAILED');
  }

  await database.pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, 'hq_admin')`,
    [randomUUID(), id, TOBI.userId],
  );
  const described = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: tobi.cookie,
    body: { description: 'Edited by an HQ admin.' },
  });
  assert.equal(described.status, 200);
  assert.equal(described.body.data.description, 'Edited by an HQ admin.');
  const slugByHq = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: tobi.cookie,
    body: { slug: `hq-${randomUUID().slice(0, 8)}` },
  });
  assert.equal(slugByHq.status, 404);
  assert.equal(slugByHq.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  const typeByHq = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: tobi.cookie,
    body: { type: 'mosque' },
  });
  assert.equal(typeByHq.status, 404);
  assert.deepEqual(
    withoutReference(typeByHq.body),
    withoutReference(slugByHq.body),
  );

  await verify(id);
  const slugLocked = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: ada.cookie,
    body: { slug: `later-${randomUUID().slice(0, 8)}` },
  });
  assert.equal(slugLocked.status, 409);
  assert.equal(slugLocked.body.error.code, 'GIVING_SLUG_LOCKED');
  const nameLocked = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: ada.cookie,
    body: { name: 'Renamed Fellowship' },
  });
  assert.equal(nameLocked.status, 409);
  assert.equal(nameLocked.body.error.code, 'GIVING_NAME_LOCKED');
  const typeLocked = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: ada.cookie,
    body: { type: 'ngo_charity' },
  });
  assert.equal(typeLocked.status, 409);
  assert.equal(typeLocked.body.error.code, 'GIVING_TYPE_LOCKED');
  const contact = await call('PATCH', `/v1/me/giving/organisations/${id}`, {
    cookie: ada.cookie,
    body: { contactEmail: 'Other@Example.com' },
  });
  assert.equal(contact.status, 200);
  assert.equal(contact.body.data.contact.email, 'other@example.com');
});

test('GET /v1/me/giving-roles lists the organisation with role owner', async () => {
  const { id, slug, name } = await register({ name: 'Roles Fellowship' });
  const roles = await call('GET', '/v1/me/giving-roles', {
    cookie: ada.cookie,
  });
  assert.equal(roles.status, 200);
  assert.deepEqual(
    roles.body.data.organisations.find((o) => o.id === id),
    { id, slug, name, role: 'owner', logoPath: null },
  );
  const none = await call('GET', '/v1/me/giving-roles', {
    cookie: stranger.cookie,
  });
  assert.deepEqual(none.body.data, { organisations: [] });
});

test('logo and cover: re-encoded, previewed by admins, public only once verified', async () => {
  const { id } = await register();
  const refused = await upload(
    stranger.cookie,
    id,
    'logo',
    await picture(900, 600),
  );
  assert.equal(refused.status, 404);
  assert.equal(
    (await refused.json()).error.code,
    'GIVING_ORGANISATION_NOT_FOUND',
  );

  const logo = await upload(ada.cookie, id, 'logo', await picture(900, 600));
  assert.equal(logo.status, 200);
  const { logoPath } = (await logo.json()).data;
  assert.equal(logoPath, `/v1/giving-images/${id}/logo/1.webp`);
  const cover = await upload(
    ada.cookie,
    id,
    'cover',
    await picture(3000, 1200),
  );
  assert.equal(cover.status, 200);
  const { coverPath } = (await cover.json()).data;
  assert.equal(coverPath, `/v1/giving-images/${id}/cover/1.webp`);

  // Pending: the public address answers as nothing there.
  const hidden = await fetch(`${stack.api}${logoPath}`);
  assert.equal(hidden.status, 404);
  assert.equal((await hidden.json()).error.code, 'NOT_FOUND');

  // The dashboard preview (ruling G-R14) works for an admin, never cached, and for no one else.
  const preview = await fetch(
    `${stack.api}/v1/me/giving/organisations/${id}/logo`,
    { headers: browserHeaders(ada.cookie) },
  );
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('cache-control'), 'private, no-store');
  const logoBytes = Buffer.from(await preview.arrayBuffer());
  const logoMeta = await sharp(logoBytes).metadata();
  assert.deepEqual(
    [logoMeta.format, logoMeta.width, logoMeta.height],
    ['webp', 512, 512],
  );
  assert.equal(logoBytes.includes(Buffer.from('SecretCam')), false);
  const coverPreview = await fetch(
    `${stack.api}/v1/me/giving/organisations/${id}/cover`,
    { headers: browserHeaders(ada.cookie) },
  );
  const coverMeta = await sharp(
    Buffer.from(await coverPreview.arrayBuffer()),
  ).metadata();
  assert.deepEqual([coverMeta.width, coverMeta.height], [2240, 600]);
  const strangerPreview = await fetch(
    `${stack.api}/v1/me/giving/organisations/${id}/logo`,
    { headers: browserHeaders(stranger.cookie) },
  );
  assert.equal(strangerPreview.status, 404);

  await verify(id);
  const served = await fetch(`${stack.api}${logoPath}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/webp');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.match(served.headers.get('cache-control'), /public.*immutable/);
  const wrongVersion = await fetch(
    `${stack.api}/v1/giving-images/${id}/logo/9.webp`,
  );
  assert.equal(wrongVersion.status, 404);
  const wrongKind = await fetch(
    `${stack.api}/v1/giving-images/${id}/banner/1.webp`,
  );
  assert.equal(wrongKind.status, 404);
});

test('registering is limited to 10 an hour per person (giving_apply)', async () => {
  // Tobi's one earlier attempt (no proven email) counted; 9 more reach the operation.
  for (let i = 0; i < 9; i += 1) {
    const response = await call('POST', '/v1/me/giving/organisations', {
      cookie: tobi.cookie,
      body: registration(),
    });
    assert.equal(response.status, 409, `attempt ${i + 2}`);
  }
  const limited = await call('POST', '/v1/me/giving/organisations', {
    cookie: tobi.cookie,
    body: registration(),
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
  // Per person, not per address: another account on the same address still registers.
  const other = await call('POST', '/v1/me/giving/organisations', {
    cookie: ada.cookie,
    body: registration(),
  });
  assert.notEqual(other.status, 429);
});
