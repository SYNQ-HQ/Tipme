// The poster Reports' decisions as pure functions (the Giving board's G5, 15 Dec 2026, on the purple
// scene). Relative imports only: node --test reads this file. Nothing here changes a word: the
// sentences, the period and the reports are today's.

/** The Reports page itself. Next keeps a hidden earlier route mounted (cacheComponents). */
export const isGivingReportsPath = (pathname: string): boolean =>
  pathname === '/dashboard/giving/reports' ||
  pathname === '/dashboard/giving/reports/';

/**
 * Today's sentence split round the board's highlight (G5's say: "Confirmed gifts only.", "the branch
 * you look after", "Giving Pro"). When the words no longer hold the phrase, the whole sentence is
 * plain: the highlight goes, never a word.
 */
export function sayParts(
  text: string,
  phrase: string,
): { before: string; em: string; after: string } {
  const at = phrase ? text.indexOf(phrase) : -1;
  if (at < 0) return { before: text, em: '', after: '' };
  return {
    before: text.slice(0, at),
    em: phrase,
    after: text.slice(at + phrase.length),
  };
}
