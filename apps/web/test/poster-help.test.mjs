import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HELP_STAMPS,
  quickAnswers,
  requestTag,
  smallestTipMinor,
} from '../src/lib/poster-help.ts';

// The poster Get help's words (plan 2026-12-13-dashboard-small-screens-1, Task 3; flags S3, S6, S7).

test('HELP_STAMPS: the reference’s four, in order, on the API’s topics', () => {
  assert.deepEqual(
    HELP_STAMPS.map((s) => [s.topic, s.label, s.icon]),
    [
      ['withdrawal', 'A withdrawal', 'withdraw'],
      ['tip', 'A tip', 'tips'],
      ['account', 'My account', 'user2'],
      ['other', 'Something else', 'help'],
    ],
  );
});

test('requestTag: today’s words in the reference’s tones', () => {
  assert.deepEqual(requestTag('waiting'), { word: 'Waiting', tone: 'warn' });
  assert.deepEqual(requestTag('closed'), { word: 'Closed', tone: 'ok' });
});

const all = { keepFree: 95, keepPro: 97, minTipMinor: 200000n };

test('quickAnswers: what you keep, from the live rates', () => {
  const a = quickAnswers(all).find((x) => x.q === 'How much do I keep?');
  assert.ok(a);
  assert.match(a.a, /95%/);
  assert.match(a.a, /97%/);
});

test('quickAnswers: the smallest tip, from the page’s live minimum', () => {
  const a = quickAnswers(all).find((x) => x.q === 'What’s the smallest tip?');
  assert.ok(a);
  assert.match(a.a, /₦2,000/);
});

test('quickAnswers: an answer with no live figure is left out, never guessed', () => {
  const none = quickAnswers({
    keepFree: null,
    keepPro: null,
    minTipMinor: null,
  });
  assert.deepEqual(none, []);
  assert.ok(
    !quickAnswers({ ...all, keepFree: null }).some(
      (x) => x.q === 'How much do I keep?',
    ),
  );
  assert.ok(
    !quickAnswers({ ...all, minTipMinor: null }).some(
      (x) => x.q === 'What’s the smallest tip?',
    ),
  );
});

test('quickAnswers: nothing the product cannot promise', () => {
  const text = JSON.stringify(quickAnswers(all));
  for (const word of ['abroad', 'minutes', '30 min', 'dollars', '3 times'])
    assert.ok(!text.includes(word), word);
});

test('smallestTipMinor: the page’s own minimum, else the live floor', () => {
  assert.equal(smallestTipMinor({ minMinor: '300000' }, 200000n), 300000n);
  assert.equal(smallestTipMinor(null, 200000n), 200000n);
  assert.equal(smallestTipMinor(undefined, 200000n), 200000n);
});
