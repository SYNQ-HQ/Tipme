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
  // Dollars too (ADR-0018), in the currency they were in.
  for (const said of ['$1,234.50', '−$9.50', 'US$20', 'USD 20.00']) {
    assert.equal(H.maskAmounts(`Up to ${said}.`), 'Up to amount hidden.');
    const hid = render(true, h(H.AmountText, { text: `Up to ${said}.` }));
    assert.doesNotMatch(hid, /1,234|9\.50|>20|20\.00/);
    assert.match(hid, /Amount hidden/);
    assert.match(hid, /\$00,000/);
  }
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
  // These read the API in hooks, so they are checked by source; Tips' cards and Campaigns' table
  // are rendered below (round 2).
  for (const file of [
    'tips/tip-sheet.tsx',
    'tips/tips-head.tsx',
    'reports/poster-week.tsx',
    'reports/poster-month.tsx',
    'settings/close-account.tsx',
  ]) {
    const source = read(`src/components/dashboard-poster/${file}`);
    assert.doesNotMatch(source, /<Money /, file);
    assert.match(source, /<Amount minor=/, file);
  }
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
  // Transactions reads the API in a hook, so it is checked by source; Business, Giving's overview,
  // the gift and Settlement are rendered below (round 2).
  const transactions = read(
    'src/components/dashboard-poster/giving/poster-giving-transactions.tsx',
  );
  assert.doesNotMatch(transactions, /formatNaira\(|<Money /);
  assert.match(transactions, /<Amount minor=/);
});

test('the old dashboard never hides (it has no eye to show them again)', () => {
  for (const file of [
    'src/app/dashboard/home-view.tsx',
    'src/app/dashboard/earnings/earnings-view.tsx',
  ])
    assert.doesNotMatch(read(file), /hidden-amount/, file);
});

// G2 fix round 2 (re-review I-A, I-B, I-C, confirm "Left in your balance", the minors).
test('round 2: the bell’s rows hide the amounts the server wrote into them', async () => {
  const { NotifRow } = await poster('notifs/notif-row.tsx');
  const n = (title, body) => ({
    id: 'n1',
    kind: 'tip',
    tipId: null,
    momentId: null,
    reportId: null,
    invitationId: null,
    givingOrganisationId: null,
    title,
    body,
    read: false,
    createdAt: '2026-12-19T10:00:00.000Z',
  });
  const now = new Date('2026-12-19T11:00:00.000Z');
  check(
    'tip notification',
    h(NotifRow, { n: n('₦12,345.67 from Ada', 'Thanks!'), now }),
  );
  check(
    'weekly total',
    h(NotifRow, { n: n('Your week', '₦98,765 from 4 tips'), now }),
  );
  // The bell's toast (the tip announcement) goes through the same pieces, in the poster frame only.
  const bell = read('src/components/dashboard/notification-bell.tsx');
  assert.match(bell, /<AmountText text=\{toast\} \/>/);
  // The bell sits in the frame, outside the screens' .dp: its own rule blurs the stand-in.
  assert.match(
    read('src/components/dashboard-poster/dashboard-poster-notifs.css'),
    /\.dpnt \.dp-hide \.dp-amt \{[^}]*filter: blur\(0\.3em\)/,
  );
});

test('round 2: the share card starts without the total and its label says the amount is hidden', async () => {
  assert.equal(H.totalOnCard(null, true, true), false);
  assert.equal(H.totalOnCard(null, false, true), true);
  assert.equal(H.totalOnCard(null, false, false), false);
  // Switched on while hidden: the person's own choice.
  assert.equal(H.totalOnCard(true, true, true), true);
  assert.equal(H.totalOnCard(false, false, true), false);
  const { ShareCardSheet } = await poster('reports/share-card-sheet.tsx');
  check(
    'share card label',
    h(ShareCardSheet, {
      open: false,
      onClose() {},
      kind: 'week',
      canvas: { current: null },
      label: 'Your week on TipMe: ₦12,345.67 from 4 tips',
      showTotal: true,
      onShowTotal() {},
      onShare() {},
      onDownload() {},
    }),
  );
  assert.match(
    read('src/components/dashboard-poster/reports/poster-week.tsx'),
    /totalOnCard\(picked, hidden, true\)/,
  );
  assert.match(
    read('src/app/dashboard/reports/month/[month]/use-month-recap.ts'),
    /totalOnCard\(picked, hidden, stored\)/,
  );
});

test('round 2: Giving’s withdraw sheet hides what can be withdrawn', async () => {
  const { WithdrawableNotice } = await poster(
    'giving/poster-giving-withdraw.tsx',
  );
  check(
    'withdrawable',
    h(WithdrawableNotice, {
      canWithdraw: true,
      title: 'Ready',
      body: '₦12,345.67 can be withdrawn to GTBank ••42.',
    }),
  );
});

