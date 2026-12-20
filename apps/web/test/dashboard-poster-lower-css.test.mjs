import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The poster Home's lower sheet (plan 2026-12-12-dashboard-home-fidelity, Tasks 10–14): the values
// the reference (reference/every-screen.html) sets, checked where a slip would be easy to miss.

const css = readFileSync(
  new URL(
    '../src/components/dashboard-poster/dashboard-poster-lower.css',
    import.meta.url,
  ),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector) {
  const at = css.search(
    new RegExp(
      `(^|[}\\s])${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`,
    ),
  );
  assert.notEqual(at, -1, `no rule for ${selector}`);
  const open = css.indexOf('{', at);
  const body = css.slice(open + 1, css.indexOf('}', open));
  return Object.fromEntries(
    body
      .split(';')
      .map((d) => d.trim().replace(/\s+/g, ' '))
      .filter((d) => d.includes(':'))
      .map((d) => [
        d.slice(0, d.indexOf(':')).trim(),
        d.slice(d.indexOf(':') + 1).trim(),
      ]),
  );
}

// Fix batch A (owner, 14 Dec 2026): the footer word is the landing's band (components/landing/
// wordmark.tsx), whole, not the reference's word cut at the baseline.
const wordmarkCss = readFileSync(
  new URL('../src/components/landing/styles/wordmark.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

test("the footer word is the landing's band, whole, and the old cut word is gone", () => {
  assert.doesNotMatch(css, /\.dps-mega/);
  for (const selector of [
    ':is(.lp, .dps) .mega',
    ':is(.lp, .dps) .mrow',
    ':is(.lp, .dps) .mword',
  ])
    assert.ok(wordmarkCss.includes(`${selector} {`), selector);
  const word = wordmarkCss.slice(
    wordmarkCss.indexOf(':is(.lp, .dps) .mword {'),
  );
  const body = word.slice(0, word.indexOf('}'));
  assert.doesNotMatch(body, /(^|[\s;{])(max-)?height:|overflow/);
  assert.match(wordmarkCss, /overflow-x: clip/);
  // "me" in the scene's own highlight on the poster (purple would vanish on the purple scene).
  assert.match(css, /--mega-accent: var\(--hl\)/);
});

test("the footer line is the reference's quiet line, its links 44px to tap", () => {
  const line = rule('.dps .dps-foot-line');
  assert.equal(line['margin-top'], '44px');
  assert.equal(line['font-size'], '13px');
  assert.equal(rule('.dps .dps-foot-line a')['min-height'], '44px');
  // "Terms" at 13px is about 35px wide: the link is 44px wide too (review M-6).
  assert.equal(rule('.dps .dps-foot-line a')['min-width'], '44px');
});

test('on the base scene’s light ground the footer line reads 4.5:1 (review of #545: 4.21:1)', () => {
  const lum = (hex) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // The shell's base ground and quiet ink (dashboard-poster-shell.css .dps): 4.21:1 together.
  const ground = '#f4f2ee';
  assert.ok(contrast('#77736c', ground) < 4.5);
  const ink = rule(
    ".dps:not([data-scene]):not([data-theme='dark']) .dps-foot-line",
  ).color;
  // The board's darker quiet ink, as the developer screens use (developers.css --mute).
  assert.equal(ink, '#67635b');
  assert.ok(
    contrast(ink, ground) >= 4.5,
    `${ink} on ${ground}: ${contrast(ink, ground).toFixed(2)}`,
  );
});

test('on a phone each bar is a 44px target, the bars kept the reference size (review I-6)', () => {
  // No gap between the columns (each column pads its bar instead), and the chart borrows a little
  // of the card's 26px padding, so seven columns are at least 44px wide at 390px.
  const phone = css.slice(
    css.search(/@media \(max-width: 700px\)\s*\{\s*\.dp \.dp-chart/),
  );
  const chart = phone.slice(
    phone.indexOf('{', phone.indexOf('.dp-chart')) + 1,
    phone.indexOf('}'),
  );
  assert.match(chart, /gap:\s*0/);
  assert.match(chart, /margin-inline:\s*-8px/);
  assert.match(phone, /\.dp \.dp-col\s*\{[^}]*padding-inline:\s*2\.5px/);
});

test('every lower rule sits under .dp, the footer under .dps', () => {
  const heads = [...css.matchAll(/([^{}]+)\{/g)]
    .map((m) => m[1].trim())
    .filter((head) => !head.startsWith('@') && !/^(from|to|\d+%)/.test(head));
  for (const head of heads)
    for (const selector of head.split(','))
      // .dps may carry scene/theme guards (the footer's light ground, review of #545).
      assert.match(
        selector.trim(),
        /^\.dps?(?::not\(\[[^\]]*\]\))* /,
        selector.trim(),
      );
});
