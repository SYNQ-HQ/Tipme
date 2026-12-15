import { emphasis } from './poster-giving-settlement.ts';

// The poster Branches' decisions as pure functions (the Giving board's G17, 15 Dec 2026: L1 calm
// list under the Giving home's "Set up."). Relative imports only: node --test reads this file.
// Every word is today's (GIVING_COPY.setup.branches).

/** The board's highlight in each of today's leads: on, off, and Free's "part of Giving Pro". */
const HIGHLIGHTS = ['its own page and code', 'one page', 'Giving Pro'];

/** Today's lead, with the board's highlight where it holds one (left whole otherwise). */
export function branchesSay(lead: string) {
  const words = HIGHLIGHTS.find((phrase) => lead.includes(phrase)) ?? '';
  return emphasis(lead, words);
}
