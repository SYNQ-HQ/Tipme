import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COLLECT_COPY,
  COLLECT_NAME_RECHECK_NOTICE,
  FIRST_WITHDRAWAL_COPY,
} from '@tipme/contracts/copy';
import {
  blockedView,
  collectBankView,
} from '../src/lib/poster-withdraw-states.ts';
import { withdrawState } from '../src/lib/withdraw-state.ts';

// The poster Withdraw's blocked states and You collect bank views (plan 2026-12-12-dashboard-
// withdraw-fidelity, Task 5): every word from withdrawState().notice or the copy constants.

const ready = (over = {}) => ({
  state: 'ready',
  inReview: false,
  withdrawableMinor: '0',
  ledgerMinor: '0',
  providerMinor: '0',
  feeMinor: '5000',
  feePaidBy: 'user',
  destination: { bankName: 'GTBank', last4: '1234' },
  ...over,
});

/** The view for a quote, as the panel builds it. */
const viewOf = (quote, { availableMinor = '190000', ...input } = {}) => {
  const state = withdrawState({
    withdrawalsAvailable: true,
    quote,
    ...input,
  });
  return { state, view: blockedView(state, availableMinor, quote) };
};

const PROVIDER = /paystack|flutterwave|stripe|opay|moniepoint|kuda/i;

test('no bank: the figure, a bank banner in the notice words, and a link to add one', () => {
  const { state, view } = viewOf({ state: 'no_destination', inReview: false });
  assert.deepEqual(view.figure, { caption: 'Available', minor: '190000' });
  assert.deepEqual(view.banner, {
    icon: 'bank',
    title: state.notice.title,
    body: state.notice.body,
    tag: null,
  });
  assert.equal(view.banner.title, 'Add your bank account');
  assert.deepEqual(view.action, {
    kind: 'link',
    label: 'Add a bank account',
    href: '/dashboard/settings#get-paid',
  });
  assert.equal(view.empty, null);
});

test('identity check: a lock banner and the partner’s page when the quote has one', () => {
  const quote = {
    state: 'setup_needed',
    inReview: false,
    onboardingUrl: 'https://example.test/verify',
  };
  const { view } = viewOf(quote);
  assert.ok(view.figure);
  assert.deepEqual(view.banner, {
    icon: 'lock',
    title: FIRST_WITHDRAWAL_COPY.setupTitle,
    body: FIRST_WITHDRAWAL_COPY.setupBody,
    tag: null,
  });
  assert.deepEqual(view.action, {
    kind: 'link',
    label: FIRST_WITHDRAWAL_COPY.setupLink,
    href: 'https://example.test/verify',
  });
  // Without one, the notice's own link (Settings → Payments).
  const plain = viewOf({ state: 'setup_needed', inReview: false });
  assert.equal(plain.view.action.href, plain.state.notice.href);
});

test('a bank being checked: a clock banner tagged Checking, nothing to tap', () => {
  const { state, view } = viewOf({
    state: 'destination_pending',
    inReview: false,
  });
  assert.ok(view.figure);
  assert.deepEqual(view.banner, {
    icon: 'clock',
    title: state.notice.title,
    body: state.notice.body,
    tag: 'Checking',
  });
  assert.equal(view.action, null);
});

test('paused, either way: a pause banner in the notice words', () => {
  for (const reason of ['switched_off', 'review']) {
    const { state, view } = viewOf({
      state: 'paused',
      inReview: false,
      reason,
    });
    assert.equal(view.banner.icon, 'pause');
    assert.equal(view.banner.title, 'Withdrawals are paused');
    assert.equal(view.banner.body, state.notice.body);
    assert.equal(view.action, null);
  }
  assert.notEqual(
    viewOf({ state: 'paused', inReview: false, reason: 'switched_off' }).view
      .banner.body,
    viewOf({ state: 'paused', inReview: false, reason: 'review' }).view.banner
      .body,
  );
});

test('the partner unreachable: an info banner', () => {
  const { state, view } = viewOf({
    state: 'provider_unavailable',
    inReview: false,
  });
  assert.deepEqual(view.banner, {
    icon: 'info',
    title: state.notice.title,
    body: state.notice.body,
    tag: null,
  });
  assert.equal(view.action, null);
});

