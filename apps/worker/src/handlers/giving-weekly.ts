import {
  sendGivingWeeklySummaries,
  type Database,
  type MailSealing,
} from '@tipme/database';

/**
 * TipMe Giving, Task 15 (spec §6.6): the weekly summary emails, on the existing weekly-reports job
 * (Monday 07:00 Lagos; no schedule of its own). Skipped while the `giving` switch is off, as Task
 * 13's Giving Pro jobs are. Each summary is queued once per organisation and week, so a retried
 * job queues nothing new.
 */
export async function handleGivingWeekly(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  /** The `giving` switch, read for this run. */
  givingOn: boolean;
  log?: (entry: Record<string, unknown>) => void;
  /** Told about each organisation that was skipped; the rest still get theirs. */
  onFailure?: (error: unknown) => void;
  /** For tests: the sending itself has its own integration tests. */
  send?: typeof sendGivingWeeklySummaries;
}): Promise<'skipped' | 'summarised'> {
  if (!deps.givingOn) return 'skipped';
  const { queued } = await (deps.send ?? sendGivingWeeklySummaries)(
    deps.db,
    deps.sealing,
    deps.now(),
    deps.onFailure,
  );
  deps.log?.({ event: 'giving.weekly_sent', queued });
  return 'summarised';
}
