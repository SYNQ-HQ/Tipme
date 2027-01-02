import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failedWords, sheetRows } from '../src/lib/ops-transaction-sheet.ts';

// One transaction's sheet (board batch 54): every row's words, from what the server read.

const NOW = Date.parse('2027-01-02T08:45:00Z');
const ADAEZE = {
  kind: 'person',
  name: 'Adaeze Okon',
  handle: 'adaeze',
  money: { userId: 'u1' },
};
const rows = (detail) =>
  Object.fromEntries(
    sheetRows(detail, NOW).map(({ label, ...rest }) => [label, rest]),
  );
const labels = (detail) => sheetRows(detail, NOW).map((row) => row.label);

const TIP = {
  kind: 'tips',
  id: 't1',
  party: ADAEZE,
  amountMinor: '500000',
  state: 'paid',
  method: 'card',
  at: '2027-01-02T08:41:00Z',
  referenceTail: '8C41D7',
  steps: [],
  collection: 'collect',
  feeMinor: '25000',
  netMinor: '475000',
  appFeeMinor: '0',
  businessShare: null,
  arriving: { readyAt: '2027-01-03T08:42:00Z', needsBank: false },
  fromAbroad: false,
};

test('a tip: the fee as it was taken, what they get, and when it is ready', () => {
  assert.deepEqual(labels(TIP), [
    'Amount',
    'To',
    'Status',
    'Paid with',
    'TipMe’s fee',
    'They get',
    'Collection',
    'Reference',
  ]);
  const row = rows(TIP);
  assert.deepEqual(row['Amount'], { minor: '500000' });
  assert.deepEqual(row['To'], { says: 'Adaeze Okon, @adaeze' });
  assert.deepEqual(row['Status'], { tag: 'Paid' });
  assert.deepEqual(row['TipMe’s fee'], {
    says: '5%, card cost included',
    minor: '25000',
  });
  assert.deepEqual(row['They get'], {
    says: 'Arriving, ready by 3 Jan, 09:42',
    minor: '475000',
  });
  assert.deepEqual(row['Collection'], { says: 'You collect' });
  assert.deepEqual(row['Reference'], { code: '…8C41D7' });
});

test('a tip: the fee is never a figure this file knows', () => {
  const fee = (feeMinor) => rows({ ...TIP, feeMinor })['TipMe’s fee'].says;
  assert.equal(fee('15000'), '3%, card cost included');
  assert.equal(fee('12500'), '2.5%, card cost included');
  assert.equal(fee('0'), 'No fee on this tip');
  assert.equal(
    rows({ ...TIP, method: 'bank_transfer' })['TipMe’s fee'].says,
    '5%, transfer cost included',
  );
  // From abroad the supporter pays the card’s cost, so it isn't in TipMe's fee.
  const abroad = rows({ ...TIP, fromAbroad: true });
  assert.equal(abroad['TipMe’s fee'].says, '5%');
  assert.equal(abroad['Paid with'].says, 'Card, in dollars from abroad');
});

test('a tip: what they get follows where it is', () => {
  const get = (change) => rows({ ...TIP, ...change })['They get'].says;
  assert.equal(get({ arriving: null }), 'In their money');
  assert.equal(
    get({ arriving: { readyAt: null, needsBank: true } }),
    'Waiting for them to add a bank',
  );
  assert.equal(
    get({ arriving: { readyAt: null, needsBank: false } }),
    'Arriving',
  );
  assert.equal(
    get({ state: 'checking', arriving: null }),
    'Once it’s confirmed',
  );
  assert.equal(get({ state: 'unpaid', arriving: null }), 'If it’s paid');
  for (const state of ['failed', 'cancelled'])
    assert.equal(
      rows({ ...TIP, state, arriving: null })['They get'],
      undefined,
    );
});

