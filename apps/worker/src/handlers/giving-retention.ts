import { deleteExpiredReceiptEmails, type Database } from '@tipme/database';

/**
 * TipMe Giving, Task 17 (spec §8): deletes receipt emails kept past their time, on the existing
 * 01:00 Lagos analytics job (no schedule of its own). It reads no switch: deleting expired personal
 * data must run while the `giving` switch is off too. Safe to repeat: the second run deletes 0.
 */
export async function handleGivingRetention(deps: {
  db: Database;
  now: () => Date;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the deleting itself has its own integration tests. */
  purge?: typeof deleteExpiredReceiptEmails;
}): Promise<'purged'> {
  const { deleted } = await (deps.purge ?? deleteExpiredReceiptEmails)(
    deps.db,
    deps.now(),
  );
  deps.log?.({ event: 'giving.retention', deleted });
  return 'purged';
}
