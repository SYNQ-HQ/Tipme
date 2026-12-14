import assert from 'node:assert/strict';
import { test } from 'node:test';
import { savingsOrNull } from '../dist/pro/pro-savings-wire.js';

// GET /v1/me/pro's savings (owner, 13 Dec 2026): the server's number in the contract's shape, null
// when no tip counts, and null (logged) when the read fails, so the plan read still answers.

const result = (over = {}) => ({
  basis: 'free',
  savedMinor: 20_000n,
  counted: 2,
  leftOut: 1,
  from: '2026-09-21',
  to: '2026-12-13',
  ...over,
});
const quiet = { warn() {} };

test('a counted saving goes out as kobo digits with its window and counts', async () => {
  assert.deepEqual(await savingsOrNull(Promise.resolve(result()), quiet), {
    amountMinor: '20000',
    currency: 'NGN',
    from: '2026-09-21',
    to: '2026-12-13',
    counted: 2,
    leftOut: 1,
  });
});

test('nothing counted is null', async () => {
  assert.equal(
    await savingsOrNull(
      Promise.resolve(result({ counted: 0, savedMinor: 0n })),
      quiet,
    ),
    null,
  );
});

test('a failed read is null and logged, never thrown', async () => {
  const logged = [];
  const answer = await savingsOrNull(
    Promise.reject(new Error('connection reset')),
    { warn: (entry) => logged.push(entry) },
  );
  assert.equal(answer, null);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].event, 'pro.savings_failed');
});
