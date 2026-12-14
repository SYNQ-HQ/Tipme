// The poster Withdraw's lower half (plan 2026-12-12-dashboard-withdraw-fidelity, Task 6): what a
// withdrawal row and the tape say, as the reference's (every-screen.html 1549–1554), only from the
// state the API reports. Pure, so unit tested. Relative imports only: node --test reads this file.
import type { WithdrawalRow } from '@tipme/contracts';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import { dateOf, timeOf } from './lagos-time.ts';

const MINUTE = 60_000;

/**
 * How long a paid withdrawal took, from request to payment: "21 min" under an hour, "3 h" under a
 * day, then "1 day", "3 days" (the reference says minutes only; hours and days are the owner's
 * addition, 13 Dec). Nothing for one not paid, or paid in under a minute: never an invented time.
 */
export function sentIn(
  requestedAt: string,
  paidAt: string | null,
): string | null {
  if (!paidAt) return null;
  const minutes = Math.floor(
    (Date.parse(paidAt) - Date.parse(requestedAt)) / MINUTE,
  );
  if (minutes < 1) return null;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
}

export interface RowTag {
  tone: 'ok' | 'warn' | 'bad';
  text: string;
  /** The amber blinking dot of something still moving. */
  dot: boolean;
}

/** A row's status tag (COMPONENTS §9): green sent, amber moving or checked, red failed. */
export function rowTag(row: WithdrawalRow): RowTag {
  const parts = row.parts ?? [];
  const sentParts = parts.filter((part) => part.state === 'sent').length;
  if (parts.length > 1 && sentParts > 0 && sentParts < parts.length)
    return { tone: 'warn', text: WITHDRAW_SPLIT_COPY.partlySent, dot: true };
  switch (row.state) {
    case 'sent': {
      const took = sentIn(row.requestedAt, row.paidAt);
      return {
        tone: 'ok',
        text: took ? `Sent in ${took}` : 'Sent',
        dot: false,
      };
    }
    case 'in_review':
      // Flag F10: the same words as today's row and the money act.
      return { tone: 'warn', text: 'Being checked', dot: true };
    case 'failed':
      return { tone: 'bad', text: 'Failed', dot: false };
    case 'reversed':
      return { tone: 'bad', text: 'Reversed', dot: false };
    case 'processing':
      return { tone: 'warn', text: 'On its way', dot: true };
    default:
      // Requested (or a state this page doesn't know): the act's words (review I5).
      return { tone: 'warn', text: 'Leaving TipMe', dot: true };
  }
}

/**
 * A row's small line: when it was asked for, in Lagos ("3 Dec, 14:00"), and the bank recorded on
 * it ("· GTBank ••4821"), never the bank on the account now.
 */
export function rowLine(row: WithdrawalRow): string {
  const when = `${dateOf(row.requestedAt)}, ${timeOf(row.requestedAt)}`;
  return row.bank ? `${when} · ${row.bank.bankName} ••${row.bank.last4}` : when;
}

export interface TapeFact {
  id: string;
  /** Said first, in bold (the reference's <b>₦40,000</b>). */
  amountMinor: string | null;
  /** Bold words said first, when there is no amount. */
  lead?: string;
  words: string;
}

/**
 * The tape under the cards (reference 1554): each withdrawal that landed or is still moving, in the
 * row tag's and the act's words (review I5); a failed
 * or reversed one is left out. None yet: the reference's share lines. Not read yet: nothing.
 */
export function tapeItems(rows: WithdrawalRow[] | null): TapeFact[] {
  if (rows === null) return [];
  if (rows.length === 0)
    return [
      { id: 'share', amountMinor: null, words: 'Share your link' },
      {
        id: 'tip',
        amountMinor: null,
        lead: 'A little tip',
        words: 'goes a long way',
      },
    ];
  return rows.flatMap((row): TapeFact[] => {
    if (row.state === 'failed' || row.state === 'reversed') return [];
    if (row.state === 'sent') {
      const took = sentIn(row.requestedAt, row.paidAt);
      return [
        {
          id: row.payoutId,
          amountMinor: row.amountMinor,
          words: took ? `landed in ${took}` : 'landed',
        },
      ];
    }
    const words =
      row.state === 'processing'
        ? 'on its way'
        : row.state === 'in_review'
          ? 'being checked'
          : 'leaving TipMe';
    return [{ id: row.payoutId, amountMinor: row.amountMinor, words }];
  });
}
