import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COLLECT_COPY } from '@tipme/contracts/copy';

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
    assert.match(source, /(data-testid|testId)="ready-line"/, file);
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

// Owner, 24 Dec 2026: the second line ("TipMe passes your tip on to …") came off the receipt.
test('the receipt says "Paid to TipMe for" and adds nothing under it', () => {
  for (const file of [
    'app/tip/[tipId]/status-view.tsx',
    'components/tip-receipt-poster/tip-receipt-poster.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /COLLECT_COPY\.receipt\(name\)/, file);
    assert.doesNotMatch(source, /receiptPassOn|receipt-pass-on/, file);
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

// Fix round 1 (review of #539).

test('M3 Home and Withdraw decide “nothing ready” for You collect with one shared rule', () => {
  for (const file of [...HOMES, 'app/dashboard/withdraw/use-withdraw.ts'])
    assert.match(read(file), /collectBlocksWithdraw\(/, file);
});

test('M4 with Hide balance on, the poster Home’s ready and kept lines hide their amounts too', () => {
  const source = read('app/dashboard/poster-home.tsx');
  assert.match(
    source,
    /<HideableAmountLine[^>]*testId="ready-line"[^>]*hidden=\{hidden\}/s,
  );
  assert.match(
    source,
    /<HideableAmountLine[^>]*testId="kept"[^>]*hidden=\{hidden\}/s,
  );
});

test('I1 both Withdraws show a part’s reason under it (New account limit)', () => {
  for (const file of [
    'components/dashboard/money-total.tsx',
    'components/dashboard-poster/withdraw/money-total.tsx',
  ])
    assert.match(read(file), /part\.note/, file);
});

test('M1 the old Withdraw doesn’t repeat “nothing to withdraw” under the total', () => {
  const view = read('app/dashboard/withdraw/withdraw-view.tsx');
  // The notice's body is left out when it only repeats the total's "Nothing ready" line.
  assert.match(view, /notice\.body !== NOTHING_YET/);
  assert.match(read('lib/withdraw-state.ts'), /export const NOTHING_YET =/);
});

test('I5 the in-app “you’re verified” notification says COLLECT_COPY.verified', () => {
  const source = readFileSync(
    new URL(
      '../../../packages/database/src/operations/collect-verification.ts',
      import.meta.url,
    ),
    'utf8',
  );
  assert.doesNotMatch(source, /Your tips are on their way to you/);
  assert.match(source, /COLLECT_COPY\.verified/);
});

test('G2 #1 the “you’re verified” email says COLLECT_COPY.verified, word for word', () => {
  const mail = readFileSync(
    new URL(
      '../../../packages/mail/src/templates/types/collect-verified.ts',
      import.meta.url,
    ),
    'utf8',
  );
  assert.doesNotMatch(mail, /on (its|their) way/i);
  // Prettier may break the line after `text:`.
  assert.ok(
    mail.replace(/\s+/g, ' ').includes(`text: '${COLLECT_COPY.verified}'`),
  );
});

test('M6 both dashboards decide the first cap by the same rule: a balance to withdraw', () => {
  for (const file of [
    'app/dashboard/withdraw/withdraw-view.tsx',
    'components/dashboard-poster/withdraw/state-panel.tsx',
    'components/dashboard-poster/withdraw/amount-panel.tsx',
  ]) {
    const source = read(file);
    assert.match(
      source,
      /newAccountsBox\(collect, \{\s*availableMinor: summary\.availableMinor/,
      file,
    );
    assert.doesNotMatch(source, /cap: false/, file);
  }
});

test('I6 Home and Withdraw tell the quote rule when the person has new-account limits', () => {
  for (const file of [...HOMES, 'app/dashboard/withdraw/use-withdraw.ts'])
    assert.match(
      read(file),
      /collectLimits: hasCollectLimits\(collect\)/,
      file,
    );
});

test('G1 both Homes say when arriving money is ready, and every caller passes the limits’ reason', () => {
  for (const file of HOMES) {
    const source = read(file);
    assert.match(source, /money\??\.readyByLine/, file);
    assert.match(source, /data-testid="ready-by"/, file);
  }
  for (const file of [...HOMES, 'app/dashboard/withdraw/use-withdraw.ts'])
    assert.match(read(file), /limitNote: collectLimitNote\(collect\)/, file);
});
