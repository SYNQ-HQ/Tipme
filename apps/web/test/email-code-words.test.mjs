import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CODE_EXPIRED_WORDS,
  codeRequestRefusal,
  minutesToWait,
  recoveryCheckWords,
  recoveryCodeRequestWords,
  signedOutRecoveryWords,
  signInCodeWords,
  signInVerifyWords,
} from '../src/lib/email-code-words.ts';
import { bankFormMessage } from '../src/lib/bank-form-words.ts';
import {
  refusalStep,
  withdrawRefusalWords,
} from '../src/lib/giving/giving-settlement-view.ts';
import { spentCode } from '../src/lib/giving/settlement-bank.ts';

// The email-code lockout fixes (owner, 18 Dec 2026): a code request that sends nothing says why
// and for how long, and a right code that ran out says so on its own.

test('the wait is in whole minutes, rounded up, never under one', () => {
  assert.equal(minutesToWait(899), 15);
  assert.equal(minutesToWait(60), 1);
  assert.equal(minutesToWait(61), 2);
  assert.equal(minutesToWait(1), 1);
  // No figure (an older API, or a lock met when checking): the lock's full 15 minutes.
  assert.equal(minutesToWait(undefined), 15);
});

test('locked: when a new code can be asked for', () => {
  assert.equal(
    codeRequestRefusal({ code: 'SIGN_IN_LOCKED', retryAfterSeconds: 540 }),
    'Too many wrong codes. You can ask for a new code in 9 minutes.',
  );
  assert.equal(
    codeRequestRefusal({ code: 'SIGN_IN_LOCKED', retryAfterSeconds: 30 }),
    'Too many wrong codes. You can ask for a new code in 1 minute.',
  );
});

test('three codes in the hour: use the newest email, or wait', () => {
  assert.equal(
    codeRequestRefusal({ code: 'TOO_MANY_CODES', retryAfterSeconds: 1500 }),
    'You’ve asked for 3 codes in the last hour. Use the newest email, or try again in 25 minutes.',
  );
  // No figure: at most an hour.
  assert.equal(
    codeRequestRefusal({ code: 'TOO_MANY_CODES' }),
    'You’ve asked for 3 codes in the last hour. Use the newest email, or try again in 60 minutes.',
  );
});

test('anything else is left to the screen’s own words', () => {
  assert.equal(codeRequestRefusal({ code: 'RATE_LIMITED' }), null);
  assert.equal(codeRequestRefusal({ code: 'NETWORK' }), null);
});

test('sign-in: sending a code', () => {
  assert.equal(
    signInCodeWords({ code: 'SIGN_IN_LOCKED', retryAfterSeconds: 600 }),
    'Too many wrong codes. You can ask for a new code in 10 minutes.',
  );
  assert.equal(
    signInCodeWords({ code: 'TOO_MANY_CODES', retryAfterSeconds: 3000 }),
    'You’ve asked for 3 codes in the last hour. Use the newest email, or try again in 50 minutes.',
  );
  // The address-wide limit keeps today's words (tests/e2e/account-poster.spec.ts).
  assert.equal(
    signInCodeWords({ code: 'RATE_LIMITED' }),
    'Too many codes were requested. Please wait a while and try again.',
  );
  assert.equal(
    signInCodeWords({ code: 'NETWORK' }),
    'We couldn’t send a code. Check your connection and try again.',
  );
});

test('sign-in: checking a code', () => {
  assert.equal(
    signInVerifyWords({ code: 'CODE_EXPIRED' }),
    'That code has expired. Send a new one.',
  );
  assert.equal(
    signInVerifyWords({ code: 'CODE_INVALID' }),
    'That code isn’t right or has expired. Check it, or send a new one.',
  );
  assert.equal(
    signInVerifyWords({ code: 'SIGN_IN_LOCKED' }),
    'Too many wrong codes. You can ask for a new code in 15 minutes.',
  );
  assert.equal(signInVerifyWords({ code: 'OTHER' }), null);
});

test('bank forms: an expired code, and the waits', () => {
  assert.equal(bankFormMessage('CODE_EXPIRED'), CODE_EXPIRED_WORDS);
  assert.equal(
    bankFormMessage('SIGN_IN_LOCKED', 420),
    'Too many wrong codes. You can ask for a new code in 7 minutes.',
  );
  assert.equal(
    bankFormMessage('TOO_MANY_CODES', 120),
    'You’ve asked for 3 codes in the last hour. Use the newest email, or try again in 2 minutes.',
  );
  assert.equal(
    bankFormMessage('RATE_LIMITED'),
    'Too many tries. Please wait a while and try again.',
  );
});

