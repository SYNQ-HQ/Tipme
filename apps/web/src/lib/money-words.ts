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
> &
  // Read as "0" when absent: an API from before fix round 1 (I4) doesn't send it.
  Partial<Pick<DashboardSummary, 'disputeHeldMinor'>>;

export interface MoneyPart {
  /** `limit`: the On hold row the new-account limits hold, apart from other On hold money. */
  key: 'arriving' | 'kept' | 'ready' | 'on_hold' | 'limit';
  label: string;
  minor: string;
  /** A short reason under the part: "New account limit" when the limits hold some of it. */
  note?: string;
}

export interface MoneyBreakdown {
  /** Home's big number and Withdraw's top figure: the same total. */
  totalMinor: string;
  /** "₦Y ready to withdraw" (or "Nothing ready to withdraw yet"); null while not known. */
  readyLine: string | null;
  /** Y, when the line names an amount: a screen hiding amounts hides it (fix round 1, M4). */
  readyMinor: string | null;
  /**
   * Arriving, kept (You collect, no bank), ready and on hold: only the non-zero ones, adding up to
   * the total. Empty whenever a part would guess or mislead: what can go isn't known yet, the
   * balance is below zero, a direct page has no bank, or the balance is under the fee (fix round 1,
   * I2, I3, M2); the screen's own notice says why.
   */
  parts: MoneyPart[];
}

/** What the quote says of the balance, for moneyBreakdown (readyFromQuote). */
export interface ReadyRead {
  /** What can go now (withdrawableNow); null while it isn't known. */
  ready: bigint | null;
  /** Of the rest, what the payment partner hasn't received yet: arriving. */
  stillArrivingMinor?: bigint;
  /** Of the rest, what the new-account limits hold (first cap, daily limit): on hold. */
  limitMinor?: bigint;
  /** No parts: no bank on a direct page, or a balance under the fee (M2). */
  hideParts?: boolean;
}

/**
 * Everything that is the person's: being checked and on its way (arriving), kept until they add a
 * bank, their balance, and what is held for a refund or a dispute (on hold).
 */
export function moneyTotalMinor(summary: MoneySummary): string {
  return (
    BigInt(summary.availableMinor) +
    BigInt(summary.confirmingMinor) +
    BigInt(summary.keptMinor) +
    BigInt(summary.onItsWayMinor) +
    BigInt(summary.refundHeldMinor) +
    BigInt(summary.disputeHeldMinor ?? '0')
  ).toString();
}

/** The one line under the total; null while what can go now isn't known (no line is guessed). */
export function readyLine(ready: bigint | null): string | null {
  if (ready === null) return null;
  return ready > BigInt(0)
    ? MONEY_WORDS.readyLine(formatNaira(ready))
    : MONEY_WORDS.nothingReady;
}

/** At least nothing, and at most `most`. */
const within = (part: bigint | undefined, most: bigint) => {
  const zero = BigInt(0);
  if (!part || part <= zero || most <= zero) return zero;
  return part < most ? part : most;
};

/**
 * The total, its line and its parts. `ready` is what can go now (withdrawableNow, the quote's
 * rule). Of the balance, what can't go is on hold (a refund, a dispute, paused, a check, the
 * new-account limits), except `stillArrivingMinor`, which the payment partner hasn't received yet.
 * With parts shown they add up to the total, and the ready part is the ready line.
 */
