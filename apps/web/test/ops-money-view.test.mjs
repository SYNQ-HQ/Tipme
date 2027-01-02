import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accountLines,
  canWithdraw,
  canWords,
  checkLines,
  latestWords,
  matchWords,
  mismatchWords,
  moneyHead,
  sumLines,
  whatToDo,
} from '../src/lib/ops-money-view.ts';

// One person's money (board batch 54): every sentence says only what the records and the payment
// partner say.

const NOW = Date.parse('2027-01-02T08:45:00Z');
const ok = {
  money: {
    key: 'money',
    ok: true,
    why: 'ready',
    amountMinor: '3105000',
    minimumMinor: '200000',
  },
  bank: { key: 'bank', ok: true, why: 'saved', until: null },
  pin: { key: 'pin', ok: true, why: 'set', until: null },
  hold: { key: 'hold', ok: true, why: 'none', at: null, issueId: null },
  switch: { key: 'switch', ok: true },
};
function money(changes = {}, checks = {}) {
  return {
    owner: {
      kind: 'person',
      name: 'Adaeze Okon',
      handle: 'adaeze',
      profileId: 'p1',
      businessId: null,
      plan: 'free',
      collection: 'collect',
      ...changes.owner,
    },
    readyMinor: '3105000',
    arrivingMinor: '1200000',
    onHoldMinor: '0',
    checks: Object.values({ ...ok, ...checks }).filter(Boolean),
    sums: {
      inMinor: '24000000',
      feesMinor: '1200000',
      sharedMinor: '0',
      givenBackMinor: '475000',
      withdrawnMinor: '18000000',
      sendingMinor: '0',
      withdrawalFeesMinor: '20000',
      proMinor: '0',
      otherMinor: '0',
      nowMinor: '4305000',
      ...changes.sums,
    },
    latest: changes.latest ?? [],
    account: { ready: true },
    bank: {
      bankName: 'GTBank',
      last4: '0457',
      status: 'usable',
      nameCheck: 'matched',
      savedAt: '2026-12-03T10:00:00Z',
    },
    ...changes.top,
  };
}
const reading = (changes = {}) => ({
  checkedAt: '2027-01-02T08:45:00Z',
  reading: {
    amountMinor: '3105000',
    settlingMinor: '0',
    promisedMinor: '0',
    gapMinor: '0',
    matches: true,
    paysOut: true,
    country: 'NG',
    bankCurrency: 'NGN',
    ...changes,
  },
});
const silent = { checkedAt: '2027-01-02T08:45:00Z', reading: null };
const line = (lines, title) => lines.find((one) => one.title === title);
const failing = (m, p) =>
  checkLines(m, p, NOW)
    .filter((one) => one.state === 'no')
    .map((one) => one.says);

test('yes, no, probably, and not before the payment partner has answered', () => {
  assert.equal(canWithdraw(money(), undefined), 'checking');
  assert.equal(canWithdraw(money(), reading()), 'yes');
  assert.equal(canWithdraw(money(), silent), 'probably');
  assert.equal(canWithdraw(money(), reading({ paysOut: false })), 'no');
  // TipMe's own "no" needs nobody else's answer.
  const stopped = money({}, { switch: { key: 'switch', ok: false } });
  assert.equal(canWithdraw(stopped, undefined), 'no');
  assert.equal(canWithdraw(stopped, silent), 'no');
});

test('the figure and its sentence', () => {
  const head = (m, p) => moneyHead(m, p);
  assert.deepEqual(head(money(), reading()), {
    minor: '3105000',
    say: '₦12,000 more is arriving. Nothing is on hold.',
  });
  assert.equal(
    head(money({ top: { arrivingMinor: '0' } }), reading()).say,
    'Nothing is arriving or on hold.',
  );
  assert.equal(
    head(
      money({ top: { arrivingMinor: '0', onHoldMinor: '50000' } }),
      reading(),
    ).say,
    '₦500 is on hold for a refund or a dispute.',
  );
  const staff = {
    key: 'hold',
    ok: false,
    why: 'staff',
    at: '2027-01-01T18:30:00Z',
    issueId: 'i1',
  };
  assert.deepEqual(head(money({}, { hold: staff }), reading()), {
    minor: '0',
    say: '₦31,050 is on hold. Staff stopped their withdrawals.',
  });
  const never = {
    ...ok.money,
    ok: false,
    why: 'never_tipped',
    amountMinor: '0',
  };
  assert.deepEqual(
    head(
      money({ top: { readyMinor: '0', arrivingMinor: '0' } }, { money: never }),
      null,
    ),
    { minor: '0', say: 'Nobody has tipped them yet.' },
  );
  const waits = { ...ok.money, ok: false, why: 'needs_bank', amountMinor: '0' };
  assert.equal(
    head(
      money(
        { top: { readyMinor: '0', arrivingMinor: '1710000' } },
        { money: waits },
      ),
      null,
    ).say,
    '₦17,100 is waiting for them to add a bank.',
  );
  const below = {
    ...ok.money,
    ok: false,
    why: 'below_zero',
    amountMinor: '-50000',
  };
  assert.deepEqual(
    head(
      money(
        { top: { readyMinor: '-50000', arrivingMinor: '0' } },
        { money: below },
      ),
      null,
    ),
    {
      minor: '-50000',
      say: 'They are below zero after money went back to a supporter.',
    },
  );
});

