import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phoneAlertRetryMs, phoneAlertWords } from '../dist/index.js';

// What a phone's lock screen says (ADR-0020). Anyone holding the phone can read it, so an amount or a
// name is there only when the person chose to show them.
const events = {
  tip: { kind: 'tip', netMinor: 190000n, from: 'Ada' },
  landed: { kind: 'withdrawal_paid', amountMinor: 1200050n, whose: null },
  failed: { kind: 'withdrawal_failed', amountMinor: 1200000n, whose: null },
  account: {
    kind: 'account',
    title: 'Add your bank account',
    body: 'Tips to Ada are paused until a bank is saved.',
  },
};

test('hidden: what happened, with no amount, name or detail', () => {
  assert.deepEqual(phoneAlertWords(events.tip, false), {
    title: 'You got a tip',
    body: 'Open TipMe to see it.',
  });
  assert.deepEqual(phoneAlertWords(events.landed, false), {
    title: 'Your withdrawal has landed',
    body: 'Open TipMe to see it.',
  });
  assert.deepEqual(phoneAlertWords(events.failed, false), {
    title: 'Your withdrawal didn’t go through',
    body: 'Open TipMe to see what to do.',
  });
  assert.deepEqual(phoneAlertWords(events.account, false), {
    title: 'Your account needs attention',
    body: 'Open TipMe to see what to do.',
  });
});

test('shown: the amount and who, as the bell writes them', () => {
  assert.equal(phoneAlertWords(events.tip, true).body, '₦1,900 from Ada');
  assert.equal(
    phoneAlertWords({ ...events.tip, from: null }, true).body,
    '₦1,900 from Anonymous',
  );
  assert.equal(
    phoneAlertWords(events.landed, true).body,
    '₦12,000.50 is in your bank account.',
  );
  assert.equal(
    phoneAlertWords(events.failed, true).body,
    '₦12,000 is back in your balance.',
  );
  assert.deepEqual(phoneAlertWords(events.account, true), {
    title: 'Add your bank account',
    body: 'Tips to Ada are paused until a bank is saved.',
  });
});

test('a business’s or an organisation’s withdrawal is never called yours, nor named unless shown', () => {
  const landed = { ...events.landed, whose: 'Mama’s Kitchen' };
  assert.deepEqual(phoneAlertWords(landed, false), {
    title: 'A withdrawal has landed',
    body: 'Open TipMe to see it.',
  });
  assert.deepEqual(phoneAlertWords(landed, true), {
    title: 'A withdrawal has landed',
    body: '₦12,000.50 for Mama’s Kitchen',
  });
  assert.deepEqual(
    phoneAlertWords({ ...events.failed, whose: 'Mama’s Kitchen' }, true),
    {
      title: 'A withdrawal didn’t go through',
      body: '₦12,000 for Mama’s Kitchen',
    },
  );
});

test('a very long name is cut, so the amount is still read', () => {
  const { body } = phoneAlertWords(
    { ...events.tip, from: 'x'.repeat(400) },
    true,
  );
  assert.ok(body.startsWith('₦1,900 from xxx'));
  assert.ok(body.length <= 180, String(body.length));
});

test('tries again further and further apart, then gives up', () => {
  const waits = [1, 2, 3, 4, 5, 6].map(phoneAlertRetryMs);
  assert.deepEqual(waits, [
    15_000,
    60_000,
    300_000,
    1_800_000,
    7_200_000,
    null,
  ]);
});
