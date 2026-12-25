import type {
  AppEarningsView,
  AppFeeLine,
  AppFeeLineState,
} from '@tipme/contracts';
import { isPinRefusal, PIN_NOT_ASKED_HERE } from '../withdraw-state.ts';
import type { TagTone } from './developer-words.ts';

// Public API step 9 (boards F2 and F4): App earnings in words. Amounts stay in kobo strings; the
// screens draw them in the money face.

export type EarningsState = 'closed' | 'empty' | 'below' | 'held' | 'balance';

/** Which F2 board state the view is. */
export function earningsState(view: AppEarningsView): EarningsState {
  if (!view.open && view.latest.length === 0 && view.balanceMinor === '0')
    return 'closed';
  if (view.belowZero) return 'below';
  if (view.latest.length === 0 && view.balanceMinor === '0') return 'empty';
  if (view.held) return 'held';
  return 'balance';
}

const TAGS: Record<AppFeeLineState, { tone: TagTone | ''; text: string }> = {
  ready: { tone: 'ok', text: 'Ready' },
  waiting: { tone: '', text: 'Waiting' },
  held: { tone: 'warn', text: 'Held' },
  refunded: { tone: 'warn', text: 'Refunded · fee kept' },
  charged_back: { tone: 'bad', text: 'Chargeback · fee taken back' },
};

/** F4's state tag. */
export const feeLineState = (state: AppFeeLineState) => TAGS[state];

/** What the app gets on a line, without its sign; `minus` for a chargeback taken back. */
export function feeLineNet(line: AppFeeLine): {
  minor: string;
  minus: boolean;
} {
  const minus = line.netMinor.startsWith('-');
  return { minor: minus ? line.netMinor.slice(1) : line.netMinor, minus };
}

const lagosDay = (date: Date) =>
  date.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const lagosTime = (date: Date) =>
  date.toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Lagos',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "Today, 09:12", "Yesterday, 19:05" or "17 Dec, 12:30", Lagos time (the board's When). */
export function feeLineWhen(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const day = lagosDay(at);
  if (day === lagosDay(now)) return `Today, ${lagosTime(at)}`;
  if (day === lagosDay(new Date(now.getTime() - 86_400_000)))
    return `Yesterday, ${lagosTime(at)}`;
  const date = at.toLocaleDateString('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
  });
  return `${date}, ${lagosTime(at)}`;
}

const HUNDRED = BigInt(100);
const nairaText = (minor: bigint) =>
  `₦${(minor / HUNDRED).toLocaleString('en-NG')}`;

/**
 * F3 (owner, 21 Dec 2026: "move app fees like tip shares"): what a withdrawal of `typed` naira
 * sends. Whole naira; the ₦50 fee comes out of the amount, so `arrivesMinor` is amount − fee.
 * `error` is the board's line when the amount is over Ready or under the smallest withdrawal.
 */
export function appWithdrawFigures(
  typed: string,
  view: Pick<
    AppEarningsView,
    'readyMinor' | 'minimumMinor' | 'withdrawalFeeMinor'
  >,
): {
  amountMinor: string | null;
  arrivesMinor: string | null;
  error: string | null;
} {
  const digits = typed.replace(/[,\s]/g, '');
  if (digits === '')
    return { amountMinor: null, arrivesMinor: null, error: null };
  if (!/^[0-9]{1,10}$/.test(digits))
    return {
      amountMinor: null,
      arrivesMinor: null,
      error: 'Whole naira only.',
    };
  const amount = BigInt(digits) * HUNDRED;
  const ready = BigInt(view.readyMinor);
  const minimum = BigInt(view.minimumMinor);
  const amountMinor = amount.toString();
  if (amount > ready)
    return {
      amountMinor,
      arrivesMinor: null,
      error: `That’s more than is ready (${nairaText(ready)}).`,
    };
  if (amount < minimum)
    return {
      amountMinor,
      arrivesMinor: null,
      error: `The smallest withdrawal is ${nairaText(minimum)}.`,
    };
  return {
    amountMinor,
    arrivesMinor: (amount - BigInt(view.withdrawalFeeMinor)).toString(),
    error: null,
  };
}

/** The sheet's words for a refused withdrawal; `below` means show F3's below-zero slip. */
export function appWithdrawRefusal(code: string): string {
  if (code === 'BALANCE_BELOW_ZERO') return 'below';
  if (code === 'PAYOUT_SETUP_NEEDED')
    return 'Check who you are for You collect first, then withdraw.';
  if (code === 'PAYOUT_DESTINATION_NEEDED')
    return 'Your bank needs a check before money can go to it.';
  if (code === 'WITHDRAWALS_PAUSED')
    return 'Withdrawals are paused on your account.';
  // The key already carried another amount: that withdrawal was recorded (as withdrawRefusal says it).
  if (code === 'IDEMPOTENCY_CONFLICT')
    return 'This withdrawal may already be on its way. Check your balance before asking again.';
  // The sheet can't ask for the withdrawal PIN yet (ADR-0017).
  if (isPinRefusal(code)) return PIN_NOT_ASKED_HERE;
  return 'That withdrawal didn’t go. Nothing left your App earnings.';
}
