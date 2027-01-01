import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  directBank,
  homeActions,
  homeLine,
  homeNotices,
  newestNote,
  setupRows,
} from '../src/lib/redesign-home.ts';

// The redesigned Home's choices (approved on the review board, 24 Dec 2026).

const zero = {
  availableMinor: '0',
  confirmingMinor: '0',
  keptMinor: '0',
  onItsWayMinor: '0',
  refundHeldMinor: '0',
  disputeHeldMinor: '0',
  refundReservedMinor: '0',
  arrivingReadyAt: null,
  today: '0',
};
const part = (key, minor) => ({ key, label: key, minor });
const line = (over = {}) =>
  homeLine({
    summary: { ...zero, availableMinor: '4850000' },
    money: { totalMinor: '4850000', readyMinor: '4850000', parts: [] },
    withdrawals: [],
    needsCheck: false,
    bank: 'ready',
    failedShown: false,
    ...over,
  });
const out = (state, over = {}) => ({
  id: 'w1',
  at: '2026-12-24T09:00:00Z',
  amountMinor: '1995000',
  state,
  ...over,
});

const act = (over = {}) => {
  const { main, rest } = homeActions({
    first: false,
    pageOffline: false,
    bank: 'ready',
    withdrawable: true,
    needsCheck: false,
    ...over,
  });
  return [main, ...rest].join(' ');
};

test('one main action: withdraw when something can go, else share, or the bank that is missing', () => {
  assert.equal(act(), 'withdraw share qr page');
  assert.equal(act({ withdrawable: false }), 'share withdraw qr page');
  assert.equal(
    act({ bank: 'missing', withdrawable: false }),
    'bank share qr page',
  );
  assert.equal(
    act({ withdrawable: false, needsCheck: true }),
    'withdraw share qr page',
  );
});

test('a new page is asked to share, and an offline one to go live, never to share', () => {
  assert.equal(
    act({ first: true, bank: 'missing', withdrawable: false }),
    'share qr page bank',
  );
  assert.equal(
    act({ first: true, withdrawable: false }),
    'share qr page withdraw',
  );
  assert.equal(
    act({
      first: true,
      pageOffline: true,
      bank: 'missing',
      withdrawable: false,
    }),
    'live qr page bank',
  );
  for (const withdrawable of [true, false])
    assert.equal(act({ pageOffline: true, withdrawable }), 'withdraw qr page');
});

test('the line under the balance says the one thing that matters most', () => {
  assert.deepEqual(line({ failedShown: true }), null);
  assert.deepEqual(line({ needsCheck: true }), { kind: 'check-again' });
  assert.deepEqual(line({ withdrawals: [out('processing')] }), {
    kind: 'way',
    minor: '1995000',
    id: 'w1',
  });
  assert.deepEqual(line({ withdrawals: [out('requested')] }), {
    kind: 'leaving',
    minor: '1995000',
    id: 'w1',
  });
  assert.deepEqual(line({ withdrawals: [out('in_review')] }), {
    kind: 'review',
    minor: '1995000',
    id: 'w1',
  });
  // Only what is still moving: a finished one says nothing.
  assert.equal(line({ withdrawals: [out('sent')] }).kind, 'ready');
  assert.deepEqual(line({ summary: { ...zero, confirmingMinor: '200000' } }), {
    kind: 'tip-checking',
    minor: '200000',
  });
  assert.deepEqual(line({ bank: 'checking' }), { kind: 'bank-checking' });
  assert.deepEqual(
    line({ bank: 'missing', summary: { ...zero, keptMinor: '100' } }),
    { kind: 'kept' },
  );
});

