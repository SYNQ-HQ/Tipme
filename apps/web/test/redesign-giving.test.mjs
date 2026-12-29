import assert from 'node:assert/strict';
import test from 'node:test';
import {
  givingHubLines,
  givingNotice,
  givingPartOf,
  givingPartsFor,
  roleLine,
  setupSteps,
} from '../src/lib/redesign-giving.ts';

test('every link that led to a section of today’s page opens the part that has it now', () => {
  for (const [hash, part] of Object.entries({
    '#overview': 'given',
    '#categories': 'cats',
    '#branches': 'branches',
    '#admins': 'people',
    '#codes': 'codes',
    '#bank': 'money',
    '#settlement': 'money',
    '#plan': 'plan',
    '#verification': 'details',
    '#profile': 'details',
    '#look': 'details',
    '#route': 'details',
    '#settings': 'details',
    '#given': 'given',
    '#money': 'money',
    '#details': 'details',
  }))
    assert.equal(givingPartOf(hash), part, hash);
  for (const hash of ['', '#main', '#join=ABCDEFGH23456723', '#constructor'])
    assert.equal(givingPartOf(hash), null, hash);
});

const ids = (role) => givingPartsFor(role).map((part) => part.id);

test('each person sees the parts their role may use, as today', () => {
  assert.deepEqual(ids('owner'), [
    'given',
    'gifts',
    'money',
    'cats',
    'branches',
    'codes',
    'people',
    'reports',
    'log',
    'plan',
    'details',
  ]);
  // Verification and the plan are the owner's.
  assert.deepEqual(
    ids('hq_admin'),
    ids('owner').filter((id) => id !== 'plan'),
  );
  assert.deepEqual(ids('branch_admin'), [
    'given',
    'gifts',
    'money',
    'cats',
    'codes',
    'reports',
  ]);
  assert.deepEqual(ids('finance'), [
    'given',
    'gifts',
    'money',
    'reports',
    'log',
  ]);
  // As drawn and approved: Money is not a Viewer's.
  assert.deepEqual(ids('viewer'), ['given', 'gifts', 'reports', 'log']);
});

test('the role is said to everyone but the owner', () => {
  assert.equal(roleLine('owner'), null);
  assert.equal(roleLine('hq_admin'), 'HQ admin');
  assert.equal(roleLine('branch_admin'), 'Branch admin');
  assert.equal(roleLine('finance'), 'Finance');
  assert.equal(roleLine('viewer'), 'Viewer');
});

const standing = (over = {}) => ({
  status: 'verified',
  verification: 'submitted',
  role: 'owner',
  bank: { nameCheck: 'matched' },
  gifts: true,
  taking: true,
  ...over,
});

test('one notice at a time: what stands in the way of taking gifts', () => {
  assert.equal(givingNotice(standing()), null);
  assert.equal(givingNotice(standing({ status: 'suspended' })), 'paused');
  const pending = (over) =>
    givingNotice(standing({ status: 'pending', bank: undefined, ...over }));
  assert.equal(pending({ verification: 'not_started' }), 'setup');
  assert.equal(pending({ verification: 'draft' }), 'setup');
  assert.equal(pending({ verification: 'submitted' }), 'checking');
  assert.equal(pending({ verification: 'more_needed' }), 'more');
  assert.equal(givingNotice(standing({ bank: null })), 'bank');
});

test('setting up is said only to those who can do something about it', () => {
  const pending = { status: 'pending', verification: 'draft', bank: undefined };
  for (const role of ['branch_admin', 'finance', 'viewer'])
    assert.equal(givingNotice(standing({ ...pending, role })), null, role);
  assert.equal(
    givingNotice(standing({ ...pending, role: 'hq_admin' })),
    'setup',
  );
  // Only the owner can add the bank.
  assert.equal(givingNotice(standing({ bank: null, role: 'hq_admin' })), null);
  // A pause is for everyone.
  assert.equal(
    givingNotice(standing({ status: 'suspended', role: 'viewer' })),
    'paused',
  );
});

test('“You can take gifts now” is said only when the giving page takes them, and nobody has given', () => {
  // The bank's own checks hold withdrawals, not gifts: the giving page is the one that knows.
  assert.equal(
    givingNotice(standing({ gifts: false, bank: { nameCheck: 'review' } })),
    'fresh',
  );
  assert.equal(givingNotice(standing({ gifts: false })), 'fresh');
  assert.equal(givingNotice(standing({ gifts: null })), null);
  // Payments on hold, or an account that isn't ready: the page says so, and so must this.
  for (const taking of [false, null])
    assert.equal(givingNotice(standing({ gifts: false, taking })), null);
  assert.equal(givingNotice(standing({ gifts: false, bank: undefined })), null);
  assert.equal(givingNotice(standing({ gifts: false, role: 'finance' })), null);
});

test('the four steps before gifts say which one is next', () => {
  const states = (verification) =>
    setupSteps(verification).map(({ id, state }) => `${id}:${state}`);
  assert.deepEqual(states('not_started'), [
    'purposes:done',
    'send:now',
    'check:later',
    'bank:later',
  ]);
  assert.deepEqual(states('submitted'), [
    'purposes:done',
    'send:done',
    'check:now',
    'bank:later',
  ]);
});

test('the lines under each part: an unread number is left out, never guessed', () => {
  const lines = givingHubLines({
    plan: 'free',
    branchesOn: false,
    showing: null,
    people: null,
    gifts: null,
  });
  assert.equal(lines.people, '');
  assert.equal(lines.cats, '');
  assert.equal(lines.gifts, '');
  assert.equal(lines.branches, 'Part of Giving Pro');
  // Opening it says so, so the list says it first (28 Dec 2026).
  assert.equal(lines.reports, 'Part of Giving Pro');
  assert.equal(lines.plan, 'Giving Free');
  const pro = givingHubLines({
    plan: 'pro',
    branchesOn: true,
    showing: 5,
    people: 3,
    gifts: false,
  });
  assert.equal(pro.cats, '5 showing');
  assert.equal(pro.people, '3 people');
  assert.equal(pro.gifts, 'None yet');
  assert.equal(pro.branches, 'Your places');
  assert.equal(pro.reports, 'Any dates, to print or save');
  assert.equal(pro.plan, 'Giving Pro');
  const one = givingHubLines({
    plan: 'pro',
    branchesOn: false,
    showing: 1,
    people: 1,
    gifts: true,
  });
  assert.equal(one.branches, 'Off');
  assert.equal(one.people, 'Only you');
});

test('while TipMe checks the bank’s name and the page takes no gifts, that is said', () => {
  const review = { nameCheck: 'review' };
  for (const gifts of [null, false, true])
    assert.equal(
      givingNotice(standing({ bank: review, taking: false, gifts })),
      'naming',
    );
  // Taking gifts all the same, or not known yet: nothing stands in the way.
  assert.equal(
    givingNotice(standing({ bank: review, taking: true, gifts: true })),
    null,
  );
  assert.equal(
    givingNotice(standing({ bank: review, taking: null, gifts: true })),
    null,
  );
  // A bank that is fine explains nothing about a page that takes no gifts.
  assert.equal(
    givingNotice(
      standing({ bank: { nameCheck: 'matched' }, taking: false, gifts: true }),
    ),
    null,
  );
});
