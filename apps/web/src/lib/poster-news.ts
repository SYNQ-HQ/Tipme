import type { WhatsNewEntry } from '@tipme/contracts';
import { dayLabel } from './whats-new.ts';

// The poster What's new's words (reference SCREENS.news 1741–1746; plan flags S1 and S2): the
// changelog has one line per entry and a Pro flag, so the head and the cards say only that.

/** "12 December 2026", the reference's date on a card and in the chip. */
export const newsDate = (liveOn: string): string => dayLabel(liveOn);

/** The card's tag: Pro when the entry is Pro, else New (there is no Fixed kind, flag S2). */
export const newsTag = (entry: Pick<WhatsNewEntry, 'pro'>): 'Pro' | 'New' =>
  entry.pro ? 'Pro' : 'New';

/** The head: the newest entry's date, how many there are, and its line. Null with no entries. */
export function newsHead(
  entries: readonly WhatsNewEntry[],
): { chip: string; count: number; newest: string } | null {
  const first = entries[0];
  if (!first) return null;
  return {
    chip: newsDate(first.liveOn),
    count: entries.length,
    newest: first.line,
  };
}
