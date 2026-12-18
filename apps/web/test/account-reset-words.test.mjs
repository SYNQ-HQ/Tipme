import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNT_RESET_REFUSALS } from '@tipme/contracts';
import { readFileSync } from 'node:fs';
import {
  CANCEL_FAILED_WORDS,
  cancelFailedTitle,
  lastRefusalWords,
  resetReadFailure,
  OPS_RESET_REFUSAL_WORDS,
  PERSON_RESET_REFUSAL_WORDS,
  RESET_CLEARS,
  RESET_KEEPS,
  cancelRequest,
  pendingLine,
  resetPaymentLine,
  startRefusalWords,
} from '../src/lib/account-reset-words.ts';
import { when } from '../src/lib/ops-when.ts';

const OPEN = {
  resetId: '0b1e4d6a-1111-4c2d-8e3f-00000000a1b2',
  maskedEmail: 'j•••@g•••.com',
  requestedBy: 's•••@t•••.com',
  createdAt: '2026-12-03T09:05:00.000Z',
  expiresAt: '2026-12-04T09:05:00.000Z',
  lastRefusal: null,
};

const plainWords = (text, where) => {
  assert.ok(!/[A-Z_]{4,}/.test(text), `code-like token in ${where}: ${text}`);
  assert.ok(!/bachs/i.test(text), `provider named in ${where}: ${text}`);
  assert.ok(!/licen[cs]ed|approved/i.test(text), `claim in ${where}: ${text}`);
};

test('staff and person words cover every refusal code, and nothing else', () => {
  for (const [name, map] of [
    ['staff', OPS_RESET_REFUSAL_WORDS],
    ['person', PERSON_RESET_REFUSAL_WORDS],
  ]) {
    assert.deepEqual(
      Object.keys(map).sort(),
      [...ACCOUNT_RESET_REFUSALS].sort(),
      name,
    );
    for (const [code, text] of Object.entries(map)) {
      assert.ok(text.length > 0, `${name} ${code}`);
      plainWords(text, `${name} ${code}`);
    }
  }
});

test('the staff words are the approved copy', () => {
  assert.deepEqual(OPS_RESET_REFUSAL_WORDS, {
    HAS_BALANCE: 'They still have money with us',
    PAYOUT_IN_PROGRESS: 'A withdrawal is on its way',
    PAYMENT_IN_PROGRESS: 'A tip to them is still being paid',
    SHARE_IN_PROGRESS: 'A business share is still moving',
    PRO_PAYMENT_IN_PROGRESS: "A Pro payment isn't settled yet",
    BANK_CHANGE_IN_PROGRESS: "They're changing their bank account right now",
    WITHDRAWAL_HOLD: 'Their withdrawals are on hold',
    PAYMENT_SETUP_IN_PROGRESS:
      'Their payment setup is stuck mid-way. Resolve it first (payment repair), then start the reset again',
    RECOVERY_OPEN: 'An account recovery is open',
    PAGE_SUSPENDED: 'The page is paused. Unpause it first',
    EMAIL_VERIFICATION_REQUIRED: 'They have no verified email',
    CANNOT_RESET_SELF: "You can't reset your own page",
    PROFILE_NOT_FOUND: "There's no page to reset",
    INVALID_INPUT: 'This is a release-check page',
    FORBIDDEN: 'The person who sent the link no longer can. Send a new link',
  });
});

test('the person words are the approved copy; the rest ask them to reply to the email', () => {
  const support =
    "We can't reset your page right now. Reply to our email and our support team will help.";
  assert.deepEqual(PERSON_RESET_REFUSAL_WORDS, {
    HAS_BALANCE: "Withdraw what's in your balance, then open this link again.",
    PAYOUT_IN_PROGRESS:
      'Wait for your withdrawal to arrive, then open this link again.',
    PAYMENT_IN_PROGRESS:
      'A tip to you is still being paid. Open this link again in a few minutes.',
    SHARE_IN_PROGRESS:
      'Some money is still moving on your account. Open this link again in a little while.',
    PRO_PAYMENT_IN_PROGRESS:
      "Your Pro payment isn't settled yet. Open this link again once it is.",
    BANK_CHANGE_IN_PROGRESS:
      "You're changing your bank account. Finish that, then open this link again.",
    WITHDRAWAL_HOLD: support,
    PAYMENT_SETUP_IN_PROGRESS: support,
    RECOVERY_OPEN: support,
    PAGE_SUSPENDED: support,
    EMAIL_VERIFICATION_REQUIRED: support,
    CANNOT_RESET_SELF: support,
    PROFILE_NOT_FOUND: support,
    INVALID_INPUT: support,
    FORBIDDEN: support,
  });
});

test('the payment line says which case applies', () => {
  assert.equal(
    resetPaymentLine('keep'),
    'Their payment setup has received money, so it stays; they change their bank account the normal way',
  );
  assert.equal(
    resetPaymentLine('clear'),
    "Their payment setup was never used, so it's cleared too",
  );
});

test('the pending line names the masked address, who sent it, and when, in ops time', () => {
  assert.equal(
    pendingLine({ paymentSetup: 'keep', open: OPEN }),
    `Reset link sent to j•••@g•••.com by s•••@t•••.com at ${when(OPEN.createdAt)}, expires ${when(OPEN.expiresAt)}`,
  );
  // Lagos time, as the rest of ops: 09:05 UTC is 10:05 in Lagos.
  assert.match(pendingLine({ paymentSetup: 'keep', open: OPEN }), /10:05/);
  assert.equal(pendingLine({ paymentSetup: 'clear', open: null }), null);
});

