import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bankCardState,
  bankRefusal,
  isNameRefusal,
  mayChangeBank,
  mayReadBank,
  spentCode,
} from '../src/lib/giving/settlement-bank.ts';

// TipMe Giving, slice 3a: what the owner's bank card shows, from the server's answer alone.
const NOW = Date.parse('2026-12-11T12:00:00Z');
const bank = (extra = {}) => ({
  bankName: 'Guaranty Trust Bank',
  last4: '6789',
  nameCheck: 'matched',
  heldUntil: null,
  settingUp: false,
  ...extra,
});

test('no bank reads as none', () => {
  assert.deepEqual(bankCardState(null, NOW), { kind: 'none' });
});

test('a name TipMe is still checking is checking, held or not', () => {
  for (const heldUntil of [null, '2026-12-12T12:00:00Z'])
    assert.deepEqual(
      bankCardState(bank({ nameCheck: 'review', heldUntil }), NOW),
      { kind: 'checking', bankName: 'Guaranty Trust Bank', last4: '6789' },
    );
});

test('a matched or accepted name is ready, and says which', () => {
  for (const nameCheck of ['matched', 'approved'])
    assert.deepEqual(bankCardState(bank({ nameCheck }), NOW), {
      kind: 'ready',
      bankName: 'Guaranty Trust Bank',
      last4: '6789',
      accepted: nameCheck === 'approved',
    });
});

test('a checked bank the partner hasn’t accepted yet is still being set up, held or not', () => {
  for (const heldUntil of [null, '2026-12-12T12:00:00Z'])
    for (const nameCheck of ['matched', 'approved'])
      assert.deepEqual(
        bankCardState(bank({ nameCheck, heldUntil, settingUp: true }), NOW),
        { kind: 'settingUp', bankName: 'Guaranty Trust Bank', last4: '6789' },
      );
  // A name still under review says that first.
  assert.equal(
    bankCardState(bank({ nameCheck: 'review', settingUp: true }), NOW).kind,
    'checking',
  );
});

test('a bank that replaced another is held until the time, then ready', () => {
  const heldUntil = '2026-12-12T09:00:00Z';
  assert.deepEqual(bankCardState(bank({ heldUntil }), NOW), {
    kind: 'held',
    bankName: 'Guaranty Trust Bank',
    last4: '6789',
    until: heldUntil,
  });
  assert.equal(
    bankCardState(bank({ heldUntil }), Date.parse(heldUntil) + 1).kind,
    'ready',
  );
});

test('a refusal says what to do, in words with no code and no partner', () => {
  assert.match(bankRefusal('GIVING_BANK_NAME_MISMATCH'), /another account/);
  assert.equal(
    bankRefusal('SOMETHING_NEW'),
    bankRefusal('NOT_A_KNOWN_CODE_EITHER'),
  );
  assert.ok(isNameRefusal('GIVING_BANK_NAME_MISMATCH'));
  assert.ok(!isNameRefusal('CODE_INVALID'));
});

test('a wrong code or a lock-out leaves the code unspent; any other refusal spends it', () => {
  assert.equal(spentCode('CODE_INVALID'), false);
  assert.equal(spentCode('SIGN_IN_LOCKED'), false);
  assert.equal(spentCode('GIVING_BANK_NAME_MISMATCH'), true);
  assert.equal(spentCode('PAYOUT_DESTINATION_REFUSED'), true);
});

test('the owner, HQ admins, Finance and Viewers read the bank; only the owner changes it', () => {
  for (const role of ['owner', 'hq_admin', 'finance', 'viewer'])
    assert.equal(mayReadBank(role), true, role);
  assert.equal(mayReadBank('branch_admin'), false);
  for (const role of ['hq_admin', 'finance', 'viewer', 'branch_admin'])
    assert.equal(mayChangeBank(role), false, role);
  assert.equal(mayChangeBank('owner'), true);
});
