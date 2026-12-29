import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const dir = new URL('../src/components/landing/styles/', import.meta.url);
const css = (name) => readFileSync(new URL(name, dir), 'utf8');

// The declarations of the first rule whose selector is exactly `selector`.
function decls(file, selector) {
  const text = css(file);
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`).exec(text);
  assert.ok(m, `${file}: no rule "${selector}"`);
  return m[1];
}
function prop(file, selector, name) {
  const m = new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+);`).exec(
    decls(file, selector),
  );
  assert.ok(m, `${file}: ${selector} has no ${name}`);
  return m[1].trim();
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => {
  c /= 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const mix = (f, b, a) => f.map((v, i) => v * a + b[i] * (1 - a));
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const alpha = (rgba) =>
  Number(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(rgba)[1]);

const PURPLE = hex('#7a32f9');
const WHITE = [255, 255, 255];
const AA = 4.5;
const LARGE = 3;

test('how-it-works step text on the purple card is AA', () => {
  const op = Number(prop('interactive.css', '.lp .step p', 'opacity'));
  assert.ok(ratio(mix(WHITE, PURPLE, op), PURPLE) >= AA);
});

test('who carousel slide text on the purple scene is AA', () => {
  const text = css('effects.css');
  const scene =
    /html\[data-scene='purple'\]:has\([\s\S]*?\)\s*\{([^}]*)\}/.exec(text)[1];
  const sub = /--sub:\s*([^;]+);/.exec(scene)[1];
  assert.ok(ratio(mix(WHITE, PURPLE, alpha(sub)), PURPLE) >= AA);
});

test('business band chips: white text on the tinted chip is AA', () => {
  const bg = prop('sections.css', '.lp .biz li', 'background');
  assert.ok(ratio(WHITE, mix(WHITE, PURPLE, alpha(bg))) >= AA);
});

test('business price "was" (18px bold, not large) is AA', () => {
  const op = Number(prop('sections.css', '.lp .bizprice del', 'opacity'));
  assert.equal(prop('sections.css', '.lp .bizprice', 'font-size'), '18px');
  assert.ok(ratio(mix(WHITE, PURPLE, op), PURPLE) >= AA);
});

test('pricing "was" (26px bold, large) is at least 3:1', () => {
  const op = Number(prop('sections.css', '.lp .price del', 'opacity'));
  assert.equal(prop('sections.css', '.lp .price del', 'font-size'), '26px');
  assert.ok(ratio(mix(WHITE, PURPLE, op), PURPLE) >= LARGE);
});

test('pricing "a month" (15px) is AA', () => {
  const op = Number(prop('sections.css', '.lp .price .per', 'opacity'));
  assert.ok(ratio(mix(WHITE, PURPLE, op), PURPLE) >= AA);
});

test('ticker amount in the dark theme is AA on the dark card', () => {
  const text = css('shared.css');
  const m =
    /html\[data-theme='dark'\][^{]*?:has\([\s\S]*?\)\s*\.lp\s+\.note:not\(\.p\):not\(\.k\)\s+b\s*\{([^}]*)\}/.exec(
      text,
    );
  assert.ok(m, 'no dark-theme ticker amount rule');
  const fg = hex(/color:\s*(#[0-9a-f]{6})/i.exec(m[1])[1]);
  assert.ok(ratio(fg, hex('#171717')) >= AA);
  assert.match(m[0], /display: none'\] \*,/, 'keeps the shown-page guard');
});

test('ticker amount on the purple and ink scenes is AA on their dark card, in any theme', () => {
  const text = css('effects.css');
  for (const [scene, card] of [
    ['purple', '#0b0b0b'],
    ['ink', '#171717'],
  ]) {
    const m = new RegExp(
      `html\\[data-scene='${scene}'\\]:has\\([\\s\\S]*?\\)\\s*\\.lp\\s+\\.note:not\\(\\.p\\):not\\(\\.k\\)\\s+b\\s*\\{([^}]*)\\}`,
    ).exec(text);
    assert.ok(m, `no ${scene}-scene ticker amount rule`);
    assert.match(m[0], /display: none'\] \*,/, 'keeps the shown-page guard');
    const fg = hex(/color:\s*(#[0-9a-f]{6})/i.exec(m[1])[1]);
    assert.ok(ratio(fg, hex(card)) >= AA);
  }
  // The brand purple stays where the card is white (light base, lilac scene).
  assert.ok(ratio(PURPLE, WHITE) >= AA);
});

test('the dark-theme ticker amount rule leaves the white lilac card alone', () => {
  const text = css('shared.css');
  assert.match(
    text,
    /html\[data-theme='dark'\]:not\(\[data-scene='lilac'\]\):has\(/,
  );
});

// "Claim your handle" sits in the menu, whose links turn purple under the pointer, and a tap on a phone
// leaves that on: the purple button's words turned purple too and disappeared (owner, 28 Dec 2026).
test('a rule that recolours links under the pointer leaves the pill buttons alone', () => {
  const recolours = readdirSync(dir)
    .filter((file) => file.endsWith('.css'))
    .flatMap((file) =>
      [
        ...css(file)
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .matchAll(/([^{}]+)\{([^}]*)\}/g),
      ]
        .filter(([, , body]) => /(?:^|[;\s])color\s*:/.test(body))
        .flatMap(([, selectors]) => selectors.split(','))
        .map((selector) => selector.trim())
        .filter((selector) => /\.links\b.*:hover$/.test(selector)),
    );
  assert.deepEqual(recolours, ['.lp .links .hide-s:hover']);
  const nav = readFileSync(
    new URL('../src/components/landing/nav.tsx', import.meta.url),
    'utf8',
  );
  const pills = [...nav.matchAll(/<Pill\b[^>]*>/g)].map(([tag]) => tag);
  assert.ok(pills.length >= 2, 'the menu has its buttons');
  for (const pill of pills) assert.doesNotMatch(pill, /hide-s/);
  // The menu's plain links keep turning purple: every one carries the class.
  const inMenu = nav.slice(nav.indexOf('className="links"'));
  const links = [...inMenu.matchAll(/<(?:a|Link)\b[^>]*>/g)].map(
    ([tag]) => tag,
  );
  assert.ok(links.length >= 5, 'the menu has its links');
  for (const link of links) assert.match(link, /\bhide-s\b/);
});
