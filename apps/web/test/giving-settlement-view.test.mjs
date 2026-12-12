import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  branchSettlementRows,
  feeLine,
  mayReadSettlement,
  paidOutWords,
  readsOrganisationMoney,
  refusalStep,
  settlementRows,
  withdrawFeeLines,
  withdrawRefusalWords,
  withdrawSheetState,
  withdrawalPartWords,
  withdrawalStatusWords,
} from '../src/lib/giving/giving-settlement-view.ts';
import { giftTimelineSteps } from '../src/lib/giving/dashboard-period.ts';

// TipMe Giving, slice 3b (Task 15): the Settlement view's words and order, from the API's answer
// alone. The web never works out a fee: every amount here arrives from the API.

const totals = {
  givenMinor: '10000000',
  giftFeesMinor: '300000',
  withdrawalFeesMinor: '5000',
  paidOutMinor: '6000000',
  pending: {
    heldMinor: '1000000',
    inAccountMinor: '2195000',
    inWithdrawalMinor: '500000',
  },
};

test('the totals read Given, Fees (gift, then withdrawal), Paid out, Pending (held, account, on its way)', () => {
  const rows = settlementRows(totals);
  assert.deepEqual(
    rows.map((row) => row.label),
    ['Given', 'Fees', 'Paid out', 'Pending'],
  );
  assert.equal(rows[0].minor, '10000000');
  assert.deepEqual(
    rows[1].lines.map((line) => [line.label, line.minor]),
    [
      ['Gift fees', '300000'],
      ['Withdrawal fees', '5000'],
    ],
  );
  assert.equal(rows[2].minor, '6000000');
  assert.deepEqual(
    rows[3].lines.map((line) => line.minor),
    ['1000000', '2195000', '500000'],
  );
  // No figure is added up on the web: Fees and Pending carry their lines only.
  assert.equal(rows[1].minor, undefined);
  assert.equal(rows[3].minor, undefined);
  // Paid out says where it went.
  assert.match(rows[2].hint, /bank/);
});

test('a branch admin reads its branch’s Given and gift fees only', () => {
  const rows = branchSettlementRows({
    givenMinor: '500000',
    giftFeesMinor: '15000',
  });
  assert.deepEqual(
    rows.map((row) => row.label),
    ['Given', 'Fees'],
  );
  assert.deepEqual(
    rows[1].lines.map((line) => [line.label, line.minor]),
    [['Gift fees', '15000']],
  );
});

test('a withdrawal’s status and each part’s say where the money is', () => {
  assert.equal(
    withdrawalStatusWords('part_paid'),
    'Part paid, part back in your balance',
  );
  assert.equal(withdrawalStatusWords('paid'), 'Paid');
  assert.equal(withdrawalStatusWords('on_the_way'), 'On its way');
  assert.match(withdrawalStatusWords('failed'), /back in your balance/);
  assert.equal(withdrawalPartWords('requested'), 'On its way');
  assert.equal(withdrawalPartWords('processing'), 'On its way');
  assert.equal(withdrawalPartWords('paid'), 'Paid');
  assert.match(withdrawalPartWords('failed'), /back in your balance/);
});

test('a gift’s fee line uses the API’s fee and part', () => {
  assert.equal(
    feeLine({ feeMinor: '300000', organisationMinor: '9700000' }),
    'Fee ₦3,000 · To your organisation ₦97,000',
  );
});

test('Paid out on a gift says where it went', () => {
  assert.equal(paidOutWords('account'), 'Sent to your organisation’s account');
  assert.equal(paidOutWords('bank'), 'Paid to your bank');
  assert.equal(paidOutWords(null), 'Not paid out yet.');
});

test('the gift timeline gains Paid out, with its time and where it went', () => {
  const timeline = {
    received: '2026-12-10T09:00:00.000Z',
    verified: '2026-12-10T09:01:00.000Z',
  };
  const paid = {
    paidOutAt: '2026-12-11T10:00:00.000Z',
    paidOutTo: 'bank',
  };
  assert.deepEqual(giftTimelineSteps('successful', timeline, paid).at(-1), {
    step: 'paid_out',
    done: true,
    at: paid.paidOutAt,
    to: 'bank',
  });
  assert.deepEqual(
    giftTimelineSteps('successful', timeline, {
      paidOutAt: null,
      paidOutTo: null,
    }).at(-1),
    { step: 'paid_out', done: false, at: null, to: null },
  );
  // A pending or failed gift has nothing to pay out; nor does a refunded one never paid out.
  const none = { paidOutAt: null, paidOutTo: null };
  assert.equal(giftTimelineSteps('pending', timeline, none).length, 2);
  assert.equal(giftTimelineSteps('failed', timeline, none).length, 1);
  assert.equal(giftTimelineSteps('refunded', timeline, none).length, 2);
  // Without a settlement part (an older API) the timeline is as before.
  assert.equal(giftTimelineSteps('successful', timeline).length, 2);
});

