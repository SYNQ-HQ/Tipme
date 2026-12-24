import assert from 'node:assert/strict';
import test from 'node:test';
import {
  backMinor,
  groupDigits,
  outKind,
  outSteps,
  outWords,
  pinGate,
  pinHeldWords,
  pinSaveLanded,
  pinSetWords,
  whenAt,
  wrongPinWords,
} from '../src/lib/redesign-withdraw.ts';
import {
  isPinRefusal,
  withdrawRequestBody,
} from '../src/lib/withdraw-state.ts';

const row = (state, extra = {}) => ({
  state,
  parts: null,
  requestedAt: '2026-12-24T13:10:00.000Z',
  paidAt: null,
  ...extra,
});

test('digits get commas; anything else is left for the amount check', () => {
  assert.equal(groupDigits('20000'), '20,000');
  assert.equal(groupDigits('₦1,2345'), '12,345');
  assert.equal(groupDigits('0500'), '500');
  assert.equal(groupDigits('1000.50'), '1000.50');
  assert.equal(groupDigits('abc'), 'abc');
  assert.equal(groupDigits(''), '');
});

test('a withdrawal says only what its state says', () => {
  assert.equal(outKind(row('requested')), 'leaving');
  assert.equal(outKind(row('processing')), 'way');
  assert.equal(outKind(row('sent')), 'paid');
  const part = (state) => ({ amountMinor: '100', state });
  const partly = row('sent', { parts: [part('sent'), part('failed')] });
  assert.equal(outKind(partly), 'partly');
  assert.equal(
    outKind(row('sent', { parts: [part('sent'), part('sent')] })),
    'paid',
  );
  const words = (state) => outWords(row(state), { first: false });
  assert.match(words('failed').body, /back in your balance/);
  assert.doesNotMatch(words('reversed').body, /back in your balance/);
  assert.doesNotMatch(
    outWords(partly, { first: false }).body,
    /back in your balance/,
  );
  assert.match(outWords(row('processing'), { first: true }).body, /few hours/);
});

test('only failed money is said to be back in the balance', () => {
  const of = (state, parts = null) =>
    backMinor({ ...row(state), amountMinor: '1995000', parts });
  assert.equal(of('failed'), 1995000n);
  for (const state of [
    'requested',
    'processing',
    'in_review',
    'sent',
    'reversed',
  ])
    assert.equal(of(state), null);
  const part = (state, amountMinor) => ({ state, amountMinor });
  assert.equal(of('sent', [part('sent', '1000'), part('failed', '700')]), 700n);
  assert.equal(
    of('sent', [part('sent', '1000'), part('reversed', '700')]),
    null,
  );
});

test('the steps never say landed before it is paid', () => {
  for (const state of ['requested', 'processing', 'in_review', 'failed'])
    assert.equal(outSteps(row(state))[2].small, 'Not yet');
  const paid = outSteps(row('sent', { paidAt: '2026-12-24T13:31:00.000Z' }));
  assert.deepEqual(
    paid.map((step) => step.state),
    ['done', 'done', 'done'],
  );
  assert.equal(paid[2].small, '24 Dec, 14:31');
  assert.equal(outSteps(row('failed'))[1].state, 'bad');
});

test('the PIN stands before the amount only while it is needed', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const pin = {
    required: true,
    set: true,
    locked: false,
    triesLeft: 5,
    withdrawalsFrom: null,
    resetFrom: null,
  };
  assert.equal(pinGate(null, now), 'open');
  assert.equal(
    pinGate({ ...pin, required: false, set: false, locked: true }, now),
    'open',
  );
  assert.equal(pinGate(pin, now), 'open');
  assert.equal(pinGate({ ...pin, set: false }, now), 'intro');
  assert.equal(pinGate({ ...pin, locked: true }, now), 'lock');
  const later = '2026-12-25T14:10:00.000Z';
  assert.equal(pinGate({ ...pin, withdrawalsFrom: later }, now), 'wait');
  assert.equal(
    pinGate({ ...pin, withdrawalsFrom: later }, new Date(later)),
    'open',
  );
  assert.match(
    pinHeldWords({ ...pin, resetFrom: later }, now),
    /25 Dec, 15:10/,
  );
  // A first PIN can always be set.
  assert.equal(
    pinHeldWords({ ...pin, set: false, resetFrom: later }, now),
    null,
  );
  assert.equal(whenAt(later), '25 Dec, 15:10');
});

test('a PIN save with no answer is looked up, not tried twice', () => {
  const none = {
    required: true,
    set: false,
    locked: false,
    triesLeft: 5,
    withdrawalsFrom: null,
    resetFrom: null,
  };
  const set = { ...none, set: true };
  const replaced = { ...set, withdrawalsFrom: '2026-12-25T14:10:00.000Z' };
  assert.equal(pinSaveLanded(none, set), true);
  assert.equal(pinSaveLanded(none, none), false);
  assert.equal(pinSaveLanded(set, replaced), true);
  assert.equal(pinSaveLanded(set, set), false);
  assert.equal(pinSaveLanded({ ...set, locked: true }, replaced), true);
  assert.equal(pinSaveLanded(null, set), false);
});

test('PIN words', () => {
  assert.equal(wrongPinWords(1), 'That PIN isn’t right. 1 try left.');
  assert.equal(wrongPinWords(4), 'That PIN isn’t right. 4 tries left.');
  assert.match(pinSetWords({ code: 'TOO_MANY_CODES' }), /3 codes/);
  assert.match(pinSetWords({ code: 'NETWORK' }), /didn’t work/);
});

test('only a screen that asks for the PIN sends one', () => {
  const shown = { feePaidBy: 'user' };
  assert.deepEqual(withdrawRequestBody(100, shown), {
    amountMinor: '100',
    feePaidBy: 'user',
  });
  assert.deepEqual(withdrawRequestBody(100, null), { amountMinor: '100' });
  assert.equal(withdrawRequestBody(100, shown, '4821').pin, '4821');
  assert.equal(isPinRefusal('WITHDRAWAL_PIN_WRONG'), true);
  assert.equal(isPinRefusal('WITHDRAWAL_TOO_SMALL'), false);
  assert.equal(isPinRefusal(undefined), false);
});
