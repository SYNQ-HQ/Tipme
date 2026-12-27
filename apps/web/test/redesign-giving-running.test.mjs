import assert from 'node:assert/strict';
import test from 'node:test';
import { GIVING_AUDIT_ACTIONS, GIVING_REPORT_KINDS } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { GIVING_FREE_ADMIN_LIMIT, GIVING_PRO_RANGE_DAYS } from '@tipme/domain';
import { planRefusal } from '../src/lib/giving/pro-plan.ts';
import {
  LOG_WORDS,
  PLAN_PERKS,
  REPORT_WORDS,
  buyWords,
  keptLongest,
  landed,
  logDays,
  logLine,
  paidUntil,
  planLine,
  planNeeds,
  planUse,
  refusalWords,
  reportDates,
} from '../src/lib/redesign-giving-running.ts';

// Reports, What changed and Plan (batch 10, approved 27 Dec 2026).

test('a report’s dates are always said in full, for a page that may be printed next year', () => {
  assert.equal(
    reportDates({ from: '2026-12-01', to: '2026-12-27' }),
    '1 to 27 December 2026',
  );
  assert.equal(
    reportDates({ from: '2026-09-28', to: '2026-12-27' }),
    '28 September to 27 December 2026',
  );
  assert.equal(
    reportDates({ from: '2025-12-14', to: '2026-01-03' }),
    '14 December 2025 to 3 January 2026',
  );
  assert.equal(
    reportDates({ from: '2026-12-27', to: '2026-12-27' }),
    '27 December 2026',
  );
});

test('every report and every change has its own plain words', () => {
  for (const kind of GIVING_REPORT_KINDS) {
    assert.ok(REPORT_WORDS[kind].title, kind);
    assert.ok(REPORT_WORDS[kind].small, kind);
  }
  const said = GIVING_AUDIT_ACTIONS.map((action) => LOG_WORDS[action]);
  for (const [i, words] of said.entries()) {
    assert.ok(words, GIVING_AUDIT_ACTIONS[i]);
    assert.doesNotMatch(words, /categor|audit|settlement|!/i);
  }
  assert.equal(new Set(said).size, said.length);
  // The log doesn't say which way TipMe decided, so neither do the words.
  assert.doesNotMatch(LOG_WORDS['verification.decided'], /verified/i);
});

test('changes sit under their Lagos day, each with who and when', () => {
  const row = (id, at, who) => ({
    id,
    at,
    action: 'look.change',
    you: false,
    actor: null,
    subjectId: null,
    ...who,
  });
  const rows = [
    // Just past midnight in Lagos is still the day before in UTC.
    row('a', '2026-12-26T23:05:00.000Z', { you: true, actor: 'Adaeze Okon' }),
    row('b', '2026-12-26T16:32:00.000Z', { actor: 'Chioma Eze' }),
    row('c', '2026-12-22T10:03:00.000Z'),
    row('d', '2025-12-22T10:03:00.000Z'),
  ];
  const days = logDays(rows, '2026-12-27');
  assert.deepEqual(
    days.map(({ title, rows: its }) => [title, its.map(({ id }) => id)]),
    [
      ['Today', ['a']],
      ['Yesterday', ['b']],
      ['22 December', ['c']],
      ['22 December 2025', ['d']],
    ],
  );
  assert.deepEqual(rows.map(logLine), [
    'You, 00:05',
    'Chioma Eze, 17:32',
    'TipMe, 11:03',
    'TipMe, 11:03',
  ]);
});

const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const FREE = {
  plan: 'free',
  priceMinor: '550000',
  period: null,
  next: null,
  openPurchase: null,
  lapsedAt: null,
  billingOn: true,
};
const PRO = {
  ...FREE,
  plan: 'pro',
  period: {
    startsAt: '2026-12-14T09:00:00.000Z',
    endsAt: '2027-01-14T09:00:00.000Z',
    graceEndsAt: '2027-01-28T09:00:00.000Z',
    status: 'ACTIVE',
  },
};
const GRACE = {
  ...PRO,
  period: {
    startsAt: '2026-11-20T09:00:00.000Z',
    endsAt: '2026-12-20T09:00:00.000Z',
    graceEndsAt: '2027-01-03T09:00:00.000Z',
    status: 'GRACE',
  },
};

test('the plan says what it is, until when, and what happens then', () => {
  const line = (state, paused = null) => planLine(state, paused, NOW);
  assert.equal(line(FREE), 'For one place and a small team.');
  assert.equal(
    line(PRO),
    'Paid until 14 January 2027. If you don’t renew, everything keeps working until 28 January.',
  );
  assert.equal(
    line({
      ...PRO,
      next: {
        startsAt: PRO.period.endsAt,
        endsAt: '2027-02-14T09:00:00.000Z',
      },
    }),
    'Paid until 14 January 2027. The next month is paid too, until 14 February.',
  );
  assert.equal(
    line(GRACE),
    'Your month ended on 20 December. Everything keeps working until 3 January 2027. Renew by then to keep it.',
  );
  // On Pro with no month of its own to name.
  assert.equal(line({ ...PRO, period: null }), '');
});

