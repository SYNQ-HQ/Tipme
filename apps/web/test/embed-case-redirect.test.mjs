import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

// Review round 3: header sources ignore case, so /Embed/… would get the embed's frame-anyone
// headers. The proxy sends any other casing of /embed/ to the lower-case path first (308), and
// that redirect itself refuses frames. Same origin, path only: never an open redirect.

register('./tsx-alias-loader.mjs', import.meta.url);
// proxy.ts imports `next/server` as the app's bundler does; plain Node needs the file name.
register(
  'data:text/javascript,' +
    encodeURIComponent(
      "export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }",
    ),
);
const { embedCaseTarget } = await import('../src/lib/embed/embed-path.ts');
const { NextRequest } = await import('next/server.js');
const { proxy } = await import('../src/proxy.ts');

const ORIGIN = 'https://usetipme.example';

test('another casing of /embed/ goes to the lower-case path, keeping the query', () => {
  assert.equal(embedCaseTarget('/Embed/ada', ''), '/embed/ada');
  assert.equal(
    embedCaseTarget('/Embed/ada', '?style=card&src=Menu'),
    '/embed/ada?style=card&src=Menu',
  );
  assert.equal(embedCaseTarget('/EMBED/v1.js', ''), '/embed/v1.js');
  assert.equal(embedCaseTarget('/eMbed/x/y', ''), '/embed/x/y');
  assert.equal(embedCaseTarget('/Embed/Tobi_S', ''), '/embed/tobi_s');
});

test('the lower-case /embed/ and everything else are left alone', () => {
  for (const path of [
    '/embed/ada',
    '/embed/v1.js',
    '/embed/Tobi_S',
    '/embed/ada/x',
    '/Embed',
    '/embed',
    '/Embedded/ada',
    '/@Ada',
    '/',
  ])
    assert.equal(embedCaseTarget(path, ''), null, path);
});

test('never another site: the target is always a path on this one', () => {
  for (const path of [
    '/Embed//evil.com',
    '/EMBED/%2F%2Fevil.com',
    '/Embed/\\evil.com',
    '/Embed/..//evil.com',
  ]) {
    const target = embedCaseTarget(path, '');
    assert.ok(target?.startsWith('/embed/'), path);
    assert.equal(new URL(target, ORIGIN).origin, ORIGIN, path);
  }
});

const run = (path) => proxy(new NextRequest(new URL(path, ORIGIN)));

test('the proxy answers 308 to the lower-case path, and the redirect refuses frames', async () => {
  const response = await run('/Embed/ada?style=card');
  assert.equal(response.status, 308);
  assert.equal(
    response.headers.get('location'),
    `${ORIGIN}/embed/ada?style=card`,
  );
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(
    response.headers.get('content-security-policy'),
    "frame-ancestors 'none'",
  );
  for (const path of ['/Embed//evil.com', '/EMBED/%2F%2Fevil.com']) {
    const odd = await run(path);
    assert.equal(odd.status, 308, path);
    assert.equal(new URL(odd.headers.get('location')).origin, ORIGIN, path);
  }
});
