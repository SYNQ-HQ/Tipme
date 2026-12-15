import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertTall, bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G19 Codes sheet (the Giving board, 15 Dec 2026): its own values. The rules
// for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-code-list.css';
const bodyOf = bodyIn(NAME);

test('G19 Codes: the base scene’s light tokens, mute words at 4.5:1 or more', () => {
  const root = bodyOf('.dpg .dpgqr');
  assert.match(root, /--bg:\s*#f4f2ee/);
  assert.match(root, /--mute:\s*#67635b/);
  assert.match(root, /--bad:\s*#c0262d/);
});

test('G19 Codes: the first sign leans on paper beside the list, one column on a phone', () => {
  assert.match(
    bodyOf('.dpg .dpgqr-grid'),
    /grid-template-columns:\s*minmax\(0, 5fr\) minmax\(0, 7fr\)/,
  );
  const sign = bodyOf('.dpg .dpgqr-sign canvas');
  assert.match(sign, /width:\s*min\(300px, 100%\)/);
  assert.match(sign, /transform:\s*rotate\(var\(--r, -3deg\)\)/);
});

test('G19 Codes: Download and Print are round icon buttons, every target at least 44px', () => {
  const icon = bodyOf('.dpg .dpgqr-icon');
  assert.match(icon, /width:\s*44px/);
  assert.match(icon, /border-radius:\s*50%/);
  assertTall(assert, NAME, [
    '.dpg .dpgqr-icon',
    '.dpg .dp-pill.dpgqr-sm',
    '.dpg .dpgqr-link',
  ]);
});

test('G19 Codes: a long address wraps inside the card at 390px', () => {
  assert.match(bodyOf('.dpg .dpgqr-txt small'), /overflow-wrap:\s*anywhere/);
  assert.match(bodyOf('.dpg .dpgqr-txt small'), /font-size:\s*13px/);
});
