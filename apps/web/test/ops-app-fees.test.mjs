import assert from 'node:assert/strict';
import { test } from 'node:test';

// Public API step 9, boards F8–F10: Ops' app fee cap form, an app's custom rate form, and an app's
// ledger lines, in the board's words. No cap number anywhere until staff store one.

test('F8: the cap form checks a percent and who pays processing; Not set has no number', async () => {
  const { capFormProblems, capWord, payerWords } =
    await import('../src/lib/developers/ops-app-fee-words.ts');
  assert.deepEqual(capFormProblems({ cap: '', payer: null, why: '' }), {
    cap: 'Use a percent above 0 and at most 100, up to two decimals.',
    payer: 'Choose who pays processing.',
    why: 'Say why, in at least 10 characters. The second person and the audit log read it.',
  });
  assert.deepEqual(
    capFormProblems({
      cap: '7.5',
      payer: 'app',
      why: 'Margin check of 19 Dec',
    }),
    {},
  );
  assert.equal(
    capFormProblems({ cap: '7.555', payer: 'app', why: 'x'.repeat(10) }).cap !==
      undefined,
    true,
  );
  assert.equal(capWord(null), 'Not set.');
  assert.equal(capWord({ capBps: 750 }), 'Set.');
  assert.equal(payerWords('app'), 'The app: taken from its fee');
  assert.equal(payerWords('tipme'), 'TipMe: from its own fee');
});

test('F9: a custom rate is 2% to 10%; below the floor says so', async () => {
  const { rateProblem } =
    await import('../src/lib/developers/ops-app-fee-words.ts');
  assert.equal(rateProblem('2.5'), null);
  assert.equal(
    rateProblem('1.5'),
    'Never below 2%. That’s the floor for every TipMe rate.',
  );
  assert.equal(
    rateProblem('10.5'),
    'At most 10%, the top of the plan-fee bounds.',
  );
  assert.equal(
    rateProblem('abc'),
    'Use a percent from 2% to 10%, up to two decimals.',
  );
});

test('F10: ledger lines in words, signed, with a refund that keeps the fee', async () => {
  const { ledgerLineWords, withdrawnMinor } =
    await import('../src/lib/developers/ops-app-fee-words.ts');
  const line = (kind, direction, amountMinor, extra = {}) => ({
    at: '2026-12-20T08:12:00Z',
    kind,
    direction,
    amountMinor,
    tip: null,
    payout: null,
    ...extra,
  });
  assert.deepEqual(
    ledgerLineWords(line('fee', 'credit', '25000', { tip: 'tip_8Hq2' })),
    {
      what: 'Fee from tip_8Hq2',
      amount: '+₦250',
      bad: false,
    },
  );
  assert.deepEqual(
    ledgerLineWords(line('chargeback', 'debit', '125000', { tip: 'tip_2Kp8' })),
    {
      what: 'Chargeback on tip_2Kp8',
      amount: '−₦1,250',
      bad: true,
    },
  );
  assert.deepEqual(
    ledgerLineWords(line('dispute', 'debit', '125000', { tip: 'tip_2Kp8' })),
    {
      what: 'Dispute lost on tip_2Kp8',
      amount: '−₦1,250',
      bad: true,
    },
  );
  assert.deepEqual(
    ledgerLineWords(
      line('withdrawal', 'debit', '2000000', { payout: 'po_X2' }),
    ),
    {
      what: 'Withdrawal po_X2 to the owner’s bank',
      amount: '−₦20,000',
      bad: false,
    },
  );
  assert.deepEqual(
    ledgerLineWords(
      line('withdrawal_returned', 'credit', '2000000', { payout: 'po_X2' }),
    ),
    {
      what: 'Withdrawal po_X2 came back',
      amount: '+₦20,000',
      bad: false,
    },
  );
  assert.deepEqual(
    ledgerLineWords(line('refund_kept', 'credit', '0', { tip: 'tip_5Rt4' })),
    {
      what: 'Refund of tip_5Rt4 by staff: app fee kept',
      amount: '₦0',
      bad: false,
    },
  );
  assert.equal(
    withdrawnMinor([
      line('withdrawal', 'debit', '2000000'),
      line('withdrawal_returned', 'credit', '500000'),
      line('fee', 'credit', '25000'),
    ]),
    '1500000',
  );
});
