import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyLimitTyped } from '../src/lib/business/daily-limit.ts';

// Owner, 28 Dec 2026: staff can raise one business's daily withdrawal limit. The server's bounds
// arrive with the business; this only says early, in plain words, what the server would refuse.
const limit = {
  dailyMinor: '200000000',
  usualMinor: '200000000',
  mostMinor: '5000000000',
  own: false,
};

test('an amount in naira becomes kobo for the server', () => {
  for (const typed of ['5000000', '5,000,000', '₦5,000,000', ' 5,000,000 '])
    assert.deepEqual(dailyLimitTyped(typed, limit), { minor: '500000000' });
  assert.deepEqual(dailyLimitTyped('50,000,000', limit), {
    minor: '5000000000',
  });
});

test('what can’t be a limit says why, with the real bounds', () => {
  assert.match(dailyLimitTyped('', limit).problem, /Enter an amount/);
  assert.match(dailyLimitTyped('lots', limit).problem, /Enter an amount/);
  const bounds = /more than ₦2,000,000 and up to ₦50,000,000/;
  assert.match(dailyLimitTyped('1,000,000', limit).problem, bounds);
  assert.match(dailyLimitTyped('2,000,000', limit).problem, bounds);
  assert.match(dailyLimitTyped('50,000,001', limit).problem, bounds);
  assert.match(
    dailyLimitTyped('5,000,000', {
      ...limit,
      dailyMinor: '500000000',
      own: true,
    }).problem,
    /already its limit/,
  );
});