test('the list, all well', () => {
  const lines = checkLines(money(), reading(), NOW);
  assert.deepEqual(
    lines.map(({ title, says, state }) => [title, says, state]),
    [
      ['They have money ready', '₦31,050', 'yes'],
      ['A bank is saved', 'GTBank ••0457', 'yes'],
      ['The bank takes naira', 'Saved in naira and approved', 'yes'],
      ['They have a withdrawal PIN', 'Not locked', 'yes'],
      ['Nobody stopped their withdrawals', 'No hold on this account', 'yes'],
      ['Withdrawals are on for everyone', 'The switch on Overview', 'yes'],
    ],
  );
});

test('what stops them, each in its own words', () => {
  const says = (checks, p = reading()) => failing(money({}, checks), p);
  assert.deepEqual(
    says({
      bank: {
        key: 'bank',
        ok: false,
        why: 'new_bank',
        until: '2027-01-03T08:00:00Z',
      },
    }),
    ['GTBank ••0457. Changed lately, so withdrawals start on 3 Jan, 09:00'],
  );
  assert.deepEqual(
    says({ pin: { key: 'pin', ok: false, why: 'none', until: null } }),
    ['Not set yet'],
  );
  assert.deepEqual(
    says({ pin: { key: 'pin', ok: false, why: 'locked', until: null } }),
    ['Locked after too many wrong tries'],
  );
  assert.deepEqual(
    says({
      hold: {
        key: 'hold',
        ok: false,
        why: 'staff',
        at: '2027-01-01T18:30:00Z',
        issueId: 'i',
      },
    }),
    ['Staff stopped them on 1 Jan, 19:30. An issue is open'],
  );
  assert.deepEqual(says({ switch: { key: 'switch', ok: false } }), [
    'Staff switched them off for now',
  ]);
  assert.deepEqual(
    says({ account: { key: 'account', ok: false, why: 'not_ready' } }),
    ['Our payment partner hasn’t finished setting it up'],
  );
  assert.deepEqual(says({}, reading({ paysOut: false })), [
    'Our payment partner isn’t letting it pay out now',
  ]);
  // Every reason a check can give has words of its own.
  for (const why of [
    'none',
    'being_checked',
    'refused',
    'name_with_staff',
    'name_changed',
  ])
    assert.ok(says({ bank: { key: 'bank', ok: false, why, until: null } })[0]);
  for (const why of [
    'money_back',
    'below_zero',
    'unexpected',
    'same_bank',
    'suspended',
  ])
    assert.ok(
      says({
        hold: { key: 'hold', ok: false, why, at: null, issueId: null },
      })[0],
    );
  for (const why of [
    'nothing',
    'arriving',
    'too_little',
    'limit_today',
    'below_zero',
  ])
    assert.ok(says({ money: { ...ok.money, ok: false, why } })[0]);
});

test('no bank saved: nothing is said about its currency', () => {
  const none = { key: 'bank', ok: false, why: 'none', until: null };
  const lines = checkLines(
    money({ top: { bank: null } }, { bank: none }),
    null,
    NOW,
  );
  assert.equal(line(lines, 'The bank takes naira'), undefined);
  assert.equal(line(lines, 'A bank is saved').says, 'No bank yet');
});

