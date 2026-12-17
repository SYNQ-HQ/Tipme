import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  downloadTone,
  giftLean,
  giftTag,
  givingChartBars,
  isGivingHomePath,
  isGivingTransactionsPath,
  sayCount,
  setupTarget,
} from '../src/lib/poster-giving.ts';

// The poster Giving home's decisions (the Giving board's G1 on the ink scene), as pure functions.

test('isGivingHomePath: the Giving home only, never its other pages', () => {
  assert.equal(isGivingHomePath('/dashboard/giving'), true);
  assert.equal(isGivingHomePath('/dashboard/giving/'), true);
  assert.equal(isGivingHomePath('/dashboard/giving/transactions'), false);
  assert.equal(isGivingHomePath('/dashboard/giving/register'), false);
  assert.equal(isGivingHomePath('/dashboard'), false);
});

test('givingChartBars: today’s trend bars, scaled to the biggest, the newest lit', () => {
  const bars = givingChartBars([
    { key: 'a', label: '1 Dec', name: '1 Dec', value: 500_000, text: '₦5,000' },
    { key: 'b', label: '', name: '2 Dec', value: 0, text: '₦0' },
    {
      key: 'c',
      label: '3 Dec',
      name: '3 Dec',
      value: 1_000_000,
      text: '₦10,000',
    },
  ]);
  assert.deepEqual(
    bars.map((b) => [b.key, b.scale, b.newest]),
    [
      ['a', 0.5, false],
      ['b', 0.02, false],
      ['c', 1, true],
    ],
  );
  // The words a screen reader hears name the day and its amount, as today's table does.
  assert.equal(bars[0].label, '1 Dec');
  assert.equal(bars[1].label, '');
  assert.equal(bars[2].say, '3 Dec: ₦10,000');
  // Of the labels today's chart keeps, every other one is for wide screens only.
  assert.deepEqual(
    bars.map((b) => b.wideOnly),
    [false, false, true],
  );
});

test('givingChartBars: nothing given draws slivers, none lit above another', () => {
  const bars = givingChartBars([
    { key: 'a', label: '1 Dec', name: '1 Dec', value: 0, text: '₦0' },
  ]);
  assert.equal(bars[0].scale, 0.02);
  assert.equal(bars[0].newest, true);
  assert.deepEqual(givingChartBars([]), []);
});

test('giftLean: the board’s four leans, in turn', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(giftLean), [-1.2, 0.8, -0.5, 1.1, -1.2]);
});

test('sayCount: the coloured count in the sentence under the total', () => {
  assert.equal(sayCount(1), '1 gift');
  assert.equal(sayCount(31), '31 gifts');
});

test('setupTarget: an address names a setup section to open, or nothing', () => {
  const ids = ['verification', 'categories', 'codes', 'bank'];
  assert.equal(setupTarget('#categories', ids), 'categories');
  assert.equal(setupTarget('#codes', ids), 'codes');
  assert.equal(setupTarget('#bank', ids), 'bank');
  assert.equal(setupTarget('#branches', ids), null);
  assert.equal(setupTarget('', ids), null);
  assert.equal(setupTarget('#overview', ids), null);
  assert.equal(setupTarget('#%E0%A4%A', ids), null);
});

// G3, Transactions (the Giving board, 15 Dec 2026, on the base scene).

test('isGivingTransactionsPath: the transactions page only, never a gift or the Giving home', () => {
  assert.equal(
    isGivingTransactionsPath('/dashboard/giving/transactions'),
    true,
  );
  assert.equal(
    isGivingTransactionsPath('/dashboard/giving/transactions/'),
    true,
  );
  assert.equal(isGivingTransactionsPath('/dashboard/giving'), false);
  assert.equal(isGivingTransactionsPath('/dashboard/giving/gifts/abc'), false);
  assert.equal(
    isGivingTransactionsPath('/dashboard/giving/transactions/abc'),
    false,
  );
});

test('giftTag: Successful is plain words, Pending and Refunded amber (Pending with a dot), Failed red', () => {
  assert.deepEqual(giftTag('successful'), { tone: null, dot: false });
  assert.deepEqual(giftTag('pending'), { tone: 'warn', dot: true });
  assert.deepEqual(giftTag('refunded'), { tone: 'warn', dot: false });
  assert.deepEqual(giftTag('failed'), { tone: 'bad', dot: false });
});

test('downloadTone: the CSV line is green once downloaded, red when it failed, plain while preparing', () => {
  const words = { downloaded: 'Downloaded.', downloadFailed: 'Failed.' };
  assert.equal(downloadTone('Downloaded.', words), 'ok');
  assert.equal(downloadTone('Failed.', words), 'bad');
  assert.equal(downloadTone('Preparing your file…', words), '');
  assert.equal(downloadTone('', words), '');
});
