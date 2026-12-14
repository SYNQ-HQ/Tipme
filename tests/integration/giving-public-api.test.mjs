import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { seedOrganisationAccount } from '../../packages/database/test/integration/giving-fixtures.mjs';
import * as ops from '../../packages/database/dist/index.js';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving, Task 8: the public giving read through the API (no session, no rate limit,
// `no-store`), and the web's cache refresh after every write that changes what a giver sees.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = ops.DEMO_PROFILES;
let database;
let stack;
let ada;
let revalidateServer;
let revalidations = [];
let orgId;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  revalidateServer = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      revalidations.push(JSON.parse(raw));
      response.writeHead(200).end('{}');
    });
  });
  await new Promise((resolve) =>
    revalidateServer.listen(0, '127.0.0.1', resolve),
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
      WEB_REVALIDATE_URL: `http://127.0.0.1:${revalidateServer.address().port}/api/revalidate`,
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  const org = await ops.registerOrganisation(database.db, ADA.userId, {
    name: 'Example Giving Trust Ltd',
    slug: 'grace',
    type: 'church',
    contactName: 'Example Contact',
    contactEmail: 'contact@example.com',
  });
  orgId = org.id;
  await q(
    `UPDATE giving_organisations SET plan = 'pro', branches_on = true, status = 'verified', verified_at = now() WHERE id = $1`,
    [orgId],
  );
  // With giving_collect off it is on direct, which takes gifts only with a ready account (slice 2).
  await seedOrganisationAccount(database.pool, orgId);
});
after(async () => {
  await stack.stop();
  await database.close();
  revalidateServer.close();
});

const get = async (path, headers = {}) => {
  const response = await fetch(`${stack.api}${path}`, { headers });
  const text = await response.text();
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    body: text ? JSON.parse(text) : null,
  };
};
const send = async (method, path, cookie, body) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    text,
  };
};
/** The cache refresh is fire and forget: wait for it to arrive. */
const refreshes = async (count = 1) => {
  for (let tries = 0; tries < 50; tries += 1) {
    if (revalidations.filter((body) => body.giving === 'grace').length >= count)
      break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const seen = revalidations.filter((body) => body.giving === 'grace');
  revalidations = [];
  return seen;
};

test('a signed-out reader gets the page, no-store, and the picker', async () => {
  const branch = await send(
    'POST',
    `/v1/me/giving/organisations/${orgId}/branches`,
    ada.cookie,
    { name: 'Ikeja', slug: 'ikeja', city: 'Lagos' },
  );
  assert.equal(branch.status, 201, branch.text);
  const page = await get('/v1/give/grace');
  assert.equal(page.status, 200);
  assert.equal(page.cache, 'no-store');
  assert.equal(page.body.data.organisation.slug, 'grace');
  assert.equal(page.body.data.organisation.takingGifts, true);
  assert.deepEqual(
    page.body.data.branches.map((b) => b.slug),
    ['ikeja'],
  );
  assert.equal(page.body.data.canonicalPath, '/give/grace');
});

// Review item 2: during the live payments hold the page says it isn't open, without blaming the
// organisation: takingGifts false and paymentsHeld, so the web shows the general "opens soon" words.
test('with live payments held, the page reads not taking gifts, marked as the hold', async () => {
  await setSwitch(database.pool, 'live_payments', false);
  try {
    const held = (await get('/v1/give/grace')).body.data.organisation;
    assert.equal(held.takingGifts, false);
    assert.equal(held.paymentsHeld, true);
  } finally {
    await setSwitch(database.pool, 'live_payments', true);
  }
  const open = (await get('/v1/give/grace')).body.data.organisation;
  assert.equal(open.takingGifts, true);
  assert.equal('paymentsHeld' in open, false);
});

test('one and two path parts resolve, and a wrong order falls back', async () => {
  const youth = await send(
    'POST',
    `/v1/me/giving/organisations/${orgId}/categories`,
    ada.cookie,
    {
      name: 'Youth',
      slug: 'youth',
      icon: 'heart',
      branchId: (
        await q(`SELECT id FROM giving_branches WHERE slug = 'ikeja'`)
      )[0].id,
    },
  );
  assert.equal(youth.status, 201, youth.text);
  const branch = await get('/v1/give/grace/ikeja');
  assert.equal(branch.body.data.branch.slug, 'ikeja');
  assert.equal(branch.body.data.branches, null);
  const both = await get('/v1/give/grace/ikeja/youth');
  assert.equal(both.body.data.category.slug, 'youth');
  assert.equal(both.body.data.canonicalPath, '/give/grace/ikeja/youth');
  const category = await get('/v1/give/grace/offering');
  assert.equal(category.body.data.category.slug, 'offering');
  const wrong = await get('/v1/give/grace/offering/ikeja');
  assert.equal(wrong.status, 200);
  assert.equal(wrong.body.data.category.slug, 'offering');
  assert.equal(wrong.body.data.canonicalPath, '/give/grace/offering');
  const unknown = await get('/v1/give/grace/never-was');
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.data.canonicalPath, '/give/grace');
});

// Its own code since Task 10, so the web tells it from the switch being off (plain NOT_FOUND).
test('an unknown organisation is 404 GIVING_ORGANISATION_NOT_FOUND; there is no rate limit', async () => {
  const unknown = await get('/v1/give/no-such-place');
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  const statuses = await Promise.all(
    Array.from({ length: 60 }, () =>
      get('/v1/give/grace').then((response) => response.status),
    ),
  );
  assert.ok(statuses.every((status) => status === 200));
});

