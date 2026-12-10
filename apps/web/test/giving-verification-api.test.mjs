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
  // The call sits inside OwnerVerification, and nothing else in the file calls it.
  const calls = section.match(/loadGivingVerification\(/g) ?? [];
  assert.equal(calls.length, 1, 'one call');
  const start = section.indexOf('function OwnerVerification');
  assert.ok(start > 0, 'OwnerVerification exists');
  assert.ok(section.indexOf('loadGivingVerification(') > start, 'inside it');
  // It is rendered only after the owner check, and only once.
  const renders = section.match(/<OwnerVerification\b/g) ?? [];
  assert.equal(renders.length, 1, 'rendered once');
  assert.match(
    section,
    /role === 'owner'\)?\s*return <OwnerVerification/,
    'rendered only behind role === owner',
  );
});
