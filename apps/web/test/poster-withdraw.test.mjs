import assert from 'node:assert/strict';
import { test } from 'node:test';
import { posterWithdrawPhase } from '../src/lib/poster-withdraw.ts';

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