test('the answer holds no contact, admin or gift data', async () => {
  const { text } = await (async () => {
    const response = await fetch(`${stack.api}/v1/give/grace/ikeja/youth`);
    return { text: await response.text() };
  })();
  for (const secret of [
    'contact@example.com',
    'Example Contact',
    'ada@example.com',
    ADA.userId,
  ])
    assert.ok(!text.includes(secret), secret);
});

test('writes that change the page refresh the web cache with the slug', async () => {
  revalidations = [];
  const base = `/v1/me/giving/organisations/${orgId}`;
  const change = await send('PATCH', base, ada.cookie, {
    description: 'A short description',
  });
  assert.equal(change.status, 200, change.text);
  assert.deepEqual(await refreshes(), [
    { giving: 'grace', secret: 'integration-revalidate-secret-32-characters' },
  ]);

  const added = await send('POST', `${base}/categories`, ada.cookie, {
    name: 'Missions',
    slug: 'missions',
    icon: 'star',
  });
  assert.equal(added.status, 201, added.text);
  assert.equal((await refreshes()).length, 1);
  const id = added.body.data.id;
  assert.equal(
    (
      await send('PATCH', `${base}/categories/${id}`, ada.cookie, {
        name: 'Missions fund',
      })
    ).status,
    200,
  );
  assert.equal((await refreshes()).length, 1);
  assert.equal(
    (await send('POST', `${base}/categories/${id}/archive`, ada.cookie)).status,
    204,
  );
  assert.equal((await refreshes()).length, 1);
  const ids = (
    await q(
      `SELECT id FROM giving_categories WHERE organisation_id = $1 AND branch_id IS NULL AND archived_at IS NULL ORDER BY position`,
      [orgId],
    )
  ).map((row) => row.id);
  assert.equal(
    (
      await send('PUT', `${base}/categories/order`, ada.cookie, {
        ids: ids.reverse(),
      })
    ).status,
    204,
  );
  assert.equal((await refreshes()).length, 1);
  const yaba = await send('POST', `${base}/branches`, ada.cookie, {
    name: 'Yaba',
    slug: 'yaba',
    city: 'Lagos',
  });
  assert.equal(yaba.status, 201, yaba.text);
  assert.equal((await refreshes()).length, 1);
  assert.equal(
    (
      await send('PATCH', `${base}/branches/${yaba.body.data.id}`, ada.cookie, {
        city: 'Yaba',
      })
    ).status,
    200,
  );
  assert.equal((await refreshes()).length, 1);
  assert.equal(
    (
      await send(
        'POST',
        `${base}/branches/${yaba.body.data.id}/close`,
        ada.cookie,
      )
    ).status,
    204,
  );
  assert.equal((await refreshes()).length, 1);
  assert.equal(
    (await send('PUT', `${base}/branches-on`, ada.cookie, { on: false }))
      .status,
    200,
  );
  assert.equal((await refreshes()).length, 1);
  assert.equal(
    (await send('PUT', `${base}/branches-on`, ada.cookie, { on: true })).status,
    200,
  );
  assert.equal((await refreshes()).length, 1);
  const image = await fetch(`${stack.api}${base}/logo`, {
    method: 'PUT',
    headers: { ...browserHeaders(ada.cookie), 'content-type': 'image/png' },
    body: Buffer.from('not an image'),
  });
  // A refused upload changes nothing and refreshes nothing.
  assert.equal(image.status >= 400, true);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(revalidations.length, 0);
  assert.equal(
    (await send('DELETE', `${base}/categories/${id}`, ada.cookie)).status,
    204,
  );
  assert.equal((await refreshes()).length, 1);
});

test('staff suspending and restoring an organisation refresh its page', async () => {
  const staff = await opsSignIn(stack.api, database.db, '+2348036600001');
  const reason = 'Checked with the organisation today';
  revalidations = [];
  const suspended = await send(
    'POST',
    `/v1/ops/giving/organisations/${orgId}/suspend`,
    staff.cookie,
    { reason },
  );
  assert.equal(suspended.status, 200, suspended.text);
  assert.equal((await refreshes()).length, 1);
  const page = await get('/v1/give/grace');
  assert.equal(page.body.data.organisation.takingGifts, false);
  const restored = await send(
    'POST',
    `/v1/ops/giving/organisations/${orgId}/restore`,
    staff.cookie,
    { reason },
  );
  assert.equal(restored.status, 200, restored.text);
  assert.equal((await refreshes()).length, 1);
  assert.equal(
    (await get('/v1/give/grace')).body.data.organisation.takingGifts,
    true,
  );
});

test('renaming a pending organisation refreshes the old slug as well as the new one', async () => {
  const base = '/v1/me/giving/organisations';
  const created = await send('POST', base, ada.cookie, {
    name: 'Renamed Assembly',
    slug: 'before-rename',
    type: 'church',
    contactName: 'Example Contact',
    contactEmail: 'contact@example.com',
  });
  assert.equal(created.status, 201, created.text);
  await new Promise((resolve) => setTimeout(resolve, 300));
  revalidations = [];
  const renamed = await send(
    'PATCH',
    `${base}/${created.body.data.id}`,
    ada.cookie,
    {
      slug: 'after-rename',
    },
  );
  assert.equal(renamed.status, 200, renamed.text);
  for (let tries = 0; tries < 50 && revalidations.length < 2; tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(revalidations.map((body) => body.giving).sort(), [
    'after-rename',
    'before-rename',
  ]);
});
