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

test('TipMe’s own check says the bank isn’t in naira and that nothing was sent', () => {
  assert.equal(
    payoutAnswerWords('BANK_NOT_IN_NAIRA'),
    'The provider holds this bank account in another currency and wouldn’t correct it, so nothing was sent (BANK_NOT_IN_NAIRA)',
  );
});

test('a bank account the partner didn’t accept says only that, with the code', () => {
  assert.equal(
    payoutAnswerWords('BANK_ROUTING_DETAILS_INVALID'),
    'Our payment partner didn’t accept this bank account’s details (BANK_ROUTING_DETAILS_INVALID)',
  );
});

test('a code without words of its own is still shown', () => {
  assert.equal(payoutAnswerWords('SOMETHING_NEW'), 'SOMETHING_NEW');
  // Not a key of the list, whatever the prototype holds.
  assert.equal(payoutAnswerWords('constructor'), 'constructor');
});

test('with no code on record there is nothing to say', () => {
  assert.equal(payoutAnswerWords(null), null);
  assert.equal(payoutAnswerWords(undefined), null);
});