test('a tip shared with a business, through an app, not paid yet', () => {
  const row = rows({
    ...TIP,
    method: null,
    state: 'unpaid',
    arriving: null,
    referenceTail: null,
    netMinor: '465000',
    appFeeMinor: '10000',
    businessShare: { name: 'The Yellow Chilli', amountMinor: '46500' },
    collection: 'direct',
  });
  assert.equal(row['Paid with'], undefined);
  assert.equal(row['TipMe’s fee'].says, '5%');
  assert.deepEqual(row['The app’s fee'], { minor: '10000' });
  assert.deepEqual(row['The Yellow Chilli’s share'], { minor: '46500' });
  assert.equal(row['They get'].minor, '418500');
  assert.deepEqual(row['Collection'], { says: 'Account collects' });
  assert.deepEqual(row['Reference'], { says: 'None yet' });
});

const WITHDRAWAL = {
  kind: 'withdrawals',
  id: 'w1',
  party: ADAEZE,
  amountMinor: '1500000',
  state: 'failed',
  refusedCode: 'BANK_NOT_IN_NAIRA',
  bank: { bankName: 'Opay', last4: '7304' },
  at: '2027-01-02T07:12:00Z',
  referenceTail: '2F90BE',
  steps: [],
  feeMinor: '5000',
  feePaidBy: 'user',
};

test('a withdrawal: why it failed, and where the money is', () => {
  const row = rows(WITHDRAWAL);
  assert.deepEqual(labels(WITHDRAWAL), [
    'Amount',
    'For',
    'Status',
    'Why',
    'Where the money is',
    'Bank',
    'Withdrawal fee',
    'Reference',
  ]);
  assert.match(row['Why'].says, /wouldn’t correct it.*\(BANK_NOT_IN_NAIRA\)$/);
  assert.deepEqual(row['Where the money is'], {
    says: 'Back in their balance',
  });
  assert.deepEqual(row['Bank'], { says: 'Opay ••7304' });
  assert.deepEqual(row['Withdrawal fee'], {
    says: 'Given back too',
    minor: '5000',
  });
  const where = (state) =>
    rows({ ...WITHDRAWAL, state, refusedCode: null })['Where the money is']
      .says;
  assert.equal(where('waiting'), 'Set aside for this withdrawal');
  assert.equal(where('sending'), 'On its way to the bank');
  assert.equal(where('paid'), 'In their bank');
  // Nothing here records what follows, so nothing more is said.
  assert.equal(where('returned'), 'Sent back by their bank');
  assert.equal(
    rows({ ...WITHDRAWAL, state: 'paid', refusedCode: null })['Why'],
    undefined,
  );
  const fee = (change) =>
    rows({ ...WITHDRAWAL, refusedCode: null, ...change })['Withdrawal fee'];
  assert.equal(fee({ state: 'paid' }).says, 'On top of the amount');
  assert.equal(fee({ state: 'returned' }).says, 'On top of the amount');
  assert.equal(
    fee({ state: 'paid', feePaidBy: 'tipme' }).says,
    'TipMe paid it',
  );
  // A refusal nobody explained: the code alone, never a guess; and with no code, said so.
  assert.equal(
    rows({ ...WITHDRAWAL, refusedCode: 'SOMETHING_NEW' })['Why'].says,
    'SOMETHING_NEW',
  );
  assert.equal(
    rows({ ...WITHDRAWAL, refusedCode: null })['Why'].says,
    'Our payment partner gave no reason',
  );
});

test('a reference still to come is “None yet”; one that never came is “None”', () => {
  const says = (detail) =>
    rows({ ...detail, referenceTail: null })['Reference'];
  const not = (detail, states, words) => {
    for (const state of states)
      assert.deepEqual(says({ ...detail, state }), { says: words }, state);
  };
  not({ ...TIP, arriving: null }, ['checking', 'unpaid'], 'None yet');
  not({ ...TIP, arriving: null }, ['paid', 'failed', 'cancelled'], 'None');
  not(WITHDRAWAL, ['waiting', 'sending'], 'None yet');
  not(WITHDRAWAL, ['paid', 'failed', 'returned'], 'None');
  not(REFUND, ['asked', 'sending', 'unsure'], 'None yet');
  not(REFUND, ['refunded', 'failed'], 'None');
  not(PRO, ['checking', 'unpaid'], 'None yet');
  not(PRO, ['paid', 'failed', 'expired'], 'None');
});

