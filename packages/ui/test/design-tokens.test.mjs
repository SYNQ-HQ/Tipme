import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const tokens = await readFile(
  new URL('../src/tokens.css', import.meta.url),
  'utf8',
);
const components = await readFile(
  new URL('../src/components.css', import.meta.url),
  'utf8',
);

test('the material contract exposes one semantic token for every physical role', () => {
  for (const name of [
    'canvas',
    'surface-raised',
    'surface-recessed',
    'surface-signature',
    'edge-light',
    'border-material',
    'shadow-raised-1',
    'shadow-raised-2',
    'shadow-recessed',
    'radius-control',
    'radius-field',
    'radius-card',
    'font-interface',
    'font-editorial',
    'numeric-variant',
    'duration-tactile',
    'duration-component',
    'duration-spatial',
    'duration-appreciation',
    'ease-physical',
    'lamp-red',
    'lamp-amber',
    'lamp-off',
    'stamp-ink',
    'edge-danger',
    'edge-warning',
    'key-face-dark',
    'text-on-night',
    'text-on-night-quiet',
    'link-on-night',
    'stamp-ok',
  ]) {
    const declarations = tokens.match(new RegExp(`--${name}:`, 'g')) ?? [];
    assert.equal(declarations.length, 1, `--${name} must be declared once`);
  }
});

test('the locked palette remains exact and shared components use semantic elevation', () => {
  assert.match(tokens, /--brand-primary:\s*#7a32f9;/i);
  assert.match(tokens, /--surface-base:\s*#ffffff;/i);
  assert.match(tokens, /--text-primary:\s*#000000;/i);
  assert.doesNotMatch(components, /var\(--shadow-(?:card|float)\)/);
});

// Crisper text without a new style (owner, 8 Dec 2026): darker quiet inks, a firmer hairline, a 13 px
// smallest size and weight 500 for quiet text (Manrope is variable, 200–800, so no new file).
test('quiet text is darker, the smallest size is 13 px and quiet text has its own weight', () => {
  const value = (name) =>
    new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens)?.[1].trim();
  assert.equal(value('text-secondary'), '#46433e');
  assert.equal(value('text-tertiary'), '#5d5a54');
  assert.equal(value('text-on-night-quiet'), '#dcd8cf');
  assert.equal(value('border-subtle'), '#cfcdc6');
  assert.equal(value('text-xs'), '0.8125rem');
  assert.equal(value('weight-quiet'), '500');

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
  const canvas = value('canvas');
  assert.ok(ratio(value('text-secondary'), canvas) >= 8.5, 'secondary ~8.8:1');
  assert.ok(ratio(value('text-tertiary'), canvas) >= 6, 'tertiary ~6.1:1');
  assert.ok(
    ratio(value('text-on-night-quiet'), value('key-face-dark')) >= 10.8,
  );
});