test('something changed: an info banner and Check again', () => {
  const { state, view } = viewOf(ready({ withdrawableMinor: '190000' }), {
    needsCheck: true,
  });
  assert.equal(state.kind, 'needs_check');
  assert.equal(view.banner.icon, 'info');
  assert.equal(view.banner.title, state.notice.title);
  assert.deepEqual(view.action, { kind: 'check-again' });
});

test('money only elsewhere: an info banner', () => {
  const state = withdrawState({
    withdrawalsAvailable: false,
    quote: { state: 'no_destination', inReview: false },
  });
  assert.equal(state.kind, 'held_elsewhere');
  const view = blockedView(state, '190000', null);
  assert.equal(view.banner.icon, 'info');
  assert.equal(view.banner.title, state.notice.title);
  assert.equal(view.banner.body, state.notice.body);
});

test('nothing to withdraw at ₦0: the empty block and Share, no figure and no pill', () => {
  const { state, view } = viewOf(ready(), { availableMinor: '0' });
  assert.equal(view.figure, null);
  assert.equal(view.banner, null);
  assert.deepEqual(view.empty, {
    title: 'Nothing to withdraw right now',
    body: 'You have nothing to withdraw yet.',
  });
  assert.deepEqual(view.empty, {
    title: state.notice.title,
    body: state.notice.body,
  });
  assert.deepEqual(view.action, { kind: 'share' });
});

test('nothing to withdraw with a balance: the balance still shows', () => {
  const { view } = viewOf(
    ready({ withdrawableMinor: '4000', ledgerMinor: '4000', feeMinor: '5000' }),
    { availableMinor: '4000' },
  );
  assert.deepEqual(view.figure, { caption: 'Available', minor: '4000' });
  assert.ok(view.empty);
  assert.deepEqual(view.action, { kind: 'share' });
});

test('no view names a payment provider', () => {
  const quotes = [
    { state: 'no_destination', inReview: false },
    { state: 'setup_needed', inReview: false },
    { state: 'destination_pending', inReview: false },
    { state: 'paused', inReview: false, reason: 'switched_off' },
    { state: 'provider_unavailable', inReview: false },
    ready(),
  ];
  for (const quote of quotes)
    assert.doesNotMatch(JSON.stringify(viewOf(quote).view), PROVIDER);
});

const collect = (over = {}) => ({
  mode: 'collect',
  verified: false,
  readdBank: false,
  bank: null,
  ...over,
});

test('You collect without a bank: a bank banner and Add a bank account', () => {
  assert.deepEqual(collectBankView(collect()), {
    figure: null,
    banner: {
      icon: 'bank',
      title: COLLECT_COPY.withdrawNoBank,
      body: '',
      tag: null,
    },
    empty: null,
    action: { kind: 'add-bank' },
  });
});

test('You collect adding the bank again: the name-change line as the body', () => {
  const view = collectBankView(
    collect({
      verified: true,
      readdBank: true,
      bank: { state: 'verified', bankName: 'Opay', last4: '5629' },
    }),
  );
  assert.equal(view.banner.title, COLLECT_COPY.withdrawNoBank);
  assert.equal(view.banner.body, COLLECT_NAME_RECHECK_NOTICE.formLine);
  assert.deepEqual(view.action, { kind: 'add-bank' });
});

test('You collect, the bank being checked: Checking and Check again', () => {
  const view = collectBankView(
    collect({ bank: { state: 'checking', bankName: 'Opay', last4: '5629' } }),
  );
  assert.deepEqual(view.banner, {
    icon: 'clock',
    title: COLLECT_COPY.checking,
    body: '',
    tag: 'Checking',
  });
  assert.deepEqual(view.action, { kind: 'check-again' });
});

test('You collect, checked by hand: a clock banner and nothing to tap', () => {
  const view = collectBankView(
    collect({
      bank: { state: 'manual_review', bankName: 'Opay', last4: '5629' },
    }),
  );
  assert.equal(view.banner.icon, 'clock');
  assert.equal(view.banner.title, COLLECT_COPY.manualCheck);
  assert.equal(view.banner.tag, null);
  assert.equal(view.action, null);
});
