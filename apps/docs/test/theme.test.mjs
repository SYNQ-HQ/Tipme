import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');
const block = (css, selector) =>
  new RegExp(
    `${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`,
  ).exec(css)?.[1] ?? '';

test('light theme: cream ground, near-black text, TipMe purple', () => {
  const light = block(read('app/global.css'), '@theme');
  assert.match(light, /--color-fd-background:\s*#f4f2ee;/i);
  assert.match(light, /--color-fd-foreground:\s*#0b0b0b;/i);
  assert.match(light, /--color-fd-primary:\s*#7a32f9;/i);
});

test('dark theme: black ground, white text, lavender for purple text on black', () => {
  const dark = block(read('app/global.css'), '.dark');
  assert.match(dark, /--color-fd-background:\s*#0b0b0b;/i);
  assert.match(dark, /--color-fd-foreground:\s*#ffffff;/i);
  assert.match(dark, /--color-fd-primary:\s*#b58cff;/i);
});

test('fonts are the landing faces from local copies, never a font service', () => {
  const layout = read('app/layout.tsx');
  assert.match(layout, /from 'next\/font\/local'/);
  assert.match(layout, /\.\.\/fonts\/Manrope-Latin\.woff2/);
  assert.doesNotMatch(layout, /next\/font\/google/);
});

test('the logo is the web app wordmark, drawn from its two masks', () => {
  const css = read('app/global.css');
  assert.match(css, /\/brand\/tipme-wordmark-ink\.png/);
  assert.match(css, /\/brand\/tipme-wordmark-accent\.png/);
  assert.match(read('lib/layout.shared.tsx'), /<Wordmark/);
});

test('the reference reads the one OpenAPI source value, with Try it on', () => {
  assert.match(read('lib/openapi.ts'), /readFile\(OPENAPI_SOURCE/);
  assert.match(read('lib/openapi.ts'), /publicDocument\(/);
  const page = read('components/api-page.tsx');
  assert.doesNotMatch(page, /enabled:\s*false/);
  // Every request goes through the rule for which key may do what.
  assert.match(page, /onRequestInit:[^\n]*\n?[^\n]*tryItRequest\(/);
});

test('search is the static index, with no server', () => {
  assert.match(read('app/api/search/route.ts'), /staticGET/);
  assert.match(read('components/search.tsx'), /useStaticSearch/);
  assert.match(read('next.config.mjs'), /output:\s*'export'/);
});