test('round 2: the confirm sheet hides what is left, and keeps the chosen amount', async () => {
  const { ConfirmRowsList } = await poster('withdraw/confirm-sheet.tsx');
  const { confirmRows } = await import('../src/lib/poster-withdraw.ts');
  const rows = confirmRows({
    bank: 'GTBank ••42',
    arrives: 'Today',
    feeMinor: BigInt(5000),
    feePaidBy: 'user',
    receiveMinor: BigInt(200000),
    leftMinor: BigInt(REAL),
  });
  const shown = render(false, h(ConfirmRowsList, { rows }));
  const hidden = render(true, h(ConfirmRowsList, { rows }));
  assert.match(shown, /12,345\.67/);
  assert.doesNotMatch(hidden, /12,345/, hidden);
  assert.match(hidden, /Amount hidden/);
  // What the person chose to receive stays, so they can check it before money moves.
  assert.match(hidden, /2,000/);
});

test('round 2: the landed toast, the held act and the requested banner hide past withdrawals', async () => {
  const { PosterToast } = await poster('withdraw/toast.tsx');
  check(
    'toast',
    h(PosterToast, {
      text: '₦12,345.67 landed in your bank',
      hideAmounts: true,
      onDone() {},
    }),
  );
  // A toast without hideAmounts (a price on Pro) is as it is.
  assert.match(
    render(true, h(PosterToast, { text: 'Pro is ₦3,000', onDone() {} })),
    /₦3,000/,
  );
  const { MoneyAct } = await poster('withdraw/money-act.tsx');
  const act = (held) =>
    h(MoneyAct, {
      beat: 'checking',
      amountMinor: BigInt(REAL),
      receiveMinor: BigInt(REAL),
      beforeMinor: BigInt('9876500'),
      bank: 'GTBank',
      lite: true,
      held,
      onClose() {},
      onRetry() {},
      returnFocus() {},
    });
  check('held act', act(true));
  // The act of a withdrawal the person just chose keeps their amount; the balance before hides.
  assert.match(render(true, act(false)), /12,345/);
  assert.doesNotMatch(render(true, act(false)), /98,765/);
  assert.match(render(false, act(false)), /98,765/);
  const { WithdrawOutcome } = await poster('withdraw/amount-panel.tsx');
  check(
    'withdrawal requested',
    h(WithdrawOutcome, {
      model: {
        done: {
          amount: '₦12,345.67',
          parts: [
            { amountMinor: '9876500', words: 'sent', tone: 'ok' },
            { amountMinor: '100', words: 'sent', tone: 'ok' },
          ],
        },
        unsure: null,
        copy: { withdrawDoneSuffix: ' is on its way.' },
      },
    }),
  );
});

