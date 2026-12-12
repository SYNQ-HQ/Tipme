import { bachsEnvironment } from '@tipme/contracts';
import {
  errorName,
  giftReadBack,
  reconcileGifts,
  type DirectGiftProvider,
  type Database,
  type GiftCollection,
  type MailSealing,
} from '@tipme/database';

/**
 * TipMe Giving (Task 18; phase 2 slice 1, Task 8): open gifts read back inside the existing payments
 * reconciliation tick (no schedule of its own), at every provider the worker holds. Each provider's
 * gifts are the ones recorded under its name (`mock` for the pretend provider's gifts on both routes,
 * `bachs` for You collect gifts on the partner), read back as a gift's (`giftReadBack`, which keeps
 * the partner's charge and "money taken" flag and gives the gift's own fee as the expectation). A paid gift is recorded whatever the `giving` switch
 * says (the money was taken); the switch only stops the organisation's first-gift email
 * (confirmGift). The totals are summed.
 *
 * A live copy never reads a gift back at the partner (spec §13: production can't take a real gift;
 * Task 4 gives `bachs-live` no gift collection, and this is the worker's side of that gate). Its Bachs
 * adapter is recorded as `bachs` too, so a Bachs adapter takes part only when its own name says it
 * is the sandbox's; any other is skipped. One provider's reconciliation throwing is counted as an
 * error and logged (`giving.gifts_reconcile_failed`, the error's name only), and the next still runs.
 */
export async function handleGivingGifts(deps: {
  db: Database;
  /** [recorded name, adapter] for every provider held. */
  providers: readonly (readonly [
    string,
    Pick<DirectGiftProvider, 'verifyTransaction'> & { name?: string },
  ])[];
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
  const totals = { checked: 0, successful: 0, failed: 0, errors: 0 };
  for (const [name, provider] of deps.providers) {
    if (
      bachsEnvironment(provider.name ?? '') === 'live' ||
      (name === 'bachs' && bachsEnvironment(provider.name ?? '') !== 'sandbox')
    )
      continue;
    const collection: GiftCollection = {
      name,
      // A gift this confirms sends its transfer in the adapter's own environment.
      environment: bachsEnvironment(provider.name ?? '') ?? undefined,
      // The worker only reads back; a gift starts in the API, on the giver's request.
      start: () => Promise.reject(new Error('the worker never starts a gift')),
      // With the gift's own fee as the expectation (S8); a `platform:` read-back ignores it.
      verify: giftReadBack(deps.db, provider),
    };
    let result: Awaited<ReturnType<typeof reconcileGifts>>;
    try {
      result = await (deps.reconcile ?? reconcileGifts)(deps.db, {
        collection,
        sealing: deps.sealing,
        now: deps.now,
        minAgeMs: deps.minAgeMs,
        givingOn: deps.givingOn,
      });
    } catch (error) {
      // One provider's trouble (its list couldn't be read) never stops the next; asked again next tick.
      totals.errors += 1;
      deps.log?.({
        event: 'giving.gifts_reconcile_failed',
        provider: name,
        error: errorName(error),
      });
      continue;
    }
    totals.checked += result.checked;
    totals.successful += result.successful;
    totals.failed += result.failed;
    totals.errors += result.errors;
  }
  deps.log?.({ event: 'giving.gifts_reconciled', ...totals });
  return totals;
}
