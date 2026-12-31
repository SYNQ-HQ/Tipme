import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const pathsIn = (text) =>
  Object.fromEntries(
    [...text.matchAll(/^\s{2}(\w+):\s*\n?\s*'([^']+)'/gm)].map((m) => [
      m[1],
      m[2].replace(/\s+/g, ' '),
    ]),
  );

test('every icon the website has is the same line in the app', () => {
  const web = pathsIn(
    read('../../web/src/components/dashboard-poster/nav-icon.tsx'),
  );
  const app = pathsIn(read('../src/ui/icon-paths.ts'));
  assert.ok(Object.keys(web).length > 30, 'the website’s icons were read');
  for (const [name, d] of Object.entries(web)) assert.equal(app[name], d, name);
});
