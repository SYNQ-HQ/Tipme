import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeNext } from '../src/lib/safe-next.ts';

const origin = 'http://localhost:3000';

test('fix: only paths on this site are followed after signing in', () => {
  for (const evil of [
    '/\\evil.com',
    '/\t/evil.com',
    '//evil.com',
    'https://evil.com',
    '/%5Cevil.com',
    'javascript:alert(1)',
    null,
    '',
  ])
    assert.equal(safeNext(evil, origin), '/dashboard', String(evil));
  assert.equal(
    safeNext('/dashboard/tips?status=paid', origin),
    '/dashboard/tips?status=paid',
  );
  assert.equal(safeNext('/dashboard/settings', origin), '/dashboard/settings');
});

test('staff can be sent back into the admin area, and only there besides the dashboard', () => {
  assert.equal(safeNext('/ops', origin), '/ops');
  assert.equal(
    safeNext('/ops/issues/0192?status=open', origin),
    '/ops/issues/0192?status=open',
  );
  for (const other of [
    '/opsx',
    '/ops.evil',
    '/people/ops',
    '/sign-in?next=/ops',
  ])
    assert.equal(safeNext(other, origin), '/dashboard', other);
});

test('the Pro page sends a signed-out buyer to sign in and back to /pro, and only /pro', () => {
  assert.equal(safeNext('/pro', origin), '/pro');
  for (const other of ['/pro/x', '/proper', '/pro.evil', '//pro'])
    assert.equal(safeNext(other, origin), '/dashboard', other);
});

test('Connect with TipMe: signing in returns to the exact consent request, and only that path', () => {
  const request =
    '/oauth/authorize?response_type=code&client_id=app_abcdefghijklmnopqrstuvwx&redirect_uri=https%3A%2F%2Fbooks.example.com%2Fback&scope=pages%3Aread+tips%3Aread&state=xyz&code_challenge=abc&code_challenge_method=S256';
  assert.equal(safeNext(request, origin), request);
  assert.equal(safeNext('/oauth/authorize', origin), '/oauth/authorize');
  for (const other of [
    '//evil.example/oauth/authorize',
    '/\\evil.example/oauth/authorize',
    'https://evil.example/oauth/authorize?client_id=x',
    '/oauth/authorize/x',
    '/oauth/authorizex',
    '/oauth',
    '/oauth/token',
    '/%2Foauth/authorize',
    '/x/../oauth/authorize/../../evil',
  ])
    assert.equal(safeNext(other, origin), '/dashboard', other);
  // The query is kept as the browser resolved it; a hash never travels.
  assert.equal(
    safeNext('/oauth/authorize?state=a#frag', origin),
    '/oauth/authorize?state=a',
  );
});
