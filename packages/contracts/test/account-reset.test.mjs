import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import {
  ACCOUNT_RESET_REFUSALS,
  accountResetTokenSchema,
} from '../dist/index.js';

test('a reset link token is 32 random bytes in base64url, and nothing else', () => {
  const token = randomBytes(32).toString('base64url');
  assert.equal(token.length, 43);
  assert.equal(accountResetTokenSchema.safeParse({ token }).success, true);
  for (const bad of [
    token.slice(1),
    `${token}A`,
    `${token.slice(1)}=`,
    `${token.slice(1)}+`,
    '',
  ])
    assert.equal(
      accountResetTokenSchema.safeParse({ token: bad }).success,
      false,
    );
  assert.equal(
    accountResetTokenSchema.safeParse({ token, extra: true }).success,
    false,
  );
});

test('every refusal a reset can answer with', () => {
  assert.equal(new Set(ACCOUNT_RESET_REFUSALS).size, 15);
  assert.ok(ACCOUNT_RESET_REFUSALS.includes('BANK_CHANGE_IN_PROGRESS'));
  assert.ok(ACCOUNT_RESET_REFUSALS.includes('FORBIDDEN'));
});
