import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  earningsState,
  feeLineState,
  feeLineWhen,
  feeLineNet,
} from '../src/lib/developers/app-earnings-words.ts';

// Public API step 9 (boards F2 and F4): App earnings in words.

const view = (over = {}) => ({
  open: true,
  readyMinor: '3140000',
  waitingMinor: '385000',
  heldMinor: '0',
  balanceMinor: '3525000',
  belowZero: false,
  currency: 'NGN',
  minimumMinor: '200000',
  withdrawalFeeMinor: '5000',
  payout: { ready: true, bank: null },
  latest: [
    {
      tip: 'tip_x',
      handle: 'kemi',
      tipMinor: '500000',
      feeMinor: '25000',
      processingMinor: '500',
      netMinor: '24500',
      state: 'waiting',
      at: '2026-12-20T08:12:00.000Z',
      changedAt: null,
    },
  ],
  belowZeroCause: null,
  returned: null,
  held: null,
  ...over,
});

test('F2: which board state the view is', () => {
  assert.equal(
    earningsState(view({ open: false, latest: [], balanceMinor: '0' })),
    'closed',
  );
  assert.equal(
    earningsState(
      view({
        latest: [],
        readyMinor: '0',
        waitingMinor: '0',
        balanceMinor: '0',
      }),
    ),
    'empty',
  );
  assert.equal(earningsState(view({ belowZero: true })), 'below');
  assert.equal(
    earningsState(view({ held: { feeMinor: '25000', handle: 'kemi' } })),
    'held',
  );
  assert.equal(earningsState(view()), 'balance');
});

test('F4: each state’s tag, as the board words it', () => {
  assert.deepEqual(feeLineState('ready'), { tone: 'ok', text: 'Ready' });
  assert.deepEqual(feeLineState('waiting'), { tone: '', text: 'Waiting' });
  assert.deepEqual(feeLineState('held'), { tone: 'warn', text: 'Held' });
  assert.deepEqual(feeLineState('refunded'), {
    tone: 'warn',
    text: 'Refunded · fee kept',
  });
  assert.deepEqual(feeLineState('charged_back'), {
    tone: 'bad',
    text: 'Chargeback · fee taken back',
  });
});

test('F4: what the app gets, and Lagos times', () => {
  assert.deepEqual(feeLineNet(view().latest[0]), {
    minor: '24500',
    minus: false,
  });
  assert.deepEqual(
    feeLineNet({
      ...view().latest[0],
      state: 'charged_back',
      netMinor: '-24500',
    }),
    { minor: '24500', minus: true },
  );
  const now = new Date('2026-12-20T12:00:00.000Z');
  assert.equal(feeLineWhen('2026-12-20T08:12:00.000Z', now), 'Today, 09:12');
  assert.equal(
    feeLineWhen('2026-12-19T18:05:00.000Z', now),
    'Yesterday, 19:05',
  );
  assert.equal(feeLineWhen('2026-12-17T11:30:00.000Z', now), '17 Dec, 12:30');
});

// F3 (owner, 21 Dec 2026): what a withdrawal of App earnings sends, and why it can't go.
test('F3: the amount, the ₦50 fee and what arrives; over Ready and under ₦2,000 say why', async () => {
  const { appWithdrawFigures, appWithdrawRefusal } =
    await import('../src/lib/developers/app-earnings-words.ts');
  const ready = view({
    readyMinor: '3140000',
    minimumMinor: '200000',
    withdrawalFeeMinor: '5000',
  });
  assert.deepEqual(appWithdrawFigures('20,000', ready), {
    amountMinor: '2000000',
    arrivesMinor: '1995000',
    error: null,
  });
  assert.deepEqual(appWithdrawFigures('40000', ready), {
    amountMinor: '4000000',
    arrivesMinor: null,
    error: 'That’s more than is ready (₦31,400).',
  });
  assert.deepEqual(appWithdrawFigures('1,500', ready), {
    amountMinor: '150000',
    arrivesMinor: null,
    error: 'The smallest withdrawal is ₦2,000.',
  });
  assert.equal(appWithdrawFigures('', ready).error, null);
  assert.equal(appWithdrawFigures('', ready).amountMinor, null);
  assert.equal(appWithdrawFigures('12a', ready).error, 'Whole naira only.');
  // The server's refusals, in the sheet's words.
  assert.equal(appWithdrawRefusal('BALANCE_BELOW_ZERO'), 'below');
  assert.match(appWithdrawRefusal('PAYOUT_SETUP_NEEDED'), /who you are/);
  assert.match(appWithdrawRefusal('PAYOUT_DESTINATION_NEEDED'), /bank/);
  assert.match(
    appWithdrawRefusal('WITHDRAWAL_PIN_REQUIRED'),
    /needs your withdrawal PIN.*Nothing was sent/,
  );
  // The key already carried another amount: that one was recorded, so never "nothing left".
  assert.equal(
    appWithdrawRefusal('IDEMPOTENCY_CONFLICT'),
    'This withdrawal may already be on its way. Check your balance before asking again.',
  );
  assert.match(appWithdrawRefusal('SOMETHING_ELSE'), /didn’t go/);
});
