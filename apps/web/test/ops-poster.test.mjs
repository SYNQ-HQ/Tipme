import assert from 'node:assert/strict';
import { test } from 'node:test';
import { opsMenuGroups } from '../src/lib/ops-menu.ts';
import { readFileSync } from 'node:fs';
import {
  approvalDecision,
  createCloseWatch,
  createLatestReads,
  NOBODY_ELSE,
  approvalsHead,
  issueCounts,
  issueKindToggle,
  issuesCardTitle,
  issuesHead,
  ropeRow,
  ropeSeed,
  searchRows,
  searchTitle,
  funnelHeight,
  funnelShare,
  opsPhoneTabs,
  opsPosterGroups,
  opsPosterRedesigned,
  opsPosterTabs,
  opsSceneFor,
  opsTabCurrent,
  overviewHead,
  slamMotion,
  vitalMeter,
  withdrawalsPauses,
  withdrawalsWhy,
  businessRow,
  brmRow,
  listCount,
  livePagesOf,
  opsTagClass,
  opsTagTone,
  pageTags,
  pagesSay,
  peopleSay,
  reservedRow,
  shortDay,
  FEE_EXAMPLE_MINOR,
  feeExample,
  feeHead,
  giantNaira,
  heldRow,
  partnerLetters,
  splitRow,
  channelRows,
  emailHi,
  emailTape,
  mailRow,
  marketRow,
  providerRow,
  providersHead,
  switchesOn,
  switchHold,
  visibilityChip,
  announcementAskStale,
  announcementRow,
  announcementsBig,
  auditRow,
  auditTape,
  changelogRow,
  draftsCount,
  accessHead,
  accessRows,
  matrixTicked,
  roleAskStale,
  rolesMatrix,
  staffAskStale,
  staffRow,
  staffTape,
} from '../src/lib/ops-poster.ts';
import { peopleCount, stateWords } from '../src/lib/ops-announcement-words.ts';

// The admin in the poster style (plan 2026-12-14-ops-poster-shell): reference/admin.html's OSC,
// ONAV and renderNav on the real routes, and the Overview's words.

const EVERY = [
  'issues.view',
  'search.view',
  'referrals.view',
  'pages.plan',
  'usernames.manage',
  'pro.price',
  'fees.manage',
  'collect.view',
  'analytics.view',
  'providers.manage',
  'switches.manage',
  'email.read',
  'audit.view',
  'changelog.edit',
  'announcements.send',
  'staff.manage',
];
const owner = opsPosterGroups(
  opsMenuGroups(EVERY, { business: true, giving: true }),
);

test('scenes follow the reference’s OSC map, pages under a route take its scene', () => {
  assert.equal(opsSceneFor('/ops'), 'ink');
  assert.equal(opsSceneFor('/ops/approvals'), 'purple');
  assert.equal(opsSceneFor('/ops/issues'), 'lilac');
  assert.equal(opsSceneFor('/ops/issues/abc'), 'lilac');
  assert.equal(opsSceneFor('/ops/search'), 'purple');
  assert.equal(opsSceneFor('/ops/users'), 'ink');
  assert.equal(opsSceneFor('/ops/pro-price'), 'purple');
  assert.equal(opsSceneFor('/ops/transactions'), 'ink');
  assert.equal(opsSceneFor('/ops/users/abc/money'), 'ink');
  assert.equal(opsSceneFor('/ops/plan-fees'), 'ink');
  assert.equal(opsSceneFor('/ops/plan-fees/waivers'), 'lilac');
  assert.equal(opsSceneFor('/ops/switches'), 'lilac');
  assert.equal(opsSceneFor('/ops/staff/people'), 'ink');
  assert.equal(opsSceneFor('/ops/staff/roles'), 'purple');
  assert.equal(opsSceneFor('/ops/staff'), 'lilac');
  // The map leaves these out: the base scene.
  assert.equal(opsSceneFor('/ops/audit'), null);
  assert.equal(opsSceneFor('/ops/usernames'), null);
  // Giving isn't in the map: lilac, beside Businesses (plan 2026-12-14-ops-poster-giving).
  assert.equal(opsSceneFor('/ops/giving'), 'lilac');
  assert.equal(opsSceneFor('/ops/giving/fees'), 'lilac');
  assert.equal(opsSceneFor('/ops/giving/organisations/abc'), 'lilac');
  // Public API step 10, boards O1–O4: overview ink, key lookup purple, limits lilac; leak alerts
  // and step 8's Apps (A7–A8) stay on the base scene.
  assert.equal(opsSceneFor('/ops/developers'), 'ink');
  assert.equal(opsSceneFor('/ops/developers/keys'), 'purple');
  assert.equal(opsSceneFor('/ops/developers/limits'), 'lilac');
  assert.equal(opsSceneFor('/ops/developers/alerts'), null);
  assert.equal(opsSceneFor('/ops/developers/apps'), null);
  assert.equal(opsSceneFor('/ops/developers/apps/x'), null);
  // Step 9: the App fees tab (F8) is lilac like Limits; one app's earnings (F10) is on the base.
  assert.equal(opsSceneFor('/ops/developers/app-fees'), 'lilac');
  assert.equal(opsSceneFor('/ops/developers/app-fees/x'), null);
});

test('the All screens sheet groups today’s menu as SCREENS.md: Now, People, Money, Platform, Record, Staff', () => {
  assert.deepEqual(
    owner.map((group) => [group.label, group.links.map((l) => l.label)]),
    [
      ['Now', ['Overview', 'Approvals', 'Issues', 'Search']],
      [
        'People',
        ['People', 'Businesses', 'Giving', 'Pages', 'Usernames', 'Referrals'],
      ],
      [
        'Money',
        [
          'Transactions',
          'Prices',
          'Giving Pro price',
          'Fees',
          'Fee waivers',
          'Dollar tips',
          'You collect',
          'Older accounts',
          'Split accounts',
        ],
      ],
      ['Platform', ['Switches', 'Providers', 'Email', 'Visibility', 'Market']],
      ['Record', ['Audit log', 'Changelog', 'Announcements']],
      ['Staff', ['Staff members', 'Roles', 'Your access']],
    ],
  );
  // Nothing added or dropped: the same links as today's menu.
  const today = opsMenuGroups(EVERY, { business: true, giving: true })
    .flatMap((g) => g.links.map((l) => l.href))
    .sort();
  assert.deepEqual(
    owner.flatMap((g) => g.links.map((l) => l.href)).sort(),
    today,
  );
});

test('permissions still decide: someone with no permissions sees Now and Staff only', () => {
  const none = opsPosterGroups(opsMenuGroups([]));
  assert.deepEqual(
    none.map((group) => [group.label, group.links.map((l) => l.label)]),
    [
      ['Now', ['Overview', 'Approvals']],
      ['Staff', ['Your access']],
    ],
  );
  assert.deepEqual(
    opsPosterTabs(none).map((tab) => tab.label),
    ['Overview', 'Approvals'],
  );
  assert.deepEqual(opsPhoneTabs(none), { issues: false, people: false });
});

test('the top row is the reference’s seven, Money opening the first money page', () => {
  const tabs = opsPosterTabs(owner);
  assert.deepEqual(
    tabs.map((tab) => [tab.label, tab.href]),
    [
      ['Overview', '/ops'],
      ['Approvals', '/ops/approvals'],
      ['Issues', '/ops/issues'],
      ['People', '/ops/users'],
      ['Money', '/ops/transactions'],
      ['Switches', '/ops/switches'],
      ['Audit log', '/ops/audit'],
    ],
  );
  const money = tabs.find((tab) => tab.label === 'Money');
  assert.equal(opsTabCurrent(money, '/ops/plan-fees/waivers'), true);
  assert.equal(opsTabCurrent(money, '/ops/collect'), true);
  assert.equal(opsTabCurrent(tabs[0], '/ops/issues'), false);
  assert.equal(opsTabCurrent(tabs[2], '/ops/issues/abc'), true);
  // Fees alone: Money opens Fees.
  const fees = opsPosterTabs(opsPosterGroups(opsMenuGroups(['fees.manage'])));
  assert.equal(
    fees.find((tab) => tab.label === 'Money')?.href,
    '/ops/plan-fees',
  );
});

