import type {
  BusinessPayoutAccountState,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import { belowWithdrawalMinimum, withdrawalMinimumMinor } from '@tipme/domain';
import { BUSINESS_SPLIT_COPY } from '@tipme/contracts/copy';
import { formatNaira } from '../demo-amount.ts';
import { dateOf, timeOf } from '../lagos-time.ts';
import { quoteNotices, type ExtraNotice } from '../withdraw-state.ts';

export interface BusinessMoneyState {
  canWithdraw: boolean;
  /** The most the owner can ask for now: what the quote allows, never more; zero when refused. */
  withdrawableMinor: bigint;
  notice: { title: string; body: string; href?: string; linkLabel?: string };
  /** Beside a ready quote: what of the balance can't go now (spec §6), in the business's words. */
  extraNotices: ExtraNotice[];
  /** The saved bank's word while TipMe holds it back (27 Dec 2026); null when its own word stands. */
  bankWord: string | null;
}

const BANK = '#business-bank';

/**
 * Business release 2, PR R2-B: what a business's Money section says and allows, from its own
 * withdrawal quote (the same states as a person's). No quote at all is one we couldn't get, never
 * a yes. Copy names "our payment partner", never the provider.
 */
export function businessMoneyState(
  quote: WithdrawalQuoteResponse | null,
  /** Staff's reason, when TipMe has suspended the business. */
  suspendedReason?: string,
): BusinessMoneyState {
  const decided = decide(quote, suspendedReason);
  const limit = dailyLimitWords(quote);
  return {
    ...decided,
    extraNotices: [
      // Once today's limit is reached the notice itself says so.
      ...(limit && decided.canWithdraw
        ? [{ title: 'There’s a daily limit', body: limit }]
        : []),
      ...quoteNotices(quote, BANK, BUSINESS_SPLIT_COPY),
    ],
    bankWord: bankWord(quote),
  };
}

/**
 * The daily limit's words (owner, 28 Dec 2026), only while it is what stops more going today: a
 * business whose whole balance fits in the limit never hears of one.
 */
function dailyLimitWords(quote: WithdrawalQuoteResponse | null): string | null {
  if (quote?.state !== 'ready' || !quote.dailyLimit) return null;
  const { limitMinor, leftMinor } = quote.dailyLimit;
  const allOfToday = quote.withdrawableMinor === leftMinor;
  if (!allOfToday || BigInt(quote.ledgerMinor) <= BigInt(leftMinor))
    return null;
  return `The business can withdraw up to ${formatNaira(limitMinor)} a day. The rest of its ${formatNaira(quote.ledgerMinor)} stays safe, and you can withdraw more tomorrow.`;
}

/** "28 Dec, 14:05": when withdrawals to a changed bank start, as the server says, on Lagos time. */
const startsAt = (until: string) => `${dateOf(until)}, ${timeOf(until)}`;

function bankWord(quote: WithdrawalQuoteResponse | null): string | null {
  if (quote?.state !== 'destination_pending') return null;
  switch (quote.reason) {
    case 'name_check':
      return 'Being checked';
    case 'name_changed':
      return 'Add it again';
    case 'new_bank':
      return quote.until ? `From ${startsAt(quote.until)}` : 'Waiting';
    default:
      return null;
  }
}

type Decided = Omit<BusinessMoneyState, 'extraNotices' | 'bankWord'>;

function decide(
  quote: WithdrawalQuoteResponse | null,
  suspendedReason?: string,
): Decided {
  const no = (notice: BusinessMoneyState['notice']): Decided => ({
    canWithdraw: false,
    withdrawableMinor: BigInt(0),
    notice,
  });
  if (!quote || quote.state === 'provider_unavailable')
    return no({
      title: 'We can’t check the balance',
      body: 'We can’t check the business’s balance with our payment partner right now. Try again in a few minutes.',
    });
  switch (quote.state) {
    case 'paused':
      if (quote.reason === 'switched_off')
        return no({
          title: 'Withdrawals are paused',
          body: 'Withdrawals are paused for now. The business’s balance is safe.',
        });
      if (quote.reason === 'business_suspended')
        return no({
          title: 'TipMe paused this business',
          body: `Money can’t be withdrawn and the bank account can’t be changed for now. The balance is safe.${suspendedReason ? ` TipMe’s reason: ${suspendedReason.replace(/[.\s]+$/, '')}.` : ''} Questions: support@usetipme.xyz`,
        });
      if (quote.reason === 'reversal')
        return no({
          title: 'Withdrawals are paused',
          body: 'A refund or chargeback took back more than the business’s balance held. Withdrawals start again once new tips bring it back above zero.',
        });
      return no({
        title: 'Withdrawals are paused',
        body: 'Withdrawals are paused while support checks an account. Questions: support@usetipme.xyz',
      });
    case 'setup_needed':
      return no({
        title: 'Set up the business’s payout account',
        body: 'The business needs its own payout account with our payment partner before it can withdraw. The balance stays here and is safe.',
      });
    case 'no_destination':
      return no({
        title: 'Add the business’s bank account',
        body: 'Add the bank account the business wants to be paid to.',
        href: BANK,
        linkLabel: 'Add bank account',
      });
    case 'destination_pending':
      if (quote.reason === 'name_check')
        return no({
          title: 'We’re checking the bank account',
          body: 'The name on the bank account doesn’t clearly match the business’s name, so someone at TipMe is checking it. We’ll tell you here when that’s done. The balance is safe.',
        });
      if (quote.reason === 'name_changed')
        return no({
          title: 'Add the bank account again',
          body: 'The business’s name changed since we checked its bank account. Add the bank account again so we can check it.',
          href: BANK,
          linkLabel: 'Go to the bank account',
        });
      if (quote.reason === 'new_bank')
        return no({
          title: 'The bank account changed',
          body: `To keep the business’s money safe, withdrawals wait a while after a change. ${quote.until ? `You can withdraw from ${startsAt(quote.until)}. ` : ''}If you didn’t change it, contact support@usetipme.xyz straight away.`,
        });
      return no({
        title: 'The bank account is being checked',
        body: 'The business’s bank account is being checked. You can withdraw once it’s confirmed.',
      });
    case 'ready': {
      const withdrawable = BigInt(quote.withdrawableMinor);
      const userPays = quote.feePaidBy === 'user' && quote.feeMinor !== '0';
      const limit = dailyLimitWords(quote);
      // A last bit of today's limit too small to send reads as none: the server refuses less than
      // the smallest withdrawal while more is in the balance.
      if (
        limit &&
        (withdrawable < withdrawalMinimumMinor() ||
          (userPays && withdrawable <= BigInt(quote.feeMinor)))
      )
        return no({
          title: 'Today’s limit is reached',
          body: `The business has reached its limit of ${formatNaira(quote.dailyLimit!.limitMinor)} for today. The rest stays safe in its balance, and you can withdraw more tomorrow.`,
        });
      if (withdrawable === BigInt(0))
        return no({
          title: 'Nothing to withdraw right now',
          body:
            quote.ledgerMinor === '0'
              ? 'The business has nothing to withdraw yet.'
              : 'The business’s share is still on its way to our payment partner. You can withdraw it once it arrives.',
        });
      // The business pays the transfer fee from the amount (owner, 12 Nov 2026): a balance not
      // more than the fee would send nothing, so it can't be withdrawn, and the page says why.
      if (userPays && withdrawable <= BigInt(quote.feeMinor))
        return no({
          title: 'Nothing to withdraw right now',
          body: `The business’s ${formatNaira(quote.withdrawableMinor)} isn’t more than the ${formatNaira(quote.feeMinor)} transfer fee, so it can’t be withdrawn yet. It stays in the business’s balance.`,
        });
      return {
        canWithdraw: true,
        withdrawableMinor: withdrawable,
        notice: {
          title: 'Ready to withdraw',
          body:
            `You can withdraw ${formatNaira(quote.withdrawableMinor)} to ${quote.destination.bankName} ••${quote.destination.last4}.` +
            (userPays
              ? ` The ${formatNaira(quote.feeMinor)} transfer fee comes off the amount you withdraw.`
              : ''),
        },
      };
    }
  }
}

/**
 * What a business may send (owner, 12 and 14 Nov 2026): the shared withdrawal rule (at least the
 * minimum tip, or everything it can withdraw now; `belowWithdrawalMinimum`), never more, and always
 * more than the fee it pays from the amount (`feeMinor`; zero when TipMe's unused top-up pays it),
 * so something arrives.
 */
export function businessCanSend(
  amountMinor: bigint,
  withdrawableMinor: bigint,
  feeMinor: bigint,
): boolean {
  return (
    amountMinor > BigInt(0) &&
    amountMinor > feeMinor &&
    amountMinor <= withdrawableMinor &&
    !belowWithdrawalMinimum(amountMinor, withdrawableMinor)
  );
}

/** Why an amount can't be sent, beside it: over today's limit, over the balance, or too small. */
export function businessAmountProblem(
  quote: WithdrawalQuoteResponse | null,
  amountMinor: bigint,
): string {
  const { withdrawableMinor } = businessMoneyState(quote);
  const limited = dailyLimitWords(quote) !== null;
  if (amountMinor > withdrawableMinor)
    return limited
      ? `That’s over today’s limit. You can withdraw up to ${formatNaira(withdrawableMinor)} now.`
      : 'That’s more than you have ready.';
  const smallest = `The smallest withdrawal is ${formatNaira(withdrawalMinimumMinor())}`;
  return limited ? `${smallest}.` : `${smallest}, or everything you have.`;
}

export interface BusinessPayoutStep {
  title: string;
  body: string;
  status: 'done' | 'current' | 'upcoming';
}

/**
 * Audit #15: the two things a business does before it can be paid, as numbered steps in plain words.
 * Only while one is still due; null once the bank account is added (or when none is needed). The
 * bank hangs from the payout account, so while the account is due the bank is too.
 */
export function businessPayoutSteps(
  payoutAccount: BusinessPayoutAccountState,
  quote: WithdrawalQuoteResponse | null,
): BusinessPayoutStep[] | null {
  const accountDue =
    payoutAccount === 'needed' || payoutAccount === 'setting_up';
  const bankDue =
    payoutAccount === 'ready' && quote?.state === 'no_destination';
  if (!accountDue && !bankDue) return null;
  return [
    {
      title: 'Set up your payout account',
      body: 'Our payment partner checks who owns the business. It opens on their site and takes a few minutes.',
      status: accountDue ? 'current' : 'done',
    },
    {
      title: 'Add your bank account',
      body: 'Where your business’s tips are paid.',
      status: accountDue ? 'upcoming' : 'current',
    },
  ];
}
