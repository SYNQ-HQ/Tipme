import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn, assertTall, blocks, read } from './giving-poster-css.mjs';

// The poster Giving's G7 Gift receipt sheet (the Giving board, 15 Dec 2026): its own values. The rules
// for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-receipt.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, ['.dpg .dpgk-back', '.dpg .dp-pill.dpgk-pill']);
});

test('G7 Gift receipt: the base scene, light and dark, the print pill at the board’s size, printed on A5', () => {
  const root = bodyOf('.dpg.dpgk.dpgk.dp');
  // Today's components read the frame's tokens, so they follow the theme.
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(root, /--surface-base:\s*var\(--card\)/);
  assert.match(root, /--mute:\s*#67635b/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg.dpgk.dpgk.dp");
  assert.match(dark, /--mute:\s*#9a968f/);
  assert.match(dark, /color-scheme:\s*dark/);
  // Print or save as PDF: the board's base pill (.gbtns .pill.p), not the 56px poster-head one.
  assert.match(bodyOf('.dpg .dp-pill.dpgk-pill'), /height:\s*48px/);
  assert.match(
    bodyOf('.dpg.dpgk .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
  // Printing: the receipt on its own A5 page, as today's.
  const print = blocks(read(NAME)).filter((b) =>
    b.parents.some((p) => p.startsWith('@media print')),
  );
  assert.ok(
    print.some(
      (b) =>
        b.head === '.dpg .dpgk-sheet' &&
        /page:\s*gift-receipt-poster/.test(b.body),
    ),
  );
  assert.ok(
    print.some(
      (b) =>
        b.head === '@page gift-receipt-poster' && /size:\s*A5/.test(b.body),
    ),
  );
});
