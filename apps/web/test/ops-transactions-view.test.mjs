import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  emptyWords,
  headWords,
  loadingWords,
  readTxQuery,
  rowWords,
  stepWords,
  timeWords,
  txApi,
  TX_FILTERS,
  TX_KINDS,
  txFiltered,
  txSearch,
  txTone,
  withTab,
  withTxChange,
} from '../src/lib/ops-transactions-view.ts';

// Transactions (board batch 54): the address, and the approved words.

const read = (text) => readTxQuery(new URLSearchParams(text));
const NOW = Date.parse('2027-01-02T08:45:00Z');

test('an empty address is every tip, newest first', () => {
  const state = read('');
  assert.equal(state.kind, 'tips');
  assert.equal(txSearch(state), '');
  assert.equal(txApi(state), 'kind=tips&page=1&perPage=25');
  assert.equal(txFiltered(state), false);
});

test('the address round-trips for every list, defaults left out', () => {
  for (const text of [
    'kind=withdrawals&page=3&perPage=50&q=%40ada&status=failed&who=business&from=2027-01-01&to=2027-01-02',
    'kind=refunds&status=unsure&what=pro',
    'kind=pro&status=expired&plan=organisation&ends=soon',
    'status=paid&method=card',
  ])
    assert.equal(txSearch(read(text)), text);
});

test('nonsense, and another list’s filters, fall back to none', () => {
  const state = read(
    'kind=coins&page=-1&perPage=7&status=asleep&who=business&from=soon',
  );
  assert.equal(txSearch(state), '');
  assert.equal(txSearch(read('kind=refunds&status=checking')), 'kind=refunds');
});

test('another tab keeps what was searched and the days, and drops its own filters', () => {
  const state = read('page=4&q=ada&status=paid&method=card&from=2027-01-01');
  assert.equal(
    txSearch(withTab(state, 'withdrawals')),
    'kind=withdrawals&q=ada&from=2027-01-01',
  );
  assert.equal(
    txSearch(withTxChange(state, { q: 'obi' })).includes('page'),
    false,
  );
  assert.equal(txFiltered(state), true);
});

test('each list’s filters are the board’s', () => {
  const words = (kind) =>
    TX_FILTERS[kind].map(({ any, choices }) => [
      any,
      ...choices.map(([, w]) => w),
    ]);
  assert.deepEqual(words('tips'), [
    [
      'Any status',
      'Paid',
      'Being checked',
      'Not paid yet',
      'Failed',
      'Cancelled',
    ],
    ['Card or transfer', 'Card', 'Bank transfer'],
  ]);
  assert.deepEqual(words('withdrawals'), [
    [
      'Any status',
      'Waiting to be sent',
      'On its way',
      'Paid',
      'Failed',
      'Sent back',
    ],
    ['Everyone', 'People', 'Businesses', 'Organisations', 'Apps'],
  ]);
  assert.deepEqual(words('refunds'), [
    [
      'Any status',
      'Asked, not sent yet',
      'With our payment partner',
      'Sent, waiting for an answer',
      'Refunded',
      'Failed',
    ],
    ['Tips and Pro', 'Tips', 'Pro months'],
  ]);
  assert.deepEqual(words('pro'), [
    ['Every plan', 'Pro', 'Business Pro', 'Giving Pro'],
    [
      'Any status',
      'Paid',
      'Being checked',
      'Not paid yet',
      'Failed',
      'Expired',
    ],
    ['Ends any time', 'Ends in 7 days', 'Ended in the last 30 days'],
  ]);
});

