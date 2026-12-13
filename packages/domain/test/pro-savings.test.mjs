import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lastTwelveWeeks,
  planPricedVersion,
  proSavingsOfTip,
  proSavingsTotal,
} from '../dist/index.js';

// What Pro kept, or would have kept, in the last 12 weeks (owner, 13 Dec 2026). Only from what each
// tip recorded: its fee version, its gross and the fee it took. Nothing is guessed: a tip that does
// not say what it needs is left out and counted as left out.

test('a plain plan-priced version names its plan and rate; anything else is null', () => {
  assert.deepEqual(planPricedVersion('v3-pro-300bps'), {
    plan: 'pro',
    bps: 300n,
    era: 'v3',
  });
  assert.deepEqual(planPricedVersion('v3-free-500bps'), {
    plan: 'free',
    bps: 500n,
    era: 'v3',
  });
  assert.deepEqual(planPricedVersion('v2-pro-5pct'), {
    plan: 'pro',
    bps: 500n,
    era: 'v2',
  });
  assert.deepEqual(planPricedVersion('v2-free-7pct'), {
    plan: 'free',
    bps: 700n,
    era: 'v2',
  });
  // A staff deal, a fee-free reward or a fee waiver changed the fee: not the plan's doing.
  assert.equal(planPricedVersion('v3-pro-300bps-custom-250'), null);
  assert.equal(planPricedVersion('v3-free-500bps-fee-free'), null);
  assert.equal(
    planPricedVersion(
      'v3-free-500bps-waived-0b5e7c1a-1111-4222-8333-444455556666',
    ),
    null,
  );
  assert.equal(planPricedVersion('v2-pro-5pct-custom-400'), null);
  // Before 12 Nov 2026 every page paid 10% and the version names no plan.
  assert.equal(planPricedVersion('proposed-v1.1'), null);
  assert.equal(planPricedVersion('v3-pro-0300bps'), null);
  assert.equal(planPricedVersion(''), null);
});

const pro = (over = {}) => ({
  basis: 'pro',
  version: 'v3-pro-300bps',
  grossMinor: 1_000_000n,
  takenMinor: 30_000n,
  freeBpsThen: 500n,
  proBpsThen: 300n,
  currentProBps: 300n,
  ...over,
});

test('Pro: the Free rate in force then would have taken more than the fee taken', () => {
  // ₦10,000 at Free 5% is ₦500; Pro took ₦300.
  assert.deepEqual(proSavingsOfTip(pro()), {
    kind: 'counted',
    savedMinor: 20_000n,
  });
  // Rounded as a quote rounds: half a kobo up. ₦2,345.67 at 5% is 11,728.35 kobo → 11,728;
  // at 3% 7,037.01 → 7,037.
  assert.deepEqual(
    proSavingsOfTip(pro({ grossMinor: 234_567n, takenMinor: 7_037n })),
    { kind: 'counted', savedMinor: 4_691n },
  );
  // A Free rate of 7% in force then, not today's.
  assert.deepEqual(proSavingsOfTip(pro({ freeBpsThen: 700n })), {
    kind: 'counted',
    savedMinor: 40_000n,
  });
});

test('Pro: a v2 Pro tip compares with v2 Free (7%), recorded by its version', () => {
  assert.deepEqual(
    proSavingsOfTip(
      pro({
        version: 'v2-pro-5pct',
        takenMinor: 50_000n,
        freeBpsThen: null,
        proBpsThen: null,
      }),
    ),
    { kind: 'counted', savedMinor: 20_000n },
  );
});

test('Pro: a tip priced on Free is not Pro’s, and is not a gap', () => {
  assert.deepEqual(
    proSavingsOfTip(pro({ version: 'v3-free-500bps', takenMinor: 50_000n })),
    { kind: 'other_plan' },
  );
});