test('ready money: all of it, part of it, or part with the time the rest is ready', () => {
  assert.deepEqual(line(), { kind: 'ready', todayMinor: null });
  assert.deepEqual(
    line({
      summary: { ...zero, availableMinor: '4850000', today: '190000' },
    }),
    { kind: 'ready', todayMinor: '190000' },
  );
  const partly = {
    totalMinor: '4850000',
    readyMinor: '4000000',
    parts: [part('ready', '4000000'), part('on_hold', '850000')],
  };
  assert.deepEqual(line({ money: partly }), {
    kind: 'part',
    minor: '4000000',
    restAt: null,
  });
  const at = '2026-12-25T13:22:00Z';
  const waiting = {
    summary: { ...zero, onItsWayMinor: '850000', arrivingReadyAt: at },
    money: {
      totalMinor: '4850000',
      readyMinor: '4000000',
      readyByLine: 'Ready to withdraw by 25 Dec, 14:22',
      parts: [part('arriving', '850000'), part('ready', '4000000')],
    },
  };
  assert.deepEqual(line(waiting), {
    kind: 'part',
    minor: '4000000',
    restAt: at,
  });
  // Something is also on hold: "the rest" would promise that too.
  assert.equal(
    line({
      ...waiting,
      money: {
        ...waiting.money,
        parts: [...waiting.money.parts, part('on_hold', '1')],
      },
    }).restAt,
    null,
  );
});

test('nothing ready, nothing there, and what can go not known: never a guess', () => {
  assert.deepEqual(
    line({ money: { totalMinor: '4850000', readyMinor: null, parts: [] } }),
    null,
  );
  assert.deepEqual(
    line({
      money: {
        totalMinor: '4850000',
        readyLine: 'Nothing ready to withdraw yet',
        readyMinor: null,
        parts: [],
      },
    }),
    { kind: 'none-ready', at: null },
  );
  const empty = { totalMinor: '0', readyMinor: null, parts: [] };
  assert.deepEqual(line({ summary: zero, money: empty }), {
    kind: 'empty',
    withdrawn: false,
  });
  assert.deepEqual(
    line({ summary: zero, money: empty, withdrawals: [out('sent')] }),
    { kind: 'empty', withdrawn: true },
  );
});

const attention = (...ids) =>
  ids.map((id) => ({
    id,
    title: id,
    body: `${id} body`,
    action: { href: `/${id}`, label: id },
    navHref: '/dashboard/settings',
  }));
const now = new Date('2026-12-24T12:00:00Z');
const notices = (over = {}) =>
  homeNotices({
    withdrawals: [],
    attention: [],
    first: false,
    now,
    disputeHeldMinor: '0',
    pauseOn: null,
    ...over,
  });
const ids = (list) => list.map((n) => n.id).join(' ');

test('notices come most serious first, and none is lost', () => {
  assert.equal(
    ids(
      notices({
        withdrawals: [out('failed')],
        attention: attention(
          'finish_payments',
          'page_offline',
          'add_recovery_email',
        ),
        disputeHeldMinor: '500',
      }),
    ),
    'failed finish_payments page_offline dispute',
  );
});

test('a failed withdrawal is said while it is the newest, for a week', () => {
  assert.equal(ids(notices({ withdrawals: [out('sent'), out('failed')] })), '');
  assert.equal(
    ids(
      notices({ withdrawals: [out('failed', { at: '2026-12-10T09:00:00Z' })] }),
    ),
    '',
  );
  // A reversed one is never said to be back in the balance.
  assert.equal(ids(notices({ withdrawals: [out('reversed')] })), '');
});

test('the missing bank is a notice only when it stops tips or has a date', () => {
  const add = attention('add_bank');
  assert.equal(ids(notices({ attention: add })), '');
  const dated = notices({
    attention: add,
    pauseOn: '2026-12-31T09:00:00Z',
  });
  assert.equal(dated[0].title, 'Add your bank account by 31 Dec');
  const paused = notices({
    attention: [{ ...add[0], paused: true }],
    pauseOn: '2026-12-20T09:00:00Z',
  });
  assert.equal(paused[0].title, 'Your page has paused tips');
});

