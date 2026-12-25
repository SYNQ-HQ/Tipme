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
  easierLine,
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

test('the card waits while something about money or the bank is on Home, or isn’t known yet', () => {
  assert.equal(trialCardWaits(calm), false);
  assert.equal(trialCardWaits({ ...calm, collect: bank }), false);
  for (const [why, change] of Object.entries({
    'notices not read yet': { attention: null },
    'the collect status not read yet': { collectKnown: false },
    'activity not read yet': { withdrawals: null },
    'the page paused by TipMe': { suspended: true },
    'the balance has to be checked again': { needsCheck: true },
    'no bank': { collect: { ...bank, bank: null, verified: false } },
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
    easierLine({ new: 6, old: 2, same: 1, notAnswered: 11, people: 20 }),
    'The new dashboard 6 · The old dashboard 2 · They’re the same 1 · Not answered 11 · out of 20 people',
  );
  assert.match(
    easierLine({ new: 1, old: 0, same: 0, notAnswered: 0, people: 1 }),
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