test('Pro: left out when the rates then are unknown or disagree with the tip', () => {
  // No rate row read for the tip's time.
  assert.deepEqual(
    proSavingsOfTip(pro({ freeBpsThen: null, proBpsThen: null })),
    { kind: 'left_out' },
  );
  // The row in force then says Pro was 250, the tip says 300: which Free rate applied is unclear.
  assert.deepEqual(proSavingsOfTip(pro({ proBpsThen: 250n })), {
    kind: 'left_out',
  });
  // The fee taken is not what the recorded rate takes.
  assert.deepEqual(proSavingsOfTip(pro({ takenMinor: 29_000n })), {
    kind: 'left_out',
  });
  // A deal, a reward or a waiver, or a v1 tip.
  assert.deepEqual(
    proSavingsOfTip(pro({ version: 'v3-pro-300bps-custom-200' })),
    { kind: 'left_out' },
  );
  assert.deepEqual(proSavingsOfTip(pro({ version: 'proposed-v1.1' })), {
    kind: 'left_out',
  });
});

const free = (over = {}) => ({
  basis: 'free',
  version: 'v3-free-500bps',
  grossMinor: 1_000_000n,
  takenMinor: 50_000n,
  freeBpsThen: 500n,
  proBpsThen: 300n,
  currentProBps: 300n,
  ...over,
});

test('Free: the fee taken less what today’s Pro rate would take', () => {
  assert.deepEqual(proSavingsOfTip(free()), {
    kind: 'counted',
    savedMinor: 20_000n,
  });
  assert.deepEqual(proSavingsOfTip(free({ currentProBps: 250n })), {
    kind: 'counted',
    savedMinor: 25_000n,
  });
  // A v2 Free tip took 7%; on Pro today it would take 3%.
  assert.deepEqual(
    proSavingsOfTip(free({ version: 'v2-free-7pct', takenMinor: 70_000n })),
    { kind: 'counted', savedMinor: 40_000n },
  );
  // The rates then are not needed for Free.
  assert.deepEqual(
    proSavingsOfTip(free({ freeBpsThen: null, proBpsThen: null })),
    { kind: 'counted', savedMinor: 20_000n },
  );
});

test('Free: a Pro-priced tip is not counted; a deal or a mismatch is left out', () => {
  assert.deepEqual(
    proSavingsOfTip(free({ version: 'v3-pro-300bps', takenMinor: 30_000n })),
    { kind: 'other_plan' },
  );
  assert.deepEqual(
    proSavingsOfTip(
      free({ version: 'v3-free-500bps-fee-free', takenMinor: 0n }),
    ),
    { kind: 'left_out' },
  );
  assert.deepEqual(proSavingsOfTip(free({ takenMinor: 49_000n })), {
    kind: 'left_out',
  });
});

test('the total adds the counted tips and says how many were left out', () => {
  assert.deepEqual(
    proSavingsTotal([
      { kind: 'counted', savedMinor: 20_000n },
      { kind: 'counted', savedMinor: 5n },
      { kind: 'other_plan' },
      { kind: 'left_out' },
      { kind: 'left_out' },
    ]),
    { savedMinor: 20_005n, counted: 2, leftOut: 2 },
  );
  assert.deepEqual(proSavingsTotal([]), {
    savedMinor: 0n,
    counted: 0,
    leftOut: 0,
  });
  // Never below nothing: a Free rate then under today's Pro rate saves nothing, not a negative.
  assert.deepEqual(proSavingsTotal([{ kind: 'counted', savedMinor: -300n }]), {
    savedMinor: 0n,
    counted: 1,
    leftOut: 0,
  });
});

test('the last 12 weeks: the earnings trend’s window, Mondays, Lagos dates, today included', () => {
  // Sunday 13 Dec 2026: this week began Monday 7 Dec; 11 weeks before is Monday 21 Sep.
  assert.deepEqual(lastTwelveWeeks('2026-12-13'), {
    from: '2026-09-21',
    to: '2026-12-13',
  });
  assert.deepEqual(lastTwelveWeeks('2026-12-14'), {
    from: '2026-09-28',
    to: '2026-12-14',
  });
  assert.equal(lastTwelveWeeks('2026-02-30'), null);
});