const ready = (extra = {}) => ({
  state: 'ready',
  withdrawableMinor: '10000000',
  ledgerMinor: '10000000',
  providerMinor: '10000000',
  feeMinor: '5000',
  capsMinor: ['10000000'],
  partial: false,
  bankDetailsNeeded: false,
  heldElsewhere: false,
  feePaidBy: 'user',
  feeParts: [{ capMinor: '10000000', feeMinor: '5000', feePaidBy: 'user' }],
  ordinalToday: 1,
  freePerDay: 0,
  destination: { bankName: 'Guaranty Trust Bank', last4: '6789' },
  inReview: false,
  ...extra,
});

test('the withdraw sheet’s fee line and what reaches the bank come from the quote', () => {
  assert.deepEqual(withdrawFeeLines(ready(), 10000000n), {
    fee: 'Fee ₦50',
    reaches: 'Reaches your bank ₦99,950',
    feePaidBy: 'user',
  });
  // TipMe pays the fee (a waiver): the whole amount reaches the bank.
  const waived = ready({
    feePaidBy: 'tipme',
    feeParts: [{ capMinor: '10000000', feeMinor: '5000', feePaidBy: 'tipme' }],
  });
  assert.deepEqual(withdrawFeeLines(waived, 10000000n), {
    fee: 'Fee ₦0. TipMe pays the ₦50 withdrawal fee.',
    reaches: 'Reaches your bank ₦100,000',
    feePaidBy: 'tipme',
  });
  // Nothing would arrive, or no ready quote: no line.
  assert.equal(withdrawFeeLines(ready(), 5000n), null);
  assert.equal(
    withdrawFeeLines({ state: 'no_destination', inReview: false }, 1n),
    null,
  );
});

test('the withdraw sheet opens only on a ready quote with something to send', () => {
  const open = withdrawSheetState(ready());
  assert.equal(open.canWithdraw, true);
  assert.equal(open.withdrawableMinor, 10000000n);
  assert.match(open.notice.body, /Guaranty Trust Bank ••6789/);
  for (const quote of [
    null,
    { state: 'no_destination', inReview: false },
    { state: 'destination_pending', inReview: false },
    { state: 'paused', reason: 'switched_off', inReview: false },
    { state: 'provider_unavailable', inReview: false },
    ready({ withdrawableMinor: '0' }),
    // Not more than the fee it pays: nothing would reach the bank.
    ready({ withdrawableMinor: '5000' }),
  ]) {
    const state = withdrawSheetState(quote);
    assert.equal(state.canWithdraw, false, JSON.stringify(quote));
    assert.equal(state.withdrawableMinor, 0n);
    assert.doesNotMatch(state.notice.body, /\bsafe|protected/i);
  }
});

test('a refusal has its words; the first-withdrawal cap names the API’s amount', () => {
  assert.equal(
    withdrawRefusalWords(
      'WITHDRAWAL_FIRST_CAP',
      'New accounts can withdraw up to ₦500,000 the first time.',
    ),
    'Your organisation’s first withdrawal can be up to ₦500,000. Choose a smaller amount.',
  );
  assert.match(
    withdrawRefusalWords('WITHDRAWAL_FIRST_CAP'),
    /first withdrawal/,
  );
  assert.match(
    withdrawRefusalWords(
      'WITHDRAWAL_DAILY_LIMIT',
      'New accounts can withdraw up to ₦2,000,000 a day.',
    ),
    /₦2,000,000/,
  );
  assert.match(withdrawRefusalWords('CODE_INVALID'), /code/);
  assert.match(withdrawRefusalWords('SOMETHING_NEW'), /Check your withdrawals/);
});

test('who reads Settlement: owner, HQ admin, Finance and branch admins; not a Viewer', () => {
  for (const role of ['owner', 'hq_admin', 'finance', 'branch_admin'])
    assert.equal(mayReadSettlement(role), true, role);
  assert.equal(mayReadSettlement('viewer'), false);
  assert.equal(readsOrganisationMoney('branch_admin'), false);
  assert.equal(readsOrganisationMoney('finance'), true);
});

test('where a refused withdrawal leaves the sheet', () => {
  // A wrong or locked code: stay on the code; nothing was asked.
  for (const code of ['CODE_INVALID', 'SIGN_IN_LOCKED', 'RATE_LIMITED'])
    assert.equal(refusalStep(code), 'code', code);
  // About the amount or the account: back to the amount, figures read again.
  for (const code of [
    'INSUFFICIENT_BALANCE',
    'WITHDRAWAL_FIRST_CAP',
    'WITHDRAWAL_DAILY_LIMIT',
    'WITHDRAWAL_FEE_CHANGED',
    'WITHDRAWALS_PAUSED',
  ])
    assert.equal(refusalStep(code), 'amount', code);
  // No longer allowed to withdraw: the sheet ends there, with no form.
  assert.equal(refusalStep('GIVING_WITHDRAW_NOT_ALLOWED'), 'refused');
  // Anything else may have followed a request that arrived: stay, and read the list again.
  assert.equal(refusalStep('INTERNAL_ERROR'), 'unsure');
  assert.equal(refusalStep('NETWORK'), 'unsure');
});

test('the held line names You collect as the route, not an instruction', () => {
  const held = settlementRows(totals)[3].lines[0];
  assert.match(held.hint, /^Gifts on You collect/);
});
