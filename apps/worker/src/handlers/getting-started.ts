import {
  queueGettingStartedMail,
  type Database,
  type MailSealing,
} from '@tipme/database';
import type { FeatureSwitch } from '@tipme/contracts';

/**
 * The `getting_started.send` job, hourly in the daytime: queues the automatic emails that are due
 * (owner-approved, 26 Dec 2026). Skipped while `getting_started_emails` is off, and while this copy has
 * no announcement email service: they would fail, and each is a person's only one. Each email goes to a
 * person once, whatever is repeated. The log has a count only, never an id or an address.
 */
export async function handleGettingStarted(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  paymentProvider: string;
  /** Whether the announcements' email service is set up. */
  canSend: boolean;
  switchOn: (key: FeatureSwitch) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: who gets which email has its own integration tests. */
  queue?: typeof queueGettingStartedMail;
}): Promise<'skipped' | 'getting_started_queued'> {
  if (!(await deps.switchOn('getting_started_emails'))) return 'skipped';
  if (!deps.canSend) {
    deps.log?.({ event: 'getting_started.no_email_service' });
    return 'skipped';
  }
  const result = await (deps.queue ?? queueGettingStartedMail)(
    deps.db,
    deps.sealing,
    {
      now: deps.now(),
      visitsCounted: await deps.switchOn('analytics'),
      paymentProvider: deps.paymentProvider,
      paymentsOpen: await deps.switchOn('live_payments'),
      youCollectOn: await deps.switchOn('you_collect'),
    },
  );
  deps.log?.({ event: 'getting_started.queued', ...result });
  return 'getting_started_queued';
}
