import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  campaignFull,
  campaignsLine,
  cells,
  placesUsed,
  weekBars,
  weekWords,
} from '../src/lib/redesign-campaigns.ts';

test('a place shows its numbers, grouped; a null is said in words, never as 0', () => {
  assert.deepEqual(
    cells({ visits: 1234567, tips: 1200, receivedNetMinor: '500000' }),
    { visits: '1,234,567', tips: '1,200', keptMinor: '500000' },
  );
  assert.deepEqual(cells({ visits: null, tips: 0, receivedNetMinor: '0' }), {
    visits: null,
    tips: '0',
    keptMinor: '0',
  });
  assert.deepEqual(cells({ visits: 4, tips: null, receivedNetMinor: null }), {
    visits: '4',
    tips: null,
    keptMinor: null,
  });
});

test('places used', () => {
  assert.equal(placesUsed(0, 1), '0 of 1 place used');
  assert.equal(placesUsed(4, 20), '4 of 20 places used');
});

test('no room says why, and offers Pro only to a Free page', () => {
  assert.equal(campaignFull({ used: 3, limit: 20, pro: true }), null);
  assert.deepEqual(campaignFull({ used: 20, limit: 20, pro: true }), {
    title: 'All 20 places are used',
    words: 'Stop one to make another.',
    pro: false,
  });
  // After Pro ends a page can hold more than Free allows.
  assert.deepEqual(campaignFull({ used: 4, limit: 1, pro: false }), {
    title: 'Free pages have 1 campaign',
    words: 'Stop it to make another, or get up to 20 with Pro.',
    pro: true,
  });
});

const weeks = [
  { from: '2026-11-02', tips: 6, receivedNetMinor: '1' },
  { from: '2026-11-09', tips: null, receivedNetMinor: null },
  { from: '2026-11-16', tips: 0, receivedNetMinor: '0' },
];

test('tips each week: the tallest week leads, a small one is never told', () => {
  assert.deepEqual(weekBars(weeks), [
    { key: '2026-11-02', label: '2 Nov', scale: 1, best: true },
    { key: '2026-11-09', label: '9 Nov', scale: 0, best: false },
    { key: '2026-11-16', label: '16 Nov', scale: 0, best: false },
  ]);
  assert.equal(
    weekWords(weeks),
    'Tips each week: week of 2 Nov 6, week of 9 Nov fewer than 3, week of 16 Nov 0',
  );
});

test('only the last eight weeks are drawn', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    from: `2026-0${1 + Math.floor(i / 4)}-0${1 + (i % 4)}`,
    tips: i,
    receivedNetMinor: '0',
  }));
  assert.equal(weekBars(many).length, 8);
  assert.equal(weekBars(many).at(-1).best, true);
});

test('Settings says how many are running, and never counts a stopped one', () => {
  const running = { stoppedAt: null };
  const stopped = { stoppedAt: '2026-12-01T09:00:00Z' };
  assert.equal(campaignsLine([]), 'None yet');
  assert.equal(campaignsLine([running]), '1 running');
  assert.equal(campaignsLine([running, stopped, running]), '2 running');
  assert.equal(campaignsLine([stopped]), 'None running');
});
