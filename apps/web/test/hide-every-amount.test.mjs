import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// G2 fix round 1 (owner, 19 Dec 2026: "yes, hide every amount when hidden"): while Hide balance is
// on, every naira amount of the person's own money on the poster dashboard is the hidden stand-in,
// the real figure is not in the page, and screen readers hear "Amount hidden".
const read = (path) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

register('./tsx-alias-loader.mjs', import.meta.url);
const require = createRequire(import.meta.url);
const { createElement: h } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const poster = (path) => import(`../src/components/dashboard-poster/${path}`);

const H = await poster('hidden-amount.tsx');
const REAL = '1234567'; // ₦12,345.67
/** Any real-looking naira figure: ₦ then a digit that isn't the stand-in's. */
const leak = (html) =>
  /12,345|12345|9,876|98,765/.test(html) || /₦\s*[1-9]/.test(html);
const render = (hidden, element) =>
  renderToStaticMarkup(
    h(H.AmountsHiddenContext.Provider, { value: hidden }, element),
  );
const both = (element) => ({
  shown: render(false, element),
  hidden: render(true, element),
});
function check(name, element) {
  const { shown, hidden } = both(element);
  assert.ok(leak(shown), `${name}: shown, the real amount is there\n${shown}`);
  assert.ok(!leak(hidden), `${name}: hidden, no real amount\n${hidden}`);
  assert.match(hidden, /Amount hidden|amount hidden/, name);
}

test('the shared pieces: Amount, AmountText, Hideable, HiddenDigits, maskAmounts', () => {
  check('Amount', h(H.Amount, { minor: REAL }));
  check(
    'AmountText',
    h(H.AmountText, { text: '₦12,345.67 came in today, −₦9,876 out' }),
  );
  check('Hideable', h(H.Hideable, null, 'Up to ₦98,765.'));
  assert.equal(
    H.maskAmounts('Monday: ₦12,345.67 · 3 tips'),
    'Monday: amount hidden · 3 tips',
  );
  assert.equal(H.maskAmounts('NGN 2,000.00 due'), 'amount hidden due');
  // Showing again restores the words exactly.
  assert.equal(
    render(false, h(H.AmountText, { text: 'Up to ₦98,765.' })),
    'Up to ₦98,765.',
  );
  // A sentence with no amount is untouched either way.
  assert.equal(
    render(true, h(H.AmountText, { text: 'No tips yet' })),
    'No tips yet',
  );
});

