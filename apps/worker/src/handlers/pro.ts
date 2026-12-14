import type { FeatureSwitch, LiveMessage } from '@tipme/contracts';
import {
  expireDuePeriods,
  livePaymentsHolds,
  renewProAutomatically,
  sendProReminders,
  type Database,
  type MailSealing,
  type ProAutoRenewProvider,
} from '@tipme/database';
import { setTimeout as sleep } from 'node:timers/promises';

/** Revalidating is best effort: the sweep's work has committed, and a slow web app can't hold the job. */
const REVALIDATE_WITHIN_MS = 10_000;

/**
 * The `pro.expire` job, every minute (ADR-0015): moves paid Pro months on (queued → active →
 * grace → ended), then tells the web app and the owner's open tabs about every page whose plan
 * changed. Run twice at once, the second finds nothing to do: each profile is swept under its lock.
 */
export async function handleProExpire(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  /** Null when no revalidation secret is set. */
  revalidate: ((handle: string) => Promise<void>) | null;
  /**
   * A Giving organisation's giving page, by slug (Task 14): its look and categories follow the
   * plan. Null or left out when no revalidation secret is set.
   */
  revalidateGiving?: ((slug: string) => Promise<void>) | null;
  publishLive: (messages: LiveMessage[]) => Promise<void>;
  revalidateWithinMs?: number;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the sweep itself has its own integration tests. */
  expire?: typeof expireDuePeriods;
  /** The `giving` switch: Giving organisations' months are swept only while it is on (Task 13). */
  givingOn?: boolean;
}): Promise<'swept'> {
  const result = await (deps.expire ?? expireDuePeriods)(deps.db, {
    now: deps.now(),
    sealing: deps.sealing,
    givingOn: deps.givingOn ?? false,
  });
  deps.log?.({
    event: 'pro.expire_swept',
    moved: result.moved,
    changed: result.changed.length,
  });
  // Giving Pro ended (the lapse marked categories and admins) or started again: no live signal
  // (ruling G-R26), only the cached giving page.
  const organisations = result.organisationChanges ?? [];
  const revalidateGiving = deps.revalidateGiving;
  const givingDone =
    revalidateGiving && organisations.length > 0
      ? Promise.allSettled(
          organisations.map((change) => revalidateGiving(change.slug)),
        )
      : Promise.resolve([]);
  if (result.changed.length === 0) {
    await within(givingDone, deps);
    return 'swept';
  }
  await deps.publishLive(
    result.changed.map((page) => ({
      to: { profile: page.profileId },
      type: 'profile.changed' as const,
    })),
  );
  const revalidate = deps.revalidate;
  const pagesDone = revalidate
    ? Promise.allSettled(
        result.changed.map((page) => revalidate(page.handleLower)),
      )
    : Promise.resolve([]);
  await within(Promise.all([pagesDone, givingDone]), deps);
  return 'swept';
}

/** Waits for the revalidations, but no longer than `revalidateWithinMs`; late is only logged. */
async function within(
  work: Promise<unknown>,
  deps: {
    revalidateWithinMs?: number;
    log?: (entry: Record<string, unknown>) => void;
  },
): Promise<void> {
  const outcome = await Promise.race([
    work.then(() => 'done' as const),
    sleep(deps.revalidateWithinMs ?? REVALIDATE_WITHIN_MS, 'late' as const, {
      ref: false,
    }),
  ]);
  if (outcome === 'late') deps.log?.({ event: 'pro.expire_revalidate_late' });
}

/** The `pro.reminders` job, every 15 minutes: 7-day and 1-day renewal reminders, once each. */
export async function handleProReminders(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  /** The `pro_auto_renew` switch: months that renew themselves get no reminder (plan Task 10). */
  autoRenewOn?: boolean;
  log?: (entry: Record<string, unknown>) => void;
  remind?: typeof sendProReminders;
  /** The `giving` switch: Giving Pro's reminders go only while it is on (Task 13). */
  givingOn?: boolean;
}): Promise<'reminded'> {
  const { queued } = await (deps.remind ?? sendProReminders)(deps.db, {
    now: deps.now(),
    sealing: deps.sealing,
    autoRenewOn: deps.autoRenewOn ?? false,
    givingOn: deps.givingOn ?? false,
  });
  deps.log?.({ event: 'pro.reminders_sent', queued });
  return 'reminded';
}

/**
 * How far back holds are read for catching up: only a month still in its grace is renewed (the query
 * checks that), so a week covers a page's grace (3 days, PRO_GRACE_DAYS) and its last day, with room.
 */
const HOLD_CATCH_UP_MS = 7 * 86_400_000;

/**
 * The `pro.renew` job, every 15 minutes (plan Task 10): charges only while `pro_auto_renew` is on.
 * The live payments hold (spec 2026-12-14): while `live_payments` is off, no new renewal starts (the
 * months due wait; lost answers are still asked again with their key); once it is on, a month whose
 * last day fell in a hold is renewed only if its grace is still running and auto-renew is on now; a
 * month whose grace ended during the hold lapses as today. A failed switch read keeps the last value
 * read, else off: held.
 */
export async function handleProRenew(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  providers: Iterable<[string, ProAutoRenewProvider]>;
  switchOn: (key: FeatureSwitch) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests. */
  renew?: typeof renewProAutomatically;
  holds?: typeof livePaymentsHolds;
}): Promise<'skipped' | 'held' | 'renewed'> {
  // Switched off (or queued before it went off): nothing is charged.
  if (!(await deps.switchOn('pro_auto_renew'))) return 'skipped';
  const held = !(await deps.switchOn('live_payments'));
  const now = deps.now();
  const holds = held
    ? []
    : await (deps.holds ?? livePaymentsHolds)(deps.db, {
        since: new Date(now.getTime() - HOLD_CATCH_UP_MS),
        now,
      });
  const totals = { charged: 0, retried: 0 };
  for (const [providerName, provider] of deps.providers) {
    if (!provider.chargeSavedCard) continue;
    const result = await (deps.renew ?? renewProAutomatically)(deps.db, {
      provider,
      providerName,
      now,
      sealing: deps.sealing,
      held,
      holds,
    });
    totals.charged += result.charged;
    totals.retried += result.retried;
  }
  deps.log?.({
    event: 'pro.renew_swept',
    ...totals,
    held,
    holds: holds.length,
  });
  return held ? 'held' : 'renewed';
}
