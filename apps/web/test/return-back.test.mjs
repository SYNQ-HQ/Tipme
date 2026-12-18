import assert from 'node:assert/strict';
import { test } from 'node:test';
import { awaitsReturnLink, safeReturnHref } from '../src/lib/return-back.ts';

// The receipt's "Back to <site>" (the public board's C8, owner 17 Dec 2026).

test('Back links only to http or https addresses', () => {
  assert.equal(
    safeReturnHref('https://shop.example.com/done?checkout_id=chk_1'),
    'https://shop.example.com/done?checkout_id=chk_1',
  );
  assert.equal(
    safeReturnHref('http://localhost:3000/done'),
    'http://localhost:3000/done',
  );
  for (const bad of [
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,hi',
    'ftp://shop.example.com/',
    '/relative/path',
    'not a url',
    '',
    null,
    undefined,
  ]) {
    assert.equal(safeReturnHref(bad), null, String(bad));
  }
});

test('the “link back appears here” line shows while the tip is not final, collected included', () => {
  for (const state of ['waiting', 'checking', 'collected'])
    assert.equal(awaitsReturnLink(state), true, state);
  for (const state of ['paid', 'declined', 'cancelled'])
    assert.equal(awaitsReturnLink(state), false, state);
});
