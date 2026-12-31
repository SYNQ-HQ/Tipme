import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const swaps = path.resolve(import.meta.dirname, '../src/swaps');
const web = path.resolve(import.meta.dirname, '../../web/src');
/** Parts that only mean something in a browser tab: leaving the page for the preview password's own page. */
const BROWSER_ONLY = {
  'lib/preview-expired.ts': [
    'PREVIEW_STILL_HERE_MS',
    'PreviewPage',
    'createPreviewLeave',
    'resetPreviewLeaveForTests',
  ],
};
/** The names a file exports, types too. `export *` hands on everything, so it can lack nothing. */
function namesIn(text) {
  const names = new Set();
  for (const m of text.matchAll(
    /^export (?:async )?(?:const|let|function\*?|class|type|interface) (\w+)/gm,
  ))
    names.add(m[1]);
  for (const m of text.matchAll(/^export (?:type )?\{([^}]+)\}/gm))
    for (const one of m[1].split(',')) {
      const name = one
        .trim()
        .replace(/^type /, '')
        .split(/\s+as\s+/)
        .pop();
      if (name) names.add(name);
    }
  return names;
}
const original = (rel) =>
  ['.ts', '.tsx']
    .map((end) => path.join(web, rel.replace(/(\.ios)?\.tsx?$/, end)))
    .find((file) => existsSync(file));

for (const entry of readdirSync(swaps, { recursive: true }).filter((file) =>
  /\.tsx?$/.test(file),
))
  test(`the phone version of ${entry} offers what the website's does`, () => {
    const source = original(entry);
    assert.ok(source, `the website has ${entry}`);
    const mine = readFileSync(path.join(swaps, entry), 'utf8');
    if (/^export \*/m.test(mine)) return;
    const have = namesIn(mine);
    const missing = [...namesIn(readFileSync(source, 'utf8'))].filter(
      (name) => !have.has(name) && !BROWSER_ONLY[entry]?.includes(name),
    );
    assert.deepEqual(missing, []);
  });