test('only the Overview is redesigned in this PR', () => {
  assert.equal(opsPosterRedesigned('/ops'), true);
  assert.equal(opsPosterRedesigned('/ops/'), true);
  assert.equal(opsPosterRedesigned('/ops/changelog/123'), false);
  assert.equal(opsPosterRedesigned('/ops/approvals'), true);
  assert.equal(opsPosterRedesigned('/ops/issues'), true);
  assert.equal(opsPosterRedesigned('/ops/search'), true);
  // The People group (plan 2026-12-14-ops-poster-people).
  for (const path of [
    '/ops/users',
    '/ops/businesses',
    '/ops/pages',
    '/ops/usernames',
    '/ops/referrals',
  ])
    assert.equal(opsPosterRedesigned(path), true, path);
  // A business's own page keeps today's content on the card.
  assert.equal(opsPosterRedesigned('/ops/businesses/b-1'), false);
  // One person's or business's money (board batch 54), and only that under them.
  assert.equal(opsPosterRedesigned('/ops/users/u-1/money'), true);
  assert.equal(opsPosterRedesigned('/ops/businesses/b-1/money/'), true);
  assert.equal(opsPosterRedesigned('/ops/users/u-1'), false);
  // The Money group (plan 2026-12-14-ops-poster-money).
  for (const path of [
    '/ops/transactions',
    '/ops/pro-price',
    '/ops/plan-fees',
    '/ops/plan-fees/waivers',
    '/ops/collect',
    '/ops/older-accounts',
    '/ops/split-accounts',
  ])
    assert.equal(opsPosterRedesigned(path), true, path);
  // You collect's sub-pages aren't drawn in the reference: today's content on the card.
  for (const sub of [
    'held',
    'transfers',
    'disputes',
    'reserve',
    'unclaimed',
    'settings',
    'bank-names',
  ])
    assert.equal(opsPosterRedesigned(`/ops/collect/${sub}`), false, sub);
  // An issue's own page keeps today's content on the card.
  assert.equal(
    opsPosterRedesigned('/ops/issues/00000000-0000-0000-0000-000000000000'),
    false,
  );
});

test('the Overview head answers with the real switch, as the reference words it', () => {
  const on = overviewHead('on', 2);
  assert.equal(on.word, 'On.');
  assert.equal(
    on.say.text,
    'Money is moving. 2 actions are waiting for a second person.',
  );
  assert.equal(on.say.highlight, '2 actions');
  assert.equal(on.holdTip, 'Hold the word to switch off all withdrawals');
  assert.equal(
    overviewHead('on', 1).say.text,
    'Money is moving. 1 action is waiting for a second person.',
  );
  assert.equal(overviewHead('on', 0).say.highlight, 'Nothing');
  assert.equal(overviewHead('on', null).say.text, 'Money is moving.');
  const off = overviewHead('off', 3);
  assert.equal(off.word, 'Off.');
  assert.equal(off.say.highlight, 'Nobody can withdraw.');
  assert.equal(off.holdTip, 'Hold the word to switch them back on');
  assert.match(overviewHead('unknown', 0).say.text, /safe either way/);
});

test('the Why box asks today’s questions', () => {
  assert.deepEqual(withdrawalsWhy(false), {
    field: 'Why stop all withdrawals?',
    submit: 'Switch off',
    stamp: 'OFF',
  });
  assert.equal(withdrawalsWhy(true).submit, 'Switch on');
  assert.equal(withdrawalsWhy(true).stamp, 'ON');
});

test('an unread switch only ever switches off, as today’s safe-off', () => {
  // The held word sends paused: true when on or unknown, paused: false only when read as off.
  assert.equal(withdrawalsPauses('on'), true);
  assert.equal(withdrawalsPauses('unknown'), true);
  assert.equal(withdrawalsPauses('off'), false);
  assert.equal(
    overviewHead('unknown', 0).holdTip,
    'Hold the word to switch off all withdrawals',
  );
  assert.equal(
    withdrawalsWhy(withdrawalsPauses('unknown') === false).submit,
    'Switch off',
  );
});

test('the slam: lite and reduced motion keep the poster still', () => {
  assert.deepEqual(slamMotion({ reduced: false, lite: false }), {
    shake: true,
    sparks: true,
  });
  assert.deepEqual(slamMotion({ reduced: false, lite: true }), {
    shake: false,
    sparks: false,
  });
  assert.deepEqual(slamMotion({ reduced: true, lite: false }), {
    shake: false,
    sparks: false,
  });
});

test('meters and the funnel follow the reference’s arithmetic', () => {
  assert.deepEqual(vitalMeter(3720, 2000), { width: 100, over: true });
  assert.deepEqual(vitalMeter(1000, 2000), { width: 27.5, over: false });
  assert.equal(vitalMeter(null, 2000), null);
  assert.equal(vitalMeter(10, null), null);
  assert.equal(funnelHeight(640, 640), 120);
  assert.equal(funnelHeight(1, 640), 8);
  assert.equal(funnelHeight(0, 0), 8);
  assert.equal(funnelShare(118, 640), '18% of the step before');
  assert.equal(funnelShare(5, null), '');
  assert.equal(funnelShare(5, 0), '');
});

// ---- Batch 2 (plan 2026-12-14-ops-poster-now): Approvals, Issues and Search ----

test('the Approvals head says what waits, as SCREENS.approvals words it', () => {
  assert.equal(approvalsHead(null), null);
  assert.deepEqual(approvalsHead(2), {
    text: 'Serious actions wait here until someone who holds the same permission decides.',
    highlight: 'the same permission',
  });
  assert.deepEqual(approvalsHead(0), {
    text: 'Nothing is waiting. When nobody else can approve, an action runs at once and the log says so.',
    highlight: 'Nothing is waiting.',
  });
});

test('a decided request reads as the reference History row: who decided, or what became of it', () => {
  const row = (status, decidedByHint = null) => ({ status, decidedByHint });
  assert.equal(approvalDecision(row('approved', 'Ada')), 'Approved by Ada');
  assert.equal(approvalDecision(row('approved')), 'Approved and done');
  // Staging only: your own request, approved by you.
  const own = {
    ...row('approved', 'k•••@tipme.example'),
    mine: true,
    requestedBy: 'u1',
    decidedBy: 'u1',
  };
  assert.equal(approvalDecision(own), 'Approved by you');
  assert.equal(
    approvalDecision({ ...own, decidedBy: 'u2' }),
    'Approved by k•••@tipme.example',
  );
  // The reference's word: Decline (today's page says Reject; the same request either way).
  assert.equal(approvalDecision(row('rejected', 'Tunde')), 'Declined by Tunde');
  assert.equal(approvalDecision(row('rejected')), 'Declined');
  assert.equal(
    approvalDecision(row('cancelled', 'Ada')),
    'Cancelled by the person who asked',
  );
  assert.equal(
    approvalDecision(row('expired')),
    'Expired: nobody decided in 24 hours',
  );
  assert.equal(approvalDecision(row('stale')), 'Stopped without running');
  assert.equal(approvalDecision(row('something_new')), 'something_new');
});

test('issue counts come from one read per kind, and a full page says "50+"', () => {
  assert.deepEqual(issueCounts({ money: 3, account: 2, info: 4 }, 50), {
    money: '3',
    account: '2',
    info: '4',
    total: '9',
    exact: 9,
  });
  assert.deepEqual(issueCounts({ money: 50, account: 1, info: 0 }, 50), {
    money: '50+',
    account: '1',
    info: '0',
    total: '51+',
    exact: null,
  });
  // A kind that couldn't be read: no total, rather than a wrong one.
  assert.deepEqual(issueCounts({ money: 3, account: null, info: 0 }, 50), {
    money: '3',
    account: null,
    info: '0',
    total: null,
    exact: null,
  });
});

test('the Issues head puts money first, as SCREENS.issues words it', () => {
  assert.equal(
    issuesHead(issueCounts({ money: 1, account: null, info: 0 }, 50)),
    null,
  );
  assert.deepEqual(
    issuesHead(issueCounts({ money: 3, account: 3, info: 3 }, 50)),
    {
      text: '3 about money. Those come first.',
      highlight: '3 about money.',
    },
  );
  assert.deepEqual(
    issuesHead(issueCounts({ money: 50, account: 0, info: 0 }, 50)),
    {
      text: '50+ about money. Those come first.',
      highlight: '50+ about money.',
    },
  );
  assert.deepEqual(
    issuesHead(issueCounts({ money: 0, account: 2, info: 0 }, 50)),
    {
      text: 'Nothing about money.',
      highlight: 'Nothing about money.',
    },
  );
  assert.deepEqual(
    issuesHead(issueCounts({ money: 0, account: 0, info: 0 }, 50)),
    {
      text: 'Nothing needs you.',
      highlight: 'Nothing needs you.',
    },
  );
});

