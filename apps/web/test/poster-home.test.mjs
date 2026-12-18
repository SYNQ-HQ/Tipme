import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HIDE_BALANCE_KEY,
  bankTodoPlacement,
  splitBankTodo,
  canHold,
  moneyActions,
  OFFLINE_WITHDRAW,
  withdrawPill,
  ACTIVITY_PAGE,
  chipLine,
  emptyHint,
  greeting,
  keepLine,
  latestNoteSnippet,
  NEW_TAPE,
  NOTE_SPOTS,
  noteWhen,
  notesPile,
  posterCopyState,
  posterHomeState,
  shownBalanceMinor,
  SPECIAL_CHIPS,
  todaySentence,
  tapeItems,
  todayTipCount,
} from '../src/lib/poster-home.ts';

const summary = (
  availableMinor = '533500',
  keptMinor = '0',
  onItsWayMinor = '0',
  confirmingMinor = '0',
  refundHeldMinor = '0',
) => ({
  availableMinor,
  keptMinor,
  onItsWayMinor,
  confirmingMinor,
  refundHeldMinor,
});
const base = {
  summary: summary(),
  failed: false,
  activityCount: 3,
  hasBank: true,
  needsCheck: false,
  quoteSettled: true,
  withdrawable: 100n,
};

test('posterHomeState follows the order: failed, loading, new, check, no_bank, empty, ready', () => {
  assert.equal(posterHomeState({ ...base, failed: true }), 'failed');
  assert.equal(
    posterHomeState({ ...base, summary: null, failed: true }),
    'failed',
  );
  assert.equal(posterHomeState({ ...base, summary: null }), 'loading');
  assert.equal(
    posterHomeState({
      ...base,
      activityCount: 0,
      summary: summary('0'),
      hasBank: false,
    }),
    'new',
  );
  assert.equal(posterHomeState({ ...base, activityCount: null }), 'ready');
  assert.equal(
    posterHomeState({ ...base, needsCheck: true, hasBank: false }),
    'check',
  );
  assert.equal(posterHomeState({ ...base, hasBank: false }), 'no_bank');
  assert.equal(
    posterHomeState({ ...base, hasBank: false, summary: summary('0') }),
    'no_bank',
  );
  assert.equal(posterHomeState({ ...base, summary: summary('0') }), 'empty');
  assert.equal(posterHomeState(base), 'ready');
});

test('“new” is today’s first day: no activity at all and nothing shown or being checked', () => {
  // /v1/me/activity is the newest 10 rows, tips and withdrawals mixed: ten withdrawals since the
  // last tip are not a new account, whatever tips are in the list.
  assert.equal(posterHomeState({ ...base, activityCount: 10 }), 'ready');
  assert.equal(
    posterHomeState({ ...base, activityCount: 10, summary: summary('0') }),
    'empty',
  );
  // No activity, but money shown or being checked: not new.
  assert.equal(posterHomeState({ ...base, activityCount: 0 }), 'ready');
  assert.equal(
    posterHomeState({
      ...base,
      activityCount: 0,
      summary: summary('0', '500'),
      withdrawable: 0n,
    }),
    'ready',
  );
  assert.equal(
    posterHomeState({
      ...base,
      activityCount: 0,
      summary: summary('0', '0', '0', '700'),
    }),
    // Money being checked is arriving, and in the one total (flow fixes #9): never empty.
    'ready',
  );
  assert.equal(
    posterHomeState({ ...base, activityCount: 0, summary: summary('0') }),
    'new',
  );
});

test('the shown balance is the one total: ready, kept, arriving and on hold (flow fixes #9)', () => {
  assert.equal(shownBalanceMinor(summary('100', '20', '3')), '123');
  assert.equal(
    shownBalanceMinor(summary('100', '20', '3', '4000', '50000')),
    '54123',
  );
  assert.equal(shownBalanceMinor(summary('0')), '0');
});

test('money TipMe holds for a You collect recipient is never an empty balance', () => {
  // Kept until they add bank details, or on its way: shown, but nothing to withdraw yet.
  assert.equal(
    posterHomeState({
      ...base,
      summary: summary('0', '500000'),
      withdrawable: 0n,
    }),
    'ready',
  );
  assert.equal(
    posterHomeState({
      ...base,
      summary: summary('0', '0', '7000'),
      withdrawable: 0n,
    }),
    'ready',
  );
  assert.equal(canHold('ready', 0n), false);
  assert.equal(
    posterHomeState({ ...base, summary: summary('0', '0', '0') }),
    'empty',
  );
});

