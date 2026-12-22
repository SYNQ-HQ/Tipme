import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMail } from '../dist/index.js';

// Public API step 10: a key GitHub found in public, and a key TipMe staff revoked. Both name the key
// by its name, mode and last four, never the key; neither names a partner or implies an approval.

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const BANNED =
  /tm_(live|test)_(sk|pk)_|bachs|licen[cs]ed|regulat|approved|insured|protected/i;

test('a leaked live key: revoked at once, where it was found, roll it', () => {
  const out = renderMail(
    'api_key_leaked',
    {
      name: 'Shop server',
      mode: 'live',
      last4: 'h3Kd',
      revoked: true,
      url: 'https://github.com/example-dev/shop/blob/3f2a1c9/.env',
    },
    ctx,
  );
  assert.match(out.subject, /found in public/);
  assert.match(out.text, /Shop server/);
  assert.match(out.text, /h3Kd/);
  assert.match(out.text, /revoked it/);
  assert.match(out.text, /github\.com\/example-dev\/shop/);
  assert.doesNotMatch(`${out.subject} ${out.text} ${out.html}`, BANNED);
  assert.equal(out.snapshot, null, 'a security mail keeps no snapshot');
});

test('a leaked test key is kept: roll it yourself', () => {
  const out = renderMail(
    'api_key_leaked',
    { name: 'Laptop', mode: 'test', last4: 'Zx9Q', revoked: false, url: null },
    ctx,
  );
  assert.match(out.text, /still works/);
  assert.match(out.text, /Roll/);
  assert.doesNotMatch(out.text, /revoked it/);
  assert.doesNotMatch(`${out.subject} ${out.text} ${out.html}`, BANNED);
  assert.throws(() =>
    renderMail(
      'api_key_leaked',
      {
        name: 'x',
        mode: 'test',
        last4: 'Zx9Q',
        revoked: false,
        url: 'http://x.example',
      },
      ctx,
    ),
  );
});

test('revoked by staff: the staff words, word for word', () => {
  const out = renderMail(
    'api_key_revoked_by_staff',
    {
      name: 'Shop server',
      mode: 'live',
      last4: 'h3Kd',
      reason: 'The key was in a screenshot you posted.',
    },
    ctx,
  );
  assert.match(out.subject, /revoked/);
  assert.match(out.text, /TipMe staff revoked/);
  assert.match(out.text, /The key was in a screenshot you posted\./);
  assert.doesNotMatch(`${out.subject} ${out.text} ${out.html}`, BANNED);
  assert.equal(out.snapshot, null);
});
