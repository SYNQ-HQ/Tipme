import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barMustClear, scrollClearOfBar } from '../src/lib/clear-of-bar.ts';

// How far to scroll so a phone's Tip or Give bar stops covering what has focus.
const bar = { top: 600, bottom: 700 };

test('a control under the bar comes out above it, with a gap', () => {
  assert.equal(scrollClearOfBar({ top: 590, bottom: 634 }, bar), 42);
  // Below the bar's top edge only by the gap: the ring around it still needs the room.
  assert.equal(scrollClearOfBar({ top: 552, bottom: 596 }, bar), 4);
});

test('a control already clear of the bar is left where it is', () => {
  assert.equal(scrollClearOfBar({ top: 500, bottom: 544 }, bar), 0);
  assert.equal(scrollClearOfBar({ top: 548, bottom: 592 }, bar), 0);
  assert.equal(scrollClearOfBar({ top: 700, bottom: 744 }, bar), 0);
});

test('a control taller than the room above the bar keeps its top on screen', () => {
  assert.equal(scrollClearOfBar({ top: 100, bottom: 900 }, bar), 100);
  assert.equal(scrollClearOfBar({ top: -20, bottom: 900 }, bar), 0);
});

test('a tick box is cleared with its whole line of words, not the box alone', () => {
  const label = { name: 'label' };
  const box = { closest: (query) => (query === 'label' ? label : null) };
  const link = { closest: () => null };
  assert.equal(barMustClear(box), label);
  assert.equal(barMustClear(link), link);
});
