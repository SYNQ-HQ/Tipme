import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { referralRefusal } from '../src/lib/referral-ops-words.ts';

// Ops → Referrals: "Make again…" re-makes a past BRM by their account id. Staff never retype an
// email, and an account that is gone gets a plain refusal (source test, like the other ops pages).
const page = readFileSync(
  new URL('../src/app/ops/referrals/brms.tsx', import.meta.url),
  'utf8',
);
const make = page.slice(
  page.indexOf('function MakeBrm('),
  page.indexOf('function BrmRow('),
);

test('again mode shows the name as fixed text and posts the account id, not an email', () => {
  assert.match(page, /accountId: row\.accountId/);
  assert.match(make, /body: accountId\s*\? \{ accountId, displayName/);
  assert.match(make, /Making \{displayName\} a BRM again/);
  // The email field only exists for a first-time BRM.
  assert.match(
    make,
    /\{accountId \? \([\s\S]*?\) : \(\s*<InputField[^>]*id=\{`\$\{id\}-email`\}/,
  );
});

test('again mode puts focus on the name field, since there is no email field to take it', () => {
  assert.match(
    make,
    /Making \{displayName\} a BRM again\. They get a new period\./,
  );
  assert.doesNotMatch(make, /keep their\s+code/);
  const name = make.slice(make.indexOf('id={`${id}-name`}'));
  assert.match(
    name.slice(0, name.indexOf('/>')),
    /autoFocus=\{Boolean\(accountId\)\}/,
  );
});

test('an account that no longer exists is refused in plain words', () => {
  const words = referralRefusal(
    { status: 404, code: 'BRM_ACCOUNT_NOT_FOUND' },
    'make',
  );
  assert.equal(
    words,
    'That account no longer exists, so it can’t be made a BRM again.',
  );
});