test('Home: the stamps, the tip arriving and the lower sections hide their amounts', async () => {
  const { Stamp } = await poster('stamp.tsx');
  check(
    'stamp',
    h(Stamp, { label: 'Today', value: h(H.Amount, { minor: REAL }) }),
  );
  const { TipAct } = await poster('withdraw/tip-act.tsx');
  const tip = {
    tipId: 't1',
    grossMinor: BigInt(REAL),
    supporter: 'Ada',
    note: 'Thanks',
    hideDetails: false,
    fromMinor: BigInt('9876500'),
  };
  const act = (hidden) =>
    renderToStaticMarkup(
      h(TipAct, {
        tip,
        toMinor: BigInt('11111100'),
        hidden,
        lite: true,
        onClose() {},
      }),
    );
  assert.ok(leak(act(false)));
  assert.ok(!leak(act(true)), act(true));
  assert.match(act(true), /Amount hidden/);
  const { Numbers } = await poster('lower/numbers.tsx');
  check(
    'numbers',
    h(Numbers, {
      summary: {
        today: REAL,
        yesterday: '100',
        thisWeek: '9876500',
        lastWeek: '100',
        last7Days: [{ date: '2026-12-19', netMinor: REAL }],
      },
    }),
  );
  const { LatestNotePaper } = await poster('lower/latest-note.tsx');
  check(
    'latest note',
    h(LatestNotePaper, {
      note: { tipId: 't1', note: 'Hi', who: 'Ada', grossMinor: REAL },
    }),
  );
  // The sentence, the tapes and the dispute banner go through the shared pieces.
  const home = read('src/app/dashboard/poster-home.tsx');
  assert.match(home, /<AmountText text=\{text\} \/>/);
  assert.match(home, /<AmountText text=\{tip\.amount\} \/>/);
  assert.match(home, /withHideableAmount\(\s*COLLECT_COPY\.disputeHold/);
  assert.match(home, /value=\{<Amount minor=\{summary\.today\} \/>\}/);
  assert.match(home, /<TipAct[^>]*hidden=\{hidden\}/s);
  assert.doesNotMatch(home, /formatNaira\(summary\./);
});

test('Earnings, Reports and Tips hide their amounts', async () => {
  const { EarningsStamps } = await poster('earnings/earnings-stamps.tsx');
  check(
    'earnings stamps',
    h(EarningsStamps, {
      facts: [{ label: 'Supporters gave', value: '₦12,345.67', small: 'x' }],
    }),
  );
  const { EarningsTape } = await poster('earnings/earnings-tape.tsx');
  check(
    'earnings tape',
    h(EarningsTape, { facts: [{ id: 'w', minor: REAL, words: 'this week' }] }),
  );
  const { ReportBars } = await poster('reports/report-bars.tsx');
  check(
    'report bars',
    h(ReportBars, {
      bars: [{ label: 'Mon', minor: REAL, scale: 1, best: true }],
      label: 'Days',
      amounts: true,
    }),
  );
  const { Bars } = await poster('lower/bars.tsx');
  check(
    'bars',
    h(Bars, {
      bars: [{ label: 'M', minor: REAL, scale: 1, best: true }],
      label: 'Days',
    }),
  );
  const { GiantMoney } = await poster('giant-money.tsx');
  for (const file of [
    'earnings/earnings-head.tsx',
    'reports/poster-week.tsx',
    'reports/poster-month.tsx',
  ])
    assert.match(
      read(`src/components/dashboard-poster/${file}`),
      /<GiantMoney[^>]*hidden=\{hidden\}/,
      file,
    );
  const giant = (hidden) =>
    renderToStaticMarkup(h(GiantMoney, { minor: REAL, hidden }));
  assert.ok(leak(giant(false)));
  assert.ok(!leak(giant(true)), giant(true));
  for (const file of [
    'tips/tip-card.tsx',
    'tips/tip-sheet.tsx',
    'tips/tips-head.tsx',
    'reports/poster-week.tsx',
    'reports/poster-month.tsx',
    'campaigns/campaigns-table.tsx',
    'settings/close-account.tsx',
  ]) {
    const source = read(`src/components/dashboard-poster/${file}`);
    assert.doesNotMatch(source, /<Money /, file);
    assert.match(source, /<Amount minor=/, file);
  }
  assert.match(
    read('src/components/dashboard-poster/tips/tip-card.tsx'),
    /hidden \? maskAmounts\(named\) : named/,
  );
});

test('Withdraw hides the total, its parts, the history and the panels’ lines', async () => {
  const { PosterMoneyTotal, PosterNewAccounts } = await poster(
    'withdraw/money-total.tsx',
  );
  check(
    'withdraw total',
    h(PosterMoneyTotal, {
      id: 'x',
      money: {
        totalMinor: REAL,
        readyLine: '₦98,765 ready to withdraw',
        parts: [{ key: 'arriving', label: 'Arriving', minor: '9876500' }],
      },
    }),
  );
  check(
    'new accounts',
    h(PosterNewAccounts, {
      box: { title: 'New accounts', lines: ['Your first ₦98,765 arrives.'] },
    }),
  );
  const { StateBanner } = await poster('withdraw/state-banner.tsx');
  check(
    'state banner',
    h(StateBanner, { icon: 'info', title: 'Held', body: '₦12,345.67 on hold' }),
  );
  const { PartList } =
    await import('../src/components/dashboard/withdraw-parts.tsx');
  check(
    'parts',
    h(PartList, {
      parts: [{ amountMinor: REAL, words: 'paid', tone: 'ok' }],
      amount: (minor) => h(H.Amount, { minor }),
    }),
  );
  const lower = read('src/components/dashboard-poster/withdraw/lower.tsx');
  assert.doesNotMatch(lower, /formatNaira|<Money /);
  const act = read('src/components/dashboard-poster/withdraw/money-act.tsx');
  assert.match(act, /hidden \? \(\s*<b>\s*<HiddenAmount \/>/);
  // The amount field and the amounts the person chose stay usable (the confirm sheet).
  assert.match(
    read('src/components/dashboard-poster/withdraw/confirm-sheet.tsx'),
    /<Money minor=\{chosen\} \/>/,
  );
});

test('Business and Giving money views hide their amounts', async () => {
  const { CollectHeldNotes } =
    await import('../src/components/dashboard/collect-status.tsx');
  check(
    'held notes',
    h(CollectHeldNotes, {
      summary: { keptMinor: REAL, onItsWayMinor: '0', refundHeldMinor: '0' },
      className: 'x',
      amount: (minor) => h(H.Amount, { minor }),
    }),
  );
  const digits = renderToStaticMarkup(h(H.HiddenDigits));
  assert.ok(!leak(digits));
  assert.match(digits, /Amount hidden/);
  for (const file of [
    'business/poster-business.tsx',
    'giving/poster-giving.tsx',
    'giving/poster-giving-gift.tsx',
    'giving/poster-giving-settlement.tsx',
    'giving/poster-giving-transactions.tsx',
  ]) {
    const source = read(`src/components/dashboard-poster/${file}`);
    assert.doesNotMatch(source, /<b>\{formatNaira\(/, file);
    assert.match(source, /hidden-amount/, file);
  }
  for (const file of [
    'business/poster-business.tsx',
    'giving/poster-giving.tsx',
    'giving/poster-giving-gift.tsx',
    'giving/poster-giving-settlement.tsx',
  ])
    assert.match(
      read(`src/components/dashboard-poster/${file}`),
      /<HiddenDigits \/>/,
      file,
    );
});

test('the old dashboard never hides (it has no eye to show them again)', () => {
  for (const file of [
    'src/app/dashboard/home-view.tsx',
    'src/app/dashboard/earnings/earnings-view.tsx',
  ])
    assert.doesNotMatch(read(file), /hidden-amount/, file);
});
