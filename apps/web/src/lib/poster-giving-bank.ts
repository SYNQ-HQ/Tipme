// The poster "Your organisation's bank" decisions (the Giving board's G13, 15 Dec 2026), pure so
// node --test reads them. Relative imports only.

export type BankSlipTone = '' | 'unsure' | 'waiting' | 'done';

/**
 * The slip for today's bank state (board .gslip): none is plain, a refused name is unsure, the
 * name check, the set-up and the 24-hour wait are waiting, and ready is done.
 */
export function bankTone(
  kind: 'none' | 'checking' | 'settingUp' | 'ready' | 'held',
  refused: boolean,
): BankSlipTone {
  if (kind === 'none') return refused ? 'unsure' : '';
  return kind === 'ready' ? 'done' : 'waiting';
}

const HIGHLIGHT = 'paid out to';

/** Today's lead, with the board's highlight on "paid out to" (words without it stay whole). */
export function bankSay(lead: string): {
  before: string;
  em: string;
  after: string;
} {
  const at = lead.indexOf(HIGHLIGHT);
  if (at < 0) return { before: lead, em: '', after: '' };
  return {
    before: lead.slice(0, at),
    em: HIGHLIGHT,
    after: lead.slice(at + HIGHLIGHT.length),
  };
}

/** Beside the bank's own name for the account, once found (board G13 "found": ✓ Found). */
export const FOUND = 'Found';