test('round 2: the hidden choice is read once and shared by every amount', async () => {
  let reads = 0;
  let storageListeners = 0;
  const store = new Map();
  globalThis.window = {
    addEventListener(type) {
      if (type === 'storage') storageListeners += 1;
    },
    removeEventListener(type) {
      if (type === 'storage') storageListeners -= 1;
    },
  };
  globalThis.localStorage = {
    getItem: (k) => {
      reads += 1;
      return store.get(k) ?? null;
    },
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  try {
    const offs = [1, 2, 3].map(() => H.subscribeHidden(() => {}));
    assert.equal(storageListeners, 1);
    for (let i = 0; i < 50; i += 1) H.readHidden();
    assert.ok(reads <= 1, `read ${reads} times`);
    let told = 0;
    const off = H.subscribeHidden(() => (told += 1));
    H.writeAmountsHidden(true);
    assert.equal(H.readHidden(), true);
    assert.equal(told, 1);
    H.writeAmountsHidden(false);
    assert.equal(H.readHidden(), false);
    off();
    for (const o of offs) o();
    assert.equal(storageListeners, 0);
  } finally {
    delete globalThis.window;
    delete globalThis.localStorage;
  }
});

test('a change made in another tab while no amount is on screen is read fresh next time', () => {
  const store = new Map();
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  try {
    H.writeAmountsHidden(false);
    const off = H.subscribeHidden(() => {});
    assert.equal(H.readHidden(), false);
    off(); // the last amount leaves the screen: no storage listener any more
    store.set('tm-hide-balance', '1'); // another tab hides amounts meanwhile (HIDE_BALANCE_KEY)
    assert.equal(
      H.readHidden(),
      true,
      'the next amount screen must not use the stale choice',
    );
  } finally {
    delete globalThis.window;
    delete globalThis.localStorage;
  }
});

// Re-review: DOM renders in place of source-text checks, so a screen that imports the helper but
// still prints a real figure somewhere fails here.
test('round 2 DOM: Tips’ cards and Campaigns’ table', async () => {
  const { TipCard } = await poster('tips/tip-card.tsx');
  for (const note of ['Thank you', null])
    check(
      `tip card (note ${note})`,
      h(TipCard, {
        tip: {
          tipId: 't1',
          at: '2026-12-19T10:00:00.000Z',
          supporterLabel: 'Ada',
          note,
          grossMinor: REAL,
          state: 'paid',
        },
        index: 0,
        now: Date.parse('2026-12-19T11:00:00.000Z'),
        rope: false,
        onOpen() {},
      }),
    );
  const { CampaignsTable } = await poster('campaigns/campaigns-table.tsx');
  check(
    'campaigns table',
    h(CampaignsTable, {
      list: {
        handle: 'ada',
        pageLink: { visits: 10, tips: 4, receivedNetMinor: REAL },
        campaigns: [
          {
            id: 'c1',
            name: 'Lekki',
            slug: 'lekki',
            createdAt: '2026-12-01T10:00:00.000Z',
            stoppedAt: null,
            visits: 3,
            tips: 3,
            receivedNetMinor: '9876500',
          },
        ],
      },
      origin: '',
      showStopped: false,
      onShowStopped() {},
      onCopy() {},
    }),
  );
});

test('round 2 DOM: Business’s week head and stamps', async () => {
  const { BusinessWeekHome } = await poster('business/poster-business.tsx');
  check(
    'business week',
    h(BusinessWeekHome, {
      business: {
        id: 'b1',
        name: 'Ada’s',
        slug: 'adas',
        you: { role: 'owner' },
        locations: [{ id: 'l1', name: 'Lekki', closed: false }],
      },
      week: {
        state: 'ready',
        total: 4,
        fewer: 0,
        places: [{ id: 'l1', name: 'Lekki', tips: { n: 4 } }],
      },
      money: {
        places: [
          { locationId: 'l1', tips: 4, amount: { totalMinor: '9876500' } },
        ],
      },
      naira: REAL,
      retry() {},
      shares: [],
      logoTile: null,
      statusTag: null,
      preview: null,
      picker: null,
    }),
  );
});

test('round 2 DOM: Giving’s overview, settlement figure and totals', async () => {
  const { GivingOverviewView } = await poster('giving/poster-giving.tsx');
  const tally = { count: 2, totalMinor: '9876500' };
  check(
    'giving overview',
    h(GivingOverviewView, {
      organisation: { id: 'o1', plan: 'pro' },
      data: {
        totalMinor: REAL,
        count: 3,
        averageMinor: '100',
        trend: [
          { day: '2026-12-18', totalMinor: REAL },
          { day: '2026-12-19', totalMinor: '9876500' },
        ],
        byCategory: [
          { categoryId: 'k1', name: 'Offering', totalMinor: REAL, count: 3 },
        ],
        byBranch: [
          { branchId: 'r1', name: 'Ikeja', totalMinor: REAL, count: 3 },
        ],
        bySource: { qr: tally, link: tally },
        byMethod: { card: tally, bank_transfer: tally },
        recent: [
          {
            id: 'g1',
            category: 'Offering',
            giver: 'Ada',
            createdAt: '2026-12-19T10:00:00.000Z',
            branch: null,
            amountMinor: REAL,
            status: 'paid',
          },
        ],
      },
    }),
  );
  const { GiftSlip } = await poster('giving/poster-giving-gift.tsx');
  check(
    'gift slip',
    h(GiftSlip, {
      priced: true,
      gift: {
        id: 'g1',
        amountMinor: REAL,
        settlement: { feeMinor: '9876500', organisationMinor: '9876500' },
        category: 'Offering',
        branch: null,
        reference: 'TM-1',
        giver: 'Ada',
        method: 'card',
        source: 'qr',
        purposeNote: null,
        note: null,
        contactVisible: false,
        contact: null,
        status: 'paid',
        createdAt: '2026-12-19T10:00:00.000Z',
      },
    }),
  );
  const { SettlementGiven, SettlementTotals } = await poster(
    'giving/poster-giving-settlement.tsx',
  );
  check('settlement given', h(SettlementGiven, { minor: REAL }));
  check(
    'settlement totals',
    h(SettlementTotals, {
      rows: [
        {
          key: 'given',
          label: 'Given',
          minor: REAL,
          lines: [{ key: 'fee', label: 'Fee', minor: '9876500' }],
        },
      ],
    }),
  );
});
