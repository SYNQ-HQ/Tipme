import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertTall, bodyIn } from './giving-poster-css.mjs';

// The poster Giving's shared sheet for G15–G18 under "Set up." (the Giving board, 15 Dec 2026):
// Profile, Categories, Branches and Admins each sit on .dpglist and their own class. The rules for
// every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-list.css';
const bodyOf = bodyIn(NAME);

test('the base scene’s light tokens, set on the body itself (the home’s root is on the ink)', () => {
  const root = bodyOf('.dpg .dpglist');
  for (const [token, value] of [
    ['--fg', '#0b0b0b'],
    ['--sub', '#45423d'],
    ['--mute', '#67635b'],
    ['--card', '#ffffff'],
    ['--card2', '#faf9f6'],
    ['--bad', '#c0262d'],
    ['--ok', '#137a3f'],
    ['--paper', '#fffdf9'],
    // A field's and a ghost pill's edge: 3.5:1 on the field (owner, 11 Dec 2026: ≥3:1).
    ['--dpgt-fld', '#8a857d'],
  ])
    assert.match(root, new RegExp(`${token}:\\s*${value}`), token);
  // Today's components inside (the skeleton, the picker, the row menu) read the @tipme/ui tokens.
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(root, /--border-field:\s*var\(--dpgt-fld\)/);
});

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, [
    '.dpg .dp-pill.dpglist-pill',
    '.dpg .dp-pill.dpglist-sm',
    '.dpg .dpglist-chk',
  ]);
});

test('focus is purple on the light band, never the frame’s white ring', () => {
  const ring = bodyOf('.dpg .dpglist :focus-visible');
  assert.match(ring, /outline:\s*3px solid #7a32f9/);
});

test('rows: a hairline between, the name bold, the note muted and wrapping (board .row)', () => {
  assert.match(
    bodyOf('.dpg .dpglist-list > li + li'),
    /border-top:\s*1px solid var\(--line\)/,
  );
  const row = bodyOf('.dpg .dpglist-row');
  assert.match(row, /display:\s*flex/);
  assert.match(row, /flex-wrap:\s*wrap/);
  assert.match(bodyOf('.dpg .dpglist-txt b'), /font-weight:\s*700/);
  const note = bodyOf('.dpg .dpglist-txt small');
  assert.match(note, /color:\s*var\(--mute\)/);
  assert.match(note, /font-size:\s*13px/);
  // A long name or address with no spaces wraps inside the card at 390px.
  assert.match(bodyOf('.dpg .dpglist-txt'), /overflow-wrap:\s*anywhere/);
});

test('the confirm slip: paper, an unsure or a red mark, its keys under the words (board .gslip)', () => {
  const slip = bodyOf('.dpg .dpglist-slip');
  assert.match(slip, /background:\s*var\(--paper\)/);
  assert.match(slip, /border-radius:\s*22px/);
  assert.match(
    bodyOf('.dpg .dpglist-error .dpglist-slip-ic'),
    /color:\s*var\(--bad\)/,
  );
  assert.match(
    bodyOf('.dpg .dpglist-unsure .dpglist-slip-ic'),
    /background:\s*var\(--chip\)/,
  );
});

test('a refused field is red with its words; the Pro tag is 13px, the app’s smallest', () => {
  assert.match(
    bodyOf('.dpg .dpglist-bad'),
    /box-shadow:\s*inset 0 0 0 2px var\(--bad\)/,
  );
  assert.match(bodyOf('.dpg .dpglist-err'), /color:\s*var\(--bad\)/);
  assert.match(bodyOf('.dpg .dpglist-pro'), /font-size:\s*13px/);
});
