import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G15 Profile sheet (the Giving board, 15 Dec 2026): its own values. Its body
// also carries .dpglist for the cards, fields and pills.

const NAME = 'poster-giving-profile.css';
const bodyOf = bodyIn(NAME);

test('G15: the logo and the cover side by side on a wide screen (board .g4 / .g8), stacked on a phone', () => {
  const images = bodyOf('.dpg .dpgprof-images');
  assert.match(images, /display:\s*grid/);
  assert.match(
    images,
    /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*2fr\)/,
  );
});

test('G15: today’s picker buttons are the board’s ghost pills, 44px', () => {
  const button = bodyOf('.dpg .dpgprof .tm-button');
  assert.match(button, /min-height:\s*44px/);
  assert.match(button, /border-radius:\s*999px/);
  assert.match(button, /box-shadow:\s*inset 0 0 0 2px var\(--dpgt-fld\)/);
});

test('G15: the About box is roomy and grows by hand', () => {
  const ta = bodyOf('.dpg .dpgprof-ta');
  assert.match(ta, /min-height:\s*96px/);
  assert.match(ta, /resize:\s*vertical/);
});
