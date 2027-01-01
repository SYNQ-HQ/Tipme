import type { FeatureSwitch } from '@tipme/contracts';
import {
  sendBusinessReportEmails,
  type Database,
  type MailSealing,
} from '@tipme/database';

const SWITCHES = ['business', 'business_pro', 'business_pro_extras'] as const;

/**
 * "Your November report is ready", to the owners of each business on Business Pro (ADR-0027), on the
 * existing monthly job (07:00 on the 1st, Lagos; no schedule of its own). Each is queued once per
 * owner, business and month, so a retried job queues nothing new.
 */
export async function handleBusinessReports(deps: {
  db: Database;
  sealing: MailSealing;
  /** YYYY-MM, the month that just ended. */
  month: string;
  now: Date;
  /** Reads a switch for this run. */
  on: (key: FeatureSwitch) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  /** Told about each business that was skipped; the rest still get theirs. */
  onFailure?: (error: unknown) => void;
  /** For tests: the sending itself has its own integration tests. */
  send?: typeof sendBusinessReportEmails;
}): Promise<'skipped' | 'sent'> {
  for (const key of SWITCHES) if (!(await deps.on(key))) return 'skipped';
  const { queued } = await (deps.send ?? sendBusinessReportEmails)(deps.db, {
    sealing: deps.sealing,
    month: deps.month,
    now: deps.now,
    onBusinessFailure: deps.onFailure,
  });
  deps.log?.({ event: 'business.reports_sent', queued });
  return 'sent';
}
