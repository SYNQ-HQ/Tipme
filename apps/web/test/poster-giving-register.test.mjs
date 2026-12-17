import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isGivingRegisterPath,
  registerSay,
} from '../src/lib/poster-giving-register.ts';

// The poster Register an organisation's decisions (the Giving board's G8 on the base scene), as pure
// functions.

test('isGivingRegisterPath: the register page only', () => {
  assert.equal(isGivingRegisterPath('/dashboard/giving/register'), true);
  assert.equal(isGivingRegisterPath('/dashboard/giving/register/'), true);
  assert.equal(isGivingRegisterPath('/dashboard/giving'), false);
  assert.equal(isGivingRegisterPath('/dashboard/giving/register/x'), false);
  assert.equal(isGivingRegisterPath('/dashboard/business/apply'), false);
});

test('registerSay: today’s lead, with the board’s highlight on “TipMe has verified it”', () => {
  assert.deepEqual(
    registerSay(
      'It uses your own TipMe account. You can set everything up and preview its giving page now. It takes gifts once TipMe has verified it.',
    ),
    {
      before:
        'It uses your own TipMe account. You can set everything up and preview its giving page now. It takes gifts once ',
      em: 'TipMe has verified it',
      after: '.',
    },
  );
  // Words that no longer hold the phrase stay whole and plain.
  assert.deepEqual(registerSay('Something else.'), {
    before: 'Something else.',
    em: '',
    after: '',
  });
});
