import {
  TRIAL_CARDS,
  type CollectStatusView,
  type OpsTrialFeedback,
  type TrialAnswerRequest,
  type TrialCard,
  type TrialDashboard,
  type TrialEase,
  type TrialEasier,
  type TrialHard,
} from '@tipme/contracts';
import type { AttentionItem } from './owner-attention.ts';
import { bankMissing, homeNotices } from './redesign-home.ts';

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
  dashboard: TrialDashboard,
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
  return draft.easier
    ? { card, dashboard, easier: draft.easier, comment }
    : null;
}

/** Neither is about money or a bank account, so the card can show beside them. */
const NOT_MONEY: readonly AttentionItem['id'][] = [
  'page_offline',
  'add_recovery_email',
];

/**
 * Whether the card waits: something about money or the bank is on Home, or it isn't known yet. One rule
 * for every dashboard, so both groups are asked under the same conditions.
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
  if (collect && (collect.paused || bankMissing(collect))) return true;
  return (
    homeNotices({
      withdrawals,
      attention: attention.filter((item) => !NOT_MONEY.includes(item.id)),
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

/** The last question's result, out of everyone listed. */
export function easierLine(easier: OpsTrialFeedback['easier']): string {
  const { people, notAnswered } = easier;
  return `${countLine(EASIER_CHOICES, easier)} · Not answered ${notAnswered} · out of ${people} ${people === 1 ? 'person' : 'people'}`;
}
