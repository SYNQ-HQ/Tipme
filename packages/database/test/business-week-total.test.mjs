import assert from 'node:assert/strict';
import { test } from 'node:test';
import { weekTotal } from '../dist/index.js';

// The owner's decisions of 13 Dec 2026 (replacing Q5): the business's naira total for the week,
// only when the whole business had at least 3 tips, and never when it would give one person's
// amount away by subtraction from the amounts shown (`unshown`: people with tips that week and no
// amount shown, across the whole business, leavers one each). No place has a naira total.

test('under 3 tips the total is "fewer than 3", never naira', () => {
  for (const tips of [0, 1, 2])
    assert.deepEqual(
      weekTotal({ tips, netMinor: 300000n, unshown: 3 }),
      { fewerThan: 3 },
      `${tips} tips`,
    );
});

test('3 tips or more, shared by two or more people not shown: the total in naira', () => {
  assert.deepEqual(weekTotal({ tips: 3, netMinor: 570000n, unshown: 2 }), {
    totalMinor: '570000',
  });
  assert.deepEqual(weekTotal({ tips: 11, netMinor: 1n, unshown: 3 }), {
    totalMinor: '1',
  });
});

test('everyone shown: the total is only the sum of what shows, so it shows', () => {
  assert.deepEqual(weekTotal({ tips: 5, netMinor: 950000n, unshown: 0 }), {
    totalMinor: '950000',
  });
});

test('exactly one person not shown: the total minus the amounts shown is theirs, so it is withheld', () => {
  assert.deepEqual(weekTotal({ tips: 9, netMinor: 950000n, unshown: 1 }), {
    hidden: true,
  });
  // A single person with every tip of the week: the total is their amount.
  assert.deepEqual(weekTotal({ tips: 3, netMinor: 570000n, unshown: 1 }), {
    hidden: true,
  });
});
