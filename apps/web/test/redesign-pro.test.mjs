import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRO_QR_STYLES } from '@tipme/contracts';
import { proFeatureGroups } from '../src/lib/pro-features.ts';
import {
  chargedOn,
  keptOf,
  monthBought,
  onProWords,
  paysForItselfMinor,
  payWords,
  PRO_LIST,
  PRO_TICKS,
  worthOf,
} from '../src/lib/redesign-pro.ts';

test('what is kept, and when Pro pays for itself, follow the live rates', () => {
  assert.equal(keptOf(500_000, 5), 475_000n);
  assert.equal(keptOf(500_000, 2.5), 487_500n);
  assert.equal(
    paysForItselfMinor('300000', { freePercent: 5, proPercent: 3 }),
    15_000_000n,
  );
  // Rounded up to a whole naira: at the amount named, it has paid for itself.
  assert.equal(
    paysForItselfMinor('100000', { freePercent: 5, proPercent: 2 }),
    3_333_400n,
  );
  assert.equal(
    paysForItselfMinor('300000', { freePercent: 3, proPercent: 3 }),
    null,
  );
});

const current = {
  startsAt: '2026-12-11T09:00:00Z',
  endsAt: '2027-01-11T09:00:00Z',
  graceEndsAt: '2027-01-14T09:00:00Z',
  paidBy: 'card',
};
const renew = (on) => ({ available: true, on, refused: false });

test('the month a payment buys: from today, or from the end of the one running or just ended', () => {
  assert.deepEqual(monthBought(null, new Date('2026-12-24T12:00:00Z')), {
    from: 'today',
    until: '24 Jan',
  });
  const next = { from: '11 Jan', until: '11 Feb' };
  assert.deepEqual(
    monthBought(current, new Date('2026-12-24T12:00:00Z')),
    next,
  );
  // In the days to pay it still starts where the last one ended.
  assert.deepEqual(
    monthBought(current, new Date('2027-01-13T12:00:00Z')),
    next,
  );
  assert.equal(
    monthBought(current, new Date('2027-01-15T12:00:00Z')).from,
    'today',
  );
});

test('on Pro: until when, and what happens then', () => {
  const words = (pro, options = {}) =>
    onProWords(
      { source: 'paid', current, next: null, autoRenew: renew(false), ...pro },
      { grace: false, price: '₦3,000', ...options },
    );
  assert.equal(words({}).title, 'You’re on Pro until 11 Jan');
  assert.match(words({}).body, /doesn’t renew by itself.*3 more days/);
  assert.equal(
    words({ autoRenew: renew(true) }).body,
    'Your card pays ₦3,000 on 10 Jan, a day before your month ends.',
  );
  assert.deepEqual(words({}, { grace: true }), {
    title: 'Pro ended 11 Jan',
    body: 'You still have Pro until 14 Jan. Pay by then to keep it.',
  });
  assert.deepEqual(
    words({
      next: { startsAt: current.endsAt, endsAt: '2027-02-11T09:00:00Z' },
    }),
    {
      title: 'You’re on Pro until 11 Feb',
      body: 'Next month is already paid.',
    },
  );
  assert.deepEqual(words({ source: 'staff', current: null }), {
    title: 'You’re on Pro',
    body: 'The TipMe team turned it on. There’s nothing to pay.',
  });
  assert.equal(chargedOn('2027-01-01T09:00:00Z'), '31 Dec');
});

test('the purchase is named for what it does', () => {
  assert.equal(payWords(false, false), 'Get Pro');
  assert.equal(payWords(true, false), 'Pay for next month');
  assert.equal(payWords(true, true), 'Pay to keep Pro');
});

test('nothing is sold that isn’t built', () => {
  for (const list of [
    PRO_LIST.flatMap((group) => group.items),
    proFeatureGroups('₦2,000').flatMap((group) => group.items),
  ]) {
    assert.deepEqual(
      list.filter((item) => item.coming),
      [],
    );
    assert.ok(!list.some((item) => /early access/i.test(item.name)));
  }
});

test('the list says what /pro says is still coming, and its counts are the code’s', () => {
  const items = PRO_LIST.flatMap((group) => group.items);
  const coming = (list) => list.filter((item) => item.coming).length;
  assert.equal(
    coming(items),
    coming(proFeatureGroups('₦2,000').flatMap((group) => group.items)),
  );
  assert.ok(
    items.some((i) => i.name === `${PRO_QR_STYLES.length} more QR designs`),
  );
});

test('what Pro does comes first, with the numbers the code enforces (board batch 42)', () => {
  assert.deepEqual(PRO_TICKS, [
    'A code for each place, up to 20',
    '11 page styles and 33 QR designs',
    'Your own tip amounts, and 8 links',
  ]);
});

test('whether it is worth it is said from what they were tipped, and never promised', () => {
  const rates = { freePercent: 5, proPercent: 3 };
  const worth = (over, priceMinor = '300000', r = rates) =>
    worthOf(
      { tips30Minor: '4860000', lastMonth: null, ...over },
      priceMinor,
      r,
    );
  assert.deepEqual(worth(), {
    kind: 'enough',
    tipsMinor: '4860000',
    evenMinor: '15000000',
  });
  assert.deepEqual(
    worth({ lastMonth: { savedMinor: '64000', tipsMinor: '18200000' } }),
    {
      kind: 'saved',
      savedMinor: '64000',
      tipsMinor: '18200000',
      priceMinor: '300000',
    },
  );
  // Past the amount in these 30 days, though last month wasn't: "Free is enough" would be untrue.
  assert.equal(worth({ tips30Minor: '15000000' }), null);
  // No rates, or no lower fee: nothing to compare, so nothing is said.
  assert.equal(worth({}, '300000', null), null);
  assert.equal(worth({}, '300000', { freePercent: 3, proPercent: 3 }), null);
});