test('on a new page the setup list says what the list covers', () => {
  assert.equal(
    ids(
      notices({
        first: true,
        attention: attention('page_offline', 'finish_payments'),
      }),
    ),
    '',
  );
});

const rows = (over = {}) =>
  setupRows({
    profile: {
      handle: 'ada',
      displayName: 'Ada O',
      avatarPath: null,
      plan: 'free',
      role: null,
      bio: null,
      pageState: 'live',
      suspended: false,
      afterReset: null,
    },
    kind: 'first-day',
    bank: 'missing',
    bankHref: '/dashboard/withdraw',
    payments: null,
    ...over,
  });

test('the first day’s list, as the board draws it', () => {
  assert.deepEqual(
    rows().map((r) => [r.id, r.done]),
    [
      ['share', false],
      ['bank', false],
      ['about', false],
      ['print', false],
    ],
  );
  const profile = {
    handle: 'ada',
    displayName: 'Ada O',
    role: 'Baker',
    pageState: 'not_live',
    suspended: false,
  };
  // An offline page: go live first, and nothing asks to share a link nobody can tip on.
  assert.deepEqual(
    rows({ profile, bank: 'ready' }).map((r) => [r.id, r.done]),
    [
      ['live', false],
      ['bank', true],
      ['about', true],
      ['print', false],
    ],
  );
});

test('payments still to set up lead the list; nothing is said while unknown', () => {
  const todo = attention('finish_payments')[0];
  assert.equal(rows({ payments: todo })[0].id, 'payments');
  assert.equal(rows({ payments: 'later' }).at(-1).id, 'payments');
  assert.ok(!rows({ bank: null }).some((r) => r.id === 'bank'));
});

test('after a reset: the page’s own steps, payments, then going live', () => {
  const list = rows({
    kind: 'reset',
    payments: attention('finish_payments')[0],
    profile: {
      handle: 'ada',
      displayName: 'ada',
      avatarPath: null,
      plan: 'free',
      pageState: 'not_live',
      suspended: false,
      afterReset: { freeRename: true },
    },
  });
  assert.equal(
    list.map((r) => r.id).join(' '),
    'name username photo payments live',
  );
});

test('the newest note that may be shown leads; a hidden one is passed over', () => {
  const tip = (tipId, note, state = 'paid') => ({ tipId, note, state });
  assert.equal(
    newestNote([tip('a', null), tip('b', 'Hi'), tip('c', 'Old')])?.tipId,
    'b',
  );
  assert.equal(newestNote([tip('a', '  '), tip('b', null)]), null);
  assert.equal(newestNote(null), null);
});

// "Add your bank: Done" showed for every answer but "no bank" (28 Dec 2026).
test('a direct page’s bank counts as added only when the answer says so', () => {
  assert.equal(directBank('no_destination'), 'missing');
  assert.equal(directBank('destination_pending'), 'checking');
  assert.equal(directBank('ready'), 'ready');
  assert.equal(directBank('needs_check'), 'ready');
  for (const kind of [
    'setup_needed',
    'paused',
    'held_elsewhere',
    'provider_unavailable',
  ])
    assert.equal(directBank(kind), null, kind);
});

test('a move to You collect finished in this visit is said last, and says whether the bank is ready', () => {
  const said = (moved) =>
    homeNotices({
      withdrawals: [],
      attention: null,
      first: true,
      now: new Date('2027-01-01T12:00:00.000Z'),
      disputeHeldMinor: '0',
      pauseOn: null,
      moved,
    }).map(({ id, title, body }) => [id, title, body]);
  assert.deepEqual(said('verified'), [
    ['moved', 'You’re all set', 'New tips are collected by TipMe.'],
  ]);
  assert.deepEqual(said('checking'), [
    [
      'moved',
      'We’re checking your details',
      'New tips are collected by TipMe already.',
    ],
  ]);
  assert.deepEqual(said(null), []);
  assert.deepEqual(said(undefined), []);
});
