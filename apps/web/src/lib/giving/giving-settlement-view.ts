import type {
  OrganisationSettlement,
  OrganisationWithdrawalRow,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { formatNaira } from '../demo-amount.ts';
import { codeRequestRefusal } from '../email-code-words.ts';
import { withdrawSummary } from '../withdraw-state.ts';

// TipMe Giving, slice 3b (Task 15): the Settlement view, the withdraw sheet and Paid out, decided
// from the API's answers alone (pure, so they are tested without React). The web never works out a
// fee: every amount here is one the API sent.

const COPY = GIVING_SETTLEMENT_COPY;
const ROWS = COPY.settlement.rows;

/** Settlement is read by the owner, HQ admins, Finance and branch admins; a Viewer is refused. */
export const mayReadSettlement = (role: string): boolean =>
  readsOrganisationMoney(role) || role === 'branch_admin';

/** The organisation's own money (totals, withdrawals, Paid out): the owner, HQ admins and Finance. */
export const readsOrganisationMoney = (role: string): boolean =>
  role === 'owner' || role === 'hq_admin' || role === 'finance';

export type SettlementLine = {
  key: string;
  label: string;
  minor: string;
  hint?: string;
};

/** A total: one figure, or a group of lines (Fees, Pending) that the web never adds up. */
export type SettlementRow = {
  key: 'given' | 'fees' | 'paidOut' | 'pending';
  label: string;
  minor?: string;
  hint?: string;
  lines?: SettlementLine[];
};

type OrganisationTotals = Extract<
  OrganisationSettlement,
  { scope: 'organisation' }
>['totals'];

/** Spec §11: Given, Fees (gift fees, then withdrawal fees), Paid out, Pending (held, account, on its way). */
export function settlementRows(totals: OrganisationTotals): SettlementRow[] {
  return [
    { key: 'given', label: ROWS.given, minor: totals.givenMinor },
    {
      key: 'fees',
      label: ROWS.fees,
      lines: [
        { key: 'giftFees', label: ROWS.giftFees, minor: totals.giftFeesMinor },
        {
          key: 'withdrawalFees',
          label: ROWS.withdrawalFees,
          minor: totals.withdrawalFeesMinor,
        },
      ],
    },
    {
      key: 'paidOut',
      label: ROWS.paidOut,
      minor: totals.paidOutMinor,
      hint: ROWS.paidOutHint,
    },
    {
      key: 'pending',
      label: ROWS.pending,
      lines: [
        {
          key: 'held',
          label: ROWS.held,
          minor: totals.pending.heldMinor,
          hint: ROWS.heldHint,
        },
        {
          key: 'inAccount',
          label: ROWS.inAccount,
          minor: totals.pending.inAccountMinor,
        },
        {
          key: 'inWithdrawal',
          label: ROWS.inWithdrawal,
          minor: totals.pending.inWithdrawalMinor,
          hint: ROWS.inWithdrawalHint,
        },
      ],
    },
  ];
}

/** A branch admin's view: its branch's given and gift fees, never the organisation's money. */
export function branchSettlementRows(branch: {
  givenMinor: string;
  giftFeesMinor: string;
}): SettlementRow[] {
  return [
    { key: 'given', label: ROWS.given, minor: branch.givenMinor },
    {
      key: 'fees',
      label: ROWS.fees,
      lines: [
        { key: 'giftFees', label: ROWS.giftFees, minor: branch.giftFeesMinor },
      ],
    },
  ];
}

export const withdrawalStatusWords = (
  status: OrganisationWithdrawalRow['status'],
): string => COPY.withdrawals.status[status];

export const withdrawalPartWords = (
  status: OrganisationWithdrawalRow['parts'][number]['status'],
): string => COPY.withdrawals.partStatus[status];

/** A gift's fee line: "Fee ₦3,000 · To your organisation ₦97,000", both from the API. */
export const feeLine = (part: {
  feeMinor: string;
  organisationMinor: string;
}): string =>
  COPY.gift.feeLine(
    formatNaira(part.feeMinor),
    formatNaira(part.organisationMinor),
  );

/** Where a gift's money went (call S18): You collect's account, or the bank for direct. */
export function paidOutWords(to: 'account' | 'bank' | null): string {
  if (to === 'account') return COPY.gift.paidOutToAccount;
  if (to === 'bank') return COPY.gift.paidOutToBank;
  return COPY.gift.notPaidOut;
}

type ReadyQuote = Extract<WithdrawalQuoteResponse, { state: 'ready' }>;

/**
 * The fee on this amount as the quote prices it (the part that carries it), else the quote's own.
 * Only read to name the fee TipMe pays: what comes off the amount is `withdrawSummary`'s.
 */
function quotedFee(quote: ReadyQuote): bigint {
  const parts = quote.feeParts ?? [];
  for (const part of parts)
    if (BigInt(part.feeMinor) > BigInt(0)) return BigInt(part.feeMinor);
  return BigInt(quote.feeMinor);
}

/**
 * The sheet's fee line and what reaches the bank for `chosen`, from the quote (the same split the
 * request makes, `withdrawSummary`). With TipMe paying (a waiver), the fee line says so and the
 * whole amount reaches the bank. Null without a ready quote or when nothing would arrive.
 */
export function withdrawFeeLines(
  quote: WithdrawalQuoteResponse | null,
  chosen: bigint,
): { fee: string; reaches: string; feePaidBy: 'user' | 'tipme' } | null {
  if (quote?.state !== 'ready') return null;
  const summary = withdrawSummary(quote, chosen);
  if (!summary) return null;
  const reaches = COPY.withdraw.reaches(formatNaira(summary.receiveMinor));
  if (summary.feePaidBy === 'tipme') {
    const fee = quotedFee(quote);
    return {
      fee:
        fee > BigInt(0)
          ? COPY.withdraw.tipmePays(formatNaira(fee))
          : COPY.withdraw.tipmePaysNoFee,
      reaches,
      feePaidBy: 'tipme',
    };
  }
  return {
    fee: COPY.withdraw.feeLine(formatNaira(summary.feeMinor)),
    reaches,
    feePaidBy: 'user',
  };
}

export type WithdrawSheetState = {
  canWithdraw: boolean;
  /** The most that can be asked for now: the quote's, never more; zero when refused. */
  withdrawableMinor: bigint;
  notice: { title: string; body: string };
};

/** What the sheet says and allows, from the organisation's quote. No quote is never a yes. */
export function withdrawSheetState(
  quote: WithdrawalQuoteResponse | null,
): WithdrawSheetState {
  const S = COPY.withdraw.states;
  const no = (title: string, body: string): WithdrawSheetState => ({
    canWithdraw: false,
    withdrawableMinor: BigInt(0),
    notice: { title, body },
  });
  if (!quote || quote.state === 'provider_unavailable')
    return no(S.unavailableTitle, S.unavailable);
  switch (quote.state) {
    case 'paused':
      return no(
        S.pausedTitle,
        quote.reason === 'switched_off' ? S.paused : S.pausedReview,
      );
    case 'setup_needed':
      return no(S.setUpTitle, S.setUp);
    case 'no_destination':
      return no(S.noBankTitle, S.noBank);
    case 'destination_pending':
      return no(S.bankCheckTitle, S.bankCheck);
    case 'ready': {
      const withdrawable = BigInt(quote.withdrawableMinor);
      if (withdrawable === BigInt(0)) return no(S.nothingTitle, S.nothing);
      const userFee =
        quote.feePaidBy === 'user' ? BigInt(quote.feeMinor) : BigInt(0);
      if (withdrawable <= userFee)
        return no(
          S.nothingTitle,
          S.belowFee(formatNaira(withdrawable), formatNaira(userFee)),
        );
      return {
        canWithdraw: true,
        withdrawableMinor: withdrawable,
        notice: {
          title: S.readyTitle,
          body: S.ready(
            formatNaira(withdrawable),
            `${quote.destination.bankName} ••${quote.destination.last4}`,
          ),
        },
      };
    }
  }
}

/** The first naira amount in the API's own words for a refusal, as it wrote it ("₦500,000"). */
const amountIn = (message: string | undefined): string | null =>
  message?.match(/₦[0-9][0-9,]*(\.[0-9]{2})?/)?.[0] ?? null;

/**
 * A refused withdrawal's words, by its code. The two limits name the amount the API gave in its
 * message; without one they say it in general. Anything unknown may have followed a request that
 * arrived, so it says to check before trying again.
 */
export function withdrawRefusalWords(
  code: string,
  message?: string,
  /** A code request's wait, when it sent nothing (18 Dec 2026). */
  retryAfterSeconds?: number,
): string {
  const waited = codeRequestRefusal({
    code,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  });
  if (waited) return waited;
  const W = COPY.withdraw;
  const amount = amountIn(message);
  if (code === 'WITHDRAWAL_FIRST_CAP' && amount) return W.firstCap(amount);
  if (code === 'WITHDRAWAL_DAILY_LIMIT' && amount) return W.dailyLimit(amount);
  const refusals: Record<string, string> = W.refusals;
  return refusals[code] ?? W.refusals.fallback;
}

/** Refusals about the amount or the account: nothing was recorded; choose the amount again. */
const AMOUNT_REFUSALS: ReadonlySet<string> = new Set([
  'INSUFFICIENT_BALANCE',
  'WITHDRAWAL_FIRST_CAP',
  'WITHDRAWAL_DAILY_LIMIT',
  'WITHDRAWAL_TOO_SMALL',
  'WITHDRAWAL_BELOW_FEE',
  'WITHDRAWAL_FEE_CHANGED',
  'GIVING_BANK_NEEDED',
  'WITHDRAWALS_PAUSED',
  'WITHDRAWALS_SWITCHED_OFF',
  'PAYOUT_DESTINATION_NEEDED',
  'PAYOUT_SETUP_NEEDED',
  'PAYOUT_PROVIDER_UNAVAILABLE',
]);

/**
 * Where a refused withdrawal leaves the sheet: `code` for a wrong or locked code (nothing was
 * asked); `amount` for a refusal about the amount or the account (figures read again, a new key);
 * `refused` when this person may no longer withdraw (the sheet ends, no form); `unsure` for
 * anything else, which may have followed a request that arrived (the key stays, the list is read
 * again).
 */
export function refusalStep(
  code: string,
): 'code' | 'amount' | 'refused' | 'unsure' {
  if (
    code === 'CODE_INVALID' ||
    code === 'CODE_EXPIRED' ||
    code === 'SIGN_IN_LOCKED' ||
    code === 'RATE_LIMITED'
  )
    return 'code';
  if (code === 'GIVING_WITHDRAW_NOT_ALLOWED') return 'refused';
  if (AMOUNT_REFUSALS.has(code)) return 'amount';
  return 'unsure';
}
