import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxFonts, boxLook, plainColour } from '../src/lib/pay/box-look.ts';

// The partner draws the card boxes in its own frames, so they wear our page only through the options
// it accepts (its Appearance guide, read 23 Dec 2026). It drops a whole rule for one value it refuses.
const DARK = {
  card: '#1e1b18',
  fg: '#f3f2ee',
  sub: '#dcd8cf',
  acc: '#c8aeff',
  bad: '#ff8f87',
  ok: '#4ade80',
};

test('the boxes wear the page’s card, words, edge, focus and error colours', () => {
  const look = boxLook(DARK, "'TipMe Manrope', system-ui");
  assert.equal(look.variables.colorPrimary, DARK.acc);
  assert.equal(look.variables.colorText, DARK.fg);
  assert.equal(look.variables.colorTextPlaceholder, DARK.sub);
  assert.equal(look.variables.colorDanger, DARK.bad);
  assert.equal(look.variables.fontFamily, "'TipMe Manrope', system-ui");
  // The email field's own values (hosted-checkout.css .tpr-fld).
  assert.deepEqual(look.rules['.Input'], {
    backgroundColor: DARK.card,
    border: `1.5px solid ${DARK.sub}`,
    borderRadius: '14px',
    padding: '12px 14px',
    fontWeight: '600',
  });
  assert.equal(look.rules['.Label'].fontSize, '14.5px');
  assert.equal(look.rules['.Input--invalid'].borderColor, DARK.bad);
});

test('nothing in the look is a kind of value the partner refuses', () => {
  const look = boxLook(DARK, 'system-ui');
  const allowed =
    /^(backgroundColor|border|borderColor|borderRadius|boxShadow|padding|fontWeight|fontSize|marginBottom)$/;
  for (const [selector, rule] of Object.entries(look.rules)) {
    assert.match(selector, /^\.[A-Z]\w*(--invalid)?(:focus)?$/);
    for (const [property, value] of Object.entries(rule)) {
      assert.match(property, allowed);
      assert.doesNotMatch(value, /var\(|calc\(|%|inset|rem|em\b/);
    }
  }
});

test('the frames stay clear, on a dark card and a light one', () => {
  // A background of ours fills the frame but for a white line at its foot (owner, 24 Dec 2026).
  const light = { ...DARK, card: '#fffefa', fg: '#000000', sub: '#46433e' };
  for (const colours of [DARK, light])
    assert.equal('colorBackground' in boxLook(colours, 'x').variables, false);
  // Their contrast check is then against their theme: light words need the dark one.
  assert.equal(boxLook(DARK, 'x').theme, 'night');
  assert.equal('theme' in boxLook(light, 'x'), false);
});

test('a computed colour becomes a plain one, laid over the card', () => {
  const card = 'rgb(30, 27, 24)';
  assert.equal(plainColour(card, card), '#1e1b18');
  assert.equal(plainColour('rgba(255, 255, 255, 0.5)', card), '#8f8d8c');
  assert.equal(plainColour('color(srgb 1 0.5 0)', card), '#ff8000');
  assert.equal(plainColour('color(srgb 1 1 1 / 0)', card), '#1e1b18');
});

test('the page’s own font goes with them, from this site only', () => {
  for (const [stack, name] of [
    ['manrope, "manrope Fallback"', 'TipMe Manrope'],
    ["'Studio Inter', system-ui", 'TipMe Inter'],
  ]) {
    const { family, fonts } = boxFonts(stack);
    assert.ok(family.startsWith(`'${name}', `), family);
    assert.deepEqual(
      fonts.map((font) => [font.family, font.weight]),
      [
        [name, '600'],
        [name, '700'],
      ],
    );
    for (const font of fonts) {
      assert.match(font.src, /^url\(\S+\.woff2\)$/);
      assert.doesNotMatch(font.src, /google/);
    }
  }
});
