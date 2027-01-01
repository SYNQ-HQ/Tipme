import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountantProblem,
  accountantRow,
  nextReportDay,
  monthDay,
  reportHub,
  reportStaff,
  reportTips,
  staffHidden,
} from '../src/lib/redesign-reports.ts';

const n = (count) => ({ n: count });
const person = (shownName, tips, before = n(1)) => ({
  memberId: `${shownName}-${Math.random()}`,
  shownName,
  tips,
  before,
});
const place = (name, people, over = {}) => ({
  locationId: name,
  name,
  people,
  peopleHidden: false,
  ...over,
});

test('a count in words, never a number under 3', () => {
  assert.equal(reportTips(n(0)), 'No tips');
  assert.equal(reportTips(n(182)), '182 tips');
  assert.equal(reportTips(n(1234)), '1,234 tips');
  assert.equal(reportTips({ fewerThan: 3 }), 'Fewer than 3 tips');
});

test('the list on a phone says what is there to open', () => {
  assert.equal(reportHub({ plan: 'free', answer: null }), 'With Business Pro');
  assert.equal(reportHub({ plan: 'pro', answer: null }), '');
  assert.equal(
    reportHub({
      plan: 'pro',
      answer: { emailMe: true, report: { to: '2026-11' } },
    }),
    'November is ready',
  );
  assert.equal(
    reportHub({
      plan: 'pro',
      answer: {
        emailMe: true,
        report: null,
        first: { on: '2027-01-01', month: '2026-12' },
      },
    }),
    'First one on 1 January',
  );
  assert.equal(monthDay('2027-01-01'), '1 January');
});

test('staff at every place in one list, most tips first; a place only where a name repeats', () => {
  const rows = reportStaff([
    place('Yaba', [
      person('Ime', n(48), n(40)),
      person('Blessing', { fewerThan: 3 }, { hidden: true }),
    ]),
    place('Ikeja', [
      person('Tunde', n(50), null),
      person('Ime', { hidden: true }, n(4)),
    ]),
  ]);
  assert.deepEqual(
    rows.map(({ name, place, now, before }) => [name, place, now, before]),
    [
      ['Tunde', null, '50', null],
      ['Ime', 'Yaba', '48', '40'],
      ['Blessing', null, 'Under 3', 'Hidden'],
      ['Ime', 'Ikeja', 'Hidden', '4'],
    ],
  );
});

test('a place whose people can’t be listed is said', () => {
  const at = (...names) =>
    names.map((name) => place(name, [], { peopleHidden: true }));
  const rest = place('Yaba', [person('Ime', n(5))]);
  assert.equal(staffHidden([rest]), null);
  assert.equal(
    staffHidden([rest, ...at('Ikeja')]),
    'So few people were tipped at Ikeja that only its total shows, to keep their tips private.',
  );
  assert.equal(
    staffHidden([rest, ...at('Ikeja', 'Ikoyi', 'Lekki')]),
    'So few people were tipped at 3 places that only their totals show, to keep their tips private.',
  );
  assert.equal(
    staffHidden(at('Ikeja')),
    'So few people were tipped that only the total shows, to keep their tips private.',
  );
});

// The business's accountant (ADR-0028).
test('an accountant who was just added is told the day of the next report', () => {
  assert.equal(nextReportDay({ report: { to: '2026-11' } }), '1 January');
  assert.equal(nextReportDay({ report: { to: '2026-12' } }), '1 February');
  assert.equal(
    nextReportDay({
      report: null,
      first: { on: '2027-01-01', month: '2026-12' },
    }),
    '1 January',
  );
  // Not read yet.
  assert.equal(nextReportDay(null), 'the 1st');
});

test('the accountant’s row says who it is, and when they stopped the emails', () => {
  assert.deepEqual(accountantRow(null), {
    title: 'Add your accountant',
    now: 'They get each report, and nothing else',
  });
  const email = 'accounts@okonbooks.example';
  assert.deepEqual(accountantRow({ email, stopped: false }), {
    title: 'Your accountant',
    now: email,
  });
  assert.equal(
    accountantRow({ email, stopped: true }).now,
    `${email}. They turned the emails off`,
  );
});

test('what went wrong with an accountant’s code or file is said so they can act on it', () => {
  const wrong =
    'That code isn’t right or has expired. Check it, or get a new one.';
  assert.equal(accountantProblem({ code: 'CODE_INVALID' }), wrong);
  assert.equal(accountantProblem({ code: 'CODE_EXPIRED' }), wrong);
  assert.match(
    accountantProblem({ code: 'SIGN_IN_LOCKED', retryAfterSeconds: 600 }),
    /^Too many wrong codes\. .*10 minutes\.$/,
  );
  assert.match(
    accountantProblem({ code: 'TOO_MANY_CODES', retryAfterSeconds: 1200 }),
    /Use the newest email, or try again in 20 minutes/,
  );
  assert.match(accountantProblem({ code: 'RATE_LIMITED' }), /a few minutes/);
  assert.match(accountantProblem({ code: 'NETWORK' }), /try again/i);
});
