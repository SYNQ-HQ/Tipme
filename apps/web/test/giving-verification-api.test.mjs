import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// TipMe Giving, get-ready Task 4: the owner sends the organisation for verification. A source-level
// check; the behaviour itself is pinned in the e2e.
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const api = read('../src/lib/giving/setup-api.ts');
const section = read('../src/app/dashboard/giving/sections/verification.tsx');

test('setup-api exports the four verification calls', () => {
  for (const name of [
    'loadGivingVerification',
    'saveGivingVerification',
    'uploadGivingDocument',
    'submitGivingVerification',
  ])
    assert.match(api, new RegExp(`export const ${name}\\b`), name);
});

test('the verification section no longer carries the G-R38 ruling', () => {
  assert.doesNotMatch(section, /G-R38/);
});

test('only the owner reads the owner-only verification API', () => {
  // The read moved unchanged into useOwnerVerification (sections/use-verification.ts), shared by
  // today's section and the poster (G11). It is called once there, and nothing else reads it on
  // load.
  const hook = read('../src/app/dashboard/giving/sections/use-verification.ts');
  assert.equal(
    (hook.match(/loadGivingVerification\(/g) ?? []).length,
    1,
    'one call',
  );
  const start = hook.indexOf('export function useOwnerVerification');
  assert.ok(start >= 0, 'useOwnerVerification exists');
  const end = hook.indexOf('\nexport function', start + 1);
  const call = hook.indexOf('loadGivingVerification(');
  assert.ok(call > start && (end < 0 || call < end), 'inside it');
  assert.doesNotMatch(section, /loadGivingVerification\(/);
  // Each view calls the hook only inside its OwnerVerification, rendered once behind the owner check.
  const poster = read(
    '../src/components/dashboard-poster/giving/poster-giving-verification.tsx',
  );
  for (const [name, file] of [
    ['today', section],
    ['poster', poster],
  ]) {
    assert.doesNotMatch(file, /loadGivingVerification\(/, name);
    assert.equal(
      (file.match(/useOwnerVerification\(/g) ?? []).length,
      1,
      `${name}: one hook call`,
    );
    const owner = file.indexOf('function OwnerVerification');
    assert.ok(owner > 0, `${name}: OwnerVerification exists`);
    assert.ok(
      file.indexOf('useOwnerVerification(') > owner,
      `${name}: inside it`,
    );
    assert.equal(
      (file.match(/<OwnerVerification\b/g) ?? []).length,
      1,
      `${name}: rendered once`,
    );
    assert.match(
      file,
      /role === 'owner'\)?\s*return <OwnerVerification/,
      `${name}: rendered only behind role === owner`,
    );
  }
});
