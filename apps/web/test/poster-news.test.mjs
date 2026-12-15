import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newsDate, newsHead, newsTag } from '../src/lib/poster-news.ts';

// The poster What's new's words (plan 2026-12-13-dashboard-small-screens-1, Task 2).

const entry = (over = {}) => ({
  number: 1,
  line: 'Your tips hang on ropes',
  pro: false,
  liveOn: '2026-12-12',
  liveAt: '2026-12-12T09:00:00.000Z',
  ...over,
});

test('newsDate: the day as the reference writes it', () => {
  assert.equal(newsDate('2026-12-12'), '12 December 2026');
  assert.equal(newsDate('2026-11-02'), '2 November 2026');
});

test('newsTag: Pro for a Pro entry, else New', () => {
  assert.equal(newsTag({ pro: true }), 'Pro');
  assert.equal(newsTag({ pro: false }), 'New');
});

test('newsHead: nothing for no entries', () => {
  assert.equal(newsHead([]), null);
});

test('newsHead: the newest entry’s date and line, and the count', () => {
  const head = newsHead([
    entry(),
    entry({ number: 2, line: 'Older', liveOn: '2026-11-02' }),
  ]);
  assert.deepEqual(head, {
    chip: '12 December 2026',
    count: 2,
    newest: 'Your tips hang on ropes',
  });
});