test('Home stays loading until the withdrawal quote has answered or failed', () => {
  // No pill flashes Withdraw and then "Add a bank account to withdraw".
  assert.equal(
    posterHomeState({ ...base, quoteSettled: false, hasBank: false }),
    'loading',
  );
  assert.equal(
    posterHomeState({ ...base, quoteSettled: false, failed: true }),
    'failed',
  );
  assert.equal(posterHomeState({ ...base, hasBank: false }), 'no_bank');
});

test('the notes pile shows notes, the first-note placeholder, or nothing', () => {
  const note = { tipId: 't1', note: 'Thanks', who: 'Ada', grossMinor: '100' };
  assert.equal(notesPile('ready', null), 'nothing');
  assert.equal(notesPile('new', null), 'placeholder');
  assert.equal(notesPile('new', { state: 'failed' }), 'placeholder');
  assert.equal(notesPile('ready', { state: 'failed' }), 'nothing');
  assert.equal(notesPile('ready', { state: 'read', notes: [] }), 'placeholder');
  assert.equal(notesPile('ready', { state: 'read', notes: [note] }), 'notes');
  // Notes exist but none could be shown (all hidden or unreadable): never "your first note".
  assert.equal(notesPile('ready', { state: 'unshown' }), 'nothing');
});

test('canHold is true only for ready with something withdrawable', () => {
  assert.equal(canHold('ready', 1n), true);
  assert.equal(canHold('ready', 0n), false);
  for (const state of ['loading', 'failed', 'new', 'empty', 'no_bank', 'check'])
    assert.equal(canHold(state, 100n), false, state);
});

test('greeting uses the Lagos hour', () => {
  const at = (iso) => new Date(iso);
  assert.equal(
    greeting('Ada', at('2026-12-12T10:59:00Z')),
    'Good morning, Ada.',
  );
  assert.equal(
    greeting('Ada', at('2026-12-12T11:00:00Z')),
    'Good afternoon, Ada.',
  );
  assert.equal(
    greeting('Ada', at('2026-12-12T15:59:00Z')),
    'Good afternoon, Ada.',
  );
  assert.equal(
    greeting('Ada', at('2026-12-12T16:00:00Z')),
    'Good evening, Ada.',
  );
  assert.equal(
    greeting('Ada', at('2026-12-11T23:00:00Z')),
    'Good morning, Ada.',
  );
});

test('keepLine shows what the person keeps, or nothing without rates', () => {
  const rates = { freeBps: 500, proBps: 300 };
  assert.equal(keepLine('pro', rates), 'TipMe Pro · You keep 97% of every tip');
  assert.equal(keepLine('free', rates), 'You keep 95% of every tip');
  assert.equal(
    keepLine('pro', { freeBps: 500, proBps: 150 }),
    'TipMe Pro · You keep 98.5% of every tip',
  );
  // Up to two decimals, trailing zeros trimmed, never rounded up.
  assert.equal(
    keepLine('free', { freeBps: 125, proBps: 100 }),
    'You keep 98.75% of every tip',
  );
  assert.equal(
    keepLine('free', { freeBps: 1, proBps: 100 }),
    'You keep 99.99% of every tip',
  );
  assert.equal(
    keepLine('free', { freeBps: 1000, proBps: 100 }),
    'You keep 90% of every tip',
  );
  assert.equal(
    keepLine('free', { freeBps: 210, proBps: 100 }),
    'You keep 97.9% of every tip',
  );
  assert.equal(keepLine('pro', null), null);
  assert.equal(keepLine('free', null), null);
});

test('todaySentence follows the reference', () => {
  const amounts = { todayMinor: '242500', weekMinor: '6101300' };
  assert.deepEqual(
    todaySentence('new', { ...amounts, tipsToday: 0, latestNote: null }),
    {
      text: 'Share your link. Your first tip lands right here.',
      highlight: 'first tip',
    },
  );
  assert.deepEqual(
    todaySentence('ready', {
      ...amounts,
      tipsToday: 1,
      latestNote: 'Thanks for tonight!',
    }),
    {
      text: '1 tip today. The latest note: “Thanks for tonight!”',
      highlight: '1 tip',
    },
  );
  assert.deepEqual(
    todaySentence('ready', { ...amounts, tipsToday: 3, latestNote: null }),
    { text: '3 tips today, and ₦61,013 this week.', highlight: '3 tips' },
  );
  assert.deepEqual(
    todaySentence('ready', { ...amounts, tipsToday: null, latestNote: null }),
    { text: '₦2,425 came in today.', highlight: '₦2,425' },
  );
  assert.deepEqual(
    todaySentence('empty', {
      todayMinor: '0',
      weekMinor: '6101300',
      tipsToday: 0,
      latestNote: 'old note',
    }),
    { text: 'Quiet day so far. ₦61,013 this week.', highlight: '₦61,013' },
  );
});

