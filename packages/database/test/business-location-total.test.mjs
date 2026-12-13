import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locationTotal } from '../dist/index.js';

// The owner's decision of 13 Dec 2026 (replacing Q5): a location's naira total for the week, only
// when at least 3 tips were paid there, and never when it would give one person's amount away by
// subtraction from the amounts shown next to it (coordinator's ruling).

test('under 3 tips the total is "fewer than 3", never naira', () => {
  for (const tips of [0, 1, 2])
    assert.deepEqual(
      locationTotal({ tips, netMinor: 300000n, unshown: 3 }),
      { fewerThan: 3 },
      `${tips} tips`,
    );
});

test('3 tips or more, shared by two or more people not shown: the total in naira', () => {
  assert.deepEqual(locationTotal({ tips: 3, netMinor: 570000n, unshown: 2 }), {
    totalMinor: '570000',
  });
  assert.deepEqual(locationTotal({ tips: 11, netMinor: 1n, unshown: 3 }), {
    totalMinor: '1',
  });
});

test('everyone shown: the total is only the sum of what shows, so it shows', () => {
  assert.deepEqual(locationTotal({ tips: 5, netMinor: 950000n, unshown: 0 }), {
    totalMinor: '950000',
  });
});

test('exactly one person not shown: the total minus the amounts shown is theirs, so it is withheld', () => {
  assert.deepEqual(locationTotal({ tips: 9, netMinor: 950000n, unshown: 1 }), {
    hidden: true,
  });
  // A single person with every tip of the week: the total is their amount.
  assert.deepEqual(locationTotal({ tips: 3, netMinor: 570000n, unshown: 1 }), {
    hidden: true,
  });
});
