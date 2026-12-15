import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn, assertTall } from './giving-poster-css.mjs';

// The poster Giving's G4 Gift detail sheet (the Giving board, 15 Dec 2026): its own values. The rules
// for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-gift.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, ['.dpg .dpgd-back', '.dpg .dp-pill.dpgd-pill']);
});

test('G4 Gift detail: the base scene, light and dark, and the gift on cream paper in either theme', () => {
  const root = bodyOf('.dpg.dpgd.dpgd.dp');
  // Today's components read the frame's tokens, so they follow the theme.
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(root, /--surface-base:\s*var\(--card\)/);
  // Under 4.5:1 on the frame's own: the board's base values.
  assert.match(root, /--mute:\s*#67635b/);
  assert.match(root, /--warn:\s*#9a4405/);
  assert.match(root, /--dpgd-fld:\s*#8a857d/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg.dpgd.dpgd.dp");
  assert.match(dark, /--dpgd-fld:\s*#77736c/);
  assert.match(dark, /color-scheme:\s*dark/);
  // The paper is a fixed material (board .gpaper): cream and ink, its own tokens, turned -1.2°.
  const paper = bodyOf('.dpg .dpgd-paper');
  assert.match(paper, /background:\s*#fffdf9/);
  assert.match(paper, /color:\s*#0b0b0b/);
  assert.match(paper, /--fg:\s*#0b0b0b/);
  assert.match(paper, /--warn:\s*#9a4405/);
  assert.match(paper, /border-radius:\s*3px/);
  assert.match(paper, /transform:\s*rotate\(-1\.2deg\)/);
  // The giant amount (12 Dec type rule) never outgrows the slip.
  const big = bodyOf('.dpg .dpgd-big');
  assert.match(big, /clamp\(64px, 11vw, 150px\)/);
  assert.match(big, /100cqi/);
  assert.match(big, /font-weight:\s*600/);
  assert.match(big, /text-shadow:\s*none/);
  assert.match(bodyOf('.dpg .dpgd-h1'), /container-type:\s*inline-size/);
  assert.match(bodyOf('.dpg .dpgd-tag'), /height:\s*24px/);
  // Download receipt: the board's base pill (.gbtns .pill), not the 56px poster-head one.
  assert.match(bodyOf('.dpg .dp-pill.dpgd-pill'), /height:\s*48px/);
  assert.match(bodyOf('.dpg .dpgd-tag-warn i'), /animation:\s*dp-blink/);
  assert.match(bodyOf('.dpg .dpgd-tag-bad'), /color:\s*var\(--bad\)/);
  assert.match(bodyOf('.dpg .dpgd-tag-warn'), /color:\s*var\(--warn\)/);
  assert.match(
    bodyOf('.dpg .dpgd-note'),
    /font-family:\s*var\(--font-dm-serif\)/,
  );
  // The shared pill's white ring would vanish on cream: the scene's own colour instead.
  assert.match(
    bodyOf('.dpg.dpgd .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
});

test('G4 Gift detail: the timeline’s lamps, done purple with a tick and the next one lit', () => {
  assert.match(
    bodyOf(".dpg .dpgd-steps [data-lamp='done'] .dpgd-lamp"),
    /background:\s*#7a32f9/,
  );
  assert.match(
    bodyOf(".dpg .dpgd-steps [data-lamp='now'] .dpgd-lamp"),
    /box-shadow:\s*inset 0 0 0 3px #7a32f9/,
  );
  assert.match(
    bodyOf('.dpg .dpgd-steps li::before'),
    /border-left:\s*2px dashed var\(--dpgd-fld\)/,
  );
  assert.match(
    bodyOf('.dpg .dpgd-lamp'),
    /box-shadow:\s*inset 0 0 0 2px var\(--dpgd-fld\)/,
  );
});