test('the sentence under each figure', () => {
  const say = (kind, count, checking = 0, failed = 0) =>
    headWords(kind, { amountMinor: '0', count, checking, failed }).say;
  assert.equal(headWords('tips', null).hi, 'Tips paid today:');
  assert.equal(headWords('withdrawals', null).hi, 'On its way to banks now:');
  assert.equal(headWords('refunds', null).hi, 'Waiting to go back:');
  assert.equal(headWords('pro', null).hi, 'Paid for Pro this month:');
  assert.equal(headWords('tips', null).say, 'Not read yet.');
  assert.equal(say('tips', 2, 1), '2 tips. 1 more is being checked.');
  assert.equal(say('tips', 1, 2), '1 tip. 2 more are being checked.');
  assert.equal(say('tips', 1200), '1,200 tips.');
  assert.equal(say('tips', 0), 'No tips yet today.');
  assert.equal(say('tips', 0, 1), 'No tips yet today. 1 is being checked.');
  assert.equal(say('withdrawals', 2, 0, 1), '2 withdrawals. 1 failed today.');
  assert.equal(say('withdrawals', 0), 'No withdrawals are on their way.');
  assert.equal(
    say('refunds', 2),
    '2 refunds. They count as refunded only when our payment partner confirms.',
  );
  assert.equal(
    say('refunds', 1),
    '1 refund. It counts as refunded only when our payment partner confirms.',
  );
  assert.equal(say('refunds', 0), 'No refunds are waiting.');
  assert.equal(
    say('pro', 3, 1, 1),
    '3 payments. 1 failed and 1 is being checked.',
  );
  assert.equal(say('pro', 1, 0, 2), '1 payment. 2 failed.');
  assert.equal(say('pro', 1, 2), '1 payment. 2 are being checked.');
  assert.equal(say('pro', 0), 'No payments yet this month.');
});

test('loading and empty words, for each list', () => {
  assert.deepEqual(loadingWords('tips'), {
    say: 'Reading today’s tips.',
    line: 'Loading tips',
  });
  assert.equal(loadingWords('pro').line, 'Loading Pro payments');
  assert.deepEqual(emptyWords('tips', true), {
    title: 'No tips match.',
    line: 'Try a different spelling, or fewer filters.',
  });
  assert.deepEqual(emptyWords('tips', false), {
    title: 'No tips yet.',
    line: 'They show here as soon as someone starts to pay.',
  });
  for (const kind of TX_KINDS) assert.ok(emptyWords(kind, false).line);
});

test('a row’s own words', () => {
  const party = { kind: 'person', name: 'Ada', handle: 'ada', money: null };
  const base = {
    id: 'x',
    party,
    amountMinor: '500000',
    at: '2027-01-02T08:42:00Z',
  };
  assert.deepEqual(
    rowWords({ ...base, kind: 'tips', state: 'unpaid', method: null }),
    { status: 'Not paid yet', who: '@ada', with: '—' },
  );
  const sent = {
    ...base,
    kind: 'withdrawals',
    refusedCode: null,
    bank: { bankName: 'Opay', last4: '7304' },
  };
  assert.equal(rowWords({ ...sent, state: 'returned' }).status, 'Sent back');
  assert.equal(rowWords({ ...sent, state: 'paid' }).with, 'Opay ••7304');
  assert.equal(
    rowWords({
      ...base,
      kind: 'pro',
      state: 'paid',
      method: 'saved_card',
      endsAt: null,
      party: { ...party, kind: 'organisation', handle: null },
    }).plan,
    'Giving Pro',
  );
  assert.equal(
    rowWords({
      ...base,
      kind: 'refunds',
      what: 'pro',
      state: 'asked',
      party: { ...party, kind: 'business', handle: null },
    }).who,
    'Business',
  );
});

test('tag colours, and a word without one is plain', () => {
  assert.equal(txTone('Paid'), 'ok');
  assert.equal(txTone('Sent back'), 'bad');
  assert.equal(txTone('On its way'), 'p');
  assert.equal(txTone('Being checked'), 'warn');
  assert.equal(txTone('Not paid yet'), 'plain');
});

test('what happened, in the words of what it happened to', () => {
  const tip = { kind: 'tips', method: 'card' };
  assert.equal(stepWords(tip, 'paid'), 'Paid by card');
  assert.equal(stepWords({ ...tip, method: null }, 'paid'), 'Paid');
  assert.equal(stepWords(tip, 'added'), 'Added to their money');
  assert.equal(
    stepWords({ kind: 'withdrawals', state: 'failed' }, 'failed'),
    'Failed. The money is back in their balance',
  );
  assert.equal(stepWords({ kind: 'withdrawals' }, 'paid'), 'Paid to the bank');
  assert.equal(
    stepWords({ kind: 'refunds' }, 'sent'),
    'Sent to our payment partner',
  );
});

test('a time has its year only when it isn’t this one', () => {
  assert.equal(timeWords('2027-01-02T08:42:00Z', NOW), '2 Jan, 09:42');
  assert.equal(timeWords('2026-12-31T10:47:00Z', NOW), '31 Dec 2026, 11:47');
});
