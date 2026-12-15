import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertTall, bodyIn, read } from './giving-poster-css.mjs';

// The poster Giving's "Set up." sections from batch B (the Giving board, 15 Dec 2026): G11 Get ready
// and Verification, G12 Plan, G13 Your organisation's bank and G14 How gifts reach you, all on the
// calm base scene under the Giving home's "Set up." heading. Their own values, under .dpgu. The
// rules for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-setup.css';
const bodyOf = bodyIn(NAME);

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const token = (name) => {
  const value = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(
    bodyOf('.dpg .dpgu'),
  )?.[1];
  assert.ok(value, `${name} is set on .dpgu`);
  return value.toLowerCase();
};

test('the base scene’s own tokens, so nothing reads the ink’s around it', () => {
  assert.equal(token('--paper'), '#fffdf9');
  assert.equal(token('--ok'), '#137a3f');
  assert.equal(token('--warn'), '#9a4405');
  assert.equal(token('--bad'), '#c0262d');
  assert.equal(token('--pbtn'), '#7a32f9');
  // Transactions' fields (.dpgt-inp) read this edge.
  assert.equal(token('--dpgt-fld'), '#8a857d');
});

test('measured contrast: text 4.5:1 and edges 3:1 on the panel and its cards', () => {
  const panel = '#faf9f6';
  const card = '#ffffff';
  for (const ground of [panel, card, token('--paper')]) {
    // Text: the hints, the sub lines, the error and done lines.
    for (const ink of ['#67635b', '#45423d', token('--bad'), token('--ok')])
      assert.ok(
        contrast(ink, ground) >= 4.5,
        `${ink} on ${ground}: ${contrast(ink, ground).toFixed(2)}`,
      );
    // Edges: the field, the ghost pill and an unlit lamp.
    assert.ok(contrast(token('--fld'), ground) >= 3, `--fld on ${ground}`);
  }
  // The slips' marks on their tints (graphics, 3:1).
  assert.ok(contrast(token('--warn'), token('--warnbg')) >= 3);
  assert.ok(contrast(token('--ok'), token('--okbg')) >= 3);
  assert.ok(contrast(token('--bad'), token('--badbg')) >= 3);
});

test('no text under 13px, the app’s smallest', () => {
  for (const [, px] of read(NAME).matchAll(/font-size:\s*([\d.]+)px/g))
    assert.ok(Number(px) >= 13, `${px}px`);
});

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, [
    '.dpg .dp-pill.dpgu-pill',
    '.dpg .dp-pill.dpgu-sm',
    '.dpg .dpgu-link',
    '.dpg .dpgu-chk',
  ]);
});

test('G11 Get ready: the board’s lamps, a dashed line between steps', () => {
  assert.match(
    bodyOf('.dpg .dpgu-lamp'),
    /box-shadow:\s*inset 0 0 0 2px var\(--fld\)/,
  );
  assert.match(bodyOf('.dpg .dpgu-done .dpgu-lamp'), /background:\s*#7a32f9/);
  assert.match(
    bodyOf('.dpg .dpgu-now .dpgu-lamp'),
    /box-shadow:\s*inset 0 0 0 3px #7a32f9/,
  );
  assert.match(
    bodyOf('.dpg .dpgu-steps li::before'),
    /border-left:\s*2px dashed var\(--fld\)/,
  );
  // The current lamp's dot blinks, and stands still with reduced motion (the shared test).
  assert.match(bodyOf('.dpg .dpgu-now .dpgu-lamp::after'), /animation:/);
});

test('G12 and G14: the price and the route’s name in the 12 Dec type rule, never wider than the panel', () => {
  const price = bodyOf('.dpg .dpgu-big');
  assert.match(price, /font-weight:\s*600/);
  assert.match(price, /letter-spacing:\s*-0\.065em/);
  assert.match(price, /line-height:\s*0\.86/);
  assert.match(price, /text-shadow:\s*none/);
  assert.match(price, /cqi/);
  const word = bodyOf('.dpg .dpgu-word');
  assert.match(word, /font-weight:\s*500/);
  assert.match(word, /letter-spacing:\s*-0\.065em/);
  assert.match(word, /text-shadow:\s*none/);
  assert.match(word, /cqi/);
  assert.match(bodyOf('.dpg .dpgu'), /container-type:\s*inline-size/);
});

test('slips: the board’s marks by tone', () => {
  assert.match(
    bodyOf('.dpg .dpgu-slip'),
    /box-shadow:\s*inset 0 0 0 1\.5px var\(--line\)/,
  );
  assert.match(bodyOf('.dpg .dpgu-waiting .dpgu-slip-ic'), /var\(--warnbg\)/);
  assert.match(bodyOf('.dpg .dpgu-done .dpgu-slip-ic'), /var\(--okbg\)/);
  assert.match(bodyOf('.dpg .dpgu-error .dpgu-slip-ic'), /var\(--badbg\)/);
  assert.match(bodyOf('.dpg .dpgu-unsure .dpgu-slip-ic'), /var\(--chip\)/);
});

test('pills and links show focus on the cream', () => {
  assert.match(
    bodyOf('.dpg .dpgu .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
});
