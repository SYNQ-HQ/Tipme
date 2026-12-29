import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PUBLIC_HOST } from '../lib/public-document.mjs';

// The header the live docs are served with (deploy/edge/Caddyfile, docs_headers).
const caddy = readFileSync(
  new URL('../../../deploy/edge/Caddyfile', import.meta.url),
  'utf8',
);
const [, block] = caddy.split('(docs_headers)');
const policy = Object.fromEntries(
  block
    .match(/Content-Security-Policy "([^"]+)"/)[1]
    .split(';')
    .map((rule) => rule.trim().split(/\s+/))
    .map(([name, ...values]) => [name, values]),
);

test('“Try it” may call the public API from the docs, and nothing else', () => {
  assert.deepEqual(policy['connect-src'], ["'self'", PUBLIC_HOST]);
});

test('the code colours may compile WebAssembly, and text still never runs as code', () => {
  assert.ok(policy['script-src'].includes("'wasm-unsafe-eval'"));
  assert.ok(!policy['script-src'].includes("'unsafe-eval'"));
});
