// The poster Withdraw's decisions (plan 2026-12-12-dashboard-withdraw-fidelity): pure, so they are
// unit tested, and taken from today's Withdraw page (withdraw-view.tsx) without changing its rules.

/** The chip above the heading (DESIGN §12; plan flag F6: the owner confirms one arrival story). */
export const WITHDRAW_TIMING = 'Usually within about 30 minutes';

/** Which part of the poster Withdraw shows. */
export type PosterWithdrawPhase =
  | 'failed'
  | 'loading'
  | 'collect-bank'
  | 'collect-coming'
  | 'amount'
  | 'blocked';

/**
 * Today's Withdraw page decides what it shows by early returns, in this order: the balance failed to
 * load; the You collect read failed (never today's screen for a collect recipient); still loading;
 * adding a collect bank; collect money on its way (never waits for the quote); the quote still
 * loading; a ready quote with money to send; anything else says why nothing can go.
 */
export function posterWithdrawPhase(input: {
  balanceFailed: boolean;
  collectFailed: boolean;
  summaryRead: boolean;
  collectKnown: boolean;
  collecting: boolean;
  collectComing: boolean;
  quoteSettled: boolean;
  readyWithMoney: boolean;
}): PosterWithdrawPhase {
  if (input.balanceFailed || input.collectFailed) return 'failed';
  if (!input.summaryRead || !input.collectKnown) return 'loading';
  if (input.collecting) return 'collect-bank';
  if (input.collectComing) return 'collect-coming';
  if (!input.quoteSettled) return 'loading';
  return input.readyWithMoney ? 'amount' : 'blocked';
}
