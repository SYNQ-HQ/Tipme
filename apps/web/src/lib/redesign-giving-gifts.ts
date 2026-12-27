import type {
  GiftDetailWithSettlement,
  GiftRow,
  GiftStatus,
} from '@tipme/contracts';
import { dateTimeOf, dayKey, longDateOf } from './lagos-time.ts';
import type { TagTone, TipStep } from './redesign-tips.ts';

// Words and rules for the redesigned Gifts and one gift (batch 9, approved 27 Dec 2026). Pure, so
// unit tested. Relative imports only: node --test reads this file.

const DAY = 86_400_000;

function dayTitle(iso: string, now: number): string {
  const today = dayKey(new Date(now).toISOString());
  const ago = Math.round((Date.parse(today) - Date.parse(dayKey(iso))) / DAY);
  // A browser clock a little behind the server's still says Today.
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  // The year only when it isn't this one.
  return longDateOf(iso).replace(` ${today.slice(0, 4)}`, '');
}

/** The list under its Lagos days, in its own order. */
export function groupGifts<T extends Pick<GiftRow, 'createdAt'>>(
  rows: readonly T[],
  now: number,
): { title: string; gifts: T[] }[] {
  const groups: { title: string; gifts: T[] }[] = [];
  for (const row of rows) {
    const title = dayTitle(row.createdAt, now);
    const last = groups.at(-1);
    if (last?.title === title) last.gifts.push(row);
    else groups.push({ title, gifts: [row] });
  }
  return groups;
}

export const STATUS_WORDS: Record<GiftStatus, string> = {
  successful: 'Paid',
  pending: 'Not confirmed yet',
  failed: 'Didn’t go through',
  refunded: 'Refunded',
};

/** The tag of a gift that isn't simply paid, in words, never colour alone. */
export const giftTag = (
  status: GiftStatus,
): { text: string; tone: TagTone } | null =>
  status === 'successful'
    ? null
    : {
        text: STATUS_WORDS[status],
        tone: status === 'failed' ? 'bad' : 'wait',
      };

export type GiftFilters = {
  q: string;
  categoryId: string;
  branchId: string;
  status: '' | GiftStatus;
  from: string;
  to: string;
};
type Named = readonly { id: string; name: string }[];

/** One chip for each filter in use. What is searched for stays in the search box. */
export function filterChips(
  filters: GiftFilters,
  lists: { categories: Named; branches: Named },
): { key: Exclude<keyof GiftFilters, 'q'>; words: string }[] {
  const named = (all: Named, id: string, otherwise: string) =>
    all.find((one) => one.id === id)?.name ?? otherwise;
  const day = (key: string) => dateTimeOf(`${key}T12:00:00Z`).split(',')[0]!;
  const { categoryId, branchId, status, from, to } = filters;
  return [
    ...(categoryId
      ? [
          {
            key: 'categoryId' as const,
            words: named(lists.categories, categoryId, 'What it was for'),
          },
        ]
      : []),
    ...(branchId
      ? [
          {
            key: 'branchId' as const,
            words: named(lists.branches, branchId, 'Branch'),
          },
        ]
      : []),
    ...(status
      ? [{ key: 'status' as const, words: STATUS_WORDS[status] }]
      : []),
    ...(from ? [{ key: 'from' as const, words: `From ${day(from)}` }] : []),
    ...(to ? [{ key: 'to' as const, words: `To ${day(to)}` }] : []),
  ];
}

/** How far a gift's money got. The API doesn't say when a refund was made. */
export function giftSteps({
  status,
  timeline: { received, verified },
  settlement,
}: Pick<GiftDetailWithSettlement, 'status' | 'timeline'> & {
  /** Missing from an older API. */
  settlement?: GiftDetailWithSettlement['settlement'];
}): TipStep[] {
  if (status === 'failed')
    return [
      {
        label: 'The payment didn’t go through',
        small: `${dateTimeOf(received)}. No money reached you.`,
        state: 'bad',
      },
    ];
  if (status === 'pending')
    return [
      {
        label: 'Waiting for the payment',
        small: 'A bank transfer can take a few minutes.',
        state: 'next',
      },
    ];
  const paid: TipStep = {
    label: 'Paid',
    small: dateTimeOf(verified ?? received),
    state: 'done',
  };
  if (status === 'refunded')
    return [
      paid,
      {
        label: 'Refunded',
        small: 'The money went back to the person who gave it.',
        state: 'done',
      },
    ];
  if (!settlement) return [paid];
  const { paidOutAt, paidOutTo } = settlement;
  return [
    paid,
    paidOutAt
      ? {
          label: paidOutTo === 'bank' ? 'Paid to your bank' : 'In your balance',
          small: dateTimeOf(paidOutAt),
          state: 'done',
        }
      : // Not "to your balance": some organisations' gifts go straight to their own account.
        {
          label: 'On its way to you',
          small: 'Not paid out yet',
          state: 'next',
        },
  ];
}
