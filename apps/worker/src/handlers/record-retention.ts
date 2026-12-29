import {
  clearExpiredPaymentRecords,
  deleteExpiredBankChecks,
  deleteNotesOfClosedAccounts,
  type Database,
} from '@tipme/database';
import type { FeatureSwitch } from '@tipme/contracts';

/**
 * Deleting old data (owner, 27 Dec 2026), on the existing 01:00 Lagos analytics job. Each half waits
 * for its own switch, both off everywhere until a lawyer has answered. Safe to repeat; the log has
 * counts only.
 */
export async function handleRecordRetention(deps: {
  db: Database;
  now: () => Date;
  switchOn: (key: FeatureSwitch) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the deleting itself has its own integration tests. */
  deleteNotes?: typeof deleteNotesOfClosedAccounts;
  deleteBankChecks?: typeof deleteExpiredBankChecks;
  clearPayments?: typeof clearExpiredPaymentRecords;
}): Promise<'skipped' | 'deleted'> {
  const now = deps.now();
  let outcome: 'skipped' | 'deleted' = 'skipped';
  if (await deps.switchOn('delete_closed_notes')) {
    const notes = await (deps.deleteNotes ?? deleteNotesOfClosedAccounts)(
      deps.db,
    );
    deps.log?.({ event: 'retention.closed_notes', ...notes });
    outcome = 'deleted';
  }
  if (await deps.switchOn('delete_expired_records')) {
    const banks = await (deps.deleteBankChecks ?? deleteExpiredBankChecks)(
      deps.db,
      now,
    );
    const payments = await (deps.clearPayments ?? clearExpiredPaymentRecords)(
      deps.db,
      now,
    );
    deps.log?.({ event: 'retention.expired_records', ...banks, ...payments });
    outcome = 'deleted';
  }
  return outcome;
}