test('the short lists are in plain words about them, never the provider', () => {
  assert.ok(RESET_CLEARS.length > 0 && RESET_KEEPS.length > 0);
  for (const item of [...RESET_CLEARS, ...RESET_KEEPS]) plainWords(item, item);
  assert.ok(
    RESET_CLEARS.some((item) => /name, bio, photo and cover/.test(item)),
  );
  assert.ok(
    RESET_KEEPS.some((item) => /tips, withdrawals and statements/.test(item)),
  );
  assert.ok(RESET_KEEPS.some((item) => /once for free/.test(item)));
});

test('cancelling sends the reset the card showed, with the reason (T14-a)', () => {
  const profileId = '0b1e4d6a-2222-4c2d-8e3f-00000000c3d4';
  assert.deepEqual(
    cancelRequest(profileId, OPEN, 'They asked us to stop the reset'),
    {
      path: `/v1/ops/pages/${profileId}/reset/cancel`,
      body: {
        reason: 'They asked us to stop the reset',
        resetId: OPEN.resetId,
      },
    },
  );
});

test('any cancel failure reads as one plain message that the link is no longer open', () => {
  assert.match(CANCEL_FAILED_WORDS, /no longer open/);
  plainWords(CANCEL_FAILED_WORDS, 'cancel failure');
});

test('a refused start answers in the staff words, never a code', () => {
  for (const code of ACCOUNT_RESET_REFUSALS) {
    if (code === 'INVALID_INPUT' || code === 'FORBIDDEN') continue;
    assert.equal(
      startRefusalWords({ status: 409, code }),
      OPS_RESET_REFUSAL_WORDS[code],
      code,
    );
  }
  // A rehearsal page is INVALID_INPUT, which the API answers as 400 VALIDATION_FAILED; the reason
  // box already holds a reason to 10–500 characters, so that is the only way to reach it.
  assert.equal(
    startRefusalWords({ status: 400, code: 'VALIDATION_FAILED' }),
    OPS_RESET_REFUSAL_WORDS.INVALID_INPUT,
  );
});

test('FORBIDDEN on a start is the neutral role answer, not the lost-access sentence', () => {
  const words = startRefusalWords({ status: 403, code: 'FORBIDDEN' });
  assert.notEqual(words, OPS_RESET_REFUSAL_WORDS.FORBIDDEN);
  assert.doesNotMatch(words, /reset|link|pending|page/i);
  plainWords(words, 'forbidden');
});

test('an unknown answer never shows its code', () => {
  for (const answer of [
    { status: 409, code: 'SOMETHING_NEW' },
    { status: 500, code: 'INTERNAL_ERROR' },
    { status: 0, code: 'NETWORK_ERROR' },
  ])
    plainWords(startRefusalWords(answer), answer.code);
});

test('a cancel failure says "Not cancelled" only when the server definitely refused (T15-m M1)', () => {
  for (const code of ['VALIDATION_FAILED', 'FORBIDDEN', 'FRESH_CODE_REQUIRED'])
    assert.equal(
      cancelFailedTitle({ status: code === 'FORBIDDEN' ? 403 : 400, code }),
      'Not cancelled',
    );
  for (const answer of [
    { status: 0, code: 'NETWORK_ERROR' },
    { status: 500, code: 'INTERNAL_ERROR' },
    { status: 504, code: 'GATEWAY_TIMEOUT' },
  ]) {
    const title = cancelFailedTitle(answer);
    assert.notEqual(title, 'Not cancelled', answer.code);
    assert.doesNotMatch(title, /not cancelled|cancelled|done/i, answer.code);
    plainWords(title, answer.code);
  }
});

test('a last refusal the web has no words for still reads as plain words (T15-m M6)', () => {
  assert.equal(
    lastRefusalWords('HAS_BALANCE'),
    'They still have money with us',
  );
  const unknown = lastRefusalWords('SOMETHING_NEW_LATER');
  assert.ok(unknown.length > 0);
  plainWords(unknown, 'unknown last refusal');
});

test('start answers from the shared ops words use the straight apostrophe too (T15-m M3)', () => {
  for (const answer of [
    { status: 403, code: 'FORBIDDEN' },
    { status: 429, code: 'RATE_LIMITED' },
    { status: 500, code: 'INTERNAL_ERROR' },
    { status: 0, code: 'NETWORK_ERROR' },
  ])
    assert.ok(!startRefusalWords(answer).includes('\u2019'), answer.code);
});

test('a card that did not load says why with the straight apostrophe (T15-m M3)', () => {
  for (const answer of [
    { status: 403, code: 'FORBIDDEN' },
    { status: 401, code: 'FRESH_CODE_REQUIRED' },
    { status: 0, code: 'NETWORK_ERROR' },
    { status: 500, code: 'INTERNAL_ERROR' },
  ]) {
    const failure = resetReadFailure(answer);
    assert.ok(failure.words.length > 0, answer.code);
    assert.ok(!failure.words.includes('\u2019'), answer.code);
  }
  assert.equal(
    resetReadFailure({ status: 403, code: 'FORBIDDEN' }).kind,
    'forbidden',
  );
});

test("the card uses the brief's straight apostrophe throughout (T15-m M3)", () => {
  for (const file of [
    'src/components/ops/account-reset-card.tsx',
    'src/lib/account-reset-words.ts',
  ]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(!source.includes('\u2019'), `curly apostrophe in ${file}`);
  }
});
