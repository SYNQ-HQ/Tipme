import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dollarTipsForm,
  dollarTipsSummary,
  rateSentence,
} from '../src/lib/dollar-tips-view.ts';

// Ops → Dollar tips (ADR-0018): what staff set for tips from abroad. The API checks it all again.

const CURRENT = {
  cardRateBps: 750,
  cardFixedMinor: '43',
  minMinor: '500',
  cushionBps: 150,
};
const typed = (over = {}) => ({
  rate: '7.5',
  fixed: '0.43',
  min: '5',
  cushion: '1.5',
  reason: 'The partner changed its card cost',
  ...over,
});

test('the settings read in one line', () => {
  assert.equal(
    dollarTipsSummary(CURRENT),
    'Card cost 7.5% + $0.43, smallest tip $5, 1.5% off the rate',
  );
});

test('what is typed becomes whole cents and basis points, never rounded', () => {
  assert.deepEqual(
    dollarTipsForm(
      typed({ rate: '8', fixed: '$0.29', min: '1,234.50', cushion: '0' }),
      CURRENT,
      true,
    ),
    {
      ok: true,
      body: {
        cardRateBps: 800,
        cardFixedMinor: '29',
        minMinor: '123450',
        cushionBps: 0,
        reason: 'The partner changed its card cost',
      },
    },
  );
  // The first time, there is nothing to differ from.
  assert.equal(dollarTipsForm(typed(), null, true).ok, true);
});

test('each field says what is wrong with it, before anything is asked', () => {
  for (const [over, said] of [
    [{ rate: '' }, /card cost as a percentage from 0 to 30/],
    [{ rate: '30.01' }, /from 0 to 30/],
    [{ fixed: '' }, /fixed part in dollars/],
    [{ fixed: '0.005' }, /fixed part in dollars/],
    [{ min: '0' }, /smallest tip in dollars/],
    [{ min: '1000000' }, /smallest tip in dollars/],
    [{ cushion: '5.01' }, /from 0 to 5/],
    [{ rate: '8', reason: 'short' }, /at least 10 characters/],
    [{ rate: '8', reason: ' ' }, /at least 10 characters/],
  ]) {
    const answer = dollarTipsForm(typed(over), CURRENT, true);
    assert.equal(answer.ok, false, JSON.stringify(over));
    assert.match(answer.error, said);
  }
});

test('the same settings are asked again only to accept a rate that had jumped', () => {
  const same = dollarTipsForm(typed(), CURRENT, true);
  assert.equal(same.ok, false);
  assert.match(same.error, /different from the ones in use/);
  assert.equal(dollarTipsForm(typed(), CURRENT, false).ok, true);
});

test('the rate in naira for one dollar, as read', () => {
  assert.equal(rateSentence('148550'), '₦1,485.50 for $1');
});
