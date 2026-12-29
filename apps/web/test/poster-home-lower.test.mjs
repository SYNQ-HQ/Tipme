import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  dayBars,
  momentCopy,
  rowTag,
  rowWhen,
  showNumbers,
  barName,
} from '../src/lib/poster-home-lower.ts';

// The lower half of the poster Home (plan 2026-12-12-dashboard-home-fidelity, Tasks 10–12).

test('showNumbers: every Home but the first day shows its numbers, a reset one too', () => {
  assert.equal(showNumbers('reset'), true);
  assert.equal(showNumbers('none'), true);
  assert.equal(showNumbers('first-day'), false);
});

/** Seven Lagos days ending on `last`, with the given kept amounts. */
const week = (last, values) =>
  values.map((netMinor, i) => {
    const day = new Date(`${last}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() - (values.length - 1 - i));
    return { date: day.toISOString().slice(0, 10), netMinor: String(netMinor) };
  });

test('dayBars: weekday labels ending Today, one best bar, a sliver for nothing', () => {
  // Friday 11 Dec 2026, 10:00 in Lagos.
  const now = new Date('2026-12-11T09:00:00Z');
  const bars = dayBars(
    week('2026-12-11', [0, 500000, 600000, 0, 100000, 300000, 50000]),
    now,
  );
  assert.deepEqual(
    bars.map((bar) => bar.label),
    ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Today'],
  );
  assert.deepEqual(
    bars.map((bar) => bar.best),
    [false, false, true, false, false, false, false],
  );
  assert.equal(bars[0].scale, 0.02);
  assert.equal(bars[2].scale, 1);
  assert.equal(bars[1].scale, 500000 / 600000);
  assert.equal(bars[6].minor, '50000');
});

test('dayBars: a tie keeps the first best; all zero has no best', () => {
  const now = new Date('2026-12-11T09:00:00Z');
  const tied = dayBars(week('2026-12-11', [0, 7, 7, 0, 0, 0, 0]), now);
  assert.deepEqual(
    tied.map((bar) => bar.best),
    [false, true, false, false, false, false, false],
  );
  const none = dayBars(week('2026-12-11', [0, 0, 0, 0, 0, 0, 0]), now);
  assert.ok(none.every((bar) => !bar.best && bar.scale === 0.02));
});

test('dayBars: the last day is Today only when it is today in Lagos', () => {
  // 23:30 UTC on 10 Dec is 00:30 on 11 Dec in Lagos.
  const bars = dayBars(
    week('2026-12-11', [1, 1, 1, 1, 1, 1, 1]),
    new Date('2026-12-10T23:30:00Z'),
  );
  assert.equal(bars[6].label, 'Today');
  const stale = dayBars(
    week('2026-12-10', [1, 1, 1, 1, 1, 1, 1]),
    new Date('2026-12-11T09:00:00Z'),
  );
  assert.equal(stale[6].label, 'Thu');
});

test('rowTag: paid green, waiting amber, failed red; a confirming tip says Checking', () => {
  assert.deepEqual(rowTag({ kind: 'tip', state: 'paid' }), {
    text: 'Paid',
    tone: 'ok',
  });
  assert.deepEqual(rowTag({ kind: 'tip', state: 'confirming' }), {
    text: 'Checking',
    tone: 'warn',
  });
  assert.deepEqual(rowTag({ kind: 'withdrawal', state: 'in_review' }), {
    text: 'Being checked by our payment partner',
    tone: 'warn',
  });
  assert.deepEqual(rowTag({ kind: 'withdrawal', state: 'sent' }), {
    text: 'Sent',
    tone: 'ok',
  });
  assert.equal(rowTag({ kind: 'withdrawal', state: 'failed' }).tone, 'bad');
  assert.equal(rowTag({ kind: 'tip', state: 'reversed' }).tone, 'bad');
  assert.deepEqual(rowTag({ kind: 'tip', state: 'odd' }), {
    text: 'odd',
    tone: 'k',
  });
});

test("rowWhen: the reference's words, in Lagos", () => {
  const now = new Date('2026-12-11T14:00:00Z'); // 15:00 in Lagos
  assert.equal(rowWhen('2026-12-11T13:59:30Z', now), 'Just now');
  assert.equal(rowWhen('2026-12-11T13:48:00Z', now), '12 min ago');
  assert.equal(rowWhen('2026-12-11T08:05:00Z', now), 'Today, 09:05');
  assert.equal(rowWhen('2026-12-10T17:30:00Z', now), 'Yesterday, 18:30');
  assert.equal(rowWhen('2026-12-05T17:20:00Z', now), '5 Dec, 18:20');
  // 23:30 UTC on 10 Dec is 00:30 on 11 Dec in Lagos: today, not yesterday.
  assert.equal(rowWhen('2026-12-10T23:30:00Z', now), 'Today, 00:30');
});

test('momentCopy: the first-tip line only for a new account; nothing false while unread', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  const first = {
    id: null,
    title: 'Your first tip will be a moment worth keeping.',
    shared: false,
  };
  // A new account (no tips): the reference's STATE.fresh line, loaded or not.
  assert.deepEqual(momentCopy(null, now, true), first);
  assert.deepEqual(momentCopy([], now, true), first);
  // An account with tips: nothing while the read is loading or failed (review I-1)...
  assert.deepEqual(momentCopy(null, now, false), {
    id: null,
    title: null,
    shared: false,
  });
  // ...and, read with no moment yet, never the first-tip line.
  assert.deepEqual(momentCopy([], now, false), {
    id: null,
    title: 'Your next milestone will be a moment worth keeping.',
    shared: false,
  });
  const moment = (sharedAt) => ({
    id: 'm1',
    key: 'milestone.1',
    kind: 'milestone',
    title: 'Your first tip!',
    sharedAt,
    createdAt: '2026-12-01T12:00:00Z',
  });
  assert.deepEqual(momentCopy([moment('2026-12-09T12:00:00Z')], now, false), {
    id: 'm1',
    title: 'Your first tip!',
    shared: true,
  });
  assert.equal(
    momentCopy([moment('2026-11-22T12:00:00Z')], now, false).shared,
    false,
  );
  assert.equal(momentCopy([moment(null)], now, false).shared, false);
});

test('the state words live in one place, shared by the Tips list and the poster (review I-5)', async () => {
  const { ACTIVITY_STATE_TEXT } = await import('../src/lib/activity-words.ts');
  assert.equal(
    ACTIVITY_STATE_TEXT.in_review,
    'Being checked by our payment partner',
  );
  const read = (path) =>
    readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  for (const path of [
    'components/dashboard/activity-list.tsx',
    'lib/poster-home-lower.ts',
  ]) {
    const source = read(path);
    assert.match(source, /activity-words/, path);
    assert.doesNotMatch(source, /in_review:\s*'/, path);
  }
});

test('a bar is named by the words under it, so voice control can press what it reads', () => {
  const bar = { minor: '0', scale: 1, best: false };
  assert.equal(barName({ ...bar, label: 'Today' }), 'Today');
  assert.equal(barName({ ...bar, label: 'Mon', name: 'Monday' }), 'Monday');
  assert.equal(
    barName({ ...bar, label: 'This wk', name: 'Week of 28 Dec, so far' }),
    'This wk, Week of 28 Dec, so far',
  );
});
