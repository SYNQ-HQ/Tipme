import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ownerCodeProblem,
  ownerCodeSentWords,
} from '../src/lib/business/owner-code-words.ts';

test('the code step says where the code went and whom it invites', () => {
  assert.equal(
    ownerCodeSentWords('a••@example.com', 'Ada'),
    'We’ve sent a code to a••@example.com. Enter it to invite Ada as an owner.',
  );
  assert.equal(
    ownerCodeSentWords('a••@example.com', null),
    'We’ve sent a code to a••@example.com. Enter it to make a link that invites an owner.',
  );
});

test('a refused code says why, and when to come back', () => {
  assert.match(
    ownerCodeProblem({
      code: 'OWNER_INVITE_HELD',
      availableFrom: '2026-12-28T09:00:00.000Z',
    }),
    /^You changed your sign-in email recently, so you can’t invite an owner until .*28 Dec/,
  );
  assert.match(
    ownerCodeProblem({ code: 'SIGN_IN_LOCKED', retryAfterSeconds: 120 }),
    /2 minutes/,
  );
  for (const code of ['CODE_INVALID', 'CODE_EXPIRED'])
    assert.match(ownerCodeProblem({ code }), /new one/);
  assert.match(
    ownerCodeProblem({ code: 'EMAIL_VERIFICATION_REQUIRED' }),
    /Settings.* 72 hours after/,
  );
  assert.match(
    ownerCodeProblem({
      code: 'OWNER_INVITE_OPEN',
      availableFrom: '2026-12-28T09:00:00.000Z',
    }),
    /^They already have an open invitation to be an owner, until 28 Dec.*\. To send a new one, cancel that one first\.$/,
  );
  // Anything else is the invite form's own to word.
  assert.equal(ownerCodeProblem({ code: 'ALREADY_A_MEMBER' }), null);
});
