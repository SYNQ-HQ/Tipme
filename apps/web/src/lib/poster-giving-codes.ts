import { emphasis } from './poster-giving-settlement.ts';

// The poster Print your codes' decisions as pure functions (the Giving board's G10, 15 Dec 2026: L2
// on the lilac scene, like My QR). Relative imports only: node --test reads this file. The printed
// sheets are today's (drawLocationSign); every word is today's (GIVING_COPY.setup.codes).

/** The print page itself. Next keeps a hidden earlier route mounted (cacheComponents). */
export const isGivingCodesPrintPath = (pathname: string): boolean =>
  pathname === '/dashboard/giving/codes/print' ||
  pathname === '/dashboard/giving/codes/print/';

type OrganisationStatus = 'pending' | 'verified' | 'suspended';

/**
 * What stands in for the codes, as today's page decides it (a failed read; codes only once
 * verified), with the board's own Paused state for an organisation TipMe has paused (today's
 * `paused` words). Null when there are codes to show.
 */
export function codesBlock(
  answer: 'failed' | { status: OrganisationStatus; codes: unknown[] | null },
): 'failed' | 'notVerified' | 'paused' | null {
  if (answer === 'failed') return 'failed';
  if (answer.codes) return null;
  if (answer.status === 'verified') return 'failed';
  return answer.status === 'suspended' ? 'paused' : 'notVerified';
}

/** The board's highlighted words in each of today's sentences (G10's say). */
const HIGHLIGHT = {
  notVerified: 'no code goes up',
  paused: 'can’t be printed',
  failed: 'didn’t load',
  none: '',
} as const;

/** Today's sentence, with the board's highlight: the organisation's name in the lead. */
export const codesSay = (
  kind: 'lead' | keyof typeof HIGHLIGHT,
  sentence: string,
  organisation: string,
) => emphasis(sentence, kind === 'lead' ? organisation : HIGHLIGHT[kind]);

/** The board's tilt for the sign at `index` (G10: -2, 1.5, -1, 2, -1.5 degrees, in turn). */
const LEANS = [-2, 1.5, -1, 2, -1.5];
export const signLean = (index: number): number => LEANS[index % LEANS.length]!;
