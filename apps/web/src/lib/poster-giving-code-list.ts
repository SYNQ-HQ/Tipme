import { emphasis } from './poster-giving-settlement.ts';

// The poster Codes section's decisions as pure functions (the Giving board's G19, 15 Dec 2026: L1
// on the base scene under "Set up.", with the first sign on paper). Relative imports only: node
// --test reads this file. The codes, the signs and every word are today's (useGivingCodes,
// GIVING_COPY.setup.codes).

type OrganisationStatus = 'pending' | 'verified' | 'suspended';

/**
 * What stands in for the codes, in the order today's section decides it: paused by TipMe, not
 * verified yet, still reading, a failed read, nothing in force. Null when there are codes to show.
 */
export function codeListBlock({
  status,
  origin,
  codes,
}: {
  status: OrganisationStatus;
  origin: string | null | undefined;
  codes: readonly unknown[] | null | undefined;
}): 'paused' | 'notVerified' | 'loading' | 'failed' | 'empty' | null {
  if (status === 'suspended') return 'paused';
  if (status !== 'verified') return 'notVerified';
  if (codes === undefined || !origin) return 'loading';
  if (codes === null) return 'failed';
  return codes.length === 0 ? 'empty' : null;
}

/** The board's highlighted words in each of today's sentences (G19's say). */
const HIGHLIGHT = {
  lead: 'never needs reprinting',
  notVerified: 'no code goes up',
  paused: 'can’t be printed',
} as const;

/** Today's sentence, with the board's highlight. */
export const codeListSay = (kind: keyof typeof HIGHLIGHT, sentence: string) =>
  emphasis(sentence, HIGHLIGHT[kind]);

/** The board's lean for the first sign, on paper beside the list (degrees). */
export const SIGN_TILT = -3;
