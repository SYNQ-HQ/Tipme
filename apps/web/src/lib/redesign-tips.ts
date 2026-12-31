// The redesigned Tips and One tip as pure functions (approved on the review board, 24 Dec 2026).
// Relative imports only: node --test reads this file.
import type { MyTipRow, TipState, TipTotals } from '@tipme/contracts';
import { dayKey } from './lagos-time.ts';
import { tipsChips, tipCountWord, type TipsChipValue } from './poster-tips.ts';

const DAY = 86_400_000;
const month = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    month: 'long',
    timeZone: 'Africa/Lagos',
  });

/** Days from Monday (0) to Sunday (6) of a Lagos calendar day. */
const weekday = (key: string) =>
  (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7;

function groupTitle(iso: string, now: number): string {
  const key = dayKey(iso);
  const today = dayKey(new Date(now).toISOString());
  const daysAgo = Math.round((Date.parse(today) - Date.parse(key)) / DAY);
  // A browser clock a little behind the server's still says Today.
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo <= weekday(today)) return 'Earlier this week';
  if (key.slice(0, 7) === today.slice(0, 7)) return `Earlier in ${month(iso)}`;
  return key.slice(0, 4) === today.slice(0, 4)
    ? month(iso)
    : `${month(iso)} ${key.slice(0, 4)}`;
}

export interface TipGroup {
  title: string;
  tips: MyTipRow[];
  /** What was kept of the group's paid tips; null when none is paid, or more of it may follow. */
  keptMinor: string | null;
}

/**
 * The list in groups by date, in its own order. `complete` is whether every tip of the list is
 * loaded: until then the last group may go on, so it shows no total rather than a part of one.
 */
export function groupTips(
  rows: readonly MyTipRow[],
  { now, complete }: { now: number; complete: boolean },
): TipGroup[] {
  const groups: { title: string; tips: MyTipRow[] }[] = [];
  for (const row of rows) {
    const title = groupTitle(row.at, now);
    const last = groups.at(-1);
    if (last?.title === title) last.tips.push(row);
    else groups.push({ title, tips: [row] });
  }
  return groups.map((group, i) => {
    const paid = group.tips.filter((tip) => tip.state === 'paid');
    const whole = complete || i < groups.length - 1;
    return {
      ...group,
      keptMinor:
        whole && paid.length > 0
          ? String(paid.reduce((sum, t) => sum + BigInt(t.netMinor), BigInt(0)))
          : null,
    };
  });
}

/** "68 tips, 41 with a note." */
export const tipsLine = (
  totals: Pick<TipTotals, 'allCount' | 'withNoteCount'>,
): string =>
  `${totals.allCount} ${tipCountWord(totals.allCount)}, ${totals.withNoteCount} with a note.`;

/**
 * The filters worth showing: All, the chosen one, and any that lists something. From abroad only for
 * someone who has such tips (ADR-0018), so nobody else hears of it.
 */
export function shownChips(
  totals:
    | (NonNullable<Parameters<typeof tipsChips>[0]> &
        Pick<TipTotals, 'abroadCount' | 'hasAbroad'>)
    | null,
  chosen: TipsChipValue,
): ReturnType<typeof tipsChips> {
  const chips = tipsChips(totals);
  if (totals?.hasAbroad || chosen === 'abroad')
    chips.splice(-1, 0, {
      value: 'abroad',
      label: 'From abroad',
      count: totals?.abroadCount ?? null,
    });
  return chips.filter(
    (chip) => chip.value === 'all' || chip.value === chosen || chip.count !== 0,
  );
}

export type TagTone = 'good' | 'wait' | 'bad';

/** The tag of a tip that isn't simply paid, in words, never colour alone. */
export function tipTag(
  state: TipState,
): { text: string; tone: TagTone } | null {
  if (state === 'paid') return null;
  if (state === 'confirming') return { text: 'Checking', tone: 'wait' };
  return { text: state === 'failed' ? 'Declined' : 'Expired', tone: 'bad' };
}

export interface TipStep {
  label: string;
  /** Empty on the first step: the sheet says when the tip was sent. */
  small: string;
  state: 'done' | 'next' | 'bad';
}

/**
 * How far the money got. `reversed`: refunded through an app, or taken back by a bank. None once it
 * arrived: the sheet already says Paid and what was kept (owner, 28 Dec 2026).
 */
export function tipSteps(state: TipState, reversed: boolean): TipStep[] {
  const sent: TipStep = { label: 'Tip sent', small: '', state: 'done' };
  const balance = (small: string): TipStep => ({
    label: 'In your balance',
    small,
    state: 'next',
  });
  if (state === 'confirming')
    return [
      sent,
      { label: 'Being checked', small: 'Usually a few minutes', state: 'next' },
      balance('Once it clears'),
    ];
  if (state === 'paid')
    return reversed
      ? [
          sent,
          { label: 'Checked', small: 'Payment confirmed', state: 'done' },
          balance('Taken back out'),
        ]
      : [];
  return [
    sent,
    state === 'failed'
      ? {
          label: 'Declined',
          small: 'The payment did not go through',
          state: 'bad',
        }
      : { label: 'Expired', small: 'It was not paid in time', state: 'bad' },
    balance('Nothing was added'),
  ];
}
