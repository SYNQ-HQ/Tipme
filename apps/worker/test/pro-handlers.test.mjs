import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { featureOn, resetFeatureSwitchMemory } from '@tipme/database';
import {
  bothHalves,
  handleBusinessFreeLimits,
  handleBusinessProReminders,
  handleBusinessProRenew,
  handleProExpire,
  handleProReminders,
  handleProRenew,
  handleStorePro,
} from '../dist/handlers/pro.js';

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
  const run = source.slice(source.indexOf('job.name === RECONCILE_JOB'));
  assert.match(run, /\.\.\.proSteps\(now\)/);
  assert.match(source, /await reconcileProPurchases\(database\.db/);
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

// Live payments hold (spec 2026-12-14): the renewal sweep starts no charge while held, and catches
// up the months a hold kept back once it is on again. Lost answers are asked again either way.
function renewDeps(overrides = {}) {
  const calls = [];
  const asked = [];
  const deps = {
    db: {},
    sealing,
    now: () => new Date('2026-12-14T12:00:00Z'),
    providers: [
      ['bachs', { chargeSavedCard: async () => ({}) }],
      ['mock', {}],
    ],
    switchOn: async (key) => key !== 'live_payments' || !overrides.held,
    holds: async (_db, input) => {
      asked.push(input);
      return overrides.holds ?? [];
    },
    renew: async (_db, input) => {
      calls.push(input);
      return { charged: 1, retried: 2 };
    },
    log: () => {},
    ...overrides.deps,
  };
  return { deps, calls, asked };
}

test('pro.renew: off, nothing is charged or asked', async () => {
  const { deps, calls } = renewDeps({
    deps: { switchOn: async (key) => key !== 'pro_auto_renew' },
  });
  assert.equal(await handleProRenew(deps), 'skipped');
  assert.equal(calls.length, 0);
});

test('pro.renew: live payments held, no new charge (held), lost answers still asked; no catch-up read', async () => {
  const { deps, calls, asked } = renewDeps({ held: true });
  assert.equal(await handleProRenew(deps), 'held');
  assert.equal(calls.length, 1, 'only providers that charge saved cards');
  assert.equal(calls[0].held, true);
  assert.deepEqual(calls[0].holds, []);
  assert.equal(calls[0].providerName, 'bachs');
  assert.equal(asked.length, 0);
});

// Coordinator ruling (review item 3): only a month still in its grace is caught up, so the holds read
// reach back a week: a page's grace (3 days, PRO_GRACE_DAYS) and its last day, with room.
test('pro.renew: live payments on, the last week of holds is read for catching up', async () => {
  const hold = {
    from: new Date('2026-12-10T00:00:00Z'),
    to: new Date('2026-12-12T00:00:00Z'),
  };
  const { deps, calls, asked } = renewDeps({ holds: [hold] });
  assert.equal(await handleProRenew(deps), 'renewed');
  assert.deepEqual(asked, [
    {
      since: new Date('2026-12-07T12:00:00Z'),
      now: new Date('2026-12-14T12:00:00Z'),
    },
  ]);
  assert.equal(calls[0].held, false);
  assert.deepEqual(calls[0].holds, [hold]);
});

// Review item 7: the behaviour, not the source. The switch read the job uses (featureOn) against a
// database that throws, with nothing read before, reads closed: the job is held and charges nothing new.
test('pro.renew: a failed read of the hold reads closed, so nothing new is charged', async () => {
  resetFeatureSwitchMemory();
  const down = {
    select: () => ({
      from: () => Promise.reject(new Error('connection refused')),
    }),
  };
  assert.equal(await featureOn(down, 'live_payments'), false);
  const { deps, calls, asked } = renewDeps({
    deps: {
      // Auto-renew kept on, so only the hold's read decides.
      switchOn: async (key) =>
        key === 'pro_auto_renew' ? true : featureOn(down, key),
    },
  });
  assert.equal(await handleProRenew(deps), 'held');
  assert.equal(calls[0].held, true);
  assert.equal(asked.length, 0);
  resetFeatureSwitchMemory();
});

// ---- Business Pro (plan 2026-11-14, Task B2) ----

test('Business Pro ending refreshes /b/<slug> and tells the business’s people, no page', async () => {
  const slugs = [];
  const published = [];
  await handleProExpire({
    db: {},
    sealing,
    now: () => new Date('2026-12-22T09:00:00Z'),
    revalidate: async () => assert.fail('no page changed'),
    revalidateBusiness: async (slug) => slugs.push(slug),
    publishLive: async (messages) => published.push(...messages),
    audience: async (_db, { businessId }) => [`${businessId}-owner`],
    expire: async () => ({
      moved: 2,
      changed: [],
      organisationChanges: [],
      businessChanges: [
        { businessId: 'b1', slug: 'yellow-chilli', plan: 'free' },
        { businessId: 'b2', slug: 'nok', plan: 'pro' },
      ],
    }),
  });
  assert.deepEqual(slugs, ['yellow-chilli', 'nok']);
  assert.deepEqual(published, [
    { to: { user: 'b1-owner' }, type: 'business.changed' },
    { to: { user: 'b2-owner' }, type: 'business.changed' },
  ]);
});

test('the business revalidator posts the slug as the web route takes it', async () => {
  const { workerBusinessRevalidator } = await import('../dist/revalidate.js');
  assert.equal(
    workerBusinessRevalidator({ WEB_ORIGIN: 'https://usetipme.xyz' }),
    null,
  );
  const sent = [];
  const revalidate = workerBusinessRevalidator(
    {
      WEB_ORIGIN: 'https://usetipme.xyz',
      WEB_REVALIDATE_SECRET: 'test-secret',
    },
    {
      fetchImpl: async (_url, init) => {
        sent.push(JSON.parse(init.body));
        return new Response('{}', { status: 200 });
      },
    },
  );
  await revalidate('yellow-chilli');
  await revalidate('');
  assert.deepEqual(sent, [
    { business: 'yellow-chilli', secret: 'test-secret' },
  ]);
});

test('businesses renew only with auto-renew on; any buying switch off, or a hold, charges nothing new', async () => {
  const run = async (off) => {
    const { deps, calls } = renewDeps({
      deps: { switchOn: async (key) => key !== off },
    });
    return { outcome: await handleBusinessProRenew(deps), calls };
  };
  assert.deepEqual(await run('pro_auto_renew'), {
    outcome: 'skipped',
    calls: [],
  });
  // Buying switched off: not even a lost answer is asked again (review of PR #564).
  for (const key of [
    'business',
    'business_pro',
    'pro_billing',
    'business_pro_billing',
  ])
    assert.deepEqual(await run(key), { outcome: 'skipped', calls: [] }, key);
  const hold = await run('live_payments');
  assert.equal(hold.outcome, 'held');
  assert.equal(hold.calls[0].held, true);
  const { outcome, calls } = await run(null);
  assert.equal(outcome, 'renewed');
  assert.equal(calls[0].held, false);
});

test('business reminders go only while Business Pro can be bought', async () => {
  const seen = [];
  const run = (off) =>
    handleBusinessProReminders({
      db: {},
      sealing,
      now: () => new Date(),
      switchOn: async (key) => key !== off,
      remind: async (_db, input) => {
        seen.push(input.autoRenewOn);
        return { queued: 1 };
      },
    });
  assert.equal(await run('business_pro_billing'), 'skipped');
  assert.equal(await run('pro_billing'), 'skipped');
  assert.equal(await run('pro_auto_renew'), 'reminded');
  assert.equal(await run(null), 'reminded');
  assert.deepEqual(seen, [false, true]);
});

// Review of PR #564.
test('Business Pro: with any buying switch off nothing is charged or asked again; a live hold still asks', async () => {
  for (const [off, calledTimes] of [
    ['business_pro_billing', 0],
    ['pro_billing', 0],
    ['live_payments', 1],
  ]) {
    const { deps, calls } = renewDeps({
      deps: { switchOn: async (key) => key !== off },
    });
    await handleBusinessProRenew(deps);
    assert.equal(calls.length, calledTimes, off);
  }
});

test('the sweeps get checks that read the switches again, and a clock', async () => {
  for (const [handle, forRetry] of [
    [handleProRenew, ['pro_auto_renew']],
    [handleBusinessProRenew, ['pro_auto_renew', 'business_pro_billing']],
  ]) {
    let off = null;
    const { deps, calls } = renewDeps({
      deps: { switchOn: async (key) => key !== off },
    });
    await handle(deps);
    const [{ mayCharge, mayRetry, clock }] = calls;
    assert.equal(clock().toISOString(), '2026-12-14T12:00:00.000Z');
    assert.equal(await mayCharge(), true);
    assert.equal(await mayRetry(), true);
    for (const key of forRetry) {
      off = key;
      assert.equal(await mayCharge(), false, key);
      assert.equal(await mayRetry(), false, key);
    }
    off = 'live_payments';
    assert.equal(await mayCharge(), false);
    assert.equal(await mayRetry(), true);
  }
});

test('a personal Pro failure never stops the business half, and is still reported', async () => {
  let ran = 0;
  const personal = new Error('personal');
  const business = async () => {
    ran += 1;
  };
  await assert.rejects(
    bothHalves(async () => {
      throw personal;
    }, business),
    personal,
  );
  assert.equal(ran, 1);
  assert.equal(await bothHalves(async () => 'renewed', business), 'renewed');
  await assert.rejects(
    bothHalves(
      async () => 'renewed',
      async () => {
        throw new Error('business');
      },
    ),
    /business/,
  );
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  assert.equal(source.match(/await bothHalves\(/g)?.length, 3);
});

// ---- Business Free's limits after Business Pro (owner, 24 Dec 2026) ----

test('the free limits sweep refreshes and signals what changed, and says whether the switch is on', async () => {
  const pages = [];
  const published = [];
  const seen = [];
  const run = (read, changed = []) =>
    handleBusinessFreeLimits({
      db: {},
      sealing,
      now: () => new Date('2026-12-24T09:00:00Z'),
      revalidateBusiness: async (slug) => pages.push(slug),
      publishLive: async (messages) => published.push(...messages),
      audience: async (_db, { businessId }) => [`${businessId}-owner`],
      read,
      sweep: async (_db, input) => {
        seen.push(input.on);
        return { changed };
      },
    });
  const b1 = [{ businessId: 'b1', slug: 'mama-put' }];
  assert.equal(
    await run(async () => ({ business: true, on: true }), b1),
    'swept',
  );
  assert.deepEqual(pages, ['mama-put']);
  assert.deepEqual(published, [
    { to: { user: 'b1-owner' }, type: 'business.changed' },
  ]);
  assert.equal(await run(async () => ({ business: true, on: false })), 'swept');
  assert.equal(
    await run(async () => ({ business: false, on: true })),
    'skipped',
  );
  // Unreadable is not off: nothing is swept, and the job reports it.
  await assert.rejects(
    run(async () => {
      throw new Error('unreachable');
    }),
    /unreachable/,
  );
  assert.deepEqual(seen, [true, false]);
});

// Pro sold in the phone app (ADR-0019): the stores are asked again every minute about what is due.
test('Pro from the phone’s stores: each changed page is refreshed and told; one that can’t be told holds up nothing', async () => {
  const revalidated = [];
  const published = [];
  const logged = [];
  let asked;
  const readers = { apple: { store: 'apple' }, google: null };
  const outcome = await handleStorePro({
    db: {},
    sealing,
    now: () => new Date('2026-12-28T09:00:00Z'),
    readers,
    revalidate: async (handle) => {
      revalidated.push(handle);
      if (handle === 'ada') throw new Error('web is down');
    },
    publishLive: async (messages) => published.push(...messages),
    log: (entry) => logged.push(entry),
    sync: async (_db, input) => {
      asked = input;
      return {
        read: 3,
        failed: 1,
        changed: [
          { profileId: 'p1', handleLower: 'ada', plan: 'free' },
          { profileId: 'p2', handleLower: 'tobi', plan: 'pro' },
        ],
      };
    },
  });
  assert.equal(outcome, 'swept');
  assert.equal(asked.readers, readers);
  assert.deepEqual(asked.now, new Date('2026-12-28T09:00:00Z'));
  assert.deepEqual(revalidated, ['ada', 'tobi']);
  assert.deepEqual(published, [
    { to: { profile: 'p1' }, type: 'profile.changed' },
    { to: { profile: 'p2' }, type: 'profile.changed' },
  ]);
  assert.deepEqual(logged, [
    { event: 'pro.store_swept', read: 3, failed: 1, changed: 2 },
  ]);
});

test('nothing due with the stores: nothing said, nothing logged', async () => {
  const published = [];
  const logged = [];
  await handleStorePro({
    db: {},
    sealing,
    now: () => new Date(),
    readers: { apple: null, google: null },
    revalidate: null,
    publishLive: async (messages) => published.push(...messages),
    log: (entry) => logged.push(entry),
    sync: async () => ({ read: 0, failed: 0, changed: [] }),
  });
  assert.deepEqual(published, []);
  assert.deepEqual(logged, []);
});

test('the stores are asked in the job that runs every minute', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /handleStorePro\(\{/);
  assert.match(source, /storeReaders\(config\)/);
});
