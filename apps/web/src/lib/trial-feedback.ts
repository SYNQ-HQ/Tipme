import {
  TRIAL_CARDS,
  type CollectStatusView,
  type OpsTrialAsked,
  type TrialAnswerRequest,
  type TrialAbout,
  type TrialCard,
  type TrialEase,
  type TrialEasier,
  type TrialHard,
} from '@tipme/contracts';
import type { AttentionItem } from './owner-attention.ts';
import { homeNotices } from './redesign-home.ts';

// The dashboard trial's two cards (approved on the review board, 25 Dec 2026), as pure functions. The
// words are the drawing's, on both dashboards. Relative imports only: node --test reads this file.

export const TRIAL_CARD_WORDS: Record<
  TrialCard,
  { card: string; line: string; sheet: string }
> = {
  three: {
    card: 'Is TipMe easy to use?',
    line: 'Answer 3 short questions and help us make it easier.',
    sheet: 'Is TipMe easy to use?',
  },
  easier: {
    card: 'You’ve tried the new and old dashboard',
    line: 'Tell us which one is easier.',
    sheet: 'Which one is easier to use?',
  },
};

export const EASE_CHOICES: readonly [TrialEase, string][] = [
  ['easy', 'Easy'],
  ['okay', 'Okay'],
  ['hard', 'Hard'],
];
export const HARD_CHOICES: readonly [TrialHard, string][] = [
  ['add_bank', 'Adding my bank'],
  ['withdraw', 'Withdrawing money'],
  ['share_link', 'Sharing my link'],
  ['find_tip', 'Finding a tip'],
  ['change_page', 'Changing my page'],
  ['other', 'Something else'],
  ['nothing', 'Nothing was hard'],
];
export const EASIER_CHOICES: readonly [TrialEasier, string][] = [
  ['new', 'The new dashboard'],
  ['old', 'The old dashboard'],
  ['same', 'They’re the same'],
];

/** The card in an API answer; anything unreadable is none. */
export const trialCard = (value: unknown): TrialCard | null =>
  TRIAL_CARDS.find((card) => card === value) ?? null;

/** What someone has filled in so far. It outlives the sheet, so closing it loses nothing. */
export interface TrialDraft {
  ease: TrialEase | null;
  hard: readonly TrialHard[];
  easier: TrialEasier | null;
  comment: string;
}
export const EMPTY_DRAFT: TrialDraft = {
  ease: null,
  hard: [],
  easier: null,
  comment: '',
};

/** Presses one of "What was hard to do?". "Nothing was hard" and the others clear each other. */
export function pressHard(
  chosen: readonly TrialHard[],
  thing: TrialHard,
): TrialHard[] {
  if (chosen.includes(thing)) return chosen.filter((one) => one !== thing);
  if (thing === 'nothing') return ['nothing'];
  return [...chosen.filter((one) => one !== 'nothing'), thing];
}

/** What to send, or null while the one needed answer is missing. */
export function answerToSend(
  card: TrialCard,
  dashboard: TrialAbout,
  draft: TrialDraft,
): TrialAnswerRequest | null {
  const comment = draft.comment.trim() || null;
  if (card === 'three')
    return draft.ease
      ? {
          card,
          dashboard,
          ease: draft.ease,
          hard: [...draft.hard],
          comment,
        }
      : null;
  // The app has no second dashboard to be asked about.
  return draft.easier && dashboard !== 'app'
    ? { card, dashboard, easier: draft.easier, comment }
    : null;
}

/**
 * What the card can show beside: nothing here is wrong with their money. A bank still to add is one
 * (owner, 25 Dec 2026), and the card goes under its notice; a page paused for want of one isn't.
 */
const holdsNothing = (item: AttentionItem): boolean =>
  item.id === 'page_offline' ||
  item.id === 'add_recovery_email' ||
  (item.id === 'add_bank' && item.paused !== true);

/**
 * Whether the card waits: something about money is on Home, or it isn't known yet. One rule for every
 * dashboard, so both groups are asked under the same conditions.
 */
export function trialCardWaits(input: {
  attention: readonly AttentionItem[] | null;
  collect: CollectStatusView | null;
  collectKnown: boolean;
  suspended: boolean;
  /** Withdrawals in the newest activity, newest first; null until read. */
  withdrawals: Parameters<typeof homeNotices>[0]['withdrawals'] | null;
  needsCheck: boolean;
  now: Date;
}): boolean {
  const { attention, collect, withdrawals } = input;
  if (attention === null || !input.collectKnown || withdrawals === null)
    return true;
  if (input.suspended || input.needsCheck) return true;
  if (collect && (collect.paused || collect.readdBank)) return true;
  return (
    homeNotices({
      withdrawals,
      attention: attention.filter((item) => !holdsNothing(item)),
      first: false,
      now: input.now,
      disputeHeldMinor: collect?.disputeHeldMinor ?? '0',
      pauseOn: collect?.pauseOn ?? null,
    }).length > 0
  );
}

/* ---------- Ops ---------- */

/** "Easy 3 · Okay 1 · Hard 0" */
export const countLine = <T extends string>(
  choices: readonly [T, string][],
  counts: Record<T, number>,
): string => choices.map(([key, word]) => `${word} ${counts[key]}`).join(' · ');

/** "Answered 3 · Asked, no answer 2 · Not asked yet 5 · out of 10 people" */
export const askedLine = (asked: OpsTrialAsked): string =>
  `Answered ${asked.answered} · Asked, no answer ${asked.notAnswered} · Not asked yet ${asked.notAsked} · out of ${asked.people} ${asked.people === 1 ? 'person' : 'people'}`;
