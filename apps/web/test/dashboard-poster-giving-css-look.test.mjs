import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertTall, bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G20 Look sheet (the Giving board, 15 Dec 2026): its own values. The rules for
// every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-look.css';
const bodyOf = bodyIn(NAME);

test('G20 Look: the chosen style ringed in purple, a locked one dimmed with words still readable', () => {
  assert.match(
    bodyOf('.dpg .dpglook-style.dpglook-on'),
    /box-shadow:\s*inset 0 0 0 3px #7a32f9/,
  );
  assert.match(
    bodyOf('.dpg .dpglook-style.dpglook-lock'),
    /color:\s*var\(--mute\)/,
  );
  // No opacity on a locked style: its words keep 4.5:1.
  assert.doesNotMatch(bodyOf('.dpg .dpglook-style.dpglook-lock'), /opacity/);
});

test('G20 Look: the preview sits in a phone frame (black bezel, round, grey edge)', () => {
  const frame = bodyOf('.dpg .dpglook-prev .giving-preview__page');
  assert.match(frame, /border:\s*10px solid #0b0b0b/);
  assert.match(frame, /border-radius:\s*40px/);
  assert.match(frame, /0 0 0 2px #3a3a3f/);
  assert.match(frame, /width:\s*min\(340px, 100%\)/);
});

test('G20 Look: every target at least 44px', () => {
  assertTall(assert, NAME, ['.dpg .dpglook-style', '.dpg .dpglook-ghost']);
});
