import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runUnlessRunning } from '../dist/run-lock.js';

/** The two Redis commands the lock uses, in memory (expiry is not modelled). */
function fakeRedis() {
  const values = new Map();
  const renewals = [];
  return {
    values,
    renewals,
    async set(key, value) {
      if (values.has(key)) return null;
      values.set(key, value);
      return 'OK';
    },
    async eval(script, _count, key, token, ms) {
      if (values.get(key) !== token) return 0;
      if (script.includes('pexpire')) renewals.push(Number(ms));
      else values.delete(key);
      return 1;
    },
  };
}

const gate = () => {
  let open;
  const opened = new Promise((resolve) => (open = resolve));
  return { opened, open };
};

test('a run that starts while another is still going is skipped', async () => {
  const redis = fakeRedis();
  const first = gate();
  let ran = 0;
  const slow = runUnlessRunning(redis, { key: 'k', ttlMs: 1000 }, async () => {
    ran += 1;
    await first.opened;
    return 'done';
  });
  await new Promise((resolve) => setImmediate(resolve));
  const overlapping = await runUnlessRunning(
    redis,
    { key: 'k', ttlMs: 1000 },
    async () => {
      ran += 1;
      return 'second';
    },
  );
  assert.deepEqual(overlapping, { ran: false });
  first.open();
  assert.deepEqual(await slow, { ran: true, value: 'done' });
  assert.equal(ran, 1);
  // Finished: the next run goes ahead.
  assert.deepEqual(
    await runUnlessRunning(
      redis,
      { key: 'k', ttlMs: 1000 },
      async () => 'next',
    ),
    { ran: true, value: 'next' },
  );
});

test('the lock is released when the run fails, and the failure is passed on', async () => {
  const redis = fakeRedis();
  await assert.rejects(
    () =>
      runUnlessRunning(redis, { key: 'k', ttlMs: 1000 }, async () => {
        throw new Error('boom');
      }),
    { message: 'boom' },
  );
  assert.equal(redis.values.size, 0);
});

test('a run never releases a lock that someone else holds now', async () => {
  const redis = fakeRedis();
  await runUnlessRunning(redis, { key: 'k', ttlMs: 1000 }, async () => {
    // The lock expired mid-run and another worker took it.
    redis.values.set('k', 'someone-else');
  });
  assert.equal(redis.values.get('k'), 'someone-else');
});

test('different keys do not block each other', async () => {
  const redis = fakeRedis();
  const hold = gate();
  const a = runUnlessRunning(
    redis,
    { key: 'a', ttlMs: 1000 },
    () => hold.opened,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    await runUnlessRunning(redis, { key: 'b', ttlMs: 1000 }, async () => 1),
    { ran: true, value: 1 },
  );
  hold.open();
  await a;
});

test('a run of unknown length keeps its lock while it works, up to a limit', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const redis = fakeRedis();
  const hold = gate();
  const slow = runUnlessRunning(
    redis,
    { key: 'k', ttlMs: 120_000, keepForMs: 600_000 },
    () => hold.opened,
  );
  await new Promise((resolve) => setImmediate(resolve));
  // Kept well before it would lapse...
  const minutes = (n) => {
    for (let i = 0; i < n; i += 1) t.mock.timers.tick(60_000);
  };
  minutes(1);
  assert.deepEqual(redis.renewals, [120_000]);
  minutes(10);
  const kept = redis.renewals.length;
  assert.ok(kept >= 9 && kept <= 10, `${kept} renewals`);
  // ...and past the limit it is left to lapse, so a run that hangs can't stop the job for good.
  minutes(10);
  assert.equal(redis.renewals.length, kept);
  hold.open();
  await slow;
  assert.equal(redis.values.size, 0);
});

test('nothing is renewed once the run has ended', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const redis = fakeRedis();
  await runUnlessRunning(
    redis,
    { key: 'k', ttlMs: 120_000, keepForMs: 600_000 },
    async () => 'done',
  );
  t.mock.timers.tick(300_000);
  assert.deepEqual(redis.renewals, []);
});