test('the bank’s currency: asked, unknown, not naira, and refused for it', () => {
  const naira = (m, p) => line(checkLines(m, p, NOW), 'The bank takes naira');
  assert.deepEqual(
    [naira(money(), undefined).state, naira(money(), undefined).says],
    ['asking', 'Checking with our payment partner'],
  );
  assert.deepEqual(
    [naira(money(), silent).state, naira(money(), silent).says],
    ['unknown', 'Our payment partner didn’t answer'],
  );
  assert.equal(
    naira(money(), reading({ bankCurrency: null })).state,
    'unknown',
  );

  // TipMe asks for it to be corrected before it sends, so dollars alone are not a "no".
  const dollars = reading({ bankCurrency: 'USD' });
  assert.equal(naira(money(), dollars).state, 'unknown');
  assert.equal(
    naira(money(), dollars).says,
    'Our payment partner has it in US dollars. TipMe asks them to correct it before sending',
  );
  assert.equal(canWithdraw(money(), dollars), 'probably');

  const failed = {
    kind: 'withdrawals',
    id: 'w',
    party: {},
    amountMinor: '1500000',
    state: 'failed',
    refusedCode: 'BANK_NOT_IN_NAIRA',
    bank: null,
    at: '2027-01-02T07:12:00Z',
  };
  const refused = money({ owner: { collection: 'direct' }, latest: [failed] });
  assert.equal(naira(refused, dollars).state, 'no');
  assert.equal(
    naira(refused, dollars).says,
    'Our payment partner has it in US dollars and wouldn’t correct it, so nothing can be sent',
  );
  assert.equal(canWithdraw(refused, dollars), 'no');
  assert.equal(
    moneyHead(refused, dollars).say,
    'They can’t withdraw it: their bank isn’t saved in naira.',
  );
  assert.equal(
    whatToDo(refused, dollars),
    'Ask them to save their bank again, or offer them a move to You collect.',
  );
  assert.equal(
    whatToDo(money({ latest: [failed] }), dollars),
    'Ask them to save their bank again.',
  );
  assert.equal(whatToDo(money(), reading()), null);
  // Saved again in naira since: the old failure says nothing about now.
  assert.equal(naira(refused, reading()).state, 'yes');
});

test('a business is spoken of as one', () => {
  const biz = money({
    owner: { kind: 'business', collection: null, handle: null },
  });
  const lines = checkLines(biz, reading(), NOW);
  assert.ok(line(lines, 'An owner has a withdrawal PIN'));
  assert.equal(sumLines(biz)[0].title, 'Its share of tips');
  assert.equal(sumLines(biz).at(-1).title, 'Its money now');
});

test('where it went: every line that isn’t nothing, out as minus, adding up', () => {
  assert.deepEqual(
    sumLines(money()).map(({ title, minor }) => [title, minor]),
    [
      ['Tips paid to them', '24000000'],
      ['TipMe’s fees', '-1200000'],
      ['Given back to supporters', '-475000'],
      ['Withdrawn', '-18000000'],
      ['Withdrawal fees', '-20000'],
      ['Their money now', '4305000'],
    ],
  );
  const all = sumLines(
    money({
      sums: {
        sharedMinor: '1',
        sendingMinor: '2',
        proMinor: '3',
        otherMinor: '4',
      },
    }),
  ).map(({ title, minor }) => [title, minor]);
  assert.deepEqual(all.slice(2, 3), [['Shared with a business', '-1']]);
  assert.ok(all.some(([t, m]) => t === 'On its way to the bank' && m === '-2'));
  assert.ok(
    all.some(([t, m]) => t === 'Pro, paid from their money' && m === '-3'),
  );
  assert.ok(all.some(([t, m]) => t === 'Anything else' && m === '4'));
});

test('beside the payment partner’s own figure', () => {
  const quiet = money({ top: { arrivingMinor: '0' } });
  assert.deepEqual(matchWords(quiet, reading()), {
    minor: '3105000',
    tag: 'Matches',
    says: 'The same amount TipMe shows',
  });
  assert.equal(
    matchWords(money(), reading()).says,
    'The ₦12,000 arriving is still with TipMe',
  );
  assert.deepEqual(
    matchWords(
      quiet,
      reading({ gapMinor: '120000', matches: false, amountMinor: '2985000' }),
    ),
    {
      minor: '2985000',
      tag: 'Doesn’t match',
      says: 'TipMe shows ₦1,200 more than they do. Nothing was changed.',
    },
  );
  assert.equal(
    matchWords(quiet, reading({ gapMinor: '-120000', matches: false })).says,
    'They have ₦1,200 more than TipMe shows. Nothing was changed.',
  );
  assert.equal(
    matchWords(quiet, reading({ gapMinor: '500' })).says,
    'Within ₦5 of what TipMe shows',
  );
  assert.equal(
    matchWords(
      quiet,
      reading({ promisedMinor: '500000', amountMinor: '3605000' }),
    ).says,
    '₦5,000 of it is already on its way out',
  );
  assert.equal(
    matchWords(quiet, reading({ gapMinor: null, matches: null })).tag,
    null,
  );
  assert.deepEqual(matchWords(quiet, silent), {
    minor: null,
    tag: null,
    says: 'They didn’t answer. TipMe’s own figures above are complete.',
  });
  assert.equal(matchWords(quiet, null), null);
});

