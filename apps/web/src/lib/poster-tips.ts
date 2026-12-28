import { dateOf, dayKey, timeOf } from './lagos-time.ts';

// The poster Tips' decisions as pure functions (plan 2026-12-13-dashboard-tips-fidelity). Relative
// imports only: node --test reads this file.

/** Tips on the poster's first page (the reference's 33). */
export const POSTER_PAGE = 33;

export type PosterTipsPhase =
  'failed' | 'loading' | 'none' | 'nomatch' | 'list';

/**
 * Which part of the screen shows, from what the list read says, in the order today's Tips page
 * decides it (tips-view.tsx): a failed first read, no read yet, then an empty list. `none` is no
 * tip at all (no filter, no search); an empty list under a filter or a search is `nomatch`.
 */
export function posterTipsPhase(input: {
  failed: boolean;
  items: unknown[] | null;
  filter: string;
  searched: string;
}): PosterTipsPhase {
  if (input.failed) return 'failed';
  if (input.items === null) return 'loading';
  if (input.items.length > 0) return 'list';
  return input.filter === 'all' && !input.searched ? 'none' : 'nomatch';
}

/** The head's sentence under the count, in the parts the page draws (`em` is the highlighted one). */
export function tipsSentence(input: {
  allCount: number;
  withNoteCount: number;
  /** What the person keeps of each tip, from the live plan fee; null while it is unread or failed. */
  keepPercent: number | null;
}): { lead: string; em: string; tail: string } {
  if (input.allCount === 0)
    return {
      lead: 'Share your link. Your ',
      em: 'first tip',
      tail: ' lands right here.',
    };
  return {
    lead: '',
    em: String(input.withNoteCount),
    tail:
      ' came with a note.' +
      (input.keepPercent === null
        ? ''
        : ` You keep ${input.keepPercent}% of every one.`),
  };
}

export const tipCountWord = (n: number): 'tip' | 'tips' =>
  n === 1 ? 'tip' : 'tips';

/** "1 tip", "3 tips": the big line on a stamp. */
export const stampLine = (count: number): string =>
  `${count} ${tipCountWord(count)}`;

/**
 * The tape's notes: rows with a readable note, in order. The API sends `note` null for a hidden or
 * reported note, so those never reach the tape.
 */
export function tapeNotes(
  rows: { tipId: string; note: string | null; supporterLabel: string | null }[],
  max = 10,
): { id: string; note: string; who: string }[] {
  const out: { id: string; note: string; who: string }[] = [];
  for (const row of rows) {
    if (out.length >= max) break;
    if (row.note)
      out.push({
        id: row.tipId,
        note: row.note,
        who: row.supporterLabel ?? 'Anonymous',
      });
  }
  return out;
}

export type TipsChipValue =
  'all' | 'notes' | 'anonymous' | 'abroad' | 'confirming';

/**
 * The filter chips and their counts, from the totals. A count is null while the totals load, so the
 * chip shows no number rather than a 0 that is not known.
 */
export function tipsChips(
  totals: {
    allCount: number;
    withNoteCount: number;
    anonymousCount: number;
    confirmingCount: number;
  } | null,
): { value: TipsChipValue; label: string; count: number | null }[] {
  return [
    { value: 'all', label: 'All', count: totals?.allCount ?? null },
    {
      value: 'notes',
      label: 'With a note',
      count: totals?.withNoteCount ?? null,
    },
    {
      value: 'anonymous',
      label: 'Anonymous',
      count: totals?.anonymousCount ?? null,
    },
    {
      value: 'confirming',
      label: 'Being checked',
      count: totals?.confirmingCount ?? null,
    },
  ];
}

/** The layout choice (ropes or the wall), kept in this browser. */
export const ROPE_KEY = 'tm-tips-ropes';

type Reader = { getItem(key: string): string | null };
type Writer = { setItem(key: string, value: string): void };

/** Ropes unless the person chose the wall; storage that is missing or refuses means ropes. */
export function readRopeMode(storage: Reader | null): boolean {
  try {
    return storage?.getItem(ROPE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeRopeMode(storage: Writer | null, on: boolean): void {
  try {
    storage?.setItem(ROPE_KEY, on ? '1' : '0');
  } catch {
    // Storage refused (private mode): the choice lasts until the page is left.
  }
}

/**
 * When a tip came, as the reference's when() says it, on Lagos time: "Just now", "12 min ago",
 * "Today, 09:05", "Yesterday, 18:40", "5 Nov, 14:05".
 */
export function tipWhen(iso: string, now: number): string {
  const at = new Date(iso).getTime();
  const time = timeOf(iso);
  const today = dayKey(new Date(now).toISOString());
  if (dayKey(iso) === today) {
    const minutes = Math.round((now - at) / 60000);
    if (minutes < 60) return minutes <= 1 ? 'Just now' : `${minutes} min ago`;
    return `Today, ${time}`;
  }
  if (dayKey(iso) === dayKey(new Date(now - 86_400_000).toISOString()))
    return `Yesterday, ${time}`;
  return `${dateOf(iso)}, ${time}`;
}