test('a kind stamp filters, and pressing it again shows every kind', () => {
  assert.equal(issueKindToggle('', 'money'), 'money');
  assert.equal(issueKindToggle('money', 'money'), '');
  assert.equal(issueKindToggle('money', 'info'), 'info');
});

test('the issues card is titled by what it shows', () => {
  assert.equal(issuesCardTitle('open', ''), 'Everything open');
  assert.equal(issuesCardTitle('resolved', ''), 'Everything resolved');
  assert.equal(issuesCardTitle('', ''), 'Everything');
  assert.equal(issuesCardTitle('open', 'money'), 'Money');
  assert.equal(issuesCardTitle('resolved', 'account'), 'Account · resolved');
  assert.equal(issuesCardTitle('', 'info'), 'Info · open and resolved');
});

test('search results become one table: kind, the match, the detail', () => {
  const naira = (minor) => `₦${Number(minor) / 100}`;
  const rows = searchRows(
    {
      pages: [
        {
          profileId: 'p1',
          userId: 'u1',
          handle: 'amaka_cuts',
          displayName: 'Amaka O.',
          plan: 'pro',
          pageState: 'live',
          suspended: false,
        },
        {
          profileId: 'p2',
          userId: null,
          handle: 'big_sola',
          displayName: 'Sola',
          plan: 'free',
          pageState: 'not_live',
          suspended: true,
        },
      ],
      tips: [
        {
          tipId: 'aaaaaaaa-0000-0000-0000-0000000f4f2a',
          handle: 'amaka_cuts',
          status: 'SUCCEEDED',
          grossMinor: '500000',
          currency: 'NGN',
          at: '2026-12-01T10:00:00Z',
        },
      ],
      payouts: [
        {
          payoutId: 'bbbbbbbb-0000-0000-0000-0000000091c0',
          handle: null,
          status: 'PAID',
          amountMinor: '4800000',
          currency: 'NGN',
          at: '2026-12-01T10:00:00Z',
        },
      ],
      ledgerTransactions: [
        {
          transactionId: 'cccccccc-0000-0000-0000-00000000beef',
          operationType: 'tip_settled',
          tipId: null,
          payoutId: null,
          at: '2026-12-01T10:00:00Z',
        },
      ],
    },
    naira,
  );
  assert.deepEqual(
    rows.map(({ key, kind, match, detail }) => [key, kind, match, detail]),
    [
      ['page:p1', 'Page', '@amaka_cuts', 'Amaka O. · Pro · Live'],
      ['page:p2', 'Page', '@big_sola', 'Sola · Free · Paused'],
      [
        'tip:aaaaaaaa-0000-0000-0000-0000000f4f2a',
        'Tip',
        '…4f2a',
        '₦5000 to @amaka_cuts · succeeded',
      ],
      [
        'payout:bbbbbbbb-0000-0000-0000-0000000091c0',
        'Withdrawal',
        '…91c0',
        '₦48000 for a deleted page · paid',
      ],
      [
        'ledger:cccccccc-0000-0000-0000-00000000beef',
        'Ledger entry',
        '…beef',
        'tip_settled',
      ],
    ],
  );
  assert.equal(searchRows(null, naira).length, 0);
});

test('the search card says how many were found, and for what', () => {
  assert.equal(searchTitle(3, 'amaka'), '3 results for “amaka”');
  assert.equal(searchTitle(1, 'amaka'), '1 result for “amaka”');
  assert.equal(searchTitle(0, '4f2a'), 'Nothing found for “4f2a”');
});

test('a rope (reference drawRopes): sags under its cards, each hangs a clip below it and leans with it', () => {
  // The reference's seeded random: the same answer every time, between 0 and 1.
  assert.equal(ropeSeed(40, 9), ropeSeed(40, 9));
  assert.ok(ropeSeed(40, 9) >= 0 && ropeSeed(40, 9) < 1);
  const row = ropeRow({
    index: 40,
    width: 1200,
    phone: false,
    cards: [
      { i: 400, x: 300, w: 600, h: 220 },
      { i: 401, x: 900, w: 600, h: 220 },
    ],
  });
  assert.match(row.back, /^M0 \d/);
  assert.equal(row.cards.length, 2);
  assert.equal(row.clips.length, 2);
  // Every row tucks up under what is above it (the reference seeds rows from 40).
  assert.ok(row.marginTop <= -30 && row.marginTop >= -76, `${row.marginTop}`);
  for (const card of row.cards) {
    // Below the anchors (10 to 44 px) by the sag, plus the 28 px grip.
    assert.ok(card.top > 28 + 10, `card top ${card.top}`);
    assert.ok(Math.abs(card.lean) < 10, `lean ${card.lean}`);
  }
  const phone = ropeRow({
    index: 41,
    width: 360,
    phone: true,
    cards: [{ i: 401, x: 180, w: 360, h: 260 }],
  });
  assert.ok(phone.marginTop < 0);
  assert.ok(phone.marginTop >= -40);
  assert.equal(
    ropeRow({ index: 40, width: 1200, phone: false, cards: [] }),
    null,
  );
});

