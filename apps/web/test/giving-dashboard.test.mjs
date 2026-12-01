import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chooseOrganisation,
  giftQuery,
  giftTimelineSteps,
  periodDays,
  periodRange,
  ringSegments,
} from '../src/lib/giving/dashboard-period.ts';

// TipMe Giving, Task 11: the dashboard's period picker, the transactions query and the ring's maths.

test('this week starts on the Lagos Monday; month and quarter on their first day', () => {
  // Friday 27 Nov 2026.
  assert.deepEqual(periodRange('week', '2026-11-27'), {
    from: '2026-11-23',
    to: '2026-11-27',
  });
  // A Sunday belongs to the week that started the Monday before.
  assert.deepEqual(periodRange('week', '2026-11-29'), {
    from: '2026-11-23',
    to: '2026-11-29',
  });
  assert.deepEqual(periodRange('month', '2026-11-27'), {
    from: '2026-11-01',
    to: '2026-11-27',
  });
  assert.deepEqual(periodRange('quarter', '2026-11-27'), {
    from: '2026-10-01',
    to: '2026-11-27',
  });
  assert.deepEqual(periodRange('quarter', '2026-03-31'), {
    from: '2026-01-01',
    to: '2026-03-31',
  });
});

test('a quarter never runs past Free’s 92 days; both ends count', () => {
  assert.equal(periodDays('2026-11-01', '2026-11-30'), 30);
  assert.equal(periodDays('2026-11-02', '2026-11-01'), 0);
  const longest = periodRange('quarter', '2026-12-31');
  assert.equal(periodDays(longest.from, longest.to), 92);
});

test('the transactions query leaves out what is empty', () => {
  assert.equal(giftQuery({}), '');
  assert.equal(
    giftQuery({
      q: ' tmg-7k ',
      status: 'failed',
      categoryId: '',
      cursor: 'c1',
    }),
    '?q=tmg-7k&status=failed&cursor=c1',
  );
});

test('ring segments: shares of the whole, percentages that add up to 100', () => {
  const segments = ringSegments(['3000000', '1000000', '1000000']);
  assert.deepEqual(
    segments.map((s) => s.percent),
    [60, 20, 20],
  );
  assert.equal(segments[0].start, 0);
  assert.equal(segments[1].start, 0.6);
  const odd = ringSegments(['1', '1', '1']);
  assert.equal(
    odd.reduce((sum, s) => sum + s.percent, 0),
    100,
  );
  assert.deepEqual(ringSegments([]), []);
  assert.deepEqual(ringSegments(['0']), [{ start: 0, share: 0, percent: 0 }]);
});

// Fix round 1 (review I1, M6).

test('the timeline says the payment was received only for a successful or refunded gift', () => {
  const timeline = {
    received: '2026-11-27T16:00:00.000Z',
    verified: '2026-11-27T16:01:00.000Z',
  };
  assert.deepEqual(giftTimelineSteps('successful', timeline), [
    { step: 'received', done: true, at: timeline.received },
    { step: 'verified', done: true, at: timeline.verified },
  ]);
  assert.deepEqual(giftTimelineSteps('refunded', timeline), [
    { step: 'received', done: true, at: timeline.received },
    { step: 'verified', done: true, at: timeline.verified },
  ]);
  const unverified = { received: timeline.received, verified: null };
  // Pending: nothing has happened yet; the time is only when the gift was started.
  assert.deepEqual(giftTimelineSteps('pending', unverified), [
    { step: 'received', done: false, at: null },
    { step: 'verified', done: false, at: null },
  ]);
  // Failed: one step that says so, never "received".
  assert.deepEqual(giftTimelineSteps('failed', unverified), [
    { step: 'failed', done: false, at: timeline.received },
  ]);
});

test('a money page is about ?org= when it is the login’s, the first one without it, nothing otherwise', () => {
  const mine = ['org-a', 'org-b'];
  assert.equal(chooseOrganisation('org-b', mine), 'org-b');
  assert.equal(chooseOrganisation(null, mine), 'org-a');
  assert.equal(chooseOrganisation('org-z', mine), null);
  assert.equal(chooseOrganisation(null, []), null);
});
