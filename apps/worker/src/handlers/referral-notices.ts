import {
  sendReferralSummaries,
  welcomeWaitingBrms,
  type Database,
  type MailSealing,
} from '@tipme/database';

/**
 * Referral notifications (spec 2026-12-10), on the existing daily analytics job (no schedule of
 * its own). Skipped while the `referrals` switch is off. First every BRM nobody has told yet is
 * welcomed, then each referrer's daily summary is queued. Both are safe to repeat: a retried job
 * welcomes and queues nothing twice. The log carries counts only, never an id or an address.
 */
export async function handleReferralNotices(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  /** The `referrals` switch, read for this run. */
  referralsOn: boolean;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the sending itself has its own integration tests. */
  welcome?: typeof welcomeWaitingBrms;
  summarise?: typeof sendReferralSummaries;
}): Promise<'skipped' | 'notified'> {
  if (!deps.referralsOn) return 'skipped';
  const now = deps.now();
  const { welcomed } = await (deps.welcome ?? welcomeWaitingBrms)(
    deps.db,
    deps.sealing,
    { now },
  );
  const { referrers, queued, failed } = await (
    deps.summarise ?? sendReferralSummaries
  )(deps.db, deps.sealing, { now });
  deps.log?.({
    event: 'referral.notices',
    welcomed,
    referrers,
    queued,
    failed,
  });
  return 'notified';
}
