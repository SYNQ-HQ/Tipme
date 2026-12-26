import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiErrorCodes,
  isEasyWithdrawalPin,
  withdrawalPinSetSchema,
  myWithdrawalRequestSchema,
  withdrawalRequestSchema,
} from '../dist/index.js';

test('easy PINs: one digit four times, and runs up or down, through 0 at either end', () => {
  for (const pin of [
    '0000',
    '9999',
    '0123',
    '1234',
    '6789',
    '7890',
    '3210',
    '9876',
    '0987',
  ])
    assert.equal(isEasyWithdrawalPin(pin), true, pin);
  for (const pin of ['4826', '1235', '1122', '2580', '8901', '1357'])
    assert.equal(isEasyWithdrawalPin(pin), false, pin);
});

test('a PIN is exactly 4 ASCII digits, set with a 6-digit code and nothing else', () => {
  const ok = { emailCode: '482913', pin: '4826' };
  assert.deepEqual(withdrawalPinSetSchema.parse(ok), ok);
  for (const bad of [
    { ...ok, pin: '482' },
    { ...ok, pin: '48261' },
    { ...ok, pin: '48a6' },
    { ...ok, pin: 4826 },
    { ...ok, pin: '٤٨٢٦' },
    { ...ok, pin: '4826\n' },
    { ...ok, emailCode: '48291' },
    { pin: '4826' },
    { ...ok, profileId: 'x' },
  ])
    assert.equal(withdrawalPinSetSchema.safeParse(bad).success, false);
});

test('a withdrawal may carry the PIN; without one it is the request it always was', () => {
  assert.deepEqual(myWithdrawalRequestSchema.parse({ amountMinor: '100000' }), {
    amountMinor: '100000',
  });
  assert.equal(
    myWithdrawalRequestSchema.parse({ amountMinor: '100000', pin: '4826' }).pin,
    '4826',
  );
  for (const pin of ['', '482', '48261', 'abcd', 4826])
    assert.equal(
      myWithdrawalRequestSchema.safeParse({ amountMinor: '100000', pin })
        .success,
      false,
    );
  // A business's request takes no PIN.
  assert.equal(
    withdrawalRequestSchema.safeParse({ amountMinor: '100000', pin: '4826' })
      .success,
    false,
  );
});

test('every PIN refusal has its own code', () => {
  for (const code of [
    'WITHDRAWAL_PIN_NOT_SET',
    'WITHDRAWAL_PIN_REQUIRED',
    'WITHDRAWAL_PIN_WRONG',
    'WITHDRAWAL_PIN_LOCKED',
    'WITHDRAWAL_PIN_WAIT',
    'WITHDRAWAL_PIN_HELD',
    'WITHDRAWAL_PIN_TOO_EASY',
  ])
    assert.ok(apiErrorCodes.includes(code), code);
});
