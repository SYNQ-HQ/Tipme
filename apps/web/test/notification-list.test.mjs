import assert from 'node:assert/strict';
import test from 'node:test';
import { withArrivals } from '../src/lib/notification-list.ts';

const notice = (id, read = false) => ({ id, read });

test('notices that arrive while the list is open go on top, once each', () => {
  const listed = [notice('b', true), notice('a', true)];
  assert.deepEqual(
    withArrivals(listed, [notice('d'), notice('c')]).map((n) => n.id),
    ['d', 'c', 'b', 'a'],
  );
  // Already there: nothing twice, and the row keeps how it was read.
  assert.deepEqual(withArrivals(listed, [notice('b')]), listed);
  assert.equal(withArrivals(listed, []), listed);
});

test('a list still loading, or that failed, stays that way', () => {
  assert.equal(withArrivals(null, [notice('a')]), null);
});
