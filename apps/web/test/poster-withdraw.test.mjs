import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  amountHint,
  amountWidthEm,
  circleAmount,
  posterWithdrawPhase,
  quickAmounts,
  withdrawChip,
  WITHDRAW_TIMING,
} from '../src/lib/poster-withdraw.ts';
import { TOO_SMALL } from '../src/lib/withdraw-state.ts';

// The poster Withdraw (plan 2026-12-12-dashboard-withdraw-fidelity, Task 1): which part of the
// screen shows, in exactly the order today's Withdraw page decides it (withdraw-view.tsx's early
// returns), so the poster never shows a collect recipient today's screen or a form too early.

/** A read that has everything: a ready quote with money to send. */
const settled = (over = {}) => ({
  balanceFailed: false,
  collectFailed: false,
  summaryRead: true,
  collectKnown: true,
  collecting: false,
  collectComing: false,
  quoteSettled: true,
  readyWithMoney: true,
  ...over,
});

test("posterWithdrawPhase follows today's order", async (t) => {
  await t.test(
    'a balance that failed to load is failed, before anything else',
    () => {
      assert.equal(
        posterWithdrawPhase(
          settled({
            balanceFailed: true,
            summaryRead: false,
            collectFailed: true,
          }),
        ),
        'failed',
      );
    },
  );
  await t.test('collect read failed beats a loaded summary', () => {
    assert.equal(
      posterWithdrawPhase(settled({ collectFailed: true })),
      'failed',
    );
    assert.equal(
      posterWithdrawPhase(
        settled({ collectFailed: true, collectKnown: false }),
      ),
      'failed',
    );
  });
  await t.test('no summary yet, or collect not yet known, is loading', () => {
    assert.equal(
      posterWithdrawPhase(settled({ summaryRead: false })),
      'loading',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collectKnown: false })),
      'loading',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collectKnown: false, collecting: true })),
      'loading',
    );
  });
  await t.test('collecting beats a ready quote', () => {
    assert.equal(
      posterWithdrawPhase(settled({ collecting: true })),
      'collect-bank',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collecting: true, collectComing: true })),
      'collect-bank',
    );
  });
  await t.test('collect on its way never waits for the quote', () => {
    assert.equal(
      posterWithdrawPhase(
        settled({
          collectComing: true,
          quoteSettled: false,
          readyWithMoney: false,
        }),
      ),
      'collect-coming',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collectComing: true })),
      'collect-coming',
    );
  });
  await t.test('a quote still loading is loading', () => {
    assert.equal(
      posterWithdrawPhase(
        settled({ quoteSettled: false, readyWithMoney: false }),
      ),
      'loading',
    );
  });
  await t.test('ready with money is the amount panel', () => {
    assert.equal(posterWithdrawPhase(settled()), 'amount');
  });
  await t.test('ready with nothing to withdraw is blocked', () => {
    assert.equal(
      posterWithdrawPhase(settled({ readyWithMoney: false })),
      'blocked',
    );
  });
});

// Task 2: the amount panel's words and numbers (reference #/withdraw, wireCircle, wpct).

const MIN = 200_000n; // ₦2,000, the smallest withdrawal

test('quickAmounts: 25% and 50% floored to ₦50, never below the minimum or the whole', () => {
  assert.deepEqual(quickAmounts(190_000n, MIN), [
    { label: 'All of it', minor: 190_000n },
  ]);
  assert.deepEqual(quickAmounts(20_030_000n, MIN), [
    { label: '25%', minor: 5_005_000n },
    { label: '50%', minor: 10_015_000n },
    { label: 'All of it', minor: 20_030_000n },
  ]);
  // ₦5,000: 25% is ₦1,250 (below the minimum), 50% is ₦2,500.
  assert.deepEqual(quickAmounts(500_000n, MIN), [
    { label: '50%', minor: 250_000n },
    { label: 'All of it', minor: 500_000n },
  ]);
  // Never a percentage equal to the whole (a tiny balance floors to itself or to 0).
  for (const { label, minor } of quickAmounts(5_000n, 0n))
    if (label !== 'All of it') assert.ok(minor > 0n && minor < 5_000n);
  assert.deepEqual(quickAmounts(0n, MIN), []);
});

test('circleAmount: ₦500 steps on the curve, exactly everything when full, never more', () => {
  assert.equal(circleAmount(0, 190_000n), 0n);
  const half = circleAmount(0.5, 10_000_000n);
  assert.equal(half % 50_000n, 0n);
  assert.equal(half, 3_300_000n); // 0.5^1.6 × ₦100,000 = ₦32,988 → ₦33,000
  assert.equal(circleAmount(1, 190_123n), 190_123n);
  assert.equal(circleAmount(1.4, 190_123n), 190_123n);
  assert.ok(circleAmount(0.999, 190_123n) <= 190_123n);
  assert.equal(circleAmount(-1, 190_000n), 0n);
});

test('amountHint: the error, over what can go, too small, else what is available', () => {
  const base = {
    chosen: null,
    withdrawable: 190_000n,
    available: 190_000n,
    tooSmallShown: false,
    error: '',
  };
  assert.deepEqual(amountHint(base), { text: 'Available: ₦1,900', bad: false });
  assert.deepEqual(
    amountHint({ ...base, error: 'The transfer fee changed.' }),
    {
      text: 'The transfer fee changed.',
      bad: true,
    },
  );
  assert.deepEqual(amountHint({ ...base, chosen: 99_999_900n }), {
    text: 'That’s more than your balance of ₦1,900.',
    bad: true,
  });
  assert.deepEqual(
    amountHint({ ...base, withdrawable: 150_000n, chosen: 180_000n }),
    { text: 'That’s more than the ₦1,500 you can withdraw now.', bad: true },
  );
  assert.deepEqual(
    amountHint({ ...base, chosen: 100_000n, tooSmallShown: true }),
    {
      text: TOO_SMALL,
      bad: true,
    },
  );
  // A small amount not yet checked says nothing yet.
  assert.deepEqual(amountHint({ ...base, chosen: 100_000n }), {
    text: 'Available: ₦1,900',
    bad: false,
  });
});

test('withdrawChip: a first withdrawal says a few hours; otherwise the §12 line', () => {
  assert.equal(WITHDRAW_TIMING, 'Usually within about 30 minutes');
  assert.equal(
    withdrawChip('Your first withdrawal can take a few hours.'),
    'First withdrawals can take a few hours.',
  );
  assert.equal(withdrawChip(null), WITHDRAW_TIMING);
});

test('amountWidthEm grows with the text, never under 2em', () => {
  assert.equal(amountWidthEm(''), 2);
  assert.equal(amountWidthEm('0'), 2);
  assert.equal(amountWidthEm('1,900'), 3.3);
  assert.ok(Math.abs(amountWidthEm('100,000') - 4.5) < 1e-9);
});
