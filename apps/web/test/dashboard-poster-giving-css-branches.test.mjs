import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G17 Branches sheet (the Giving board, 15 Dec 2026): its own values. Its body
// also carries .dpglist for the rows, pills and slips.

const NAME = 'poster-giving-branches.css';
const bodyOf = bodyIn(NAME);

test('G17: Free’s locked card is faded (board .glock); an edit form sits under its row', () => {
  assert.match(bodyOf('.dpg .dpgbr-lock'), /opacity:\s*0?\.5/);
  assert.match(bodyOf('.dpg .dpgbr-edit'), /padding:/);
});