test('the list says why without the code', () => {
  assert.equal(
    failedWords(WITHDRAWAL),
    'The provider holds this bank account in another currency and wouldn’t correct it, so nothing was sent',
  );
  assert.equal(failedWords({ ...WITHDRAWAL, refusedCode: 'NEW' }), 'NEW');
  assert.equal(failedWords({ ...WITHDRAWAL, refusedCode: null }), null);
  assert.equal(failedWords({ ...WITHDRAWAL, state: 'paid' }), null);
  assert.equal(failedWords(TIP), null);
});

const REFUND = {
  kind: 'refunds',
  id: 'r1',
  party: ADAEZE,
  what: 'tip',
  amountMinor: '475000',
  state: 'sending',
  at: '2027-01-02T07:30:00Z',
  referenceTail: 'B7713A',
  steps: [],
  ofId: 't1',
  ofAmountMinor: '500000',
  keptMinor: '25000',
  reason: 'The supporter tipped the wrong person and wrote to support.',
  askedBy: 's•••@usetipme.xyz',
  approvedBy: 'o•••@usetipme.xyz',
  approvedAt: '2027-01-02T07:30:00Z',
};

test('a refund: what goes back, what TipMe keeps, and who decided', () => {
  const row = rows(REFUND);
  assert.deepEqual(labels(REFUND), [
    'Goes back',
    'What',
    'TipMe keeps',
    'Status',
    'Reason',
    'Asked by',
    'Approved by',
    'Reference',
  ]);
  assert.equal(row['What'].says, 'A ₦5,000 tip to Adaeze Okon, @adaeze');
  assert.deepEqual(row['TipMe keeps'], {
    says: 'Its fee on the tip',
    minor: '25000',
  });
  assert.equal(row['Status'].tag, 'With our payment partner');
  assert.equal(row['Asked by'].says, 's•••@usetipme.xyz');
  assert.equal(row['Approved by'].says, 'o•••@usetipme.xyz, 2 Jan, 08:30');
  const pro = rows({
    ...REFUND,
    what: 'pro',
    amountMinor: '500000',
    keptMinor: '0',
    approvedBy: null,
    approvedAt: null,
  });
  assert.equal(pro['What'].says, 'A ₦5,000 Pro month for Adaeze Okon, @adaeze');
  assert.equal(pro['TipMe keeps'], undefined);
  assert.equal(pro['Approved by'].says, 'No second person');
});

const PRO = {
  kind: 'pro',
  id: 'p1',
  party: ADAEZE,
  amountMinor: '500000',
  state: 'paid',
  method: 'saved_card',
  endsAt: '2027-02-01T09:00:00Z',
  at: '2027-01-01T09:00:00Z',
  referenceTail: '55E20C',
  steps: [],
  startsAt: '2027-01-01T09:00:00Z',
  refund: null,
  refundable: true,
};

test('a Pro payment: which plan, which month, and whether it was given back', () => {
  const row = rows(PRO);
  assert.deepEqual(labels(PRO), [
    'Amount',
    'Who',
    'Plan',
    'Status',
    'Paid with',
    'Month',
    'Refund',
    'Reference',
  ]);
  assert.equal(row['Paid with'].says, 'Saved card (auto-renew)');
  assert.equal(row['Month'].says, '1 Jan 2027 to 1 Feb 2027');
  assert.equal(row['Refund'].says, 'None');
  const shop = rows({
    ...PRO,
    party: {
      kind: 'business',
      name: 'The Yellow Chilli',
      handle: null,
      money: { businessId: 'b1' },
    },
    state: 'failed',
    startsAt: null,
    refund: 'sending',
  });
  assert.equal(shop['Who'].says, 'The Yellow Chilli, a business');
  assert.equal(shop['Plan'].says, 'Business Pro');
  // A payment that didn't go through paid for no month; the one they are on isn't this one's.
  assert.equal(shop['Month'].says, 'None: it wasn’t paid');
  assert.equal(shop['Refund'].says, 'With our payment partner');
});
