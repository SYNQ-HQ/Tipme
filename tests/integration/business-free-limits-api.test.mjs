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
import {
  seedBusiness,
  seedMember,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Business Free's limits after Business Pro (owner, 24 Dec 2026), through the API: the owner's
// choice, what each reader is told, and that a new tip or shift is refused where they are paused.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA, TOBI] = DEMO_PROFILES;
const DAY = 86_400_000;
let database;
let stack;
let ada;
let tobi;
let business;
let kept;
let paused;
const q = (text, values = []) => database.pool.query(text, values);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_QUOTES_PER_MIN: '1000',
      RATE_LIMIT_INTENTS_PER_MIN: '1000',
      RATE_LIMIT_BUSINESS_PUBLIC_PER_MIN: '1000',
    },
  });
  await setSwitch(database.pool, 'business', true);
  await setSwitch(database.pool, 'business_pro', true);
  ada = (await signIn(stack.api, ADA.phone)).cookie;
  tobi = (await signIn(stack.api, TOBI.phone)).cookie;
  // Ada owns it. Tobi works at the newer place; someone else at the older one.
  business = await seedBusiness(database, {
    owner: ADA.userId,
    locations: [{ slug: 'vi' }, { slug: 'lekki', name: 'Lekki' }],
  });
  await q(
    `UPDATE business_locations SET created_at = now() - interval '9 days' WHERE id = $1`,
    [business.locations[0].id],
  );
  const userId = randomUUID();
  const profileId = randomUUID();
  await q('INSERT INTO users (id) VALUES ($1)', [userId]);
  await q(
    `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, status, page_state, visibility)
     VALUES ($1, $2, 'zara', 'zara', 'Zara', 'active', 'live', 'public')`,
    [profileId, userId],
  );
  kept = await seedMember(database, {
    locationId: business.locations[0].id,
    profileId,
    shownName: 'Zara',
  });
  paused = await seedMember(database, {
    locationId: business.locations[1].id,
    profileId: TOBI.id,
    shownName: 'Tobi',
  });
  await q(
    `UPDATE businesses SET pro_lapsed_at = now() - interval '9 days',
            free_limit_starts_at = now() - interval '1 day' WHERE id = $1`,
    [business.businessId],
  );
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const call = async (cookie, method, path, body, headers = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: {
      ...(cookie
        ? browserHeaders(cookie)
        : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const tipTobi = async (memberId = paused.memberId) => {
  const quote = await call(null, 'POST', '/v1/tip-quotes', {
    handle: 'tobi',
    amountMinor: '200000',
    currency: 'NGN',
  });
  assert.equal(quote.status, 201, JSON.stringify(quote.body));
  return call(
    null,
    'POST',
    '/v1/tip-intents',
    {
      quoteId: quote.body.data.quoteId,
      ...(memberId ? { businessMemberId: memberId } : {}),
    },
    { 'idempotency-key': randomUUID() },
  );
};
const detail = () => `/v1/me/businesses/${business.businessId}`;
const choose = (cookie, locationId, memberIds) =>
  call(cookie, 'PUT', `${detail()}/free-limits`, { locationId, memberIds });

test('switch off: the route is unknown, nothing says paused, and the tip goes ahead', async () => {
  const answer = await choose(ada, business.locations[0].id, [kept.memberId]);
  assert.equal(answer.status, 404);
  const read = await call(ada, 'GET', detail());
  assert.equal(read.body.data.plan, 'free');
  assert.equal('freeLimits' in read.body.data, false);
  const work = await call(tobi, 'GET', '/v1/me/work');
  assert.equal('tipsPaused' in work.body.data[0], false);
  const place = await call(null, 'GET', `/v1/b/${business.slug}/lekki`);
  assert.equal(place.body.data.people.length, 1);
  assert.equal((await tipTobi()).status, 201);
});

test('switch on: a paused person’s new tip and shift are refused, and nothing says why', async () => {
  await setSwitch(database.pool, 'business_free_limits', true);
  const tip = await tipTobi();
  assert.equal(tip.status, 409);
  assert.equal(tip.body.error.code, 'TIPS_PAUSED_HERE');
  assert.equal(tip.body.error.message, 'Tips here are paused right now.');
  // Their own page.
  assert.equal((await tipTobi(null)).status, 201);
  const shift = await call(
    tobi,
    'POST',
    `/v1/me/work/${paused.memberId}/shift/start`,
  );
  assert.equal(shift.status, 409);
  assert.equal(shift.body.error.code, 'TIPS_PAUSED_HERE');
  const work = await call(tobi, 'GET', '/v1/me/work');
  assert.equal(work.body.data[0].tipsPaused, true);
  const staff = await call(null, 'GET', `/v1/b/${business.slug}/lekki/tobi`);
  assert.equal(staff.status, 200);
  assert.equal(staff.body.data.notTakingTips, 'paused_here');
  assert.equal(staff.body.data.profile.acceptingTips, false);
  const place = await call(null, 'GET', `/v1/b/${business.slug}/lekki`);
  assert.equal(place.body.data.notTakingTips, 'paused_here');
  assert.deepEqual(place.body.data.people, []);
  const home = await call(null, 'GET', `/v1/b/${business.slug}`);
  assert.deepEqual(
    home.body.data.locations.map((l) => l.slug),
    ['vi'],
  );
  for (const answer of [tip, shift, work, staff, place, home])
    assert.doesNotMatch(
      JSON.stringify(answer.body),
      /Business Pro|Business Free|lapsed|freeLimit/,
    );
});

test('the owner reads the limits, moves people once, and is told when they can again', async () => {
  const read = await call(ada, 'GET', detail());
  const { freeLimits } = read.body.data;
  assert.equal(freeLimits.applies, true);
  assert.equal(freeLimits.chosen, false);
  assert.deepEqual(freeLimits.memberIds, [kept.memberId]);
  assert.deepEqual(freeLimits.pausedMemberIds, [paused.memberId]);
  assert.equal(freeLimits.canChange, true);

  const lekki = business.locations[1].id;
  const saved = await choose(ada, lekki, [paused.memberId]);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.data.freeLimits.memberIds, [paused.memberId]);
  assert.equal(saved.body.data.freeLimits.canChange, false);
  assert.equal((await tipTobi()).status, 201);

  const again = await choose(ada, business.locations[0].id, [kept.memberId]);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'FREE_CHOICE_WAIT');
  const wait = Date.parse(again.body.error.availableFrom) - Date.now();
  assert.ok(wait > 29 * DAY && wait <= 30 * DAY);
  assert.equal(
    again.body.error.availableFrom,
    saved.body.data.freeLimits.canChangeFrom,
  );
});

test('nobody else can choose, and a bad choice is refused plainly', async () => {
  const lekki = business.locations[1].id;
  const stranger = await choose(tobi, lekki, [paused.memberId]);
  assert.equal(stranger.status, 404);
  assert.equal(stranger.body.error.code, 'BUSINESS_NOT_FOUND');
  const wrong = await choose(ada, lekki, [kept.memberId]);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'FREE_CHOICE_INVALID');
  const twice = await choose(ada, lekki, [paused.memberId, paused.memberId]);
  assert.equal(twice.body.error.code, 'VALIDATION_FAILED');
  const signedOut = await choose(null, lekki, [paused.memberId]);
  assert.equal(signedOut.status, 401);
  const other = await seedBusiness(database, { owner: ADA.userId });
  const always = await call(
    ada,
    'PUT',
    `/v1/me/businesses/${other.businessId}/free-limits`,
    { locationId: other.locations[0].id, memberIds: [] },
  );
  assert.equal(always.status, 409);
  assert.equal(always.body.error.code, 'FREE_LIMITS_NOT_NEEDED');
});
