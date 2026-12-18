// One money vocabulary and one total (flow fixes #9, #11; owner, 18 Dec 2026). Pure, so unit
// tested; relative imports only: node --test reads this file.
import type {
  DashboardSummary,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import { COLLECT_HELD_WORDS, MONEY_WORDS } from '@tipme/contracts/copy';
import { formatNaira } from './demo-amount.ts';
import { dateOf, timeOf } from './lagos-time.ts';
import { withdrawableNow } from './withdraw-state.ts';

export type MoneySummary = Pick<
  DashboardSummary,
  | 'availableMinor'
  | 'confirmingMinor'
  | 'keptMinor'
  | 'onItsWayMinor'
  | 'refundHeldMinor'
> &
  // Read as "0" (or null) when absent: an API from before fix round 1 (I4) or G1 doesn't send them.
  Partial<
    Pick<
      DashboardSummary,
      'disputeHeldMinor' | 'refundReservedMinor' | 'arrivingReadyAt'
    >
  >;

export interface MoneyPart {
  /** `limit`: the On hold row the new-account limits hold, apart from other On hold money. */
  key: 'arriving' | 'kept' | 'ready' | 'on_hold' | 'limit';
  label: string;
  minor: string;
  /** A short reason beside the part: "New account limit" or "Daily limit" (the limits' row). */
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
   * "Ready to withdraw by {time}" (G1 item 1): Home's line for the arriving part, when the parts
   * show it with its time. Null otherwise. Names no amount.
   */
  readyByLine: string | null;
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
  /** The limits' reason (collectLimitNote); "New account limit" when not given. */
  limitNote?: string | null;
  /** The person has new-account limits (hasCollectLimits): "Ready to withdraw by" must fit them. */
  limitsApply?: boolean;
  /** The quote's room under those limits (limitRoomFromQuote); null or absent when not known. */
  limitRoomMinor?: bigint | null;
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
    BigInt(summary.refundReservedMinor ?? '0') +
    BigInt(summary.disputeHeldMinor ?? '0')
  ).toString();
}

/** 19 Dec, 14:05: when arriving money is ready, in Lagos time (lagos-time's date and time). */
export function readyByTime(iso: string): string {
  return `${dateOf(iso)}, ${timeOf(iso)}`;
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
  input: {
    summary: MoneySummary;
    /** The clock (tests pin it): a time that has passed is no longer said. */
    now?: Date;
  } & ReadyRead,
): MoneyBreakdown {
  const { summary } = input;
  const zero = BigInt(0);
  const available = BigInt(summary.availableMinor);
  const result = (
    parts: MoneyPart[],
    readyByLine: string | null = null,
  ): MoneyBreakdown => ({
    totalMinor: moneyTotalMinor(summary),
    readyLine: readyLine(input.ready),
    readyMinor:
      input.ready !== null && input.ready > zero
        ? input.ready.toString()
        : null,
    readyByLine,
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
    BigInt(summary.refundReservedMinor ?? '0') +
    BigInt(summary.disputeHeldMinor ?? '0') +
    rest -
    reaching -
    limit;
  // G1 item 1: the release time covers only the money on its way from TipMe, so it is said only
  // when that is all the arriving money (nothing being confirmed, nothing still reaching). Fix
  // round 1: only while it is still ahead, and only when the new-account limits can't hold any of
  // it then: what is ready now and all that arrives fit in the room they leave (I1). Limits with no
  // known room promise nothing.
  const at = summary.arrivingReadyAt;
  const fitsLimits =
    !input.limitsApply ||
    (input.limitRoomMinor !== undefined &&
      input.limitRoomMinor !== null &&
      limit === zero &&
      ready + arriving <= input.limitRoomMinor);
  const readyBy =
    at &&
    arriving === BigInt(summary.onItsWayMinor) &&
    Date.parse(at) > (input.now ?? new Date()).getTime() &&
    fitsLimits
      ? MONEY_WORDS.readyBy(readyByTime(at))
      : null;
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
  add('arriving', readyBy ?? MONEY_WORDS.arriving, arriving);
  add('kept', COLLECT_HELD_WORDS.kept, BigInt(summary.keptMinor));
  add('ready', MONEY_WORDS.ready, ready);
  add('on_hold', MONEY_WORDS.onHold, onHold);
  add(
    'limit',
    MONEY_WORDS.onHold,
    limit,
    input.limitNote ?? MONEY_WORDS.newAccountLimit,
  );
  return result(parts, arriving > zero ? readyBy : null);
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
 * Why the limits hold part of the balance (G1 item 5): "New account limit" while the
 * first-withdrawal cap applies (with or without the daily limit), "Daily limit" once only the daily
 * limit does. Null without either.
 */
export function collectLimitNote(
  collect: {
    firstWithdrawalCapMinor: string | null;
    dailyLimitMinor: string | null;
  } | null,
): string | null {
  if (collect?.firstWithdrawalCapMinor) return MONEY_WORDS.newAccountLimit;
  if (collect?.dailyLimitMinor) return MONEY_WORDS.dailyLimit;
  return null;
}

/** The quote's room under the new-account limits (G1 fix round 1); null when it says none. */
export function limitRoomFromQuote(
  quote: WithdrawalQuoteResponse | null,
): bigint | null {
  if (quote?.state !== 'ready' || !quote.limitRoomMinor) return null;
  return BigInt(quote.limitRoomMinor);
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
  /** collectLimitNote: the limits' reason (G1 item 5). */
  limitNote?: string | null;
}): ReadyRead {
  const read = readyOfQuote(input);
  return input.collectLimits
    ? {
        ...read,
        limitsApply: true,
        limitRoomMinor: limitRoomFromQuote(input.quote),
      }
    : read;
}

function readyOfQuote(input: Parameters<typeof readyFromQuote>[0]): ReadyRead {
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
    limitNote: input.limitNote ?? null,
  };
}
