import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeAmounts, weekCuts, weekTotal } from '../dist/index.js';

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

// Place money (owner, 13 Dec 2026, "build it this way"): a place's naira shows only with 3 tips
// there, nobody given away there, and never so that the business total minus the places shown
// works out the places hidden.
const place = (
  id,
  tips,
  unshown = ['p1', 'p2'],
  net = BigInt(tips) * 1900n,
) => ({
  id,
  tips,
  net,
  unshown: new Set(tips === 0 ? [] : unshown),
});
const shownIds = (amounts) =>
  [...amounts].filter(([, a]) => 'totalMinor' in a).map(([id]) => id);

test('placeAmounts: each place passing alone, nothing hidden, every place shows', () => {
  const amounts = placeAmounts(true, [place('a', 3), place('b', 5)]);
  assert.deepEqual(amounts.get('a'), { totalMinor: '5700' });
  assert.deepEqual(amounts.get('b'), { totalMinor: '9500' });
});

test('placeAmounts: two places, one quiet: the other would be the business total, so both hide', () => {
  const amounts = placeAmounts(true, [place('a', 6), place('q', 0)]);
  assert.deepEqual(shownIds(amounts), []);
  assert.deepEqual(amounts.get('a'), { hidden: true });
  assert.deepEqual(amounts.get('q'), { hidden: true });
});

test('placeAmounts: three places, one quiet: the quiet one and the next-smallest hide', () => {
  const amounts = placeAmounts(true, [
    place('big', 9),
    place('q', 0),
    place('small', 4),
  ]);
  assert.deepEqual(shownIds(amounts), ['big']);
  assert.deepEqual(amounts.get('small'), { hidden: true });
  assert.deepEqual(amounts.get('q'), { hidden: true });
});

test('placeAmounts: a hidden pair under 3 tips between them hides the next-smallest too', () => {
  const amounts = placeAmounts(true, [
    place('a', 1),
    place('b', 1),
    place('c', 5),
    place('d', 8),
  ]);
  assert.deepEqual(shownIds(amounts), ['d']);
});

test('placeAmounts: a hidden group whose rest is one person hides the next-smallest too', () => {
  // a and b hidden on their own (one unshown person each, the same person): together still one.
  const amounts = placeAmounts(true, [
    place('a', 3, ['kemi']),
    place('b', 4, ['kemi']),
    place('c', 5),
    place('d', 9),
  ]);
  assert.deepEqual(shownIds(amounts), ['d']);
});

test('placeAmounts: the business total hidden: every place hidden', () => {
  const amounts = placeAmounts(false, [place('a', 6), place('b', 7)]);
  assert.deepEqual(shownIds(amounts), []);
});

test('placeAmounts: a place with one person unshown hides, with the next-smallest', () => {
  const amounts = placeAmounts(true, [
    place('a', 5, ['kemi']),
    place('b', 6),
    place('c', 9),
  ]);
  assert.deepEqual(shownIds(amounts), ['c']);
});

// Once a day (owner, 28 Dec 2026): what each day added is held to the same rules, so comparing two
// days gives no place's single tip or person away.
const steps = (...days) => ({
  steps: days.map(([tips, unshown = ['p1', 'p2']]) => ({
    tips,
    unshown: new Set(tips === 0 ? [] : unshown),
  })),
});

test('placeAmounts: a place whose day added one tip hides, with the next-smallest', () => {
  const amounts = placeAmounts(true, [
    { ...place('a', 6), ...steps([5], [1, ['p1']]) },
    { ...place('b', 9), ...steps([5], [4]) },
    { ...place('c', 12), ...steps([6], [6]) },
  ]);
  assert.deepEqual(shownIds(amounts), ['c']);
});

test('placeAmounts: a day that added nothing at a place gives nothing away', () => {
  const amounts = placeAmounts(true, [
    { ...place('a', 6), ...steps([6], [0]) },
    { ...place('b', 9), ...steps([5], [4]) },
  ]);
  assert.deepEqual(shownIds(amounts), ['a', 'b']);
});

test('placeAmounts: a person who keeps amounts private can’t be the only one, even with someone too quiet to show', () => {
  const kept = (tips, keep) => ({
    ...place('a', tips, ['kemi', 'femi']),
    private: new Set(keep),
  });
  assert.deepEqual(shownIds(placeAmounts(true, [kept(6, ['kemi'])])), []);
  assert.deepEqual(shownIds(placeAmounts(true, [kept(6, ['kemi', 'femi'])])), [
    'a',
  ]);
});

test('weekCuts: each Lagos midnight that has passed, and the end of a finished week', () => {
  const range = {
    from: new Date('2026-10-11T23:00:00Z'),
    to: new Date('2026-10-18T23:00:00Z'),
  };
  const cuts = (now) =>
    weekCuts(range, new Date(now)).map((at) => at.toISOString());
  assert.deepEqual(cuts('2026-10-12T22:59:59Z'), []);
  assert.deepEqual(cuts('2026-10-14T08:00:00Z'), [
    '2026-10-12T23:00:00.000Z',
    '2026-10-13T23:00:00.000Z',
  ]);
  assert.equal(cuts('2026-12-28T00:00:00Z').length, 7);
  assert.equal(cuts('2026-12-28T00:00:00Z').at(-1), '2026-10-18T23:00:00.000Z');
});
