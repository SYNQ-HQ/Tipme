import {
  pretendGiftCollection,
  reconcileGifts,
  type Database,
  type MailSealing,
  type PretendGiftProvider,
} from '@tipme/database';

/**
 * TipMe Giving, Task 18 (spec §4.2): open gifts read back from the pretend provider, inside the
 * existing payments reconciliation tick (no schedule of its own). Pretend money only (G-R40): there
 * is no other gift collection to ask. A paid gift is recorded whatever the `giving` switch says (the
 * money was taken); the switch only stops the organisation's first-gift email (confirmGift).
 */
export async function handleGivingGifts(deps: {
  db: Database;
  mock: Pick<PretendGiftProvider, 'verifyTransaction'>;
  sealing: MailSealing;
  now: Date;
  minAgeMs: number;
  givingOn: boolean;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the reading itself has its own integration tests. */
  reconcile?: typeof reconcileGifts;
}): Promise<{
  checked: number;
  successful: number;
  failed: number;
  errors: number;
}> {
  const collection = pretendGiftCollection({
    // The worker only reads back; a gift starts in the API, on the giver's request.
    initializeGiftCheckout: () =>
      Promise.reject(new Error('the worker never starts a gift')),
    verifyTransaction: (reference) => deps.mock.verifyTransaction(reference),
  });
  const result = await (deps.reconcile ?? reconcileGifts)(deps.db, {
    collection,
    sealing: deps.sealing,
    now: deps.now,
    minAgeMs: deps.minAgeMs,
    givingOn: deps.givingOn,
  });
  deps.log?.({ event: 'giving.gifts_reconciled', ...result });
  return result;
}
