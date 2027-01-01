import assert from 'node:assert/strict';
import { test } from 'node:test';
import { payoutAnswerWords } from '../src/lib/ops-payout-answer.ts';

test('staff read why a withdrawal was refused, with the code to quote', () => {
  assert.equal(
    payoutAnswerWords('PAYOUT_RECIPIENT_INCOMPLETE'),
    'Treated as a payout outside Nigeria, and a name, email or address is missing (PAYOUT_RECIPIENT_INCOMPLETE)',
  );
  assert.equal(
    payoutAnswerWords('DESTINATION_REJECTED'),
    'The bank account was turned down for good; a new one is needed (DESTINATION_REJECTED)',
  );
});

test('a code without words of its own is still shown', () => {
  assert.equal(
    payoutAnswerWords('BANK_ROUTING_DETAILS_INVALID'),
    'BANK_ROUTING_DETAILS_INVALID',
  );
  // Not a key of the list, whatever the prototype holds.
  assert.equal(payoutAnswerWords('constructor'), 'constructor');
});

test('with no code on record there is nothing to say', () => {
  assert.equal(payoutAnswerWords(null), null);
  assert.equal(payoutAnswerWords(undefined), null);
});
