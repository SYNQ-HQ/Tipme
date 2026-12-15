import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn, assertTall } from './giving-poster-css.mjs';

// The poster Giving's G1 Giving home sheet (the Giving board, 15 Dec 2026): its own values. The rules
// for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-home.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, [
    '.dpg .dpg-seg button',
    '.dpg .dpg-nav a',
    '.dpg .dpg-row-h button',
    '.dpg .dpg-rowlink',
    '.dpg .dpg-pill-ghost',
  ]);
});

test('today’s components on the ink read the scene’s tokens; the Set up band keeps today’s', () => {
  const ink = bodyOf('.dpg .dpg-ink');
  assert.match(ink, /--text-primary:\s*var\(--fg\)/);
  assert.match(ink, /--surface-base:\s*var\(--card\)/);
  assert.match(ink, /--border-field:/);
  const base = bodyOf('.dpg .dpg-base');
  assert.doesNotMatch(base, /--text-primary/);
  assert.match(base, /--bg:\s*#f4f2ee/);
  assert.match(base, /--fg:\s*#0b0b0b/);
  // Full width without a sideways scroll: painted out by a shadow, clipped back to the sides.
  assert.match(base, /box-shadow:\s*0 0 0 100vmax var\(--bg\)/);
  assert.match(base, /clip-path:\s*inset\(0 -100vmax\)/);
});

test('the board’s values: the total, cards, the ink stamps and tape, the gift pills', () => {
  const big = bodyOf('.dpg .dpg-big');
  assert.match(big, /clamp\(64px, 16\.5vw, 250px\)/);
  assert.match(big, /font-weight:\s*600/);
  assert.match(big, /letter-spacing:\s*-0\.065em/);
  assert.match(big, /text-shadow:\s*none/);
  const card = bodyOf('.dpg .dpg-card');
  assert.match(card, /background:\s*var\(--card\)/);
  assert.match(card, /border-radius:\s*32px/);
  assert.match(card, /padding:\s*26px/);
  assert.match(
    bodyOf(".dps[data-scene='ink'] .dpg .dp-stamp:not(:nth-child(even))"),
    /background:\s*#7a32f9/,
  );
  assert.match(
    bodyOf(".dps[data-scene='ink'] .dpg .dp-tape"),
    /background:\s*#7a32f9/,
  );
  const pill = bodyOf('.dpg .dpg-pill');
  assert.match(pill, /background:\s*#fff/);
  assert.match(pill, /transform:\s*rotate\(var\(--r, 0deg\)\)/);
});
