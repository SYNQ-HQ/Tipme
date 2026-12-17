// G6, Settlement and withdraw (the Giving board, 15 Dec 2026): L3 on the purple scene, the withdraw
// sheet L1 on the theme's colours. Pure helpers for how the poster draws today's answers; every
// amount and word is today's (the API's figures, GIVING_SETTLEMENT_COPY).

/** The settlement page itself. */
export const isGivingSettlementPath = (pathname: string): boolean =>
  pathname === '/dashboard/giving/settlement' ||
  pathname === '/dashboard/giving/settlement/';

type WithdrawalStatus = 'on_the_way' | 'paid' | 'part_paid' | 'failed';

/** A withdrawal's status tag as the board draws it (G6 slips): the word always, a tone each. */
export type WithdrawalTag = { tone: 'ok' | 'warn' | 'bad'; dot: boolean };

export function withdrawalTag(status: WithdrawalStatus): WithdrawalTag {
  if (status === 'on_the_way') return { tone: 'warn', dot: true };
  if (status === 'paid') return { tone: 'ok', dot: false };
  if (status === 'part_paid') return { tone: 'warn', dot: false };
  return { tone: 'bad', dot: false };
}

/** A done request's part (today's PartView lamp tone) as the board's dot (.gparts i). */
export function partDot(tone: string): 'ok' | 'warn' | 'bad' {
  if (tone === 'green') return 'ok';
  if (tone === 'red') return 'bad';
  return 'warn';
}

/** The board's leans for the clipped withdrawal slips, in turn. */
const LEANS = [-2.4, 1.8, -1.2, 2.6];
export const slipLean = (index: number): number =>
  LEANS[index % LEANS.length] ?? 0;

export type TapeFact = { id: string; label: string; minor: string };

/**
 * The tape under the head (board G6): the two newest withdrawals in today's status words with what
 * they sent, then Paid out all time. Before the list is read, or with none, Paid out alone.
 */
export function settlementTape(
  rows:
    | readonly {
        groupId: string;
        status: WithdrawalStatus;
        amountMinor: string;
      }[]
    | null,
  paidOutMinor: string,
  words: Record<WithdrawalStatus, string>,
  paidOutLabel: string,
): TapeFact[] {
  return [
    ...(rows ?? []).slice(0, 2).map((row) => ({
      id: row.groupId,
      label: words[row.status],
      minor: row.amountMinor,
    })),
    { id: 'paid-out', label: paidOutLabel, minor: paidOutMinor },
  ];
}

/** Today's sentence around the board's highlighted words; left whole when they aren't in it. */
export function emphasis(
  sentence: string,
  words: string,
): { before: string; em: string; after: string } {
  const at = words ? sentence.indexOf(words) : -1;
  if (at < 0) return { before: sentence, em: '', after: '' };
  return {
    before: sentence.slice(0, at),
    em: words,
    after: sentence.slice(at + words.length),
  };
}