test('emptyHint says an empty balance under the number', () => {
  assert.equal(emptyHint('empty'), 'Your balance is empty.');
  assert.equal(emptyHint('ready'), null);
  assert.equal(emptyHint('new'), null);
});

test('latestNoteSnippet cuts long notes', () => {
  assert.equal(latestNoteSnippet('a'.repeat(61)), `${'a'.repeat(59)}…`);
  assert.equal(latestNoteSnippet('a'.repeat(60)), 'a'.repeat(60));
  assert.equal(latestNoteSnippet('  hi  '), 'hi');
});

const row = (at, kind = 'tip', state = 'paid') => ({ kind, state, at });

test('todayTipCount counts today’s paid tips in Lagos', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  assert.equal(
    todayTipCount(
      [
        row('2026-12-12T08:00:00Z'),
        row('2026-12-12T09:00:00Z', 'tip', 'confirming'),
        row('2026-12-12T10:00:00Z', 'withdrawal', 'paid'),
        // 23:30 in Lagos on the 11th: yesterday.
        row('2026-12-11T22:30:00Z'),
      ],
      now,
    ),
    1,
  );
  // 00:30 in Lagos on the 12th: today.
  assert.equal(todayTipCount([row('2026-12-11T23:30:00Z')], now), 1);
});

test('todayTipCount is null when ten rows are all today', () => {
  const now = new Date('2026-12-12T20:00:00Z');
  assert.equal(ACTIVITY_PAGE, 10);
  const today = Array.from({ length: 10 }, (_, i) =>
    row(`2026-12-12T1${i}:00:00Z`),
  );
  assert.equal(todayTipCount(today, now), null);
  assert.equal(
    todayTipCount([...today.slice(0, 9), row('2026-12-10T10:00:00Z')], now),
    9,
  );
});

test('the hide-balance key is stable', () => {
  assert.equal(HIDE_BALANCE_KEY, 'tm-hide-balance');
});

test('chip: offline, then the special date, then nothing while a waiver is on, then what they keep', () => {
  const keep = 'You keep 95% of every tip';
  assert.equal(
    chipLine({ offline: true, special: 'festive', waiverOn: true, keep }),
    'Your page is offline',
  );
  assert.equal(
    chipLine({ offline: false, special: 'festive', waiverOn: true, keep: 'x' }),
    SPECIAL_CHIPS.festive,
  );
  assert.equal(
    SPECIAL_CHIPS.festive,
    'Festive season · Thank the people who made your year',
  );
  // keepLine is not true while TipMe covers the fee: the waiver slip says what is.
  assert.equal(
    chipLine({ offline: false, special: null, waiverOn: true, keep }),
    null,
  );
  assert.equal(
    chipLine({ offline: false, special: null, waiverOn: false, keep }),
    keep,
  );
  assert.equal(
    chipLine({ offline: false, special: null, waiverOn: false, keep: null }),
    null,
  );
});

test('the balance’s story is known before the withdrawal quote answers', () => {
  // The number, its notes, the sentence and the stamps show once the summary and activity are
  // read; only the pills and the hold wait for the quote (M1).
  const read = { summary: summary(), activityCount: 3 };
  assert.equal(posterCopyState({ ...read, summary: null }), 'loading');
  assert.equal(posterCopyState({ ...read, activityCount: null }), 'loading');
  assert.equal(posterCopyState(read), 'ready');
  assert.equal(posterCopyState({ ...read, summary: summary('0') }), 'empty');
  assert.equal(
    posterCopyState({ summary: summary('0'), activityCount: 0 }),
    'new',
  );
  assert.equal(
    posterCopyState({ summary: summary('0', '0', '0', '1'), activityCount: 0 }),
    // Arriving money is in the total (flow fixes #9).
    'ready',
  );
});

test('noteWhen reads as the reference’s when(), in Lagos time', () => {
  const now = new Date('2026-12-12T12:00:00Z'); // 13:00 in Lagos
  assert.equal(noteWhen('2026-12-12T11:59:30Z', now), 'Just now');
  assert.equal(noteWhen('2026-12-12T11:36:00Z', now), '24 min ago');
  assert.equal(noteWhen('2026-12-12T09:03:00Z', now), 'Today, 10:03');
  assert.equal(noteWhen('2026-12-11T10:10:00Z', now), 'Yesterday, 11:10');
  assert.equal(noteWhen('2026-12-09T08:49:00Z', now), '9 Dec, 09:49');
});

