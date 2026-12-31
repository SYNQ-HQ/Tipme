import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  closingKeepsCharging,
  paidInStore,
  storeRetrying,
  storeWords,
} from '../src/lib/pro-store.ts';
import { offersProPurchase } from '../src/lib/pro-offer.ts';
import { proStatus } from '../src/lib/poster-pro.ts';
import { onProWords } from '../src/lib/redesign-pro.ts';

// Pro bought in the phone app (ADR-0019): the store takes the money and is the only place to stop it.
const store = {
  name: 'apple',
  renews: true,
  paidUntil: '2027-01-28T09:00:00Z',
  paymentFailed: false,
};
const month = (paidBy) => ({
  startsAt: '2026-12-28T09:00:00Z',
  endsAt: '2027-01-28T09:00:00Z',
  graceEndsAt: '2027-01-28T09:00:00Z',
  paidBy,
});
const pro = (over = {}) => ({
  plan: 'pro',
  source: 'paid',
  current: month('app_store'),
  next: null,
  autoRenew: { available: true, on: false, refused: false },
  billingOn: true,
  price: { amountMinor: '300000', currency: 'NGN' },
  store,
  ...over,
});

test('a month the store sold is told from one paid for here', () => {
  assert.equal(paidInStore(month('app_store')), true);
  assert.equal(paidInStore(month('google_play')), true);
  assert.equal(paidInStore(month('card')), false);
  assert.equal(paidInStore(null), false);
});

test('while the store has it, a second month is never offered here', () => {
  assert.equal(offersProPurchase(pro()), false);
  assert.equal(
    offersProPurchase(pro({ current: month('card'), store: null })),
    true,
  );
});

test('who renews it, when, and where to change it', () => {
  assert.equal(
    storeWords(store),
    'It renews on 28 Jan through the App Store. Change or cancel it there.',
  );
  assert.equal(
    storeWords({ ...store, name: 'google' }),
    'It renews on 28 Jan through Google Play. Change or cancel it there.',
  );
  assert.equal(
    storeWords({ ...store, renews: false }),
    'It won’t renew. Your page goes back to Free after 28 Jan, and nothing is deleted.',
  );
  assert.equal(
    storeWords({ ...store, paymentFailed: true }),
    'The App Store couldn’t take your last payment and is trying again. Check how you pay there to keep Pro.',
  );
});

test('on a phone, the other phone’s store is not named', () => {
  assert.equal(
    storeWords({ ...store, name: 'google' }, 'apple'),
    'It renews on 28 Jan through the app store on your other phone. Change or cancel it there.',
  );
  assert.match(storeWords(store, 'apple'), /through the App Store/);
});

test('the plan’s words are the store’s, and never ask for a payment here', () => {
  const words = (over, options) =>
    onProWords(pro(over), { grace: false, price: '₦3,000', ...options });
  assert.deepEqual(words(), {
    title: 'You’re on Pro',
    body: 'It renews on 28 Jan through the App Store. Change or cancel it there.',
  });
  // Staff turned it on as well: nothing to pay here either, but the store still charges, so say so.
  assert.match(words({ source: 'staff' }).body, /App Store/);
  const status = proStatus(pro(), false, () => '28 January 2027');
  assert.equal(
    status.line,
    'It renews on 28 Jan through the App Store. Change or cancel it there.',
  );
});

test('a store still trying to be paid for a plan that stopped is said before paying here', () => {
  assert.equal(storeRetrying(pro()), null);
  assert.equal(storeRetrying(pro({ store: null })), null);
  assert.equal(
    storeRetrying(
      pro({
        plan: 'free',
        source: null,
        current: null,
        store: { ...store, paymentFailed: true },
      }),
    ),
    'The App Store couldn’t take your payment for Pro and may try again. Cancel it there before you pay here, so you never pay twice.',
  );
});

test('closing the account says what the store keeps doing, only while it does', () => {
  assert.equal(
    closingKeepsCharging(store),
    'Your Pro is paid through the App Store. Closing your account doesn’t stop it, so cancel it there first.',
  );
  assert.equal(closingKeepsCharging({ ...store, renews: false }), null);
  assert.equal(closingKeepsCharging(null), null);
});
