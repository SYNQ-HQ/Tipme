import {
  deleteExpiredReceiptEmails,
  deleteStaleReceiptLinks,
  type Database,
} from '@tipme/database';

/**
 * TipMe Giving, Task 17 (spec §8): deletes receipt emails kept past their time, on the existing
 * 01:00 Lagos analytics job (no schedule of its own). Task 18: also clears the sealed receipt link a
 * failed gift keeps for a late payment, after GIVING_RECEIPT_LINK_DAYS. It reads no switch: deleting
 * expired personal data must run while the `giving` switch is off too. Safe to repeat.
 */
export async function handleGivingRetention(deps: {
  db: Database;
  now: () => Date;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the deleting itself has its own integration tests. */
  purge?: typeof deleteExpiredReceiptEmails;
  purgeLinks?: typeof deleteStaleReceiptLinks;
}): Promise<'purged'> {
  const now = deps.now();
  const { deleted } = await (deps.purge ?? deleteExpiredReceiptEmails)(
    deps.db,
    now,
  );
  const { cleared } = await (deps.purgeLinks ?? deleteStaleReceiptLinks)(
    deps.db,
    now,
  );
  deps.log?.({ event: 'giving.retention', deleted, linksCleared: cleared });
  return 'purged';
}
