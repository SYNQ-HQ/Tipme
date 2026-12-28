import type { BalanceResult, StartResult } from '@web/lib/pro-buy';

export * from '@web/lib/pro-buy';

/**
 * The app sells only what the phone's own store sells (~/pro/buying, ADR-0019). The website's two ways to
 * pay for a plan, its payment page and the TipMe balance, ask for nothing here, whoever calls them.
 */
const NOT_HERE = { ok: false, message: 'This isn’t sold in the app.' } as const;

export const startPurchase = async (
  ..._asked: unknown[]
): Promise<StartResult> => NOT_HERE;

export const payFromBalance = async (
  ..._asked: unknown[]
): Promise<BalanceResult> => NOT_HERE;
