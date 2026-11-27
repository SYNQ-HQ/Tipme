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

// TipMe Giving, Task 10 (spec §9a, ruling G-R11): the giving page's look. Free stores Classic only:
// any other style, the free Studio styles (clear, journal, linen) included, is GIVING_PRO_REQUIRED.
// Pro picks a curated style and accent, and each change writes `look.change`. Also the two API
// answers the setup screens rely on: the public read's own not-found code (so the web can tell an
// unknown organisation from the switch being off) and CORS on a verified organisation's logo (the
// printed codes draw it on a canvas).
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
});
after(async () => {
  await stack.stop();
  await database.close();
});

const call = async (method, path, { cookie, body } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const register = () =>
  registerOrganisation(database.db, ADA.userId, {
    name: 'Test Fellowship',
    slug: `fellowship-${randomUUID().slice(0, 8)}`,
    type: 'church',
    contactName: 'Test Contact',
    contactEmail: 'contact@example.com',
  });
const setPlan = (id, plan) =>
  database.pool.query(
    `UPDATE giving_organisations SET plan = $2 WHERE id = $1`,
    [id, plan],
  );
const verify = (id) =>
  database.pool.query(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
    [id],
  );
const stored = async (id) =>
  (
    await database.pool.query(
      `SELECT studio_style, studio_accent FROM giving_organisations WHERE id = $1`,
      [id],
    )
  ).rows[0];
const lookChanges = async (id) =>
  Number(
    (
      await database.pool.query(
        `SELECT count(*) FROM giving_audit_events WHERE organisation_id = $1 AND action = 'look.change'`,
        [id],
      )
    ).rows[0].count,
  );
const look = (id, body, cookie = ada.cookie) =>
  call('PATCH', `/v1/me/giving/organisations/${id}/look`, { cookie, body });

test('Free picking journal is GIVING_PRO_REQUIRED, and so is every style but Classic', async () => {
  const org = await register();
  for (const style of ['journal', 'clear', 'linen', 'stage']) {
    const refused = await look(org.id, { style, accent: null });
    assert.equal(refused.status, 409, style);
    assert.equal(refused.body.error.code, 'GIVING_PRO_REQUIRED', style);
  }
  // Classic with an accent is a Pro look too: Free is Classic with TipMe purple.
  const accent = await look(org.id, { style: 'classic', accent: 'blue' });
  assert.equal(accent.body.error.code, 'GIVING_PRO_REQUIRED');
  assert.deepEqual(await stored(org.id), {
    studio_style: 'classic',
    studio_accent: null,
  });
  assert.equal(await lookChanges(org.id), 0);

  const classic = await look(org.id, { style: 'classic', accent: null });
  assert.equal(classic.status, 200);
  assert.equal(classic.body.data.studioStyle, 'classic');
  assert.equal(classic.body.data.studioAccent, null);
});

test('Pro picking journal is stored, answered and written to the audit trail as look.change', async () => {
  const org = await register();
  await setPlan(org.id, 'pro');
  const saved = await look(org.id, { style: 'journal', accent: 'green' });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.studioStyle, 'journal');
  assert.equal(saved.body.data.studioAccent, 'green');
  assert.deepEqual(await stored(org.id), {
    studio_style: 'journal',
    studio_accent: 'green',
  });
  assert.equal(await lookChanges(org.id), 1);

  // The public page wears it while Pro, and reads Classic once the plan is Free again (Task 8).
  await verify(org.id);
  const page = await call('GET', `/v1/give/${org.slug}`);
  assert.deepEqual(page.body.data.organisation.look, {
    style: 'journal',
    accent: 'green',
  });
  await setPlan(org.id, 'free');
  const lapsed = await call('GET', `/v1/give/${org.slug}`);
  assert.deepEqual(lapsed.body.data.organisation.look, {
    style: 'classic',
    accent: null,
  });
});

test('a look the registry does not know, a photo accent or an extra field is VALIDATION_FAILED', async () => {
  const org = await register();
  await setPlan(org.id, 'pro');
  for (const body of [
    { style: 'neon', accent: null },
    { style: 'journal', accent: 'photo' },
    { style: 'journal', accent: '#ff0000' },
    { style: 'journal', accent: null, colour: '#ff0000' },
    { style: 'journal' },
  ]) {
    const refused = await look(org.id, body);
    assert.equal(refused.status, 400, JSON.stringify(body));
    assert.equal(refused.body.error.code, 'VALIDATION_FAILED');
  }
  assert.equal(await lookChanges(org.id), 0);
});

test('someone who is not its admin gets an unknown organisation, and the write needs CSRF', async () => {
  const org = await register();
  const stranger = await look(
    org.id,
    { style: 'classic', accent: null },
    tobi.cookie,
  );
  assert.equal(stranger.status, 404);
  assert.equal(stranger.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  const noCsrf = await fetch(
    `${stack.api}/v1/me/giving/organisations/${org.id}/look`,
    {
      method: 'PATCH',
      headers: { cookie: ada.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ style: 'classic', accent: null }),
    },
  );
  assert.equal(noCsrf.status, 403);
});

test('the public read of an unknown organisation has its own code; an unknown path stays NOT_FOUND', async () => {
  const unknown = await call('GET', '/v1/give/no-such-organisation-here');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  const path = await call('GET', '/v1/no-such-thing-at-all');
  assert.equal(path.body.error.code, 'NOT_FOUND');
});

test('a verified organisation’s logo is served to the web app with CORS, never credentialed', async () => {
  const org = await register();
  const jpeg = await sharp({
    create: {
      width: 600,
      height: 600,
      channels: 3,
      background: { r: 122, g: 50, b: 249 },
    },
  })
    .jpeg()
    .toBuffer();
  const uploaded = await fetch(
    `${stack.api}/v1/me/giving/organisations/${org.id}/logo`,
    {
      method: 'PUT',
      headers: { ...browserHeaders(ada.cookie), 'content-type': 'image/jpeg' },
      body: jpeg,
    },
  );
  assert.equal(uploaded.status, 200);
  const { logoPath } = (await uploaded.json()).data;
  await verify(org.id);
  const cors = await fetch(`${stack.api}${logoPath}`, {
    headers: { origin: WEB },
  });
  assert.equal(cors.status, 200);
  assert.equal(cors.headers.get('access-control-allow-origin'), WEB);
  assert.equal(cors.headers.get('access-control-allow-credentials'), null);
  const elsewhere = await fetch(`${stack.api}${logoPath}`, {
    headers: { origin: 'https://elsewhere.example' },
  });
  assert.equal(elsewhere.headers.get('access-control-allow-origin'), null);
});
