import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { isReservedHandle } from '@tipme/domain';

// Every address the marketing components print as an example must be one nobody can claim
// (review I3). The handles are read from the source, so a new example fails here until reserved.
const landing = new URL('../src/components/landing/', import.meta.url);
const sources = [
  ...readdirSync(landing)
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => new URL(name, landing).pathname),
  '../src/lib/landing/creators.ts',
  '../src/app/pro/page.tsx',
  '../src/components/marketing/where-you-meet-people.tsx',
];

test('every example handle in the marketing components is reserved', () => {
  const found = new Set();
  for (const file of sources) {
    const text = readFileSync(
      file.startsWith('/') ? file : new URL(file, import.meta.url),
      'utf8',
    );
    for (const match of text.matchAll(/usetipme\.xyz\/@([a-z0-9_]{3,30})\b/g))
      found.add(match[1]);
    for (const match of text.matchAll(/\bhandle="([a-z0-9_]{3,30})"/g))
      found.add(match[1]);
    for (const list of text.matchAll(/HANDLES = \[([^\]]+)\]/g))
      for (const match of list[1].matchAll(/'([a-z0-9_]{3,30})'/g))
        found.add(match[1]);
  }
  // The Pro switch demo that printed Zainab's address came out with the staging redesign (#423,
  // 12 Dec 2026); the home page prints no example address (its handle text is the visitor's own
  // name), and ada, tobi and zainab stay reserved in the domain list.
  for (const handle of found)
    assert.equal(isReservedHandle(handle), true, `${handle} must be reserved`);
});
