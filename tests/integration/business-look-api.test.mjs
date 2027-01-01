import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { seedBusiness } from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Business Pro's customers' page through the API (ADR-0029). The database tests prove who may change
// what; this proves the routes, the switch, and that a picture is never kept as it was sent.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});
const sharp = createRequire(
  new URL('../../apps/api/package.json', import.meta.url),
)('sharp');

const [ADA, TOBI] = DEMO_PROFILES;
const SWITCHES = ['business', 'business_pro', 'business_pro_extras'];
const HOURS = [...Array(6).fill({ open: '09:00', close: '22:00' }), null];
let database;
let stack;
let ada;
let tobi;
let business;
let base;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  business = await seedBusiness(database, {
    owner: ADA.userId,
    locations: [{ slug: 'yaba' }, { slug: 'ikeja' }],
  });
  base = `/v1/me/businesses/${business.businessId}/look`;
});
beforeEach(async () => {
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  await plan('pro');
});
after(async () => {
  await stack.stop();
  await database.close();
});

const plan = (name) =>
  database.pool.query('UPDATE businesses SET plan = $1', [name]);
const ask = (path, { method = 'GET', who = ada, body, type } = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: {
      ...browserHeaders(who.cookie),
      ...(body ? { 'content-type': type ?? 'application/json' } : {}),
    },
    ...(body ? { body: type ? body : JSON.stringify(body) } : {}),
  });
const put = (path, body, rest = {}) =>
  ask(path, { method: 'PUT', body, ...rest });
const picture = (path, body, rest = {}) =>
  put(path, body, { type: 'image/jpeg', ...rest });
const code = async (response) => (await response.json()).error.code;
const data = async (response) => {
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).data;
};
const seen = async (path = '/yaba') =>
  data(await fetch(`${stack.api}/v1/b/${business.slug}${path}`));
const jpeg = () =>
  sharp({
    create: { width: 1800, height: 900, channels: 3, background: '#17603a' },
  })
    .withExif({ IFD0: { Make: 'SecretCam' } })
    .jpeg()
    .toBuffer();

test('an owner’s cover, colour, welcome and hours reach the page customers open', async () => {
  const [yaba] = business.locations;
  const plain = await seen();
  assert.equal(plain.look, undefined);
  await data(await put(base, { colour: 'leaf', welcome: ' Eat  well. ' }));
  await data(await put(`${base}/places/${yaba.id}/hours`, { hours: HOURS }));
  const withCover = await data(await picture(`${base}/cover`, await jpeg()));
  await data(await picture(`${base}/places/${yaba.id}/photo`, await jpeg()));

  const page = await seen();
  assert.deepEqual(page.look, {
    colour: 'leaf',
    welcome: 'Eat well.',
    coverPath: withCover.coverPath,
  });
  assert.deepEqual(page.location.hours, HOURS);
  const home = await seen('');
  assert.deepEqual(home.look, page.look);
  assert.equal(home.locations[0].photoPath, page.location.photoPath);

  for (const path of [page.look.coverPath, page.location.photoPath])
    for (const [address, width, height] of [
      [path, 1440, 600],
      [path.replace('.webp', '-small.webp'), 192, 156],
    ]) {
      const served = await fetch(`${stack.api}${address}`);
      assert.equal(served.status, 200);
      assert.equal(served.headers.get('content-type'), 'image/webp');
      assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
      const bytes = Buffer.from(await served.arrayBuffer());
      const meta = await sharp(bytes).metadata();
      assert.deepEqual([meta.width, meta.height], [width, height]);
      assert.equal(bytes.includes(Buffer.from('SecretCam')), false);
    }
  // The owner's own copies, which no cache keeps.
  for (const path of [`${base}/cover`, `${base}/places/${yaba.id}/photo`]) {
    const own = await ask(path);
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('cache-control'), 'private, no-store');
  }

  // Business Pro ends: the plain page, and the pictures' addresses stop.
  await plan('free');
  assert.deepEqual(await seen(), plain);
  assert.equal((await fetch(`${stack.api}${page.look.coverPath}`)).status, 404);
  const refused = await put(base, { colour: 'black', welcome: '' });
  assert.equal(await code(refused), 'BUSINESS_PRO_REQUIRED');
  assert.equal((await data(await ask(base))).colour, 'leaf');
  // They can still take a picture away.
  const gone = await data(await ask(`${base}/cover`, { method: 'DELETE' }));
  assert.equal(gone.coverPath, null);
});

test('the codes say the plan and the colour to print in, only with both switches on', async () => {
  const codes = async () =>
    (await data(await ask(base.replace(/look$/, 'codes')))).business.extras;
  await data(await put(base, { colour: 'ocean', welcome: '' }));
  assert.deepEqual(await codes(), { pro: true, colour: 'ocean' });
  for (const off of ['business_pro', 'business_pro_extras']) {
    await setSwitch(database.pool, off, false);
    assert.equal(await codes(), undefined);
    await setSwitch(database.pool, off, true);
  }
});

test('words, hours and pictures that can’t be used are refused', async () => {
  const [yaba] = business.locations;
  const hours = `${base}/places/${yaba.id}/hours`;
  for (const [path, body] of [
    [base, { colour: 'gold', welcome: '' }],
    [base, { colour: 'leaf', welcome: 'Pay into 0123456789' }],
    [base, { colour: 'leaf', welcome: 'a'.repeat(121) }],
    [hours, { hours: HOURS.slice(1) }],
    [hours, { hours: [...HOURS.slice(1), { open: '25:00', close: '01:00' }] }],
  ])
    assert.equal(await code(await put(path, body)), 'VALIDATION_FAILED');
  const svg = await picture(`${base}/cover`, Buffer.from('<svg/>'));
  assert.equal(await code(svg), 'INVALID_IMAGE');
  const big = Buffer.alloc(5 * 1024 * 1024 + 1, 0xff);
  const refused = await picture(`${base}/cover`, big).catch(() => null);
  // The connection may close before the whole picture is sent.
  if (refused) assert.equal(await code(refused), 'PAYLOAD_TOO_LARGE');
});

test('nobody else can read or change it, and nobody can without the switch', async () => {
  const routes = [
    () => [base],
    (who) => [
      base,
      { method: 'PUT', body: { colour: 'leaf', welcome: '' }, who },
    ],
    () => [`${base}/cover`],
    () => [`${base}/cover`, { method: 'DELETE' }],
    () => [`${base}/places/${business.locations[0].id}/photo`],
  ];
  for (const route of routes) {
    const [path, options] = route();
    assert.equal(
      await code(await ask(path, { ...options, who: tobi })),
      'BUSINESS_NOT_FOUND',
    );
    assert.equal((await ask(path, { ...options, who: {} })).status, 401);
  }
  const noCsrf = await fetch(`${stack.api}${base}`, {
    method: 'PUT',
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ colour: 'leaf', welcome: '' }),
  });
  assert.equal(noCsrf.status, 403);

  await data(await put(base, { colour: 'leaf', welcome: 'Hello' }));
  const { coverPath } = await data(
    await picture(`${base}/cover`, await jpeg()),
  );
  assert.ok((await seen()).look);
  for (const off of ['business_pro', 'business_pro_extras']) {
    await setSwitch(database.pool, off, false);
    for (const path of [base, coverPath])
      assert.equal((await ask(path)).status, 404, `${off} ${path}`);
    assert.equal((await seen()).look, undefined);
    await setSwitch(database.pool, off, true);
  }
});
