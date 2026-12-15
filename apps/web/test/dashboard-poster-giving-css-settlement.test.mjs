import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn, assertTall } from './giving-poster-css.mjs';

// The poster Giving's G6 Settlement and withdraw sheet (the Giving board, 15 Dec 2026): its own values. The rules
// for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-settlement.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, [
    '.dpg .dp-pill.dpgs-block',
    '.dpg .dp-pill.dpgs-ghost',
    '.dpg .dp-pill.dpgs-sm',
    '.dpg .dpgs-inp',
    '.dpg .dpgs-failed .tm-button',
  ]);
});

test('G6 Settlement: white pills on the purple, dark totals, clipped slips with the board’s tags', () => {
  const k = bodyOf('.dpg .dpgs-pill-k');
  assert.match(k, /background:\s*#fff/);
  assert.match(k, /color:\s*#7a32f9/);
  assert.match(bodyOf('.dpg .dpgs-kv'), /background:\s*#0b0b0b/);
  assert.match(
    bodyOf('.dpg .dpgs-paper'),
    /transform:\s*rotate\(var\(--r, 0deg\)\)/,
  );
  assert.match(bodyOf('.dpg .dpgs-tag-ok'), /color:\s*#137a3f/);
  assert.match(bodyOf('.dpg .dpgs-tag-warn'), /color:\s*#9a4405/);
  assert.match(bodyOf('.dpg .dpgs-tag-bad'), /color:\s*#c0262d/);
  // An error on the purple is white (red on purple is under 3:1).
  assert.match(bodyOf('.dpg .dpgs-morefail'), /color:\s*#fff/);
  // A phone never scrolls sideways: the slips' columns are never wider than the screen.
  assert.match(bodyOf('.dpg .dpgs-slips'), /minmax\(min\(230px, 100%\), 1fr\)/);
});

test('G6 withdraw sheet: the theme’s colours, light and dark, and a typed amount that reads as a field', () => {
  const light = bodyOf('.dpg .dpgs-sheet');
  assert.match(light, /--bg:\s*#f4f2ee/);
  assert.match(light, /--fg:\s*#0b0b0b/);
  assert.match(light, /--dpgs-fld:\s*#8a857d/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg .dpgs-sheet");
  assert.match(dark, /--bg:\s*#0b0b0b/);
  assert.match(dark, /--fg:\s*#ffffff/);
  assert.match(dark, /color-scheme:\s*dark/);
  // The purple pill ring would vanish on the sheet: the highlight instead.
  assert.match(
    bodyOf('.dpg .dpgs-sheet :focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
  const amount = bodyOf('.dpg .dpgs-amt');
  assert.match(amount, /border-bottom:\s*2px solid var\(--dpgs-fld\)/);
  assert.match(bodyOf('.dpg .dpgs-amt input'), /caret-color:\s*var\(--hl\)/);
  assert.match(
    bodyOf('.dpg .dpgs-amt:focus-within'),
    /border-bottom-color:\s*var\(--hl\)/,
  );
});
