import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// Every poster page sheet is linked by the dashboard layout, so all of them are on every dashboard
// page. Each page keeps its rules under its own root class (.dpt for Tips, .dpq for My QR...); two
// pages sharing a root would restyle each other (Settings' and Page Studio's .dpst-grid did).
const dir = new URL('../src/components/dashboard-poster/', import.meta.url);

// The frame (.dps) and the shared poster parts (.dp, .dp-*) are meant for every page.
const SHARED = new Set(['dp', 'dps']);

/** A page's family: its sheet name without the poster prefix and a -sheet or -lower part. */
const familyOf = (file) =>
  file
    .replace(/^dashboard-poster-/, '')
    .replace(/\.css$/, '')
    .replace(/-(sheet|lower)$/, '');

/** The root class of each selector in a sheet: its first poster class past the frame. */
function rootsOf(css) {
  const roots = new Set();
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selectors] of plain.matchAll(/([^{}@;]+)\{/g))
    for (const selector of selectors.split(',')) {
      const root = [...selector.matchAll(/\.(dp[a-z0-9]*)(?![a-z0-9])/g)]
        .map((match) => match[1])
        .find((name) => !SHARED.has(name));
      if (root) roots.add(root);
    }
  return roots;
}

test('no two poster pages share a root class', () => {
  const owners = new Map();
  for (const file of readdirSync(dir).filter(
    (name) =>
      name.startsWith('dashboard-poster-') &&
      name.endsWith('.css') &&
      name !== 'dashboard-poster-shell.css',
  ))
    for (const root of rootsOf(readFileSync(new URL(file, dir), 'utf8'))) {
      const families = owners.get(root) ?? new Set();
      families.add(familyOf(file));
      owners.set(root, families);
    }
  const shared = [...owners]
    .filter(([, families]) => families.size > 1)
    .map(([root, families]) => `.${root}: ${[...families].join(', ')}`);
  assert.deepEqual(shared, []);
});
