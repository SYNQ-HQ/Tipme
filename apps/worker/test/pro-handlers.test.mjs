import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleProExpire, handleProReminders } from '../dist/handlers/pro.js';

// Paid Pro (ADR-0015): the expiry sweep every minute and the reminders every 15 minutes. The sweep
// itself has its own integration tests (pro-periods.test.mjs); these test the job around it.
const sealing = { key: Buffer.alloc(32) };

test('the jobs are scheduled and dispatched by name', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /PRO_EXPIRE_JOB = 'pro\.expire'/);
  assert.match(source, /PRO_REMINDERS_JOB = 'pro\.reminders'/);
  assert.match(source, /id: PRO_EXPIRE_JOB,\s+every: 60_000/);
  assert.match(source, /id: PRO_REMINDERS_JOB,\s+every: 15 \* 60_000/);
  assert.match(source, /job\.name === PRO_EXPIRE_JOB/);
  assert.match(source, /job\.name === PRO_REMINDERS_JOB/);
  assert.match(source, /proExpireSchedule\.stop\(\)/);
  assert.match(source, /proRemindersSchedule\.stop\(\)/);
  // Open Pro purchases are read back on every reconcile run.
  assert.match(source, /const pro = await reconcileProEverywhere\(now\)/);
});

test('expiry revalidates the handle and publishes profile.changed once per changed profile', async () => {
  const revalidated = [];
  const published = [];
  const outcome = await handleProExpire({
    db: {},
    sealing,
    now: () => new Date('2026-12-12T09:00:00Z'),
    revalidate: async (handle) => revalidated.push(handle),
    publishLive: async (messages) => published.push(...messages),
    expire: async () => ({
      moved: 3,
      changed: [
        { profileId: 'p1', handleLower: 'ada', plan: 'free' },
        { profileId: 'p2', handleLower: 'tobi', plan: 'pro' },
      ],
    }),
  });
  assert.equal(outcome, 'swept');
  assert.deepEqual(revalidated, ['ada', 'tobi']);
  assert.deepEqual(published, [
    { to: { profile: 'p1' }, type: 'profile.changed' },
    { to: { profile: 'p2' }, type: 'profile.changed' },
  ]);
});

test('nothing changed: nothing revalidated or published; no revalidator is fine', async () => {
  const published = [];
  await handleProExpire({
    db: {},
    sealing,
    now: () => new Date(),
    revalidate: null,
    publishLive: async (messages) => published.push(...messages),
    expire: async () => ({ moved: 0, changed: [] }),
  });
  assert.deepEqual(published, []);
});

test("Giving Pro ending or starting again revalidates the organisation's giving page (Task 14)", async () => {
  const pages = [];
  const giving = [];
  const published = [];
  let givingOn;
  const outcome = await handleProExpire({
    db: {},
    sealing,
    now: () => new Date('2026-12-12T09:00:00Z'),
    revalidate: async (handle) => pages.push(handle),
    revalidateGiving: async (slug) => giving.push(slug),
    publishLive: async (messages) => published.push(...messages),
    givingOn: true,
    expire: async (_db, input) => {
      givingOn = input.givingOn;
      return {
        moved: 2,
        changed: [],
        businessChanges: [],
        organisationChanges: [
          { organisationId: 'o1', plan: 'free', slug: 'grace-assembly' },
          { organisationId: 'o2', plan: 'pro', slug: 'hope-centre' },
        ],
      };
    },
  });
  assert.equal(outcome, 'swept');
  assert.equal(givingOn, true);
  assert.deepEqual(giving, ['grace-assembly', 'hope-centre']);
  // No page and no live signal for an organisation (ruling G-R26).
  assert.deepEqual(pages, []);
  assert.deepEqual(published, []);
  // No giving revalidator (no secret set) is fine.
  await handleProExpire({
    db: {},
    sealing,
    now: () => new Date(),
    revalidate: null,
    revalidateGiving: null,
    publishLive: async () => undefined,
    expire: async () => ({
      moved: 1,
      changed: [],
      organisationChanges: [{ organisationId: 'o1', plan: 'free', slug: 'x' }],
    }),
  });
});

test('reminders run the reminder sweep with the clock', async () => {
  const at = new Date('2026-12-02T09:00:00Z');
  let seen;
  const outcome = await handleProReminders({
    db: {},
    sealing,
    now: () => at,
    remind: async (_db, input) => {
      seen = input.now;
      return { queued: 2 };
    },
  });
  assert.equal(outcome, 'reminded');
  assert.equal(seen, at);
});

test('Giving Pro (Task 13 fix 1): both sweeps pass the giving switch on, off by default', async () => {
  const seen = [];
  const expire = async (_db, input) => {
    seen.push(['expire', input.givingOn]);
    return { moved: 0, changed: [] };
  };
  const remind = async (_db, input) => {
    seen.push(['remind', input.givingOn]);
    return { queued: 0 };
  };
  const base = { db: {}, sealing, now: () => new Date() };
  const expiry = { ...base, revalidate: null, publishLive: async () => {} };
  await handleProExpire({ ...expiry, expire });
  await handleProExpire({ ...expiry, expire, givingOn: true });
  await handleProReminders({ ...base, remind });
  await handleProReminders({ ...base, remind, givingOn: true });
  assert.deepEqual(seen, [
    ['expire', false],
    ['expire', true],
    ['remind', false],
    ['remind', true],
  ]);
});

test('the worker reads the giving switch for both Pro sweeps (and the weekly summary)', () => {
  const worker = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  const giving = worker.match(
    /givingOn: await featureOn\(database\.db, 'giving'\)/g,
  );
  // The Pro expiry and reminder sweeps, (Task 15) the weekly summary on the weekly job, and (Task 18)
  // the gifts' read-back on the payments tick.
  assert.equal(giving?.length, 4);
});

test('the giving revalidator posts the organisation slug as the web route takes it (G-R17)', async () => {
  const { workerGivingRevalidator } = await import('../dist/revalidate.js');
  assert.equal(
    workerGivingRevalidator({ WEB_ORIGIN: 'https://usetipme.xyz' }),
    null,
  );
  const sent = [];
  const revalidate = workerGivingRevalidator(
    {
      WEB_ORIGIN: 'https://usetipme.xyz',
      WEB_REVALIDATE_SECRET: 'test-secret',
    },
    {
      fetchImpl: async (url, init) => {
        sent.push({ url, body: JSON.parse(init.body) });
        return new Response('{}', { status: 200 });
      },
    },
  );
  await revalidate('grace-assembly');
  await revalidate('');
  assert.deepEqual(sent, [
    {
      url: 'https://usetipme.xyz/api/revalidate',
      body: { giving: 'grace-assembly', secret: 'test-secret' },
    },
  ]);
});
