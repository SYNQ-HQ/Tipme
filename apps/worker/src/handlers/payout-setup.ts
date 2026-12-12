import type {
  BankNameBackfillLog,
  BankNameBackfillProvider,
  Database,
  MailSealing,
  PayoutSetupLog,
  PayoutSetupProvider,
} from '@tipme/database';
import {
  checkExistingBankNames,
  errorName,
  sweepPayoutSetup,
} from '@tipme/database';

/*
 * The 15-minute payout-setup run, inside its `runUnlessRunning` lock: the sweep of accounts still
 * being set up and banks under the partner's review, then, while `bank_name_backfill` is on, the
 * one-off bank-name check of existing You collect banks (spec 2026-12-09 §3.5, BC-12). A failed
 * check is a logged outcome, never a throw: the sweep's result still reaches the live signals, and
 * the queue doesn't retry the run into more partner calls.
 */

type PayoutSetupJobLog = (
  entry: Parameters<PayoutSetupLog>[0] | Parameters<BankNameBackfillLog>[0],
) => void;

export async function handlePayoutSetup(deps: {
  db: Database;
  provider: PayoutSetupProvider & BankNameBackfillProvider;
  sealing: MailSealing;
  /** The `bank_name_backfill` switch, read inside the run's lock. */
  bankNameBackfillOn: boolean;
  log: PayoutSetupJobLog;
  /** Replaced in tests. */
  sweep?: typeof sweepPayoutSetup;
  checkBankNames?: typeof checkExistingBankNames;
}): ReturnType<typeof sweepPayoutSetup> {
  const swept = await (deps.sweep ?? sweepPayoutSetup)(deps.db, {
    provider: deps.provider,
    log: deps.log,
  });
  if (deps.bankNameBackfillOn) {
    try {
      await (deps.checkBankNames ?? checkExistingBankNames)(deps.db, {
        provider: deps.provider,
        sealing: deps.sealing,
        now: new Date(),
        log: deps.log,
      });
    } catch (error) {
      deps.log({
        event: 'collect_bank.name_check_backfill_failed',
        source: 'backfill',
        error: errorName(error),
      });
    }
  }
  return swept;
}
