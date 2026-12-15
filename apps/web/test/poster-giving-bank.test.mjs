import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bankSay, bankTone, FOUND } from '../src/lib/poster-giving-bank.ts';

// The poster "Your organisation's bank" decisions (the Giving board's G13 on the base scene), as
// pure functions.

test('bankTone: the board’s slip for each of today’s states', () => {
  assert.equal(bankTone('none', false), '');
  assert.equal(bankTone('none', true), 'unsure');
  assert.equal(bankTone('checking', false), 'waiting');
  assert.equal(bankTone('settingUp', false), 'waiting');
  assert.equal(bankTone('held', false), 'waiting');
  assert.equal(bankTone('ready', false), 'done');
  // A refusal shows only while there is no bank: a bank on file keeps its own state.
  assert.equal(bankTone('ready', true), 'done');
});

test('bankSay: today’s lead, with the board’s highlight on “paid out to”', () => {
  assert.deepEqual(
    bankSay(
      'The account your organisation’s gifts are paid out to. The name on it should match your registered name.',
    ),
    {
      before: 'The account your organisation’s gifts are ',
      em: 'paid out to',
      after: '. The name on it should match your registered name.',
    },
  );
  assert.deepEqual(bankSay('Other words.'), {
    before: 'Other words.',
    em: '',
    after: '',
  });
});

test('FOUND: the board’s word beside the name the bank gave', () => {
  assert.equal(FOUND, 'Found');
});
