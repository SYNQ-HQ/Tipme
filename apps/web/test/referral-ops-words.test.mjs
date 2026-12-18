import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  REFERRAL_BASES,
  REFERRAL_FLAG_KINDS,
  REFERRAL_STAGES,
} from '../../../packages/contracts/src/referrals.ts';
import {
  BASIS_WORDS,
  FLAG_WORDS,
  STAGE_WORDS,
  lastDays,
  nairaInput,
  rangeQuery,
  referralRefusal,
} from '../src/lib/referral-ops-words.ts';

// Ops → Referrals (spec 2026-12-08 §8): staff read flags, bases and stages in words, and every
// refusal the routes give in plain language (Task 7: ACCOUNT_NOT_FOUND, BRM_NOT_FOUND and
// REFERRAL_NOT_FOUND all reach the web as 404 NOT_FOUND, so the words depend on what was asked).

test('every flag, basis and stage has words, never its stored name', () => {
  for (const [list, words] of [
    [REFERRAL_FLAG_KINDS, FLAG_WORDS],
    [REFERRAL_BASES, BASIS_WORDS],
    [REFERRAL_STAGES, STAGE_WORDS],
  ])
    for (const key of list) {
      assert.equal(typeof words[key], 'string', key);
      assert.ok(words[key].length > 3, key);
      assert.doesNotMatch(words[key], /_/, key);
    }
});

test('the First tip stage reads "First tip", in order between Page live and Qualified', () => {
  assert.equal(STAGE_WORDS.first_tip, 'First tip');
  assert.deepEqual(
    REFERRAL_STAGES.map((stage) => STAGE_WORDS[stage]),
    ['Signed up', 'Page live', 'First tip', 'Qualified'],
  );
});

const refused = (status, code) => ({ ok: false, status, code });

test('not found says what was not found, for each thing asked', () => {
  assert.equal(
    referralRefusal(refused(404, 'NOT_FOUND'), 'make'),
    'No account has that email address. It must be an address its owner has confirmed. Nothing changed.',
  );
  assert.equal(
    referralRefusal(refused(404, 'NOT_FOUND'), 'end'),
    'This account has no open BRM period. Nothing changed.',
  );
  assert.equal(
    referralRefusal(refused(404, 'NOT_FOUND'), 'reassign'),
    'No live code matches that. Check it and try again. Nothing changed.',
  );
  assert.equal(
    referralRefusal(refused(404, 'NOT_FOUND'), 'code'),
    'We couldn’t find that account. Nothing changed.',
  );
  for (const action of ['exclude', 'clear', 'off'])
    assert.equal(
      referralRefusal(refused(404, 'NOT_FOUND'), action),
      'We couldn’t find that any more. Reload the page; nothing changed.',
    );
  assert.equal(
    referralRefusal(refused(404, 'NOT_FOUND'), 'referrer'),
    'No account has that id.',
  );
});

test('the 409s and bad input read plainly', () => {
  assert.equal(
    referralRefusal(refused(409, 'ALREADY_BRM'), 'make'),
    'This account is a BRM already',
  );
  assert.equal(
    referralRefusal(refused(409, 'CODE_TAKEN'), 'code'),
    'That code is taken (a code never repeats, even switched off)',
  );
  assert.equal(
    referralRefusal(refused(400, 'VALIDATION_FAILED'), 'code'),
    'A code is 4 to 20 letters, digits or hyphens. Nothing changed.',
  );
  assert.equal(
    referralRefusal(refused(400, 'VALIDATION_FAILED'), 'reassign'),
    'That code is the referred account’s own or already its referrer’s, or the referral is excluded. Nothing changed.',
  );
  assert.equal(
    referralRefusal(refused(400, 'VALIDATION_FAILED'), 'end'),
    'The end date can’t be before the period started. Nothing changed.',
  );
  // Anything else: the shared admin words (a lost answer is never "nothing changed").
  assert.match(
    referralRefusal(refused(0, 'NETWORK'), 'make'),
    /We got no answer/,
  );
  assert.match(
    referralRefusal(refused(403, 'FRESH_CODE_REQUIRED'), 'clear'),
    /fresh authenticator code/,
  );
});

test('the BRM range starts as the last 30 days in Lagos, and asks the API up to the day after', () => {
  const now = new Date('2026-12-08T23:30:00.000Z'); // 00:30 on 9 Dec in Lagos
  const range = lastDays(30, now);
  assert.deepEqual(range, { from: '2026-11-10', to: '2026-12-09' });
  // The API counts [from, to): the last day shown is included by asking up to the next day.
  assert.equal(rangeQuery(range), '?from=2026-11-10&to=2026-12-10');
  assert.equal(
    rangeQuery({ from: '2026-12-31', to: '2026-12-31' }),
    '?from=2026-12-31&to=2027-01-01',
  );
});

test('staff type whole naira; the rule is kept in minor units', () => {
  assert.equal(nairaInput('2,000'), 200000);
  assert.equal(nairaInput('₦ 1500'), 150000);
  assert.equal(nairaInput('0'), 0);
  for (const bad of ['', '12.50', '-1', 'abc', '1000001'])
    assert.equal(nairaInput(bad), null, bad);
});
