import type { MySupportRequest, SupportTopic } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';

// The poster Get help's words (reference SCREENS.help 1747–1761; plan flags S3, S6, S7). Pure, so
// unit tested. Relative imports only: node --test reads this file.

/** The four stamps (flag S3): the API keeps its topics; "My page" and "TipMe Pro" go elsewhere. */
export const HELP_STAMPS: readonly {
  topic: SupportTopic;
  label: string;
  icon: 'withdraw' | 'tips' | 'user2' | 'help';
}[] = [
  { topic: 'withdrawal', label: 'A withdrawal', icon: 'withdraw' },
  { topic: 'tip', label: 'A tip', icon: 'tips' },
  { topic: 'account', label: 'My account', icon: 'user2' },
  { topic: 'other', label: 'Something else', icon: 'help' },
];

/** A request's tag (flag S6): today's words, in the reference's tones (amber waiting, green closed). */
export function requestTag(status: MySupportRequest['status']): {
  word: 'Waiting' | 'Closed';
  tone: 'warn' | 'ok';
} {
  return status === 'waiting'
    ? { word: 'Waiting', tone: 'warn' }
    : { word: 'Closed', tone: 'ok' };
}

/** The smallest tip on a page: its own minimum when it set one, else the live floor every page has. */
export function smallestTipMinor(
  tipAmounts: { minMinor: string } | null | undefined,
  floorMinor: bigint,
): bigint {
  return tipAmounts ? BigInt(tipAmounts.minMinor) : floorMinor;
}

/**
 * Quick answers (flag S7): only what live data backs. The keep percentages come from TipMe's live
 * plan fees and the smallest tip from this page's own live minimum; an answer whose figure is not
 * read is left out. The reference's answers about withdrawal speed, other currencies and how often
 * a handle can change are not here: nothing in the product backs those words.
 */
export function quickAnswers(input: {
  keepFree: number | null;
  keepPro: number | null;
  minTipMinor: bigint | null;
}): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = [];
  if (input.keepFree !== null && input.keepPro !== null)
    out.push({
      q: 'How much do I keep?',
      a: `On Free you keep ${input.keepFree}% of each tip. On Pro you keep ${input.keepPro}%.`,
    });
  if (input.minTipMinor !== null)
    out.push({
      q: 'What’s the smallest tip?',
      a: `${formatNaira(input.minTipMinor)} on your page. On Pro you can set your own minimum.`,
    });
  return out;
}
