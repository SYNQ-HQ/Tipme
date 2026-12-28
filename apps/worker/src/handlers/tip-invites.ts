import type { FeatureSwitch } from '@tipme/contracts';
import {
  purgeTipInvites,
  tellReadyTipInvites,
  type Database,
  type MailSealing,
} from '@tipme/database';

/**
 * The `tip_invites.sweep` job, every 15 minutes (28 Dec 2026). First it deletes what must go: the email
 * left on an invite that ended, the address and words of a sent "page is ready" email, and invites long
 * over. That reads no switch, as personal data whose time is up goes while the feature is off too. Then,
 * only while `tip_invites` is on, it tells the supporters whose person now has an open page and the
 * straight-away path missed. Counts only in the log; safe to repeat.
 */
export async function handleTipInvites(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  switchOn: (key: FeatureSwitch) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: each half has its own integration tests. */
  purge?: typeof purgeTipInvites;
  tell?: typeof tellReadyTipInvites;
}): Promise<'swept'> {
  const now = deps.now();
  const purged = await (deps.purge ?? purgeTipInvites)(deps.db, { now });
  const told = (await deps.switchOn('tip_invites'))
    ? await (deps.tell ?? tellReadyTipInvites)(deps.db, deps.sealing, { now })
    : { told: 0, failed: 0 };
  const counts = { ...purged, ...told };
  if (Object.values(counts).some((count) => count > 0))
    deps.log?.({ event: 'tip_invites.swept', ...counts });
  return 'swept';
}