test('Giving: an expired code stays on the code step, and the waits are said', () => {
  assert.equal(withdrawRefusalWords('CODE_EXPIRED'), CODE_EXPIRED_WORDS);
  assert.equal(refusalStep('CODE_EXPIRED'), 'code');
  assert.equal(spentCode('CODE_EXPIRED'), false);
  assert.equal(
    withdrawRefusalWords('TOO_MANY_CODES', undefined, 900),
    'You’ve asked for 3 codes in the last hour. Use the newest email, or try again in 15 minutes.',
  );
  assert.equal(
    withdrawRefusalWords('SIGN_IN_LOCKED', undefined, 300),
    'Too many wrong codes. You can ask for a new code in 5 minutes.',
  );
});

test('recovery email (signed in): asking for a code says the wait', () => {
  assert.equal(
    recoveryCodeRequestWords({
      code: 'SIGN_IN_LOCKED',
      retryAfterSeconds: 360,
    }),
    'Too many wrong codes. You can ask for a new code in 6 minutes.',
  );
  assert.equal(
    recoveryCodeRequestWords({
      code: 'TOO_MANY_CODES',
      retryAfterSeconds: 1200,
    }),
    'You’ve asked for 3 codes in the last hour. Use the newest email, or try again in 20 minutes.',
  );
  assert.equal(
    recoveryCodeRequestWords({ code: 'SAME_AS_SIGN_IN_EMAIL' }),
    'Use a different address from your sign-in email.',
  );
  assert.equal(
    recoveryCodeRequestWords({ code: 'EMAIL_INVALID' }),
    'Check the address and try again.',
  );
  assert.match(
    recoveryCodeRequestWords({ code: 'RECOVERY_EMAIL_HELD' }),
    /stays as it is for 72 hours/,
  );
  assert.equal(
    recoveryCodeRequestWords({ code: 'NETWORK' }),
    'We couldn’t send a code. Try again in a while.',
  );
});

test('recovery email (signed in): checking a code', () => {
  assert.equal(
    recoveryCheckWords({ code: 'CODE_EXPIRED' }),
    CODE_EXPIRED_WORDS,
  );
  assert.equal(
    recoveryCheckWords({ code: 'SIGN_IN_LOCKED' }),
    'Too many wrong codes. You can ask for a new code in 15 minutes.',
  );
  assert.equal(
    recoveryCheckWords({ code: 'CODE_INVALID' }),
    'That code isn’t right or has expired. After 5 wrong tries, wait 15 minutes.',
  );
  assert.equal(
    recoveryCheckWords({ code: 'CODE_INVALID' }, { two: true }),
    'One of those codes isn’t right or has expired. After 5 wrong tries, wait 15 minutes.',
  );
});

test('recovery (signed out): a late code says so; anything else is the usual wrong-code words', () => {
  // /recover has no resend on either step, so a late code sends the person back to the start.
  assert.equal(
    signedOutRecoveryWords('CODE_EXPIRED'),
    'That code has expired. Start again to get a new one.',
  );
  assert.equal(
    signedOutRecoveryWords('CODE_INVALID'),
    'That code isn’t right or has expired. Check it, or wait 15 minutes and send a new one.',
  );
});

test('sign-in: the bot check said no, or never ran, and no code was sent', () => {
  assert.equal(
    signInCodeWords({ code: 'SIGN_IN_CHECK_FAILED' }),
    'The security check didn’t pass, so we didn’t send a code. Please try again.',
  );
  const required = (why) =>
    signInCodeWords({ code: 'SIGN_IN_CHECK_REQUIRED' }, why);
  // Blocked, or no reason known.
  for (const why of [undefined, 'blocked'])
    assert.equal(
      required(why),
      'We couldn’t run a quick security check, so we didn’t send a code. Refresh the page and try again. If you block ads or scripts, allow challenges.cloudflare.com.',
    );
  // Only then does allowing Cloudflare help: every other cause says what does.
  for (const [why, words] of [
    ['failed', /didn’t pass.*another browser or network/],
    ['clock', /date and time/],
    ['slow', /took too long.*connection/],
    ['unfinished', /wasn’t finished in time/],
    ['unsupported', /browser can’t run/],
    ['our-side', /isn’t working right now.*support@usetipme\.xyz/],
  ]) {
    assert.match(required(why), words, why);
    assert.match(required(why), /we didn’t send a code/, why);
    assert.doesNotMatch(required(why), /challenges\.cloudflare\.com/, why);
  }
  // Another refusal keeps its own words, whatever the check did.
  assert.equal(
    signInCodeWords({ code: 'RATE_LIMITED' }, 'clock'),
    signInCodeWords({ code: 'RATE_LIMITED' }),
  );
});

test('an account the bank gives no name for asks to check the number, not to try the partner again', () => {
  assert.match(bankFormMessage('BANK_NAME_UNKNOWN'), /account number/);
});