test('payment setup, and only what was read', () => {
  const rows = (m, p) =>
    accountLines(m, p).map(({ title, says, tag }) => [title, says, tag]);
  assert.deepEqual(rows(money(), reading()), [
    ['Collection', 'You collect', null],
    ['Payment account', 'Nigeria. Can pay out', 'Ready'],
    ['Bank', 'GTBank ••0457, saved 3 Dec 2026', 'Approved'],
    ['Name on the bank', 'The same as their legal name', 'Matched'],
  ]);
  assert.deepEqual(rows(money(), silent)[1], [
    'Payment account',
    'Opened',
    'Ready',
  ]);
  assert.deepEqual(
    rows(
      money({
        owner: { collection: 'direct' },
        top: { account: null, bank: null },
      }),
      null,
    ),
    [
      ['Collection', 'Account collects', null],
      ['Payment account', 'Not opened yet', null],
      ['Bank', 'None saved', null],
    ],
  );
});

test('their latest, in and out', () => {
  const row = (r) => latestWords({ amountMinor: '500000', ...r });
  assert.deepEqual(row({ kind: 'tips', method: 'card' }), [
    'Tip by card',
    '500000',
  ]);
  assert.deepEqual(row({ kind: 'tips', method: null }), ['Tip', '500000']);
  assert.deepEqual(
    row({ kind: 'withdrawals', bank: { bankName: 'Opay', last4: '7304' } }),
    ['Withdrawal to Opay ••7304', '-500000'],
  );
  assert.deepEqual(row({ kind: 'refunds', what: 'tip' }), [
    'Refund of a tip',
    '-500000',
  ]);
  assert.deepEqual(row({ kind: 'refunds', what: 'pro' }), [
    'Refund of a Pro month',
    '500000',
  ]);
  assert.deepEqual(
    row({ kind: 'pro', method: 'balance', party: { kind: 'business' } }),
    ['Business Pro, from the TipMe balance', '-500000'],
  );
});

test('the notice at the top, only when the amounts don’t match', () => {
  const at = '2027-01-02T08:45:00Z';
  const reading = (gapMinor, matches) => ({
    checkedAt: at,
    reading: { amountMinor: '1', gapMinor, matches },
  });
  assert.equal(
    mismatchWords(reading('120000', false)),
    'TipMe shows ₦1,200 more than our payment partner.',
  );
  assert.equal(
    mismatchWords(reading('-50000', false)),
    'Our payment partner has ₦500 more than TipMe shows.',
  );
  assert.equal(mismatchWords(reading('0', true)), null);
  assert.equal(mismatchWords(reading(null, null)), null);
  assert.equal(mismatchWords({ checkedAt: at, reading: null }), null);
  assert.equal(mismatchWords(null), null);
  assert.equal(mismatchWords(undefined), null);
});

test('the title and the time beside it say only what has been read', () => {
  const at = '2027-01-02T08:45:00Z';
  const reading = { paysOut: true, country: 'NG', bankCurrency: 'NGN' };
  assert.deepEqual(canWords(money(), undefined, at), {
    title: 'Can they withdraw?',
    read: 'Checking…',
  });
  assert.deepEqual(canWords(money(), { checkedAt: at, reading }, at), {
    title: 'Can they withdraw? Yes',
    read: 'Checked now, 09:45',
  });
  assert.deepEqual(canWords(money(), { checkedAt: at, reading: null }, at), {
    title: 'Can they withdraw? Probably',
    read: 'Couldn’t check just now',
  });
  // With a "no" among TipMe's own records, the answer doesn't wait for the partner.
  const none = money(
    {},
    { pin: { key: 'pin', ok: false, why: 'none', until: null } },
  );
  assert.deepEqual(canWords(none, undefined, at), {
    title: 'Can they withdraw? No',
    read: 'Checking…',
  });
  // No account there: nothing to ask the partner.
  assert.equal(canWords(none, null, at).read, 'Checked now, 09:45');
});
