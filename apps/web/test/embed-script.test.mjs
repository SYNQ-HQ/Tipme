import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { EMBED_V1_SRI } from '../src/lib/embed/embed-version.ts';

// Public API step 7 (plan Task 3): /embed/v1.js is frozen once merged. A change ships as v2.js and
// v1.js stays served forever, so every snippet's integrity hash keeps matching.

const file = readFileSync(new URL('../public/embed/v1.js', import.meta.url));
const source = file.toString('utf8');

test('the committed integrity hash is the file’s SHA-384 (v1.js is frozen)', () => {
  assert.equal(
    EMBED_V1_SRI,
    `sha384-${createHash('sha384').update(file).digest('base64')}`,
  );
});

test('the script stays small: under 4 KB gzipped', () => {
  assert.ok(gzipSync(file).length < 4096, `${gzipSync(file).length} bytes`);
});

test('the script never stores, tracks or fetches anything', () => {
  for (const banned of [
    'document.cookie',
    'cookie',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'Storage',
    'fetch(',
    'XMLHttpRequest',
    'sendBeacon',
    'eval',
    'new Function',
    'innerHTML +=',
  ])
    assert.ok(!source.includes(banned), banned);
});

test('the only TipMe origin in the script is one constant', () => {
  const origins = source.match(/https?:\/\/[a-z0-9.-]+/gi) ?? [];
  assert.deepEqual(
    [...new Set(origins)].filter((o) => o !== 'http://www.w3.org'),
    ['https://usetipme.xyz'],
  );
  assert.equal(source.split("'https://usetipme.xyz'").length - 1, 1);
});

test('the script is plain ES2017 in one function, with one global guard', () => {
  assert.match(source, /^\/\*[\s\S]*?\*\/\s*\(function \(\) \{/);
  assert.match(source.trimEnd(), /\}\)\(\);$/);
  assert.ok(
    !/\bimport\b|\bexport\b|=>|\?\.|\?\?/.test(
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''),
    ),
  );
  const globals = [...source.matchAll(/window\.(__\w+)\s*=/g)].map((m) => m[1]);
  assert.deepEqual(globals, ['__tipmeEmbed']);
});
