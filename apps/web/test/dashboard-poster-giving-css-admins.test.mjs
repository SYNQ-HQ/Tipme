import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G18 Admins sheet (the Giving board, 15 Dec 2026): its own values. Its body
// also carries .dpglist for the rows, pills and slips.

const NAME = 'poster-giving-admins.css';
const bodyOf = bodyIn(NAME);

test('G18: Can withdraw is the board’s switch, 52 by 32, purple when on, 44px to tap', () => {
  const track = bodyOf('.dpg .dpgadm-sw input');
  assert.match(track, /appearance:\s*none/);
  assert.match(track, /width:\s*52px/);
  assert.match(track, /height:\s*32px/);
  // Off: the field edge (3.5:1 on the card, owner ≥3:1); on: purple.
  assert.match(track, /background:\s*var\(--dpgt-fld\)/);
  assert.match(
    bodyOf('.dpg .dpgadm-sw input:checked'),
    /background:\s*#7a32f9/,
  );
  assert.match(bodyOf('.dpg .dpgadm-sw'), /min-height:\s*44px/);
});

test('G18: the link made is a paper box (board .gfee)', () => {
  const box = bodyOf('.dpg .dpgadm-link');
  assert.match(box, /background:\s*var\(--card2\)/);
  assert.match(box, /border-radius:\s*18px/);
});
