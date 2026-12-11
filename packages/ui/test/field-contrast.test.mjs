import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// WCAG 1.4.11 (owner, 11 Dec 2026): the resting boundary of a form field and of the secondary
// button reads at 3:1 or better against the page and the card behind it, and against the field's
// own fill. Text inside was already fine; focus and error states keep their own colours.
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const tokens = await read('../src/tokens.css');
const components = await read('../src/components.css');
const marketing = await read('../../../apps/web/src/app/marketing-v2.css');
const classicTokens = await read(
  '../../../apps/web/src/components/studio-styles/classic-tokens.ts',
);

const value = (css, name) =>
  new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, 'i').exec(css)?.[1];
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const atLeast3 = (border, grounds) => {
  for (const [name, hex] of Object.entries(grounds)) {
    assert.ok(
      ratio(border, hex) >= 3,
      `${border} on ${name} ${hex} is ${ratio(border, hex).toFixed(2)}:1`,
    );
  }
};

const light = {
  page: value(tokens, 'canvas'),
  white: value(tokens, 'surface-base'),
  card: value(tokens, 'surface-raised'),
  fill: value(tokens, 'surface-recessed'),
};

test('the resting field border reads 3:1 on the page, card and field fill in light', () => {
  const border = value(tokens, 'border-field');
  assert.ok(border, '--border-field is declared');
  atLeast3(border, light);
});

test('the secondary button boundary reads 3:1 on the page and card, and hover is firmer', () => {
  const line = value(tokens, 'btn-line');
  atLeast3(line, { ...light, button: value(tokens, 'btn-paper') });
  assert.ok(
    ratio(value(tokens, 'btn-line-hover'), light.card) >
      ratio(line, light.card),
  );
});

test('the shared field and the marketing fields use the one border token', () => {
  assert.match(
    components,
    /\.tm-input \{[^}]*border: 1px solid var\(--border-field\);/,
  );
  assert.equal(
    value(marketing, 'hp-field-border'),
    value(tokens, 'border-field'),
  );
  atLeast3(value(marketing, 'hp-field-border'), {
    page: value(marketing, 'hp-bg'),
    card: value(marketing, 'hp-card'),
    white: '#ffffff',
  });
});

test('Classic dark fields keep 3:1 on the dark page, card and field fill', () => {
  const dark =
    /fieldLine:\s*light\s*\?\s*'(#[0-9a-f]{6})'\s*:\s*'(#[0-9a-f]{6})'/i.exec(
      classicTokens,
    );
  assert.ok(dark, 'classicTokens sets fieldLine for light and dark');
  assert.equal(dark[1], value(tokens, 'border-field'));
  atLeast3(dark[2], { page: '#141210', card: '#1e1b18', fill: '#2a2622' });
});

test('the focus and error edges stay different from the resting border', () => {
  const border = value(tokens, 'border-field');
  assert.notEqual(border, value(tokens, 'brand-primary'));
  assert.match(tokens, /--edge-danger:\s*rgb\(194 56 44/);
  assert.match(
    components,
    /aria-invalid='true'\] \{\s*border: 1px solid var\(--edge-danger\);/,
  );
  assert.match(
    components,
    /\.tm-input:focus-visible \{\s*border-color: var\(--brand-primary\);/,
  );
});
