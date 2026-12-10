import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isReservedHandle } from '@tipme/domain';

// Every address the marketing components print as an example must be one nobody can claim
// (review I3). The handles are read from the source, so a new example fails here until reserved.
const sources = [
  '../src/components/home/hero-cards.tsx',
  '../src/components/home/sections.tsx',
  '../src/app/pro/page.tsx',
  '../src/components/marketing/pro-switch-demo.tsx',
  '../src/components/marketing/where-you-meet-people.tsx',
];

test('every example handle in the marketing components is reserved', () => {
  const found = new Set();
  for (const file of sources) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const match of text.matchAll(/usetipme\.xyz\/@([a-z0-9_]{3,30})\b/g))
      found.add(match[1]);
    for (const match of text.matchAll(/\bhandle="([a-z0-9_]{3,30})"/g))
      found.add(match[1]);
    for (const list of text.matchAll(/HANDLES = \[([^\]]+)\]/g))
      for (const match of list[1].matchAll(/'([a-z0-9_]{3,30})'/g))
        found.add(match[1]);
  }
  // The Pro switch demo prints Zainab's address and the sample note "from utee" prints utee's
  // (HomepageV2 board, 9 Dec 2026); the hero cards name no address since 10 Dec 2026, and ada and
  // tobi stay reserved in the domain list.
  for (const handle of ['zainab', 'utee'])
    assert.ok(found.has(handle), `${handle} should be found in the examples`);
  for (const handle of found)
    assert.equal(isReservedHandle(handle), true, `${handle} must be reserved`);
});
