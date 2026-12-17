import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G17 Branches sheet (the Giving board, 15 Dec 2026): its own values. Its body
// also carries .dpglist for the rows, pills and slips.

const NAME = 'poster-giving-branches.css';
const bodyOf = bodyIn(NAME);

test('G17: Free’s locked card is faded (board .glock); an edit form sits under its row', () => {
  // As G5 Reports' Free papers: no opacity on the card (its words and Pro tag would fall under
  // 4.5:1); the surface and edge fade, the words and the tag keep their colours.
  // Under .dpgbr: the shared .dpglist-card rule loads later and would win at equal weight.
  const lock = bodyOf('.dpg .dpgbr .dpgbr-lock');
  assert.doesNotMatch(lock, /opacity/);
  assert.match(
    lock,
    /background:\s*color-mix\(in srgb, var\(--card\) 50%, transparent\)/,
  );
  assert.match(lock, /box-shadow:\s*inset 0 0 0 1px rgba\(11, 11, 11, 0\.06\)/);
  for (const inner of [
    '.dpg .dpgbr-lock *',
    '.dpg .dpgbr-lock b',
    '.dpg .dpgbr-lock .dpglist-pro',
  ])
    assert.doesNotMatch(bodyOf(inner), /opacity/);
  assert.match(bodyOf('.dpg .dpgbr-edit'), /padding:/);
});
