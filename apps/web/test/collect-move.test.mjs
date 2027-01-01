import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bankToSay,
  moveBlockedWords,
  moveLimitLine,
  moveOffer,
  moveReasons,
  moveScreen,
  olderAccountLine,
  paymentToDo,
} from '../src/lib/collect-move.ts';

// Moving an older account to You collect (board batch 50, owner 1 Jan 2027).

const LIMITS = {
  waitHours: 24,
  allowanceMinor: '5000000',
  firstWithdrawalMinor: '5000000',
  dailyMinor: '20000000',
};
const OFFERED = {
  state: 'offered',
  id: 'move-1',
  lastDay: '2027-01-15',
  takingTips: true,
  blocked: null,
  limits: LIMITS,
};

test('the wait and the limits are the settings in force, in one line', () => {
  assert.equal(
    moveLimitLine(LIMITS),
    'New tips arrive after 24 hours, and the first ₦50,000 straight away. Withdraw up to ₦50,000 the first time, then ₦200,000 a day.',
  );
  assert.equal(
    moveLimitLine({ ...LIMITS, waitHours: 1, allowanceMinor: '0' }),
    'New tips arrive after 1 hour. Withdraw up to ₦50,000 the first time, then ₦200,000 a day.',
  );
  assert.equal(
    moveLimitLine({ ...LIMITS, waitHours: 0 }),
    'New tips arrive straight away. Withdraw up to ₦50,000 the first time, then ₦200,000 a day.',
  );
});

test('someone nobody can tip is never told their supporters are sent elsewhere', () => {
  assert.deepEqual(
    moveReasons(true).map(({ title }) => title),
    ['Easier to tip you', 'Your page keeps taking tips', 'Nothing to redo'],
  );
  assert.match(moveReasons(true)[0].body, /no longer sent to another site/);
  const stuck = moveReasons(false)
    .map(({ title, body }) => `${title} ${body}`)
    .join(' ');
  assert.doesNotMatch(stuck, /another site|keeps taking/);
  assert.match(stuck, /Nobody can tip you yet/);
});

test('Home offers it once, until it is put away', () => {
  assert.deepEqual(moveOffer(OFFERED, null), {
    id: 'move-1',
    takingTips: true,
    title: 'Let supporters pay right on your page',
    body: 'It’s the easier way to get tipped.',
  });
  assert.equal(moveOffer(OFFERED, 'move-1'), null);
  // A new offer is a new question.
  assert.equal(moveOffer(OFFERED, 'move-0')?.id, 'move-1');
  assert.equal(
    moveOffer({ ...OFFERED, takingTips: false }, null)?.title,
    'Start taking tips on your page',
  );
  assert.equal(
    moveOffer({ ...OFFERED, blocked: 'PAYOUT_IN_PROGRESS' }, null),
    null,
  );
  for (const state of ['none', 'ended'])
    assert.equal(moveOffer({ state }, null), null);
  assert.equal(moveOffer(null, null), null);
});

test('the payment step leads to the offer while nobody can tip them', () => {
  const today = { id: 'finish_payments', title: 'Confirm who you are' };
  assert.equal(paymentToDo(today, null), today);
  assert.equal(paymentToDo(today, OFFERED), today);
  assert.equal(
    paymentToDo(today, {
      ...OFFERED,
      takingTips: false,
      blocked: 'PAGE_SUSPENDED',
    }),
    today,
  );
  assert.equal(
    paymentToDo(today, { ...OFFERED, takingTips: false }).action.href,
    '/dashboard/collecting',
  );
});

test('Home says nothing of the older account’s bank while the offer asks for one', () => {
  const blocked = { ...OFFERED, takingTips: false };
  for (const bank of ['missing', 'checking', 'ready', null]) {
    assert.equal(bankToSay(bank, blocked), null);
    assert.equal(bankToSay(bank, OFFERED), bank);
    assert.equal(bankToSay(bank, null), bank);
    assert.equal(
      bankToSay(bank, { ...blocked, blocked: 'PAGE_SUSPENDED' }),
      bank,
    );
  }
});

test('which screen shows', () => {
  assert.equal(moveScreen(null, false), 'loading');
  assert.equal(moveScreen({ state: 'none' }, false), 'none');
  assert.equal(moveScreen({ state: 'ended' }, true), 'ended');
  assert.equal(moveScreen(OFFERED, false), 'offer');
  assert.equal(moveScreen(OFFERED, true), 'form');
  assert.equal(
    moveScreen({ ...OFFERED, blocked: 'COLLECT_MOVE_ENDED' }, true),
    'ended',
  );
  // It stops while they type: said, instead of a form that can't be sent.
  assert.equal(
    moveScreen({ ...OFFERED, blocked: 'PAYOUT_IN_PROGRESS' }, true),
    'blocked',
  );
  assert.equal(
    moveScreen({ state: 'done', at: '2027-01-02T10:00:00.000Z' }, false),
    'moved',
  );
});

test('why it can’t be done yet, and what to do', () => {
  assert.deepEqual(moveBlockedWords('PAYOUT_IN_PROGRESS'), {
    body: 'You have a withdrawal on its way. Come back once it has landed.',
    action: { label: 'See my withdrawals', href: '/dashboard/withdraw' },
  });
  assert.equal(
    moveBlockedWords('EMAIL_VERIFICATION_REQUIRED').action.href,
    '/dashboard/settings#contact',
  );
  for (const code of ['HAS_BALANCE', 'WITHDRAWAL_HOLD', 'ANYTHING_NEW']) {
    const words = moveBlockedWords(code);
    assert.match(words.body, /Your page works as it did\.$/);
    assert.equal(words.action.href, '/dashboard');
  }
});

test('what staff read beside each person', () => {
  const row = {
    profileId: 'p',
    handle: 'halima',
    name: 'Halima Sani',
    takingTips: true,
    blocked: null,
    offer: null,
    waiting: null,
  };
  assert.deepEqual(olderAccountLine(row), { kind: 'can', text: 'Can move' });
  assert.deepEqual(olderAccountLine({ ...row, takingTips: false }), {
    kind: 'can',
    text: 'Can move. Nobody can tip them yet',
  });
  assert.deepEqual(
    olderAccountLine({
      ...row,
      offer: {
        id: 'm',
        offeredAt: '2026-12-31T23:30:00.000Z',
        lastDay: '2027-01-15',
      },
    }),
    { kind: 'offered', text: 'Offered 1 January, ends 15 January' },
  );
  assert.deepEqual(
    olderAccountLine({
      ...row,
      waiting: { requestId: 'r', askedAt: '2027-01-01T09:00:00.000Z' },
    }),
    { kind: 'waiting', text: 'Waiting for a second person' },
  );
  assert.deepEqual(
    olderAccountLine({ ...row, blocked: 'PAYOUT_IN_PROGRESS' }),
    { kind: 'not_now', text: 'Not now: a withdrawal is on its way' },
  );
});