export function moneyBreakdown(
  input: { summary: MoneySummary } & ReadyRead,
): MoneyBreakdown {
  const { summary } = input;
  const zero = BigInt(0);
  const available = BigInt(summary.availableMinor);
  const result = (parts: MoneyPart[]): MoneyBreakdown => ({
    totalMinor: moneyTotalMinor(summary),
    readyLine: readyLine(input.ready),
    readyMinor:
      input.ready !== null && input.ready > zero
        ? input.ready.toString()
        : null,
    parts,
  });
  if (input.ready === null || available < zero || input.hideParts)
    return result([]);
  const ready = input.ready < available ? input.ready : available;
  const rest = available - ready;
  const reaching = within(input.stillArrivingMinor, rest);
  const limit = within(input.limitMinor, rest - reaching);
  const arriving =
    BigInt(summary.confirmingMinor) + BigInt(summary.onItsWayMinor) + reaching;
  // The limits' part is its own row, so no other hold (a refund, a dispute) takes its reason.
  const onHold =
    BigInt(summary.refundHeldMinor) +
    BigInt(summary.disputeHeldMinor ?? '0') +
    rest -
    reaching -
    limit;
  const parts: MoneyPart[] = [];
  const add = (
    key: MoneyPart['key'],
    label: string,
    minor: bigint,
    note?: string,
  ) => {
    if (minor > zero)
      parts.push({
        key,
        label,
        minor: minor.toString(),
        ...(note ? { note } : {}),
      });
  };
  add('arriving', MONEY_WORDS.arriving, arriving);
  add('kept', COLLECT_HELD_WORDS.kept, BigInt(summary.keptMinor));
  add('ready', MONEY_WORDS.ready, ready);
  add('on_hold', MONEY_WORDS.onHold, onHold);
  add('limit', MONEY_WORDS.onHold, limit, MONEY_WORDS.newAccountLimit);
  return result(parts);
}

/**
 * Whether the person has new-account limits (a first-withdrawal cap or a daily limit: You collect).
 * Only then can a quote's shortfall be the limits; a direct page's is plain On hold (I6).
 */
export function hasCollectLimits(
  collect: {
    firstWithdrawalCapMinor: string | null;
    dailyLimitMinor: string | null;
  } | null,
): boolean {
  return Boolean(collect?.firstWithdrawalCapMinor || collect?.dailyLimitMinor);
}

/**
 * You collect with no bank yet, or with the bank to add again after a name change (readdBank):
 * nothing can go, on Home and on Withdraw alike (fix round 1, M3), whatever the quote says.
 */
export function collectBlocksWithdraw(
  collect: { verified: boolean; readdBank: boolean } | null,
): boolean {
  return collect !== null && (!collect.verified || collect.readdBank);
}

/**
 * What can go now, from the withdrawal quote (withdrawableNow, the rule Withdraw and Home share),
 * for moneyBreakdown: null while the quote is loading, failed or must be checked again, so nothing
 * is guessed. Of what a ready quote doesn't allow, only the partner's shortfall is arriving
 * (`min(balance, ledger) - provider`); what both sides hold but the new-account limits cap is on
 * hold for that reason (I1). Part the quote flags (partial, bank needed, held elsewhere) is on hold.
 */
export function readyFromQuote(input: {
  availableMinor: string;
  withdrawalsAvailable: boolean;
  quote: WithdrawalQuoteResponse | null;
  needsCheck?: boolean;
  /** collectBlocksWithdraw: nothing can go, whatever the quote says. */
  collectBlocked?: boolean;
  /** hasCollectLimits: only then is a shortfall the new-account limits (I6). */
  collectLimits?: boolean;
}): ReadyRead {
  const { quote } = input;
  const zero = BigInt(0);
  if (input.collectBlocked) return { ready: zero };
  if (input.needsCheck) return { ready: null };
  if (
    (!quote || quote.state === 'provider_unavailable') &&
    input.withdrawalsAvailable
  )
    return { ready: null };
  const ready = withdrawableNow(input);
  if (quote?.state === 'no_destination') return { ready, hideParts: true };
  if (quote?.state !== 'ready') return { ready };
  const allowed = BigInt(quote.withdrawableMinor);
  // A balance the quote allows but the fee would eat: the screen's notice says it (M2).
  if (ready === zero && allowed > zero) return { ready, hideParts: true };
  if (quote.partial || quote.bankDetailsNeeded || quote.heldElsewhere)
    return { ready };
  const available = BigInt(input.availableMinor);
  const ledger = BigInt(quote.ledgerMinor);
  const provider = BigInt(quote.providerMinor);
  const least = (...values: bigint[]) =>
    values.reduce((a, b) => (b < a ? b : a));
  const reaching = least(available, ledger) - provider;
  // A shortfall both sides hold is the limits only for someone who has them; otherwise (queued
  // withdrawals on a direct page, say) it stays plain On hold.
  const limit = input.collectLimits
    ? least(available, ledger, provider) - allowed
    : zero;
  return {
    ready,
    stillArrivingMinor: reaching > zero ? reaching : zero,
    limitMinor: limit > zero ? limit : zero,
  };
}
