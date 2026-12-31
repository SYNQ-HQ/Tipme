import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { previewAnswer } from '../src/lib/dashboard-preview.ts';
import {
  EASE_CHOICES,
  EASIER_CHOICES,
  EMPTY_DRAFT,
  HARD_CHOICES,
  TRIAL_CARD_WORDS,
  answerToSend,
  countLine,
  askedLine,
  pressHard,
  trialCard,
  trialCardWaits,
} from '../src/lib/trial-feedback.ts';

// The dashboard trial's two cards (approved on the review board, 25 Dec 2026): the drawing's words,
// what is needed to send, and when Home keeps the card back.

const NOW = new Date('2026-12-29T09:00:00Z');
const calm = {
  attention: [],
  collect: null,
  collectKnown: true,
  suspended: false,
  withdrawals: [],
  needsCheck: false,
  now: NOW,
};
const bank = {
  bank: { bankName: 'Test Bank' },
  verified: true,
  readdBank: false,
  paused: false,
  pauseOn: null,
  disputeHeldMinor: '0',
};

test('the words are the approved drawing’s', () => {
  assert.deepEqual(TRIAL_CARD_WORDS.three, {
    card: 'Is TipMe easy to use?',
    line: 'Answer 3 short questions and help us make it easier.',
    sheet: 'Is TipMe easy to use?',
  });
  assert.deepEqual(TRIAL_CARD_WORDS.easier, {
    card: 'You’ve tried the new and old dashboard',
    line: 'Tell us which one is easier.',
    sheet: 'Which one is easier to use?',
  });
  assert.deepEqual(
    [EASE_CHOICES, HARD_CHOICES, EASIER_CHOICES].map((list) =>
      list.map(([, word]) => word),
    ),
    [
      ['Easy', 'Okay', 'Hard'],
      [
        'Adding my bank',
        'Withdrawing money',
        'Sharing my link',
        'Finding a tip',
        'Changing my page',
        'Something else',
        'Nothing was hard',
      ],
      ['The new dashboard', 'The old dashboard', 'They’re the same'],
    ],
  );
});

test('"Nothing was hard" clears the others, and they clear it', () => {
  assert.deepEqual(pressHard(['add_bank', 'withdraw'], 'nothing'), ['nothing']);
  assert.deepEqual(pressHard(['nothing'], 'withdraw'), ['withdraw']);
  assert.deepEqual(pressHard(['withdraw'], 'find_tip'), [
    'withdraw',
    'find_tip',
  ]);
  assert.deepEqual(pressHard(['withdraw'], 'withdraw'), []);
  assert.deepEqual(pressHard(['nothing'], 'nothing'), []);
});

test('only the first question is needed; with it, the rest goes as it is', () => {
  assert.equal(
    answerToSend('three', 'new', { ...EMPTY_DRAFT, hard: ['withdraw'] }),
    null,
  );
  assert.deepEqual(
    answerToSend('three', 'old', {
      ...EMPTY_DRAFT,
      ease: 'easy',
      comment: ' ',
    }),
    { card: 'three', dashboard: 'old', ease: 'easy', hard: [], comment: null },
  );
  assert.equal(
    answerToSend('easier', 'new', { ...EMPTY_DRAFT, comment: 'It is' }),
    null,
  );
  assert.deepEqual(
    answerToSend('easier', 'new', { ...EMPTY_DRAFT, easier: 'same' }),
    { card: 'easier', dashboard: 'new', easier: 'same', comment: null },
  );
});

test('about the phone app: three questions, and never which dashboard is easier', () => {
  assert.equal(
    answerToSend('three', 'app', { ...EMPTY_DRAFT, ease: 'hard' }).dashboard,
    'app',
  );
  assert.equal(
    answerToSend('easier', 'app', { ...EMPTY_DRAFT, easier: 'new' }),
    null,
  );
});

const noBank = { ...bank, bank: null, verified: false };
const addBank = {
  id: 'add_bank',
  title: 'Add your bank account',
  body: 'y',
  navHref: '/',
};

