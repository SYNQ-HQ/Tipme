// One money vocabulary and one total (flow fixes #9, #11; owner, 18 Dec 2026). Pure, so unit
// tested; relative imports only: node --test reads this file.
import type {
  DashboardSummary,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import { COLLECT_HELD_WORDS, MONEY_WORDS } from '@tipme/contracts/copy';
import { formatNaira } from './demo-amount.ts';
import { withdrawableNow } from './withdraw-state.ts';

export type MoneySummary = Pick<
  DashboardSummary,
  | 'availableMinor'
  | 'confirmingMinor'
  | 'keptMinor'
  | 'onItsWayMinor'
  | 'refundHeldMinor'
>;

export interface MoneyPart {
  key: 'arriving' | 'kept' | 'ready' | 'on_hold';
  label: string;
  minor: string;
}

export interface MoneyBreakdown {
  /** Home's big number and Withdraw's top figure: the same total. */
  totalMinor: string;
  /** "₦Y ready to withdraw" (or "Nothing ready to withdraw yet"); null while not known. */
  readyLine: string | null;
  /** Arriving, kept (You collect, no bank), ready and on hold: only the non-zero ones. */
  parts: MoneyPart[];
}

/**
 * Everything that is the person's: being checked and on its way (arriving), kept until they add a
 * bank, their balance, and what is held for a refund. Money held for a dispute isn't in the
 * summary; Home's and Withdraw's dispute notice says it.
 */
export function moneyTotalMinor(summary: MoneySummary): string {
  return (
    BigInt(summary.availableMinor) +
    BigInt(summary.confirmingMinor) +
    BigInt(summary.keptMinor) +
    BigInt(summary.onItsWayMinor) +
    BigInt(summary.refundHeldMinor)
  ).toString();
}

/** The one line under the total; null while what can go now isn't known (no line is guessed). */
export function readyLine(ready: bigint | null): string | null {
  if (ready === null) return null;
  return ready > BigInt(0)
    ? MONEY_WORDS.readyLine(formatNaira(ready))
    : MONEY_WORDS.nothingReady;
}

/**
 * The total, its line and its parts. `ready` is what can go now (withdrawableNow, the quote's
 * rule), or null before the quote answers: then the balance is shown as ready and no line is said.
 * Of the balance, what the quote doesn't allow is on hold (paused, a check, no bank), except
 * `stillArrivingMinor`, which a ready quote says is still reaching the person's account. So the
 * parts always add up to the total, and the ready part is the ready line.
 */
export function moneyBreakdown(input: {
  summary: MoneySummary;
  ready: bigint | null;
  stillArrivingMinor?: bigint;
}): MoneyBreakdown {
  const { summary } = input;
  const zero = BigInt(0);
  const available = BigInt(summary.availableMinor);
  const positive = available > zero ? available : zero;
  const ready =
    input.ready === null
      ? positive
      : input.ready < positive
        ? input.ready
        : positive;
  const rest = positive - ready;
  const reaching =
    input.stillArrivingMinor && input.stillArrivingMinor > zero
      ? input.stillArrivingMinor < rest
        ? input.stillArrivingMinor
        : rest
      : zero;
  const arriving =
    BigInt(summary.confirmingMinor) + BigInt(summary.onItsWayMinor) + reaching;
  const onHold = BigInt(summary.refundHeldMinor) + rest - reaching;
  const parts: MoneyPart[] = [];
  const add = (key: MoneyPart['key'], label: string, minor: bigint) => {
    if (minor > zero) parts.push({ key, label, minor: minor.toString() });
  };
  add('arriving', MONEY_WORDS.arriving, arriving);
  add('kept', COLLECT_HELD_WORDS.kept, BigInt(summary.keptMinor));
  add('ready', MONEY_WORDS.ready, ready);
  add('on_hold', MONEY_WORDS.onHold, onHold);
  return {
    totalMinor: moneyTotalMinor(summary),
    readyLine: readyLine(input.ready),
    parts,
  };
}

/**
 * What can go now, from the withdrawal quote (withdrawableNow, the rule Withdraw and Home share),
 * for moneyBreakdown: null while the quote is loading, failed or must be checked again, so no line
 * is guessed. With a ready quote that allows less than the balance, the rest is still reaching the
 * person's account (arriving), unless the quote flags part of it (partial, bank needed, held
 * elsewhere); any other refusal leaves it on hold.
 */
export function readyFromQuote(input: {
  availableMinor: string;
  withdrawalsAvailable: boolean;
  quote: WithdrawalQuoteResponse | null;
  needsCheck?: boolean;
}): { ready: bigint | null; stillArrivingMinor?: bigint } {
  const { quote } = input;
  if (input.needsCheck) return { ready: null };
  if (
    (!quote || quote.state === 'provider_unavailable') &&
    input.withdrawalsAvailable
  )
    return { ready: null };
  const ready = withdrawableNow(input);
  if (quote?.state !== 'ready') return { ready };
  // Part that can't be read, needs the bank again or sits where withdrawals can't reach it is on
  // hold (WITHDRAW_SPLIT_COPY: "Some of your balance is on hold"), not arriving.
  if (quote.partial || quote.bankDetailsNeeded || quote.heldElsewhere)
    return { ready, stillArrivingMinor: BigInt(0) };
  const available = BigInt(input.availableMinor);
  const allowed = BigInt(quote.withdrawableMinor);
  return {
    ready,
    stillArrivingMinor: available > allowed ? available - allowed : BigInt(0),
  };
}
