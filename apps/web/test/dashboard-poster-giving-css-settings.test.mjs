import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertTall, bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G21 Giving page settings sheet (the Giving board, 15 Dec 2026): its own
// values. The rules for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-settings.css';
const bodyOf = bodyIn(NAME);

test('G21 settings: one card on the base scene, the field edge at 3:1 or more', () => {
  const root = bodyOf('.dpg .dpgset');
  assert.match(root, /background:\s*var\(--card\)/);
  assert.match(root, /--dpgt-fld:\s*#8a857d/);
});

test('G21 settings: the ₦ inside the amount field, a refused one ringed in the error colour', () => {
  assert.match(
    bodyOf('.dpg .dpgset-wrap'),
    /box-shadow:\s*inset 0 0 0 1\.5px var\(--dpgt-fld\)/,
  );
  assert.match(
    bodyOf('.dpg .dpgset-wrap.dpgset-bad'),
    /box-shadow:\s*inset 0 0 0 2px var\(--bad\)/,
  );
  assert.match(
    bodyOf('.dpg .dpgset-picks'),
    /repeat\(auto-fit, minmax\(140px, 1fr\)\)/,
  );
});

test('G21 settings: every target at least 44px', () => {
  assertTall(assert, NAME, ['.dpg .dpgset-wrap input', '.dpg .dpgset-ghost']);
});
