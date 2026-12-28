import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  groupTips,
  shownChips,
  tipsLine,
  tipSteps,
  tipTag,
} from '../src/lib/redesign-tips.ts';
import { isRebuilt } from '../src/lib/dashboard-redesign.ts';

// The redesigned Tips and One tip (approved on the review board, 24 Dec 2026).

// Thursday 24 December 2026, 14:30 in Lagos.
const NOW = Date.parse('2026-12-24T13:30:00.000Z');
const tip = (at, over = {}) => ({
  tipId: at,
  at,
  supporterLabel: 'Ada',
  hasMessage: false,
  note: null,
  grossMinor: '100000',
  netMinor: '95000',
  state: 'paid',
  ...over,
});

test('Tips and a tip’s own link are rebuilt', () => {
  for (const path of [
    '/dashboard/tips',
    '/dashboard/tips/',
    '/dashboard/tips/abc',
  ])
    assert.equal(isRebuilt(path), true, path);
  assert.equal(isRebuilt('/dashboard/tipsy'), false);
});

test('tips are grouped by day, week and month on Lagos time, newest first', () => {
  const groups = groupTips(
    [
      tip('2026-12-24T10:00:00.000Z'),
      // 00:10 on the 24th in Lagos, still the 23rd in UTC.
      tip('2026-12-23T23:10:00.000Z'),
      tip('2026-12-23T10:00:00.000Z'),
      // Monday of this week.
      tip('2026-12-21T09:00:00.000Z'),
      // Sunday: last week, the same month.
      tip('2026-12-20T09:00:00.000Z'),
      tip('2026-11-30T09:00:00.000Z'),
      tip('2025-11-30T09:00:00.000Z'),
    ],
    { now: NOW, complete: true },
  );
  assert.deepEqual(
    groups.map((g) => [g.title, g.tips.length]),
    [
      ['Today', 2],
      ['Yesterday', 1],
      ['Earlier this week', 1],
      ['Earlier in December', 1],
      ['November', 1],
      ['November 2025', 1],
    ],
  );
});

test('a group’s total is what was kept of its paid tips', () => {
  const [today] = groupTips(
    [
      tip('2026-12-24T10:00:00.000Z'),
      tip('2026-12-24T09:00:00.000Z', { netMinor: '1' }),
      tip('2026-12-24T08:00:00.000Z', { state: 'confirming' }),
      tip('2026-12-24T07:00:00.000Z', { state: 'failed' }),
    ],
    { now: NOW, complete: true },
  );
  assert.equal(today.keptMinor, '95001');
});

test('a group that may go on past the last loaded tip shows no total, never a part one', () => {
  const rows = [
    tip('2026-12-24T10:00:00.000Z'),
    tip('2026-12-23T10:00:00.000Z'),
  ];
  const kept = (complete) =>
    groupTips(rows, { now: NOW, complete }).map((g) => g.keptMinor);
  assert.deepEqual(kept(false), ['95000', null]);
  assert.deepEqual(kept(true), ['95000', '95000']);
});

test('a group with nothing paid shows no total', () => {
  const [group] = groupTips(
    [tip('2026-12-24T10:00:00.000Z', { state: 'cancelled' })],
    { now: NOW, complete: true },
  );
  assert.equal(group.keptMinor, null);
});

test('the line under the title counts tips and notes, one or many', () => {
  assert.equal(
    tipsLine({ allCount: 1, withNoteCount: 0 }),
    '1 tip, 0 with a note.',
  );
  assert.equal(
    tipsLine({ allCount: 68, withNoteCount: 41 }),
    '68 tips, 41 with a note.',
  );
});

const totals = (over = {}) => ({
  allCount: 10,
  withNoteCount: 4,
  anonymousCount: 0,
  confirmingCount: 0,
  ...over,
});

test('a filter with nothing in it is left out, unless it is the one chosen', () => {
  const labels = (t, filter) => shownChips(t, filter).map((c) => c.label);
  assert.deepEqual(labels(totals(), 'all'), ['All', 'With a note']);
  assert.deepEqual(labels(totals(), 'confirming'), [
    'All',
    'With a note',
    'Being checked',
  ]);
  assert.deepEqual(
    labels(totals({ anonymousCount: 2, confirmingCount: 1 }), 'all'),
    ['All', 'With a note', 'Anonymous', 'Being checked'],
  );
  // Not known yet: every filter, with no made-up 0.
  assert.deepEqual(
    shownChips(null, 'all').map((c) => c.count),
    [null, null, null, null],
  );
});

test('From abroad is a filter only for someone who has such tips, before Being checked', () => {
  const chips = (t, filter = 'all') =>
    shownChips(t, filter).map((c) => `${c.label} ${c.count}`);
  const some = totals({
    anonymousCount: 2,
    confirmingCount: 1,
    abroadCount: 3,
    hasAbroad: true,
  });
  assert.deepEqual(chips(some), [
    'All 10',
    'With a note 4',
    'Anonymous 2',
    'From abroad 3',
    'Being checked 1',
  ]);
  // None, an older API, or not known yet: nothing about abroad.
  for (const t of [
    totals({ abroadCount: 0, hasAbroad: false }),
    totals(),
    null,
  ])
    assert.ok(!chips(t).some((c) => c.startsWith('From abroad')));
  // Chosen, it stays while the totals are read again.
  assert.ok(chips(null, 'abroad').includes('From abroad null'));
});

test('a tip that isn’t simply paid says so in words', () => {
  assert.equal(tipTag('paid'), null);
  assert.deepEqual(tipTag('confirming'), { text: 'Checking', tone: 'wait' });
  assert.deepEqual(tipTag('failed'), { text: 'Declined', tone: 'bad' });
  assert.deepEqual(tipTag('cancelled'), { text: 'Expired', tone: 'bad' });
});

test('One tip’s steps say how far the money got', () => {
  const steps = (state, reversed = false) =>
    tipSteps(state, reversed).map((s) => [s.label, s.small, s.state]);
  // It arrived: the sheet already says Paid and what was kept (owner, 28 Dec 2026).
  assert.deepEqual(steps('paid'), []);
  assert.deepEqual(steps('confirming'), [
    ['Tip sent', '', 'done'],
    ['Being checked', 'Usually a few minutes', 'next'],
    ['In your balance', 'Once it clears', 'next'],
  ]);
  assert.deepEqual(steps('failed'), [
    ['Tip sent', '', 'done'],
    ['Declined', 'The payment did not go through', 'bad'],
    ['In your balance', 'Nothing was added', 'next'],
  ]);
  assert.deepEqual(steps('cancelled')[1], [
    'Expired',
    'It was not paid in time',
    'bad',
  ]);
  assert.deepEqual(steps('paid', true)[2], [
    'In your balance',
    'Taken back out',
    'next',
  ]);
});