test('the note spots are the reference’s', () => {
  assert.deepEqual(NOTE_SPOTS, [
    { x: '0%', y: '0px', r: -5 },
    { x: '26%', y: '136px', r: 4 },
    { x: '4%', y: '280px', r: -2 },
  ]);
});

test('tapeItems keeps the 12 newest paid tips, with the reference’s anonymous name', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    kind: 'tip',
    id: `t${i}`,
    at: '2026-12-12T10:00:00Z',
    amountMinor: '200000',
    state: 'paid',
    supporterLabel: i === 0 ? null : `Ifeanyi ${i}`,
    bank: null,
  }));
  rows.splice(1, 0, { ...rows[1], id: 'w', kind: 'withdrawal' });
  rows.splice(2, 0, { ...rows[2], id: 'c', state: 'confirming' });
  const items = tapeItems(rows);
  assert.equal(items.length, 12);
  assert.deepEqual(items[0], {
    id: 't0',
    amount: '₦2,000',
    who: 'Anonymous supporter',
  });
  assert.ok(!items.some((item) => item.id === 'w' || item.id === 'c'));
  assert.deepEqual(NEW_TAPE, [
    'Share your link',
    'Put your QR where people can see it',
    'A little tip goes a long way',
  ]);
});

test('moneyActions: offline turns the hold off and says why Withdraw waits', () => {
  assert.deepEqual(
    moneyActions({ online: false, state: 'ready', withdrawable: 5000n }),
    { holdable: false, withdrawReason: 'Withdraw when you’re back online' },
  );
  assert.deepEqual(
    moneyActions({ online: true, state: 'ready', withdrawable: 5000n }),
    { holdable: true, withdrawReason: null },
  );
  // Online, it is today's canHold rule.
  assert.deepEqual(
    moneyActions({ online: true, state: 'no_bank', withdrawable: 5000n }),
    { holdable: false, withdrawReason: null },
  );
  assert.deepEqual(
    moneyActions({ online: true, state: 'ready', withdrawable: 0n }),
    { holdable: false, withdrawReason: null },
  );
});

test('the add-bank to-do is placed once per visit: on top only on a phone, only if known at the first content paint', () => {
  const place = bankTodoPlacement;
  // Desktop: always with the other reminders.
  assert.equal(
    place({ phone: false, contentShown: true, todoKnownAtFirstPaint: true }),
    'reminders',
  );
  // Loading (no content yet) or a failed or unreadable summary (content never shown): Reminders,
  // so the item is drawn somewhere whenever it is in attention.
  assert.equal(
    place({ phone: true, contentShown: false, todoKnownAtFirstPaint: null }),
    'reminders',
  );
  assert.equal(
    place({ phone: true, contentShown: false, todoKnownAtFirstPaint: true }),
    'reminders',
  );
  // Known before the first paint of the content: on top for the rest of the visit.
  assert.equal(
    place({ phone: true, contentShown: true, todoKnownAtFirstPaint: true }),
    'top',
  );
  // Arriving after the first paint: Reminders, so nothing above the content is pushed down.
  assert.equal(
    place({ phone: true, contentShown: true, todoKnownAtFirstPaint: false }),
    'reminders',
  );
});

test('splitBankTodo draws the add-bank item in exactly one place', () => {
  const bank = { id: 'add_bank' };
  const email = { id: 'add_recovery_email' };
  const all = [bank, email];
  assert.deepEqual(splitBankTodo(all, 'top'), { top: bank, rest: [email] });
  assert.deepEqual(splitBankTodo(all, 'reminders'), { top: null, rest: all });
  assert.deepEqual(splitBankTodo([email], 'top'), { top: null, rest: [email] });
  assert.deepEqual(splitBankTodo([], 'top'), { top: null, rest: [] });
});

// Flow fixes #21: the visible Withdraw pill is the main way to withdraw; holding the number is an
// extra. Whenever the hold is live, the pill says Withdraw too.
test('withdrawPill is Withdraw whenever something can be withdrawn, else says what to do', () => {
  const states = ['new', 'empty', 'no_bank', 'check', 'ready'];
  for (const state of states)
    for (const withdrawable of [0n, 5000n]) {
      const { holdable, withdrawReason } = moneyActions({
        online: true,
        state,
        withdrawable,
      });
      if (holdable)
        assert.equal(withdrawPill(state, withdrawReason), 'withdraw', state);
    }
  assert.equal(withdrawPill('ready', null), 'withdraw');
  assert.equal(withdrawPill('empty', null), 'withdraw');
  assert.equal(withdrawPill('check', null), 'withdraw');
  assert.equal(withdrawPill('no_bank', null), 'add-bank');
  assert.equal(withdrawPill('ready', OFFLINE_WITHDRAW), 'disabled');
});
