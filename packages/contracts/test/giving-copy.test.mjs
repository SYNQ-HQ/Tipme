import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GIVING_COPY } from '../dist/copy.js';

const ORG = 'Grace Assembly';
const banned = /bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i;

/** Every string the copy can produce, functions called with plausible arguments. */
function everyString(value) {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function')
    return everyString(value(ORG, 'Offering', '₦5,000'));
  return Object.values(value).flatMap(everyString);
}

test('no Giving word names the partner or promises licence, approval or safety', () => {
  const words = everyString(GIVING_COPY);
  assert.ok(words.length > 8);
  for (const word of words) assert.doesNotMatch(word, banned, word);
});

test('the strings the spec fixes are exact', () => {
  assert.equal(GIVING_COPY.whatToGive, 'What would you like to give towards?');
  assert.equal(GIVING_COPY.notSure(ORG), 'Not sure? Give to Grace Assembly');
  assert.equal(
    GIVING_COPY.payingTo(ORG, 'Offering'),
    'Paying to Grace Assembly · Offering',
  );
  assert.equal(
    GIVING_COPY.payingTo(ORG, 'Offering', 'Ikeja'),
    'Paying to Grace Assembly · Ikeja · Offering',
  );
  assert.equal(GIVING_COPY.give('₦5,000'), 'Give ₦5,000');
  assert.equal(GIVING_COPY.paidVia(ORG), 'Paid via TipMe for Grace Assembly');
  assert.equal(
    GIVING_COPY.shareContact(ORG),
    'Share my contact with Grace Assembly',
  );
  assert.equal(GIVING_COPY.verified, 'Verified');
  assert.equal(
    GIVING_COPY.notTakingGifts(ORG),
    'Grace Assembly isn’t taking gifts yet.',
  );
  assert.equal(GIVING_COPY.partner, 'our payment partner');
  assert.equal(
    GIVING_COPY.notices.verifiedTitle(ORG),
    'Grace Assembly is verified',
  );
  assert.equal(GIVING_COPY.notices.moreBody('x'), 'TipMe’s note: x');
});
