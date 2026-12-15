import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeTone, routeWord } from '../src/lib/poster-giving-route.ts';

// The poster "How gifts reach you" decisions (the Giving board's G14 on the base scene), as pure
// functions. The big words are the board's (owner, 15 Dec 2026); the sentence under them is today's.

test('routeWord: the two routes’ big words', () => {
  assert.equal(routeWord('collect'), 'You collect');
  assert.equal(routeWord('direct'), 'Direct');
});

test('routeTone: the board’s slip for the account’s state', () => {
  assert.equal(routeTone('ready'), 'done');
  assert.equal(routeTone('unavailable'), 'unsure');
  assert.equal(routeTone('none'), 'waiting');
  assert.equal(routeTone('setting_up'), 'waiting');
  assert.equal(routeTone('needs_action'), 'waiting');
});
