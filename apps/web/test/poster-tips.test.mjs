import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import {
  posterTipsPhase,
  readRopeMode,
  ROPE_KEY,
  stampLine,
  tapeNotes,
  tipCountWord,
  tipsChips,
  tipsSentence,
  writeRopeMode,
} from '../src/lib/poster-tips.ts';

// The poster Tips (plan 2026-12-13-dashboard-tips-fidelity, Task 1): which part of the screen
// shows, from what today's list read says.

const base = { failed: false, items: [{}], filter: 'all', searched: '' };

test('posterTipsPhase: failed wins over everything', () => {
  assert.equal(
    posterTipsPhase({ ...base, failed: true, items: null }),
    'failed',
  );
  assert.equal(posterTipsPhase({ ...base, failed: true }), 'failed');
});

test('posterTipsPhase: no read yet is loading', () => {
  assert.equal(posterTipsPhase({ ...base, items: null }), 'loading');
});

test('posterTipsPhase: no tip at all is none', () => {
  assert.equal(posterTipsPhase({ ...base, items: [] }), 'none');
});

test('posterTipsPhase: a search with no rows is nomatch, never none', () => {
  assert.equal(
    posterTipsPhase({ ...base, items: [], searched: 'ada' }),
    'nomatch',
  );
});

test('posterTipsPhase: a filter with no rows is nomatch', () => {
  for (const filter of ['notes', 'confirming'])
    assert.equal(posterTipsPhase({ ...base, items: [], filter }), 'nomatch');
});

test('posterTipsPhase: the anonymous filter with no rows is nomatch', () => {
  assert.equal(
    posterTipsPhase({ ...base, items: [], filter: 'anonymous' }),
    'nomatch',
  );
});

test('posterTipsPhase: rows are a list', () => {
  assert.equal(posterTipsPhase(base), 'list');
  assert.equal(
    posterTipsPhase({ ...base, filter: 'anonymous', searched: 'x' }),
    'list',
  );
});

/** Every .ts/.tsx file under `dir`, as a path relative to src/. */
function sources(dir, base = '') {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const url = new URL(entry, dir);
    if (statSync(url).isDirectory())
      out.push(...sources(new URL(`${entry}/`, dir), `${base}${entry}/`));
    else if (/\.tsx?$/.test(entry)) out.push(`${base}${entry}`);
  }
  return out;
}

test('the list read (`/v1/me/tips?`) is written in use-tips.ts only', () => {
  const found = [];
  for (const dir of [
    'app/dashboard/tips/',
    'components/dashboard-poster/tips/',
  ])
    for (const file of sources(new URL(`../src/${dir}`, import.meta.url), dir))
      if (
        readFileSync(
          new URL(`../src/${file}`, import.meta.url),
          'utf8',
        ).includes('`/v1/me/tips?')
      )
        found.push(file);
  assert.deepEqual(found, ['app/dashboard/tips/use-tips.ts']);
});

test('tipsSentence: a new account is told to share its link', () => {
  assert.deepEqual(
    tipsSentence({ allCount: 0, withNoteCount: 0, keepPercent: 95 }),
    {
      lead: 'Share your link. Your ',
      em: 'first tip',
      tail: ' lands right here.',
    },
  );
});

test('tipsSentence: notes and what is kept', () => {
  assert.deepEqual(
    tipsSentence({ allCount: 3, withNoteCount: 1, keepPercent: 95 }),
    {
      lead: '',
      em: '1',
      tail: ' came with a note. You keep 95% of every one.',
    },
  );
});

test('tipsSentence: an unread fee drops the second sentence, never guesses', () => {
  assert.equal(
    tipsSentence({ allCount: 3, withNoteCount: 0, keepPercent: null }).tail,
    ' came with a note.',
  );
});

test('tipCountWord and stampLine say 1 tip, N tips', () => {
  assert.equal(tipCountWord(1), 'tip');
  assert.equal(tipCountWord(0), 'tips');
  assert.equal(tipCountWord(2), 'tips');
  assert.equal(stampLine(1), '1 tip');
  assert.equal(stampLine(0), '0 tips');
  assert.equal(stampLine(12), '12 tips');
});

const row = (tipId, note, supporterLabel = 'Ada') => ({
  tipId,
  note,
  supporterLabel,
});

test('tapeNotes: only rows with a note, in order, anonymous named; flagged (null) rows never reach it', () => {
  const rows = [
    row('a', 'Thanks'),
    row('b', null),
    row('c', 'Lovely', null),
    row('d', ''),
  ];
  assert.deepEqual(tapeNotes(rows), [
    { id: 'a', note: 'Thanks', who: 'Ada' },
    { id: 'c', note: 'Lovely', who: 'Anonymous' },
  ]);
});

test('tapeNotes: at most max (10)', () => {
  const rows = Array.from({ length: 14 }, (_, i) => row(`t${i}`, `n${i}`));
  assert.equal(tapeNotes(rows).length, 10);
  assert.equal(tapeNotes(rows, 3).length, 3);
});

const totals = {
  allCount: 5,
  withNoteCount: 2,
  anonymousCount: 1,
  confirmingCount: 0,
};

test('tipsChips: order, labels and counts', () => {
  assert.deepEqual(tipsChips(totals), [
    { value: 'all', label: 'All', count: 5 },
    { value: 'notes', label: 'With a note', count: 2 },
    { value: 'anonymous', label: 'Anonymous', count: 1 },
    { value: 'confirming', label: 'Being checked', count: 0 },
  ]);
});

test('tipsChips: counts are null while the totals load, never 0', () => {
  assert.deepEqual(
    tipsChips(null).map((c) => c.count),
    [null, null, null, null],
  );
});

const store = (initial) => {
  const m = new Map(initial);
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
  };
};

test('readRopeMode: ropes by default, off only when stored off', () => {
  assert.equal(ROPE_KEY, 'tm-tips-ropes');
  assert.equal(readRopeMode(store([])), true);
  assert.equal(readRopeMode(store([[ROPE_KEY, '0']])), false);
  assert.equal(readRopeMode(store([[ROPE_KEY, '1']])), true);
  assert.equal(readRopeMode(null), true);
  assert.equal(
    readRopeMode({
      getItem() {
        throw new Error('blocked');
      },
    }),
    true,
  );
});

test('writeRopeMode keeps the choice', () => {
  const s = store([]);
  writeRopeMode(s, false);
  assert.equal(readRopeMode(s), false);
  writeRopeMode(s, true);
  assert.equal(readRopeMode(s), true);
});
