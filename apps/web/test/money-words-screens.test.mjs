import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Flow fixes PR C (owner, 18 Dec 2026): the screens use one money vocabulary and one total, on
// both dashboards. These read the sources, as the other screen tests here do.
const read = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

const HOMES = ['app/dashboard/home-view.tsx', 'app/dashboard/poster-home.tsx'];
const WITHDRAWS = [
  'app/dashboard/withdraw/withdraw-view.tsx',
  'components/dashboard-poster/withdraw/poster-withdraw.tsx',
];

test('#9 both Homes show the one total and the ready line, from the shared breakdown', () => {
  for (const file of HOMES) {
    const source = read(file);
    assert.match(source, /moneyBreakdown\(/, file);
    assert.match(source, /data-testid="ready-line"/, file);
    // The old notes under the number are gone: the total holds them, Withdraw lists the parts.
    assert.doesNotMatch(source, /still being\s+confirmed/, file);
    assert.doesNotMatch(source, /pendingLine\(/, file);
    assert.doesNotMatch(source, /COLLECT_HELD_NOTE/, file);
  }
});

test('#9 both Withdraws show the same total on top, its ready line and its parts', () => {
  for (const file of WITHDRAWS) {
    const source = read(file);
    assert.match(source, /<(Poster)?MoneyTotal\b/, file);
  }
  const old = read('app/dashboard/withdraw/withdraw-view.tsx');
  assert.doesNotMatch(old, />\s*Available\s*</);
  assert.match(
    read('lib/poster-withdraw-states.ts'),
    /figure: null|figure\?: never/,
  );
  assert.match(
    read('app/dashboard/withdraw/use-withdraw.ts'),
    /money: MoneyBreakdown \| null/,
  );
});

test('#11 no screen says the old money words', () => {
  for (const file of [
    ...HOMES,
    ...WITHDRAWS,
    'lib/poster-home.ts',
    'lib/withdraw-state.ts',
    'lib/poster-withdraw-states.ts',
    'components/dashboard/collect-status.tsx',
    'components/dashboard-poster/withdraw/state-panel.tsx',
    'components/dashboard-poster/withdraw/amount-panel.tsx',
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /once it clears|still being\s+confirmed/, file);
    assert.doesNotMatch(source, /caption: 'Available'/, file);
  }
});

test('#12 one New accounts box on both Withdraws, no loose wait, daily or cap lines', () => {
  for (const file of [
    'app/dashboard/withdraw/withdraw-view.tsx',
    'components/dashboard-poster/withdraw/state-panel.tsx',
    'components/dashboard-poster/withdraw/amount-panel.tsx',
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /data-testid="collect-delay"/, file);
    assert.doesNotMatch(source, /data-testid="collect-daily-limit"/, file);
    assert.doesNotMatch(source, /data-testid="first-withdrawal-cap"/, file);
    assert.match(source, /NewAccounts/, file);
  }
});

test('#20 the poster Withdraw heading says withdraw to your bank', () => {
  const source = read(
    'components/dashboard-poster/withdraw/poster-withdraw.tsx',
  );
  assert.match(source, /Withdraw to your bank\./);
  assert.doesNotMatch(source, /Send it home\./);
});

test('#21 the poster Home’s pill comes from withdrawPill, so it is Withdraw whenever the hold is live', () => {
  const source = read('app/dashboard/poster-home.tsx');
  assert.match(source, /withdrawPill\(state, withdrawReason\)/);
});

test('#22 the poster Home raises the setup list above the poster on the first day, under #533’s bank to-do', () => {
  const home = read('app/dashboard/poster-home.tsx');
  const lower = read('components/dashboard-poster/lower/index.tsx');
  assert.match(lower, /export function PosterHomeSetup\b/);
  // Drawn in the poster head, after the bank to-do and before the number, the tapes and the pit.
  const at = home.indexOf('<PosterHomeSetup');
  assert.ok(at > home.indexOf('{bankTop && ('));
  assert.ok(at < home.indexOf('<div className="dp-bal dp-rl">'));
  assert.ok(at < home.indexOf('<Tape '));
  assert.ok(at < home.indexOf('<PosterHomePit'));
  // And not again below.
  const lowerBody = lower.slice(
    lower.indexOf('export function PosterHomeLower'),
  );
  assert.doesNotMatch(lowerBody, /<SetupSteps/);
  const css = read('components/dashboard-poster/dashboard-poster.css');
  assert.match(css, /'stage' 'top' 'todo' 'setup' 'bal' 'copy' 'pile'/);
});

test('#24 the receipt adds one plain line under "Paid to TipMe for"', () => {
  for (const file of [
    'app/tip/[tipId]/status-view.tsx',
    'components/tip-receipt-poster/tip-receipt-poster.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /COLLECT_COPY\.receiptPassOn\(name\)/, file);
  }
});

test('#25 the old Withdraw history steps say where the money is', () => {
  const source = read('app/dashboard/withdraw/withdraw-view.tsx');
  assert.match(
    source,
    /\[\s*'Requested',\s*'On its way to your bank',\s*'Paid into your bank',?\s*\]/,
  );
  assert.doesNotMatch(source, /Sent to our payment partner/);
});
