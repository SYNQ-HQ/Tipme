import { startPurchase as start } from '@web/lib/pro-buy';

export * from '@web/lib/pro-buy';

let starting: ReturnType<typeof start> | null = null;

/**
 * The website's purchase, step for step. Two
 * taps faster than the button can grey are one purchase.
 */
export const startPurchase: typeof start = (...asked) => {
  starting ??= start(...asked).finally(() => {
    starting = null;
  });
  return starting;
};
