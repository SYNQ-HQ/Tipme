import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { whenReadyByPasses } from '../src/lib/ready-by-expiry.ts';
import { moneyBreakdown } from '../src/lib/money-words.ts';

// G1 re-review Minor 1: a screen left open says "Ready to withdraw by" only until that time,
// then falls back to plain Arriving, with no live event or refetch needed.
const NOW = Date.parse('2026-12-18T12:00:00.000Z');
const AT = '2026-12-18T13:10:00.000Z';
const summary = {
  availableMinor: '0',
  confirmingMinor: '0',
  keptMinor: '0',
  onItsWayMinor: '950000',
  refundHeldMinor: '0',
  refundReservedMinor: '0',
  disputeHeldMinor: '0',
  arrivingReadyAt: AT,
};

test('one timer fires when the shown time passes; the row is then plain Arriving', (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  t.after(() => mock.timers.reset());
  const label = () => moneyBreakdown({ summary, ready: 0n }).readyByLine;
  let renders = 0;
  whenReadyByPasses(AT, () => (renders += 1));
  assert.match(label() ?? '', /^Ready to withdraw by/);
  mock.timers.tick(Date.parse(AT) - NOW - 1);
  assert.equal(renders, 0, 'nothing before the time');
  assert.match(label() ?? '', /^Ready to withdraw by/);
  mock.timers.tick(1);
  assert.equal(renders, 1, 'one re-render at the time');
  assert.equal(label(), null);
  mock.timers.tick(60 * 60_000);
  assert.equal(renders, 1, 'a single timer, never repeated');
});

test('cleared on unmount: the timer never fires after it', (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  t.after(() => mock.timers.reset());
  let renders = 0;
  const clear = whenReadyByPasses(AT, () => (renders += 1));
  clear();
  mock.timers.tick(2 * 60 * 60_000);
  assert.equal(renders, 0);
});

test('no time, or a time already passed: no timer at all', (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  t.after(() => mock.timers.reset());
  let renders = 0;
  whenReadyByPasses(null, () => (renders += 1))();
  whenReadyByPasses(undefined, () => (renders += 1))();
  whenReadyByPasses('2026-12-18T11:00:00.000Z', () => (renders += 1))();
  mock.timers.tick(24 * 60 * 60_000);
  assert.equal(renders, 0);
});
