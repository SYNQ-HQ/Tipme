import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCollectTransferPosting,
  buildOldBalancePosting,
  buildOldBalanceSweptPosting,
  buildOldBalanceTakenBackPosting,
  isBalanced,
} from '../dist/index.js';

// Money a person earned on an account of their own before they moved to You collect (ADR-0016's
// amendment, part 2): still theirs, still on that account, and never part of what they can withdraw
// until it has been through TipMe's account and on to their new one.

const profileId = 'p1';
const net = (postings, account) =>
  postings
    .flat()
    .filter((l) => l.account === account)
    .reduce(
      (t, l) => t + (l.side === 'debit' ? l.amountMinor : -l.amountMinor),
      0n,
    );

test('the whole way, the money is in one place at a time and ends where a withdrawal starts', () => {
  const amountMinor = 430_000n;
  const way = [buildOldBalancePosting({ profileId, amountMinor })];
  const where = () =>
    ['on_old_account', 'held_for_recipients', 'provider_clearing'].map((a) =>
      net(way, a),
    );
  assert.deepEqual(where(), [amountMinor, 0n, -amountMinor]);
  way.push(buildOldBalanceSweptPosting({ profileId, amountMinor }));
  assert.deepEqual(where(), [0n, amountMinor, -amountMinor]);
  way.push(buildCollectTransferPosting({ profileId, amountMinor }));
  assert.deepEqual(where(), [0n, 0n, 0n]);
  for (const lines of way) {
    assert.ok(isBalanced(lines));
    // What TipMe owes them is never touched: only where the money is.
    assert.ok(lines.every((l) => l.account !== 'recipient_payable'));
    assert.ok(
      lines.every(
        (l) => l.account === 'provider_clearing' || l.profileId === profileId,
      ),
    );
  }
});

test('an old tip taken back leaves the old account, never TipMe’s', () => {
  const lines = buildOldBalanceTakenBackPosting({
    profileId,
    amountMinor: 95_000n,
  });
  assert.ok(isBalanced(lines));
  assert.equal(net([lines], 'on_old_account'), -95_000n);
  assert.equal(net([lines], 'provider_clearing'), 95_000n);
  assert.equal(net([lines], 'held_for_recipients'), 0n);
});

test('nothing is posted for nothing', () => {
  for (const build of [
    buildOldBalancePosting,
    buildOldBalanceSweptPosting,
    buildOldBalanceTakenBackPosting,
  ])
    for (const amountMinor of [0n, -1n])
      assert.throws(() => build({ profileId, amountMinor }), RangeError);
});