test('after Giving Pro ended, what is put away is said with its own numbers', () => {
  const lapsed = { ...FREE, lapsedAt: '2026-12-20T09:00:00.000Z' };
  const line = (paused) => planLine(lapsed, paused, NOW);
  assert.equal(
    line({ categories: 2, admins: 2 }),
    'Giving Pro ended on 20 December. 2 purposes are put away and 2 people can’t get in. Renew and everything comes back as it was.',
  );
  assert.equal(
    line({ categories: 1, admins: 0 }),
    'Giving Pro ended on 20 December. 1 purpose is put away. Renew and everything comes back as it was.',
  );
  assert.equal(
    line({ categories: 0, admins: 1 }),
    'Giving Pro ended on 20 December. 1 person can’t get in. Renew and everything comes back as it was.',
  );
  // Nothing put away, or it didn't load: no number is made up.
  for (const none of [null, { categories: 0, admins: 0 }])
    assert.equal(
      line(none),
      'Giving Pro ended on 20 December. Renew and everything comes back as it was.',
    );
});

test('the plan needs the owner in its last days and after it ended, not before', () => {
  assert.equal(planNeeds(FREE, NOW), false);
  assert.equal(planNeeds(PRO, NOW), false);
  assert.equal(planNeeds(GRACE, NOW), true);
  assert.equal(
    planNeeds({ ...FREE, lapsedAt: '2026-12-20T09:00:00.000Z' }, NOW),
    true,
  );
  // Paid again, and waiting to land.
  assert.equal(
    planNeeds({ ...GRACE, openPurchase: { status: 'PENDING' } }, NOW),
    false,
  );
});

test('how much of the plan is used: Free’s limits, and no more than its limit', () => {
  const seat = (role, paused) => ({ role, ...(paused && { paused }) });
  const team = [seat('owner'), seat('hq_admin'), seat('finance', true)];
  assert.deepEqual(planUse('free', 5, team), [
    { label: 'Purposes showing', used: 5, limit: 6 },
    { label: 'People besides you', used: 1, limit: 1 },
  ]);
  assert.deepEqual(planUse('pro', 9, team), [
    { label: 'Purposes showing', used: 9, limit: null },
    { label: 'People besides you', used: 1, limit: 25 },
  ]);
  assert.equal(planUse('free', 8, team)[0].used, 6);
  // Not read yet: nothing is made up.
  assert.deepEqual(
    planUse('free', null, null).map(({ used }) => used),
    [null, null],
  );
});

test('what Giving Pro adds has the real limits, and no fee the server didn’t send', () => {
  const said = PLAN_PERKS.map(({ title, small }) => `${title}. ${small}`);
  assert.ok(said.some((words) => words.includes('Free shows 6')));
  assert.ok(said.some((words) => words.startsWith('25 people,')));
  assert.ok(said.some((words) => words.includes('92 days')));
  assert.doesNotMatch(said.join(' '), /fee|%|₦/);
});

test('why it can’t be bought or renewed yet', () => {
  const org = (status) => ({ name: 'Bright Steps', status });
  assert.equal(
    buyWords('free', org('pending')),
    'You can get it once TipMe verifies you.',
  );
  assert.equal(
    buyWords('free', org('suspended')),
    'You can get it once Bright Steps is back on.',
  );
  assert.equal(
    buyWords('pro', org('suspended')),
    'You can renew once Bright Steps is back on.',
  );
  assert.equal(
    buyWords('pro', org('verified')),
    'You can’t renew it yet: it isn’t on sale right now.',
  );
});

test('a refusal keeps its own words; the two drawn ones are shorter', () => {
  const said = (code) => refusalWords(planRefusal(code));
  assert.equal(
    said('PRO_PRICE_CHANGED'),
    'The price has changed. This is the new one.',
  );
  assert.equal(
    said('PRO_CHECKOUT_UNAVAILABLE'),
    'We can’t take this payment right now. Try again in a few minutes.',
  );
  for (const code of [
    'GIVING_PRO_NOT_FOR_SALE',
    'GIVING_NOT_VERIFIED',
    'PRO_PURCHASE_OPEN',
    'PRO_PAYMENT_IN_REVIEW',
    'NETWORK',
    'SOMETHING_ELSE',
  ])
    assert.equal(said(code), planRefusal(code), code);
  assert.equal(refusalWords(''), '');
  assert.equal(
    planRefusal('PRO_ALREADY_RENEWED'),
    GIVING_COPY.setup.plan.alreadyRenewed,
  );
});

test('the HQ admin here longest is the one who stays when nobody is chosen', () => {
  const admin = (adminId, joinedAt) => ({ adminId, name: adminId, joinedAt });
  assert.equal(
    keptLongest([
      admin('b', '2026-05-01T00:00:00Z'),
      admin('a', '2025-05-01T00:00:00Z'),
    ]),
    'a',
  );
  assert.equal(keptLongest([]), null);
});

test('a payment landed only when more time is paid for than when the wait began', () => {
  const state = (period, next = null) => ({
    period: period && { endsAt: period },
    next: next && { endsAt: next },
  });
  const jan = '2027-01-14T10:00:00.000Z';
  const feb = '2027-02-13T10:00:00.000Z';
  assert.equal(paidUntil(state(null)), null);
  assert.equal(paidUntil(state(jan)), jan);
  assert.equal(paidUntil(state(jan, feb)), feb);
  // Bought on Free, and a month renewed.
  assert.equal(landed(null, state(jan)), true);
  assert.equal(landed(jan, state(jan, feb)), true);
  assert.equal(landed(jan, state(feb)), true);
  // Closed without being paid.
  assert.equal(landed(null, state(null)), false);
  assert.equal(landed(jan, state(jan)), false);
});

test('the limits written as words are still the domain’s', () => {
  // "you and one more", and "up to three years": change the words with these.
  assert.equal(GIVING_FREE_ADMIN_LIMIT, 1);
  assert.equal(GIVING_PRO_RANGE_DAYS, 3 * 365 + 1);
});
