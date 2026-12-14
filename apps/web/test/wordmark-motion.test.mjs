import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  endOffset,
  slideOffset,
  wordmarkRemaining,
} from '../src/lib/landing/wordmark-motion.ts';

// The big "tipme" band (components/landing/wordmark.tsx): its rows slide and its letters settle as
// the page ends. One formula, shared by the landing's driver and the poster dashboard's footer.

test('wordmarkRemaining: the distance left to scroll, at most one screen', () => {
  const page = { vh: 800, scrollHeight: 5000 };
  assert.equal(wordmarkRemaining({ ...page, scrollY: 0, still: false }), 800);
  assert.equal(
    wordmarkRemaining({ ...page, scrollY: 4000, still: false }),
    200,
  );
  assert.equal(wordmarkRemaining({ ...page, scrollY: 4200, still: false }), 0);
  // Overscroll (iOS rubber band) does not go below 0.
  assert.equal(wordmarkRemaining({ ...page, scrollY: 4300, still: false }), 0);
});

test('wordmarkRemaining: still (motion reduced or lite) is always the settled end', () => {
  assert.equal(
    wordmarkRemaining({ vh: 800, scrollHeight: 5000, scrollY: 0, still: true }),
    0,
  );
});

test("slideOffset and endOffset: the landing driver's formula", () => {
  // Half a screen left with a 0.35 slide on a 1000px-wide screen: -(0.5) * 0.35 * 1000 * 0.5.
  assert.equal(slideOffset(400, 800, 1000, 0.35), -87.5);
  assert.equal(slideOffset(400, 800, 1000, -0.35), 87.5);
  assert.equal(slideOffset(0, 800, 1000, 0.35), 0);
  assert.ok(Math.abs(endOffset(400, 0.28) - 112) < 1e-9);
  assert.equal(endOffset(0, -0.14), 0);
});