test("the poster note keeps today's nobody-else words in full, title first", () => {
  const flat = (text) => text.replace(/\s+/g, ' ');
  const today = flat(
    readFileSync(
      new URL('../src/app/ops/approvals/page.tsx', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(NOBODY_ELSE.title, 'Nobody else can decide this now');
  assert.ok(today.includes(`title="${NOBODY_ELSE.title}"`));
  assert.ok(
    NOBODY_ELSE.body.startsWith(
      'The other people who could have approved it have gone. Cancel it, then do it again',
    ),
  );
  assert.ok(today.includes(NOBODY_ELSE.body), 'the same words as today');
  const poster = readFileSync(
    new URL('../src/components/ops/poster-approvals.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(
    poster.includes('NOBODY_ELSE.title') && poster.includes('NOBODY_ELSE.body'),
  );
});

test('count reads: only the newest answer lands, an older one is dropped', () => {
  const reads = createLatestReads();
  const first = reads.start();
  const second = reads.start();
  assert.equal(reads.land(first), false, 'older answer landing late');
  assert.equal(reads.land(second), true);
  const third = reads.start();
  assert.equal(reads.land(third), true);
  assert.equal(reads.land(third), true, 'the newest stays newest');
});

test('close watch: only the reload after an outcome can say it closed the issue', () => {
  const watch = createCloseWatch();
  assert.equal(watch.land('open'), false);
  watch.arm();
  assert.equal(watch.land('resolved'), true, 'this outcome closed it');

  const later = createCloseWatch();
  later.land('open');
  later.arm();
  assert.equal(later.land('open'), false, 'the outcome left it open');
  // A later reload (someone else resolved it) is not this outcome's close.
  assert.equal(later.land('resolved'), false);

  const already = createCloseWatch();
  already.land('resolved');
  already.arm();
  assert.equal(
    already.land('resolved'),
    false,
    'resolved before is not closed now',
  );
});

// ---- The People group (plan 2026-12-14-ops-poster-people) ----------------------------------------

test('tags take the reference otg colours; a word it leaves out is plain', () => {
  assert.equal(opsTagTone('Live'), 'ok');
  assert.equal(opsTagTone('Suspended'), 'bad');
  assert.equal(opsTagTone('Pro'), 'p');
  assert.equal(opsTagTone('Set up'), 'ok');
  assert.equal(opsTagTone('Not set up'), 'warn');
  assert.equal(opsTagTone('Waiting'), 'warn');
  assert.equal(opsTagTone('Verified'), 'ok');
  assert.equal(opsTagTone('Free'), 'plain');
  assert.equal(opsTagTone('Paused'), 'plain');
  assert.equal(opsTagTone('Offline'), 'plain');
  assert.equal(opsTagClass('Live'), 'ops-tag ops-ok');
  assert.equal(opsTagClass('Free'), 'ops-tag ops-plain');
});

test('People says how many pages are live only when it was read', () => {
  assert.deepEqual(peopleSay(67), {
    text: '67 pages are live. Contacts stay hidden until you give a reason.',
    highlight: '67 pages are live.',
  });
  assert.deepEqual(peopleSay(1), {
    text: '1 page is live. Contacts stay hidden until you give a reason.',
    highlight: '1 page is live.',
  });
  assert.deepEqual(peopleSay(null), {
    text: 'Contacts stay hidden until you give a reason.',
    highlight: '',
  });
});

test('a giant count is the number read, "—" before it, and "N+" when more match', () => {
  assert.equal(listCount(null), '—');
  assert.equal(listCount(0), '0');
  assert.equal(listCount(1234), '1234');
  assert.equal(listCount(200, true), '200+');
});

test('a short day is the Lagos day and month, as the reference writes it', () => {
  assert.equal(shortDay('2026-12-03T10:00:00Z'), '3 Dec');
  // 23:30 UTC is already the next day in Lagos.
  assert.equal(shortDay('2026-11-30T23:30:00Z'), '1 Dec');
});

test('a business row reads as the reference table: name, address, locations, status, applied', () => {
  /** @type {import('@tipme/contracts').OpsBusinessRow} */
  const listed = {
    id: 'b1',
    slug: 'mama-put',
    name: 'Mama Put',
    status: 'pending',
    createdAt: '2026-12-11T09:00:00Z',
    contactEmailMasked: 'm•••@example.com',
    locations: 2,
    members: 3,
  };
  assert.deepEqual(businessRow(listed), {
    name: 'Mama Put',
    address: '/b/mama-put',
    locations: '2',
    status: 'Waiting',
    applied: '11 Dec',
  });
  assert.equal(
    businessRow({ ...listed, status: 'verified' }).status,
    'Verified',
  );
  assert.equal(
    businessRow({ ...listed, status: 'suspended' }).status,
    'Paused',
  );
});

test('a paused business has a plain tag, as the reference draws otg("Paused")', () => {
  assert.equal(opsTagTone('Paused'), 'plain');
  assert.equal(opsTagClass('Paused'), 'ops-tag ops-plain');
});

test('Pages says only what staff can change there (the plan) and the smallest tip, highlighted', () => {
  assert.deepEqual(pagesSay('₦2,000'), {
    text: 'Find a page to change its plan. Never below ₦2,000.',
    highlight: 'Never below ₦2,000.',
  });
});

test("a found page's tags are today's state words, and Paused by TipMe when paused", () => {
  assert.deepEqual(pageTags({ pageState: 'live', suspended: false }), ['Live']);
  assert.deepEqual(pageTags({ pageState: 'not_live', suspended: false }), [
    'Not live',
  ]);
  assert.deepEqual(pageTags({ pageState: 'live', suspended: true }), [
    'Live',
    'Paused by TipMe',
  ]);
  assert.deepEqual(pageTags({ pageState: 'deleted', suspended: false }), [
    'Deleted',
  ]);
});

test('a reserved name reads as the reference: name, why, added by, when', () => {
  assert.deepEqual(
    reservedRow({
      id: 'r1',
      name: 'mtn',
      source: 'staff',
      reason: 'Brand, held for them',
      reservedBy: 'a•••@tipme.test',
      reservedAt: '2026-11-02T10:00:00Z',
      takeBackId: null,
    }),
    {
      name: '@mtn',
      why: 'Brand, held for them',
      by: 'a•••@tipme.test',
      when: '2 Nov',
    },
  );
  assert.equal(
    reservedRow({
      id: 'r2',
      name: 'glo',
      source: 'take_back',
      reason: 'Taken back',
      reservedBy: null,
      reservedAt: '2026-11-02T10:00:00Z',
      takeBackId: 't1',
    }).by,
    'TipMe',
  );
});

test("a BRM row keeps today's counts: signed up, page live, first tip, qualified", () => {
  assert.deepEqual(
    brmRow({
      accountId: 'a1',
      displayName: 'Blessing',
      code: 'BLESS',
      codeId: 'c1',
      codeActive: true,
      startsOn: '2026-11-01',
      endsOn: null,
      counts: { signedUp: 14, pageLive: 11, firstTip: 8, qualified: 6 },
    }),
    {
      name: 'Blessing',
      signedUp: '14',
      pageLive: '11',
      firstTip: '8',
      qualified: '6',
    },
  );
});

test('live pages come from the health read’s metrics envelope, never its top level', () => {
  assert.equal(
    livePagesOf({
      collecting: true,
      metrics: { recipients: { livePages: 67 } },
    }),
    67,
  );
  assert.equal(
    livePagesOf({
      collecting: false,
      metrics: { recipients: { livePages: 0 } },
    }),
    0,
  );
  // An answer without the count reads as unknown, not as zero and not as a crash.
  assert.equal(livePagesOf({ collecting: true, metrics: {} }), null);
  assert.equal(livePagesOf({ recipients: { livePages: 5 } }), null);
});

// ---- The Money group (plan 2026-12-14-ops-poster-money) ----

test('giantNaira: the head amount from minor units, the sign apart from the grouped digits', () => {
  assert.deepEqual(giantNaira('18640000'), { minus: '', digits: '186,400' });
  assert.deepEqual(giantNaira('500000'), { minus: '', digits: '5,000' });
  // Kobo are kept, never rounded away.
  assert.deepEqual(giantNaira('12345'), { minus: '', digits: '123.45' });
  assert.deepEqual(giantNaira('0'), { minus: '', digits: '0' });
  // A very large amount loses no digit.
  assert.deepEqual(giantNaira('900719925474099300'), {
    minus: '',
    digits: '9,007,199,254,740,993',
  });
  assert.deepEqual(giantNaira(BigInt(-250)), { minus: '−', digits: '2.50' });
});

test('feeHead: the plan fees as the head writes them, in basis points', () => {
  assert.deepEqual(feeHead(500, 300), [
    { value: '5%', unit: 'Free' },
    { value: '3%', unit: 'Pro' },
  ]);
  assert.deepEqual(feeHead(450, 275), [
    { value: '4.5%', unit: 'Free' },
    { value: '2.75%', unit: 'Pro' },
  ]);
});

test('feeExample: a ₦10,000 tip at a plan fee, exact in minor units', () => {
  assert.equal(FEE_EXAMPLE_MINOR, '1000000');
  assert.deepEqual(feeExample(500), {
    keepsMinor: '50000',
    getsMinor: '950000',
  });
  assert.deepEqual(feeExample(300), {
    keepsMinor: '30000',
    getsMinor: '970000',
  });
  assert.deepEqual(feeExample(275), {
    keepsMinor: '27500',
    getsMinor: '972500',
  });
  assert.deepEqual(feeExample(1000), {
    keepsMinor: '100000',
    getsMinor: '900000',
  });
  // Every basis point from 0 to 100% is a whole kobo: nothing to round.
  for (let bps = 0; bps <= 10000; bps += 1) {
    const { keepsMinor, getsMinor } = feeExample(bps);
    assert.equal(BigInt(keepsMinor) + BigInt(getsMinor), BigInt(1000000));
    assert.equal(BigInt(keepsMinor), BigInt(bps) * BigInt(100));
  }
});

const held = (over = {}) => ({
  profileId: 'p-1',
  handle: 'zee.makeup',
  heldMinor: '4800000',
  currency: 'NGN',
  verified: false,
  oldestTipAt: '2026-12-09T10:00:00.000Z',
  clockStartedAt: '2026-12-09T10:00:00.000Z',
  daysLeft: 20,
  remindersSent: 1,
  paused: false,
  pausedReason: null,
  nameRecheckSince: null,
  ...over,
});

test('heldRow: a held recipient as the reference table, every badge today’s Held page shows', () => {
  assert.deepEqual(heldRow(held()), {
    recipient: '@zee.makeup',
    heldMinor: '4800000',
    since: '9 Dec',
    states: [{ label: 'Not verified', tone: 'warn' }],
  });
  assert.equal(heldRow(held({ handle: null })).recipient, 'No page');
  assert.equal(heldRow(held({ oldestTipAt: null })).since, '—');
  assert.deepEqual(heldRow(held({ verified: true })).states, [
    { label: 'Verified', tone: 'ok' },
  ]);
  assert.deepEqual(
    heldRow(held({ verified: true, paused: true, pausedReason: 'days' }))
      .states,
    [
      { label: 'Verified', tone: 'ok' },
      { label: 'Paused', tone: 'bad' },
    ],
  );
  // Paused and a name being checked: both, as today's badges and Page column say.
  assert.deepEqual(
    heldRow(
      held({
        paused: true,
        pausedReason: 'days',
        nameRecheckSince: '2026-12-10T10:00:00.000Z',
      }),
    ).states,
    [
      { label: 'Not verified', tone: 'warn' },
      { label: 'Name being checked', tone: 'warn' },
      { label: 'Paused', tone: 'bad' },
    ],
  );
});

const split = (handle, providers, business = false) => ({
  owner: business
    ? { businessId: `b-${handle}`, handle }
    : { profileId: `p-${handle}`, handle },
  ledgerMinor: '1650000',
  providers: providers.map(([provider, queuedMinor, role = 'active']) => ({
    provider,
    role,
    queuedMinor,
  })),
  lastCheck: null,
  openIssueId: null,
});

test('partnerLetters: each payment provider as Partner A, B…, never by name, in a stable order', () => {
  const items = [
    split('amaka_cuts', [
      ['zeta', '450000', 'withdraw_only'],
      ['alpha', '1200000'],
    ]),
    split(
      'cutz',
      [
        ['alpha', '6000000'],
        ['mid', '800000'],
      ],
      true,
    ),
  ];
  const letters = partnerLetters(items);
  assert.deepEqual(
    [...letters.entries()],
    [
      ['alpha', 'Partner A'],
      ['mid', 'Partner B'],
      ['zeta', 'Partner C'],
    ],
  );
  // The same providers in another order: the same letters.
  assert.deepEqual(
    [...partnerLetters([...items].reverse()).entries()],
    [...letters.entries()],
  );
});

test('partnerLetters: a letter once given never changes as more rows load', () => {
  const first = partnerLetters([
    split('a', [
      ['alpha', '1'],
      ['zeta', '2'],
    ]),
  ]);
  assert.deepEqual(
    [...first.entries()],
    [
      ['alpha', 'Partner A'],
      ['zeta', 'Partner B'],
    ],
  );
  // Show more brings "mid", which sorts between the two: it takes the next letter, the others keep theirs.
  const more = partnerLetters(
    [
      split('a', [
        ['alpha', '1'],
        ['zeta', '2'],
      ]),
      split('b', [
        ['mid', '3'],
        ['alpha', '4'],
      ]),
    ],
    first,
  );
  assert.deepEqual(
    [...more.entries()],
    [
      ['alpha', 'Partner A'],
      ['zeta', 'Partner B'],
      ['mid', 'Partner C'],
    ],
  );
  // Rows read again without a provider: its letter stays given.
  assert.deepEqual(
    [...partnerLetters([split('c', [['mid', '5']])], more).entries()],
    [...more.entries()],
  );
  // Nothing new: the same map, so a page can tell nothing changed.
  assert.equal(partnerLetters([split('a', [['alpha', '1']])], more), more);
});

test('splitRow: the owner and what is queued at each partner, in the letters’ order', () => {
  const items = [
    split('amaka_cuts', [
      ['zeta', '450000', 'withdraw_only'],
      ['alpha', '1200000'],
    ]),
    split('cutz', [['alpha', '6000000']], true),
    split(null, [['alpha', '1']]),
    split(null, [['alpha', '1']], true),
  ];
  const letters = partnerLetters(items);
  assert.deepEqual(splitRow(items[0], letters), {
    who: '@amaka_cuts',
    business: false,
    ledgerMinor: '1650000',
    queued: ['1200000', '450000'],
  });
  assert.deepEqual(splitRow(items[1], letters), {
    who: 'cutz',
    business: true,
    ledgerMinor: '1650000',
    queued: ['6000000', null],
  });
  assert.equal(splitRow(items[2], letters).who, 'No page');
  assert.equal(splitRow(items[3], letters).who, 'A business');
});

// ---- The Platform group (plan 2026-12-14-ops-poster-platform) ----

test('opsPosterRedesigned: the Platform group, but not the provider test confirm page', () => {
  for (const path of [
    '/ops/switches',
    '/ops/providers',
    '/ops/email',
    '/ops/visibility',
    '/ops/market',
  ])
    assert.equal(opsPosterRedesigned(path), true, path);
  assert.equal(opsPosterRedesigned('/ops/providers/confirm'), false);
  // Its scene is Providers' (ink), as a page under it.
  assert.equal(opsSceneFor('/ops/providers/confirm'), 'ink');
  assert.equal(opsSceneFor('/ops/switches'), 'lilac');
  assert.equal(opsSceneFor('/ops/visibility'), 'purple');
});

test('switchesOn: how many switches are on, of how many', () => {
  assert.deepEqual(switchesOn([{ on: true }, { on: false }, { on: true }]), {
    on: '2',
    total: 3,
  });
  assert.deepEqual(switchesOn([]), { on: '0', total: 0 });
  assert.deepEqual(switchesOn(null), { on: '—', total: null });
});

const sw = (over = {}) => ({
  label: 'Page Studio',
  on: false,
  money: false,
  notBuilt: false,
  ...over,
});

test("switchHold: holding asks for the other state, as today's button does", () => {
  const off = switchHold(sw());
  assert.equal(off.to, true);
  assert.equal(off.canHold, true);
  assert.equal(off.field, 'Why turn Page Studio on?');
  assert.equal(off.submit, 'Turn on');
  assert.equal(off.stamp('done'), 'ON');
  assert.equal(off.stamp('waiting'), 'SENT FOR APPROVAL');
  const on = switchHold(sw({ on: true }));
  assert.equal(on.to, false);
  assert.equal(on.field, 'Why turn Page Studio off?');
  assert.equal(on.submit, 'Turn off');
  assert.equal(on.stamp('done'), 'OFF');
});

test("switchHold: a money switch asks for approval, in today's words", () => {
  const money = switchHold(sw({ money: true, label: 'Pro billing', on: true }));
  assert.equal(money.submit, 'Ask for approval');
  assert.equal(money.field, 'Why turn Pro billing off?');
  // A lone admin's change runs at once: it is done, so the stamp says what it is now.
  assert.equal(money.stamp('done'), 'OFF');
  assert.equal(money.stamp('waiting'), 'SENT FOR APPROVAL');
});

test("switchHold: the hint is today's, none for a plain switch and the approval one for money", () => {
  assert.equal(switchHold(sw()).hint, null);
  assert.equal(
    switchHold(sw({ money: true, on: true })).hint,
    'This moves money, so another qualified person approves. A lone admin changes it alone, with an alert.',
  );
});

test("switchHold: live payments closes alone, in today's words (switchApprovalWords)", () => {
  const live = sw({ label: 'Live payments', money: true, closesAlone: true });
  const HINT =
    'Turning this off closes checkout at once. Turning it back on asks a second person when one is available.';
  const open = switchHold({ ...live, on: true });
  assert.equal(open.submit, 'Turn off now');
  assert.equal(open.hint, HINT);
  assert.equal(open.field, 'Why turn Live payments off?');
  assert.equal(open.stamp('done'), 'OFF');
  const held = switchHold({ ...live, on: false });
  assert.equal(held.submit, 'Ask for approval');
  assert.equal(held.hint, HINT);
  assert.equal(held.stamp('waiting'), 'SENT FOR APPROVAL');
});

test('switchHold: nothing built behind a switch: it can only ever be turned off', () => {
  assert.equal(switchHold(sw({ notBuilt: true })).canHold, false);
  const on = switchHold(sw({ notBuilt: true, on: true }));
  assert.equal(on.canHold, true);
  assert.equal(on.to, false);
});

const card = (over = {}) => ({
  name: 'zeptomail',
  label: 'ZeptoMail',
  active: false,
  sandbox: false,
  statusDetail: null,
  lastTest: null,
  canActivate: false,
  last24h: { sent: 0, failed: 0, bounced: 0, complained: 0 },
  health: null,
  ...over,
});

test("providersHead: the giant word is where new mail goes now, by today's label", () => {
  const data = {
    providers: [
      card({ active: true }),
      card({ name: 'brevo', label: 'Brevo' }),
    ],
    failover: {
      configured: true,
      fixed: false,
      live: 'brevo',
      backup: 'brevo',
    },
  };
  const head = providersHead(data);
  assert.equal(head.word, 'Brevo.');
  assert.deepEqual(head.say, {
    text: 'A provider must pass a test before it can become active. Failover is automatic.',
    highlight: 'pass a test',
  });
  // Fixed by staff, or not set up on this copy: the sentence never says it is automatic.
  assert.equal(
    providersHead({ ...data, failover: { ...data.failover, fixed: true } }).say
      .text,
    'A provider must pass a test before it can become active. Failover is fixed: nothing switches by itself.',
  );
  assert.equal(
    providersHead({
      ...data,
      failover: {
        configured: false,
        fixed: false,
        live: 'zeptomail',
        backup: null,
      },
    }).say.text,
    'A provider must pass a test before it can become active. Failover is off on this copy.',
  );
  // A name with no card: the name itself, as today's label() does.
  assert.equal(
    providersHead({ ...data, failover: { ...data.failover, live: 'ses' } })
      .word,
    'ses.',
  );
});

test('providerRow: Provider, State, Last test and the last 24 hours sent', () => {
  assert.deepEqual(
    providerRow(
      card({
        active: true,
        last24h: { sent: 412, failed: 0, bounced: 0, complained: 0 },
      }),
    ),
    {
      provider: 'ZeptoMail',
      state: 'Active',
      lastTest: 'Not tested yet',
      sent: '412',
    },
  );
  assert.equal(providerRow(card()).state, 'Standby');
  assert.equal(
    providerRow(
      card({
        health: {
          state: 'resting',
          kind: 'send',
          until: null,
          reason: null,
          trippedAt: null,
        },
      }),
    ).state,
    'Resting',
  );
  assert.equal(
    providerRow(
      card({
        health: {
          state: 'trial',
          kind: 'send',
          until: null,
          reason: null,
          trippedAt: null,
        },
      }),
    ).state,
    'On trial',
  );
  const test = (status, confirmedAt = null) => ({
    status,
    startedAt: '2026-12-14T07:00:00.000Z',
    confirmedAt,
    targetHint: null,
    messageStatus: null,
    failureCode: null,
  });
  // Lagos time (UTC+1).
  assert.equal(
    providerRow(
      card({ lastTest: test('confirmed', '2026-12-14T07:05:00.000Z') }),
    ).lastTest,
    'Confirmed · 14 Dec, 08:05',
  );
  assert.equal(
    providerRow(card({ lastTest: test('pending') })).lastTest,
    'Waiting · 14 Dec, 08:00',
  );
  assert.equal(
    providerRow(card({ lastTest: test('failed') })).lastTest,
    'Failed · 14 Dec, 08:00',
  );
  assert.equal(
    providerRow(card({ lastTest: test('expired') })).lastTest,
    'Expired · 14 Dec, 08:00',
  );
});

test('emailHi: the voice line follows the chosen period', () => {
  assert.equal(emailHi('this_month'), 'Sent this month:');
  assert.equal(emailHi('today'), 'Sent today:');
  assert.equal(emailHi('last_week'), 'Sent last week:');
  assert.equal(emailHi('nonsense'), 'Sent:');
});

test("mailRow: To, Kind and State in today's words", () => {
  assert.deepEqual(
    mailRow({ toHint: 'a•••@example.com', type: 'new_tip', status: 'sent' }),
    { to: 'a•••@example.com', kind: 'New tip', state: 'Sent' },
  );
  assert.equal(
    mailRow({ toHint: 'x', type: 'otp', status: 'failed' }).state,
    'Failed',
  );
});

test('emailTape: each kind of email once, in the list’s order, never who it went to', () => {
  const rows = [
    { toHint: 'a•••@example.com', type: 'new_tip', status: 'sent' },
    { toHint: 't•••@example.com', type: 'otp', status: 'failed' },
    { toHint: 'z•••@example.com', type: 'new_tip', status: 'sent' },
  ];
  assert.deepEqual(
    emailTape(rows).map((item) => item.content),
    ['New tip', 'Otp'],
  );
  assert.deepEqual(
    emailTape(rows).map((item) => item.id),
    ['new_tip', 'otp'],
  );
  for (const item of emailTape(rows)) assert.doesNotMatch(item.content, /@|•/);
  assert.deepEqual(emailTape([]), []);
});

test('visibilityChip and channelRows: the period, and each channel’s share of the visits', () => {
  assert.equal(visibilityChip(28), 'Visibility · 28 days');
  assert.deepEqual(
    channelRows(
      [
        { channel: 'direct', visits: 1820 },
        { channel: 'instagram', visits: 760 },
        { channel: 'mystery', visits: 1 },
      ],
      3450,
    ),
    [
      { key: 'direct', from: 'Direct', visits: '1,820', share: '53%' },
      { key: 'instagram', from: 'Instagram', visits: '760', share: '22%' },
      { key: 'mystery', from: 'mystery', visits: '1', share: '0%' },
    ],
  );
  assert.equal(channelRows([{ channel: 'qr', visits: 0 }], 0)[0].share, '—');
});

test('marketRow: what was observed, its value, category and day', () => {
  const entry = {
    id: 'm1',
    observedOn: '2026-12-08',
    category: 'competitor',
    name: 'Acme',
    metric: 'Fee %',
    value: 6,
    text: null,
    sourceUrl: 'https://example.com',
    note: null,
    createdAt: '2026-12-08T10:00:00.000Z',
  };
  assert.deepEqual(marketRow(entry), {
    observed: 'Acme · Fee %',
    value: '6',
    category: 'Competitor',
    when: '8 Dec',
  });
  assert.equal(
    marketRow({ ...entry, value: null, text: 'Raised it' }).value,
    'Raised it',
  );
  assert.equal(marketRow({ ...entry, value: null }).value, '—');
});

// ---- The Record group (plan 2026-12-14-ops-poster-record) ----------------------------------------

test('opsPosterRedesigned: the Record group, but not a changelog entry’s page', () => {
  for (const path of ['/ops/audit', '/ops/changelog', '/ops/announcements'])
    assert.equal(opsPosterRedesigned(path), true, path);
  assert.equal(opsPosterRedesigned('/ops/changelog/412'), false);
  // The entry keeps the Changelog's scene (lilac); the Audit log is the base scene.
  assert.equal(opsSceneFor('/ops/changelog/412'), 'lilac');
  assert.equal(opsSceneFor('/ops/audit'), null);
  assert.equal(opsSceneFor('/ops/announcements'), 'purple');
});

const AUDIT = {
  seq: 7,
  staffUserId: '0b6c5d1e-1111-2222-3333-444455a1b2c3',
  action: 'feature_switch.set',
  permission: 'switches.flip',
  subjectType: 'feature_switch',
  subjectId: 'withdrawals_paused',
  reason: 'Launch.',
  traceId: null,
  createdAt: '2026-12-01T21:09:00.000Z',
};

test("auditRow: Who and What in today's words, ids only as their last six", () => {
  assert.deepEqual(auditRow(AUDIT), {
    who: 'Staff …a1b2c3',
    what: 'feature_switch …paused',
  });
  assert.deepEqual(
    auditRow({ ...AUDIT, staffUserId: null, subjectType: null }),
    { who: 'System', what: '—' },
  );
  assert.equal(
    auditRow({ ...AUDIT, subjectId: null }).what,
    'feature_switch …',
  );
});

test('auditTape: each entry as its action and subject kind, never an id or a reason', () => {
  assert.deepEqual(
    auditTape([
      AUDIT,
      { ...AUDIT, seq: 8, action: 'user.view', subjectType: null },
    ]),
    [
      { id: '7', did: 'feature_switch.set', what: 'feature_switch' },
      { id: '8', did: 'user.view', what: '' },
    ],
  );
  for (const item of auditTape([AUDIT]))
    assert.ok(!JSON.stringify(item).match(/a1b2c3|Launch/));
});

const CL = {
  number: 412,
  title: 'feat: hold the balance',
  staffText: 'Hold your balance to withdraw\nMore for staff.',
  state: 'draft',
  unapprovedEdit: false,
  audience: 'everyone',
  publishedAudience: null,
  mergedAt: '2026-12-12T09:00:00.000Z',
  stagingAt: null,
  liveAt: null,
  waitingRequestId: null,
};

test("changelogRow: the staff text's first line, who sees it, today's stamp and the merged day", () => {
  assert.deepEqual(changelogRow(CL), {
    change: 'Hold your balance to withdraw',
    forUsers: 'Everyone',
    docs: false,
    state: 'Draft',
    tone: 'plain',
    merged: '12 Dec',
    notes: [],
  });
  // Public API step 13: a "For developers" note adds the Docs tag (board W1 list).
  assert.equal(changelogRow({ ...CL, forDevelopers: true }).docs, true);
  // Staff only: nothing for users, as the reference's dash.
  assert.equal(changelogRow({ ...CL, audience: 'staff' }).forUsers, '—');
  assert.equal(changelogRow({ ...CL, audience: 'pro' }).forUsers, 'Pro pages');
  // Live is the reference's Published: the good tone.
  const live = changelogRow({
    ...CL,
    state: 'live',
    liveAt: '2026-12-13T09:00:00.000Z',
  });
  assert.equal(live.state, 'Live 13 Dec');
  assert.equal(live.tone, 'ok');
  assert.deepEqual(changelogRow({ ...CL, waitingRequestId: 'r1' }).notes, [
    'Waiting in Approvals',
  ]);
});

test('draftsCount: the Drafts read as the giant count, 50+ past a page, — before or failed', () => {
  assert.equal(draftsCount(null), '—');
  assert.equal(draftsCount({ rows: [CL, CL], nextBefore: null }), '2');
  assert.equal(draftsCount({ rows: [], nextBefore: null }), '0');
  assert.equal(draftsCount({ rows: Array(50).fill(CL), nextBefore: 1 }), '50+');
});

const ANN = {
  id: 'a1',
  subject: 'Pro is now ₦3,000',
  preheader: '',
  text: 'Hello',
  buttonLabel: null,
  buttonUrl: null,
  audience: 'everyone',
  kind: 'news',
  state: 'draft',
  revision: 1,
  audienceCount: 78,
  recipientCount: null,
  queuedCount: 0,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
  sendStartedAt: null,
  finishedAt: null,
  cancelledAt: null,
  waitingRequestId: null,
};

test("stateWords and peopleCount: today's words, moved unchanged", () => {
  assert.equal(stateWords(ANN), 'Draft');
  assert.equal(
    stateWords({ ...ANN, state: 'waiting' }),
    'Waiting for approval',
  );
  const sending = {
    ...ANN,
    state: 'sending',
    recipientCount: 1200,
    queuedCount: 40,
  };
  assert.equal(stateWords(sending), 'Sending: 40 of 1,200');
  assert.equal(
    stateWords(sending, true),
    'Paused for the daily limit: 40 of 1,200',
  );
  assert.equal(
    stateWords({ ...sending, state: 'sent', queuedCount: 1200 }),
    'Sent: 1,200 of 1,200 queued',
  );
  assert.equal(stateWords({ ...ANN, state: 'cancelled' }), 'Cancelled');
  assert.equal(
    stateWords({
      ...sending,
      state: 'cancelled',
      sendStartedAt: ANN.createdAt,
    }),
    'Cancelled after 40 of 1,200',
  );
  assert.equal(peopleCount(1), '1 person');
  assert.equal(peopleCount(1200), '1,200 people');
});

test('announcementRow: Subject, To, State and When (sending started, or —)', () => {
  assert.deepEqual(announcementRow(ANN, false), {
    subject: 'Pro is now ₦3,000',
    kind: 'News',
    to: 'Everyone with a confirmed email',
    state: 'Draft',
    tone: 'plain',
    when: '—',
  });
  // A service notice goes to everyone, whatever the audience says.
  assert.equal(
    announcementRow({ ...ANN, kind: 'service', audience: 'pro' }, false).to,
    'Everyone with a confirmed email',
  );
  assert.equal(
    announcementRow({ ...ANN, audience: 'business_owners' }, false).to,
    'Business owners only',
  );
  const sent = announcementRow(
    {
      ...ANN,
      state: 'sent',
      recipientCount: 5,
      queuedCount: 5,
      sendStartedAt: '2026-11-15T10:00:00.000Z',
    },
    false,
  );
  assert.equal(sent.state, 'Sent: 5 of 5 queued');
  assert.equal(sent.tone, 'ok');
  assert.equal(sent.when, '15 Nov');
  assert.equal(
    announcementRow({ ...ANN, state: 'waiting' }, false).tone,
    'warn',
  );
});

test('announcementsBig: who the newest announcement goes to, — with none or not counted', () => {
  assert.equal(announcementsBig(null), '—');
  assert.equal(announcementsBig([]), '—');
  assert.equal(announcementsBig([ANN, { ...ANN, audienceCount: 3 }]), '78');
  // Once sending started, the count taken at approval.
  assert.equal(
    announcementsBig([
      { ...ANN, state: 'sending', audienceCount: null, recipientCount: 1200 },
    ]),
    '1,200',
  );
  assert.equal(announcementsBig([{ ...ANN, audienceCount: null }]), '—');
});

test('announcementAskStale: a confirm closes when the open announcement changed, went, or the read failed', () => {
  // Read against the announcement the sheet has open (kept in step with each read of the list).
  assert.equal(announcementAskStale(ANN, false, ANN), false);
  assert.equal(announcementAskStale(ANN, true, ANN), true);
  assert.equal(announcementAskStale(ANN, false, null), true);
  // Never another announcement than the one held.
  assert.equal(announcementAskStale(ANN, false, { ...ANN, id: 'a2' }), true);
  assert.equal(
    announcementAskStale(ANN, false, { ...ANN, state: 'waiting' }),
    true,
  );
  assert.equal(announcementAskStale(ANN, false, { ...ANN, revision: 2 }), true);
  // A count moving (a sending one) is not a change to what was asked.
  assert.equal(
    announcementAskStale({ ...ANN, state: 'sending' }, false, {
      ...ANN,
      state: 'sending',
      queuedCount: 9,
    }),
    false,
  );
});

// ---- The Staff group (plan 2026-12-14-ops-poster-staff) ----

test('opsPosterRedesigned: the Staff group, on the scenes of the reference’s OSC', () => {
  for (const path of ['/ops/staff', '/ops/staff/people', '/ops/staff/roles'])
    assert.equal(opsPosterRedesigned(path), true, path);
  assert.equal(opsSceneFor('/ops/staff/people'), 'ink');
  assert.equal(opsSceneFor('/ops/staff/roles'), 'purple');
  assert.equal(opsSceneFor('/ops/staff'), 'lilac');
});

const PERSON = {
  userId: 'u-1',
  email: 'tunde@example.com',
  roleId: 'support',
  roleName: 'Support',
  grantedAt: '2026-11-15T15:00:00.000Z',
  enrolled: true,
  invitation: null,
  permissions: ['issues.view', 'collect.view'],
  additions: ['collect.view'],
  removals: [],
};

test('staffRow: today’s name, role, additions, removals, state and since', () => {
  const row = staffRow(PERSON);
  assert.equal(row.name, 'tunde@example.com');
  assert.equal(row.role, 'Support');
  assert.deepEqual(row.additions, ['collect.view']);
  assert.deepEqual(row.removals, []);
  assert.equal(row.state, 'Set up');
  assert.equal(row.tone, 'ok');
  assert.equal(row.since, '15 Nov');
  assert.equal(
    staffRow({ ...PERSON, email: null }).name,
    'No email on the account',
  );
  const invited = staffRow({
    ...PERSON,
    enrolled: false,
    invitation: { status: 'sent', linkOpen: true },
  });
  assert.equal(invited.state, 'Invited');
  // Words the reference's otg leaves out are plain tags.
  assert.equal(invited.tone, 'plain');
  assert.equal(
    staffRow({
      ...PERSON,
      enrolled: false,
      invitation: { status: 'sent', linkOpen: false },
    }).state,
    'Invitation expired',
  );
  assert.equal(
    staffRow({ ...PERSON, enrolled: false, invitation: null }).state,
    'Invitation expired',
  );
});

test('staffTape: how many hold each role, never an address', () => {
  const tape = staffTape([
    PERSON,
    {
      ...PERSON,
      userId: 'u-2',
      email: 'ada@example.com',
      roleId: 'owner',
      roleName: 'Owner',
    },
    { ...PERSON, userId: 'u-3', email: 'b@example.com' },
  ]);
  assert.deepEqual(tape, [
    { id: 'support', count: 2, role: 'Support' },
    { id: 'owner', count: 1, role: 'Owner' },
  ]);
  assert.ok(!JSON.stringify(tape).includes('@'));
  assert.deepEqual(staffTape([]), []);
});

const ROLE = (over) => ({
  id: 'support',
  name: 'Support',
  description: '',
  system: false,
  permissions: ['issues.view'],
  people: 1,
  ...over,
});

test('rolesMatrix: every permission, alphabetical, by every role; built-in roles can’t be ticked', () => {
  const matrix = rolesMatrix(
    [
      ROLE({
        id: 'owner',
        name: 'Owner',
        system: true,
        permissions: ['audit.view', 'issues.view'],
      }),
      ROLE({}),
    ],
    ['issues.view', 'audit.view', 'accounts.reset'],
    ['issues.view', 'audit.view', 'accounts.reset'],
  );
  assert.deepEqual(
    matrix.roles.map((r) => [r.id, r.name, r.editable]),
    [
      ['owner', 'Owner', false],
      ['support', 'Support', true],
    ],
  );
  assert.deepEqual(
    matrix.rows.map((r) => [r.permission, r.ticked]),
    [
      ['accounts.reset', [false, false]],
      ['audit.view', [true, false]],
      ['issues.view', [true, true]],
    ],
  );
});

test('rolesMatrix: the lock is today’s PermissionPicker rule, for a manager who lacks accounts.reset', () => {
  // A staff manager holding everything shown here but accounts.reset.
  const held = ['staff.manage', 'issues.view', 'audit.view'];
  const matrix = rolesMatrix(
    [
      ROLE({
        id: 'owner',
        name: 'Owner',
        system: true,
        permissions: ['accounts.reset', 'audit.view', 'issues.view'],
      }),
      ROLE({ permissions: ['issues.view'] }),
      ROLE({
        id: 'resetter',
        name: 'Resetter',
        permissions: ['accounts.reset'],
      }),
    ],
    ['accounts.reset', 'audit.view', 'issues.view'],
    held,
  );
  const row = (p) => matrix.rows.find((r) => r.permission === p);
  // Built-in columns are always locked, ticked or not, held or not.
  for (const r of matrix.rows) assert.equal(r.locked[0], true, r.permission);
  // An unticked box for a permission they don't hold is locked: nobody gives what they don't hold.
  assert.equal(row('accounts.reset').locked[1], true);
  // A ticked one isn't, even unheld: taking one off is always allowed, as the server allows it.
  assert.equal(row('accounts.reset').locked[2], false);
  // Held permissions: open whether ticked or not.
  assert.equal(row('audit.view').locked[1], false);
  assert.equal(row('issues.view').locked[1], false);
  assert.equal(row('issues.view').locked[2], false);
});

test('matrixTicked: the role’s ticks with one changed, as today’s editor starts from', () => {
  const role = ROLE({ permissions: ['issues.view', 'audit.view'] });
  assert.deepEqual(matrixTicked(role, 'search.view', true), [
    'issues.view',
    'audit.view',
    'search.view',
  ]);
  assert.deepEqual(matrixTicked(role, 'issues.view', false), ['audit.view']);
  // Already so: unchanged.
  assert.deepEqual(matrixTicked(role, 'audit.view', true), [
    'issues.view',
    'audit.view',
  ]);
});

test('accessHead: Owner. with the reference’s sentence; another role as today names it', () => {
  assert.deepEqual(accessHead('owner'), {
    word: 'Owner.',
    say: {
      text: 'You can do everything. Serious actions still wait for a second person.',
      highlight: 'everything',
    },
  });
  // Today's page names any other role by its id, and says nothing more.
  assert.deepEqual(accessHead('support'), { word: 'support.', say: null });
});

test('accessRows: each permission and what it lets you do, alphabetical', () => {
  const words = { 'audit.view': 'Read the audit log' };
  assert.deepEqual(
    accessRows(['issues.view', 'audit.view'], (p) => words[p] ?? ''),
    [
      { permission: 'audit.view', does: 'Read the audit log' },
      { permission: 'issues.view', does: '' },
    ],
  );
});

test('staffAskStale: a confirm closes when a re-read changed the person or failed', () => {
  const people = [PERSON];
  assert.equal(staffAskStale(PERSON, false, people), false);
  assert.equal(staffAskStale(PERSON, true, people), true);
  assert.equal(staffAskStale(PERSON, false, null), true);
  assert.equal(staffAskStale(PERSON, false, []), true);
  assert.equal(
    staffAskStale(PERSON, false, [{ ...PERSON, roleId: 'owner' }]),
    true,
  );
  assert.equal(
    staffAskStale(PERSON, false, [{ ...PERSON, enrolled: false }]),
    true,
  );
  assert.equal(
    staffAskStale(PERSON, false, [{ ...PERSON, permissions: ['issues.view'] }]),
    true,
  );
});

test('roleAskStale: a confirm closes when a re-read changed the role or failed', () => {
  const role = ROLE({ people: 0 });
  assert.equal(roleAskStale(role, false, [role]), false);
  assert.equal(roleAskStale(role, true, [role]), true);
  assert.equal(roleAskStale(role, false, null), true);
  assert.equal(roleAskStale(role, false, []), true);
  assert.equal(roleAskStale(role, false, [{ ...role, people: 1 }]), true);
  assert.equal(
    roleAskStale(role, false, [{ ...role, permissions: ['audit.view'] }]),
    true,
  );
});

test('roleAskStale: deleting a role nobody holds stays open while nothing about it changed', () => {
  const role = ROLE({ people: 0, permissions: ['audit.view', 'issues.view'] });
  // Other roles changing, or the same lists re-read, leave it open.
  assert.equal(
    roleAskStale(role, false, [
      ROLE({ id: 'other', people: 3 }),
      { ...role, permissions: ['audit.view', 'issues.view'] },
    ]),
    false,
  );
  // Someone given the role meanwhile: it can no longer be deleted, so the confirm closes.
  assert.equal(
    roleAskStale(role, false, [ROLE({ id: 'other' }), { ...role, people: 2 }]),
    true,
  );
});

// Owner, 14 Dec 2026: "pills should be red". The reference's .pill.bad is #c0262d with white text;
// its hold fill stays the shared white 35 % (.pill.hold::before has no bad variant).
const holdParts = readFileSync(
  new URL('../src/components/ops/ops-poster-parts.tsx', import.meta.url),
  'utf8',
);
const opsCss = readFileSync(
  new URL(
    '../src/components/dashboard-poster/dashboard-poster-ops.css',
    import.meta.url,
  ),
  'utf8',
);

test('HoldPill takes a tone: purple by default, bad draws the reference red with a data-tone', () => {
  assert.match(holdParts, /tone\??:\s*'purple'\s*\|\s*'bad'/);
  assert.match(holdParts, /data-tone=\{tone\}/);
  assert.match(holdParts, /ops-pill-bad/);
  const rule = /\.dps \.dp-pill\.ops-pill-bad\s*\{([^}]*)\}/.exec(opsCss);
  assert.ok(rule, 'the bad tone rule exists');
  assert.match(rule[1], /background:\s*#c0262d/i);
  assert.match(rule[1], /color:\s*#fff/i);
});

test('the bad hold pill keeps the reference hold fill and label contrast of 4.5:1 at least', () => {
  assert.match(
    opsCss,
    /\.dps \.ops-holdpill::before\s*\{[^}]*rgba\(255, 255, 255, 0\.35\)/,
  );
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = 1.05 / (lum('#c0262d') + 0.05);
  assert.ok(ratio >= 4.5, `white on #c0262d is ${ratio.toFixed(2)}:1`);
});

test('destructive hold pills use the bad tone: remove, reset authenticator, delete role, stop sending, cancel', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  for (const [file, label] of [
    [
      '../src/app/ops/staff/people/poster-staff.tsx',
      'Hold to remove from staff',
    ],
    [
      '../src/app/ops/staff/people/poster-staff.tsx',
      'Hold to reset authenticator',
    ],
    ['../src/app/ops/staff/roles/poster-roles.tsx', 'Hold to delete'],
    [
      '../src/app/ops/announcements/poster-announcements.tsx',
      'Hold to stop sending',
    ],
  ]) {
    const src = read(file);
    const at =
      src.indexOf(`"${label}"`) >= 0
        ? src.indexOf(`"${label}"`)
        : src.indexOf(`'${label}'`);
    assert.ok(at > 0, label);
    const open = src.lastIndexOf('<HoldPill', at);
    assert.match(src.slice(open, at + 400), /tone="bad"/, label);
  }
  const ann = read('../src/app/ops/announcements/poster-announcements.tsx');
  assert.match(ann.slice(ann.lastIndexOf('<HoldPill')), /tone="bad"/);
});