test('a missing bank alone doesn’t keep the card back (owner, 25 Dec 2026)', () => {
  const missing = { ...calm, collect: noBank, attention: [addBank] };
  assert.equal(trialCardWaits(missing), false);
  assert.equal(trialCardWaits({ ...missing, attention: [] }), false);
  // A tip is held for them, so the notice has a date.
  const dated = { ...noBank, pauseOn: '2027-01-02T09:00:00Z' };
  assert.equal(trialCardWaits({ ...missing, collect: dated }), false);
  // Everything else still does, bank or no bank.
  for (const [why, change] of Object.entries({
    'the page paused for want of a bank': {
      collect: { ...noBank, paused: true },
      attention: [{ ...addBank, paused: true }],
    },
    'the paused notice before the collect status says so': {
      attention: [{ ...addBank, paused: true }],
    },
    'the bank to add again': { collect: { ...noBank, readdBank: true } },
    'a payment questioned': {
      collect: { ...noBank, disputeHeldMinor: '500' },
    },
    'tips not open yet': {
      attention: [
        { id: 'tips_start_soon', title: 'x', body: 'y', navHref: '/' },
        addBank,
      ],
    },
    'a withdrawal that failed this week': {
      withdrawals: [
        {
          id: 'w',
          at: '2026-12-28T09:00:00Z',
          amountMinor: '100',
          state: 'failed',
        },
      ],
    },
  }))
    assert.equal(trialCardWaits({ ...missing, ...change }), true, why);
});

test('the card waits while something about money is on Home, or isn’t known yet', () => {
  assert.equal(trialCardWaits(calm), false);
  assert.equal(trialCardWaits({ ...calm, collect: bank }), false);
  for (const [why, change] of Object.entries({
    'notices not read yet': { attention: null },
    'the collect status not read yet': { collectKnown: false },
    'activity not read yet': { withdrawals: null },
    'the page paused by TipMe': { suspended: true },
    'the balance has to be checked again': { needsCheck: true },
    'the bank to add again': { collect: { ...bank, readdBank: true } },
    'tips paused': { collect: { ...bank, paused: true } },
    'a payment questioned': { collect: { ...bank, disputeHeldMinor: '500' } },
    'payments to set up': {
      attention: [
        { id: 'set_up_payments', title: 'x', body: 'y', navHref: '/' },
      ],
    },
    'a withdrawal that failed this week': {
      withdrawals: [
        {
          id: 'w',
          at: '2026-12-28T09:00:00Z',
          amountMinor: '100',
          state: 'failed',
        },
      ],
    },
  }))
    assert.equal(trialCardWaits({ ...calm, ...change }), true, why);
  // Neither is about money.
  for (const id of ['add_recovery_email', 'page_offline'])
    assert.equal(
      trialCardWaits({
        ...calm,
        attention: [{ id, title: 'x', body: 'y', navHref: '/' }],
      }),
      false,
      id,
    );
});

test('the card comes from the dashboard’s own read; an answer that can’t be read has none', () => {
  const plain = { canChoose: false, useNew: false, on: false, ticket: null };
  assert.equal(
    previewAnswer({ ...plain, feedback: 'three' }).feedback,
    'three',
  );
  for (const value of [undefined, null, 'four', 3, {}]) {
    assert.equal(trialCard(value), null);
    assert.deepEqual(previewAnswer({ ...plain, feedback: value }), plain);
  }
});

test('staff read counts in words, out of everyone listed', () => {
  assert.equal(
    countLine(EASE_CHOICES, { easy: 3, okay: 1, hard: 0 }),
    'Easy 3 · Okay 1 · Hard 0',
  );
  assert.equal(
    askedLine({ answered: 3, notAnswered: 2, notAsked: 15, people: 20 }),
    'Answered 3 · Asked, no answer 2 · Not asked yet 15 · out of 20 people',
  );
  assert.match(
    askedLine({ answered: 1, notAnswered: 0, notAsked: 0, people: 1 }),
    /out of 1 person$/,
  );
});

test('all three dashboards’ Homes have the card, and only they do; nothing about it is tracked', () => {
  const src = new URL('../src/', import.meta.url);
  const using = readdirSync(src, { recursive: true })
    .filter((path) => /\.tsx?$/.test(path))
    .filter((path) =>
      readFileSync(new URL(path, src), 'utf8').includes('<TrialQuestion'),
    )
    .sort();
  assert.deepEqual(using, [
    'app/dashboard/home-view.tsx',
    'app/dashboard/poster-home.tsx',
    'components/dashboard-redesign/home.tsx',
  ]);
  const card = readFileSync(
    new URL('components/dashboard/trial-question.tsx', src),
    'utf8',
  );
  assert.doesNotMatch(card, /analytics|sentry|console\.|dangerouslySet/i);
});
