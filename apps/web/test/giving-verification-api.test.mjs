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
  assert.match(
    section,
    /role === 'owner'[\s\S]*loadGivingVerification|loadGivingVerification[\s\S]*role === 'owner'/,
  );
});
