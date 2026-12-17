import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertTall, bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G22 Empty, error and join states sheet (the Giving board, 15 Dec 2026): its
// own values. The rules for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-states.css';
const bodyOf = bodyIn(NAME);

test('G22: "Give." follows the 12 Dec type rule and never runs past the column', () => {
  const word = bodyOf('.dpg .dpgstate-word');
  assert.match(word, /font-weight:\s*500/);
  assert.match(word, /letter-spacing:\s*-0\.065em/);
  assert.match(word, /line-height:\s*0\.86/);
  assert.match(word, /text-shadow:\s*none/);
  assert.match(word, /var\(--dp-room\)/);
});

test('G22: the base states keep the board’s light values at 4.5:1, dark its own', () => {
  assert.match(
    bodyOf('.dpg.dpgstate-base.dpgstate-base.dp'),
    /--mute:\s*#67635b/,
  );
  assert.match(
    bodyOf(".dps[data-theme='dark'] .dpg.dpgstate-base.dpgstate-base.dp"),
    /--mute:\s*#8f8b85/,
  );
});

test('G22: every target at least 44px', () => {
  assertTall(assert, NAME, [
    '.dpg .dp-pill.dpgstate-sm',
    '.dpg .dpgstate-back',
    '.dpg .dpgstate-failed .tm-button',
  ]);
});
