import type { FeatureSwitch, LiveMessage } from '@tipme/contracts';
import {
  businessLiveAudience,
  expireDuePeriods,
  livePaymentsHolds,
  renewBusinessesAutomatically,
  renewProAutomatically,
  sendBusinessProReminders,
  readBusinessFreeLimits,
  readFeatureSwitch,
  sendProReminders,
  sweepBusinessFreeLimits,
  syncStoreSubscriptions,
  type Database,
  type MailSealing,
  type ProAutoRenewProvider,
} from '@tipme/database';
import type { StoreReaders } from '@tipme/payments';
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
  /** A business's public pages, by slug, after Business Pro ended or started again. */
  revalidateBusiness?: ((slug: string) => Promise<void>) | null;
  publishLive: (messages: LiveMessage[]) => Promise<void>;
  revalidateWithinMs?: number;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the sweep itself has its own integration tests. */
  expire?: typeof expireDuePeriods;
  audience?: typeof businessLiveAudience;
  /** The `giving` switch: Giving organisations' months are swept only while it is on (Task 13). */
  givingOn?: boolean;
  /** The business_free_limits switch: "Business Pro ended" says who can still take tips. */
  freeLimitsOn?: boolean;
}): Promise<'swept'> {
  const result = await (deps.expire ?? expireDuePeriods)(deps.db, {
    now: deps.now(),
    sealing: deps.sealing,
    givingOn: deps.givingOn ?? false,
    freeLimitsOn: deps.freeLimitsOn ?? false,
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
  // Business Pro ended or started again: the business's people are told (business.changed) and its
  // public pages refreshed. Never a page's profile.changed.
  const businesses = result.businessChanges ?? [];
  const revalidateBusiness = deps.revalidateBusiness;
  const businessesDone = Promise.allSettled([
    ...businesses.map((change) => signalBusinessChanged(deps, change)),
    ...(revalidateBusiness
      ? businesses.map((change) => revalidateBusiness(change.slug))
      : []),
  ]);
  const othersDone = Promise.all([givingDone, businessesDone]);
  if (result.changed.length === 0) {
    await within(othersDone, deps);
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
  await within(Promise.all([pagesDone, othersDone]), deps);
  return 'swept';
}

/**
 * Business Free's limits after Business Pro (24 Dec 2026), after each `pro.expire` run: owners not
 * told a date yet are told; staff are warned 3 days before their tips at a place pause, and hear once
 * when they are paused and once when they are back; paused people's shifts end. The switches are read
 * uncached: one that can't be read fails the job (tried again in a minute) rather than being taken as
 * off. With TipMe for businesses off nothing is sent.
 */
export async function handleBusinessFreeLimits(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  revalidateBusiness?: ((slug: string) => Promise<void>) | null;
  publishLive: (messages: LiveMessage[]) => Promise<void>;
  revalidateWithinMs?: number;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the sweep itself has its own integration tests. */
  sweep?: typeof sweepBusinessFreeLimits;
  read?: () => Promise<{ business: boolean; on: boolean }>;
  audience?: typeof businessLiveAudience;
}): Promise<'skipped' | 'swept'> {
  const { business, on } = await (
    deps.read ??
    (async () => ({
      business: await readFeatureSwitch(deps.db, 'business'),
      on: await readBusinessFreeLimits(deps.db),
    }))
  )();
  if (!business) return 'skipped';
  const { changed } = await (deps.sweep ?? sweepBusinessFreeLimits)(deps.db, {
    on,
    now: deps.now(),
    sealing: deps.sealing,
  });
  if (changed.length === 0) return 'swept';
  deps.log?.({ event: 'business_free_limits.swept', changed: changed.length });
  const { revalidateBusiness } = deps;
  await within(
    Promise.allSettled([
      ...changed.map((change) => signalBusinessChanged(deps, change)),
      ...(revalidateBusiness
        ? changed.map((change) => revalidateBusiness(change.slug))
        : []),
    ]),
    deps,
  );
  return 'swept';
}

/** `business.changed` to a business's managers and staff, as the API's signalBusiness sends it. */
export async function signalBusinessChanged(
  deps: {
    db: Database;
    publishLive: (messages: LiveMessage[]) => Promise<void>;
    audience?: typeof businessLiveAudience;
  },
  { businessId }: { businessId: string },
): Promise<void> {
  const users = await (deps.audience ?? businessLiveAudience)(deps.db, {
    businessId,
  });
  if (users.length > 0)
    await deps.publishLive(
      users.map((user) => ({
        to: { user },
        type: 'business.changed' as const,
      })),
    );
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

/**
 * Pro sold in the phone app (ADR-0019), after each `pro.expire` run: the stores are asked again about
 * the subscriptions that are due, and every page whose plan changed is refreshed and told.
 */
export async function handleStorePro(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  readers: StoreReaders;
  revalidate: ((handle: string) => Promise<void>) | null;
  publishLive: (messages: LiveMessage[]) => Promise<void>;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests: the reading itself has its own integration tests. */
  sync?: typeof syncStoreSubscriptions;
}): Promise<'swept'> {
  const { read, failed, changed } = await (deps.sync ?? syncStoreSubscriptions)(
    deps.db,
    { readers: deps.readers, now: deps.now(), sealing: deps.sealing },
  );
  if (read + failed > 0)
    deps.log?.({
      event: 'pro.store_swept',
      read,
      failed,
      changed: changed.length,
    });
  if (changed.length === 0) return 'swept';
  await deps.publishLive(
    changed.map((page) => ({
      to: { profile: page.profileId },
      type: 'profile.changed' as const,
    })),
  );
  const { revalidate } = deps;
  if (revalidate)
    await within(
      Promise.allSettled(changed.map((page) => revalidate(page.handleLower))),
      deps,
    );
  return 'swept';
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
 * months due wait; lost answers are still looked up and, if never received, sent again); once it is on, a month whose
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
  // Read again before each charge too: a sweep can run for minutes.
  const mayRetry = () => deps.switchOn('pro_auto_renew');
  if (!(await mayRetry())) return 'skipped';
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
      clock: deps.now,
      mayCharge: async () =>
        (await mayRetry()) && (await deps.switchOn('live_payments')),
      mayRetry,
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

/**
 * Personal Pro's half of a job, then Business Pro's, whatever happened to the first; a failure is
 * reported once both have run.
 */
export async function bothHalves<T>(
  personal: () => Promise<T>,
  business: () => Promise<unknown>,
): Promise<T> {
  const [first] = await Promise.allSettled([personal()]);
  const [second] = await Promise.allSettled([business()]);
  if (first.status === 'rejected' && second.status === 'rejected')
    throw new AggregateError(
      [first.reason, second.reason],
      'Both halves failed',
    );
  if (first.status === 'rejected') throw first.reason;
  if (second.status === 'rejected') throw second.reason;
  return first.value;
}

/** Buying Business Pro is open, besides the live payments hold (the API's rule, POST …/pro/purchases). */
async function businessBillingOn(
  switchOn: (key: FeatureSwitch) => Promise<boolean>,
): Promise<boolean> {
  const on = await Promise.all([
    switchOn('business'),
    switchOn('business_pro'),
    switchOn('pro_billing'),
    switchOn('business_pro_billing'),
  ]);
  return on.every(Boolean);
}

/**
 * Business Pro's half of the `pro.renew` job (plan 2026-11-14, Task B2): charges only while
 * `pro_auto_renew` and buying Business Pro are on. Off, nothing is charged or sent again;
 * reconciliation still reads the charges already made and looks up the lost ones. Live payments held:
 * no new charge, only lost ones the partner never received sent again with their own key, and the hold is
 * caught up after, as for personal Pro.
 */
export async function handleBusinessProRenew(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  providers: Iterable<[string, ProAutoRenewProvider]>;
  switchOn: (key: FeatureSwitch) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  /** For tests. */
  renew?: typeof renewBusinessesAutomatically;
  holds?: typeof livePaymentsHolds;
}): Promise<'skipped' | 'held' | 'renewed'> {
  const mayRetry = async () =>
    (await deps.switchOn('pro_auto_renew')) &&
    (await businessBillingOn(deps.switchOn));
  if (!(await mayRetry())) return 'skipped';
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
    const result = await (deps.renew ?? renewBusinessesAutomatically)(deps.db, {
      provider,
      providerName,
      now,
      sealing: deps.sealing,
      held,
      holds,
      clock: deps.now,
      mayCharge: async () =>
        (await mayRetry()) && (await deps.switchOn('live_payments')),
      mayRetry,
    });
    totals.charged += result.charged;
    totals.retried += result.retried;
  }
  deps.log?.({ event: 'business_pro.renew_swept', ...totals, held });
  return held ? 'held' : 'renewed';
}

/**
 * Business Pro's half of the `pro.reminders` job: once per month, 7 days before it ends, to every
 * owner. Only while buying is switched on: a reminder to renew what can't be bought helps nobody.
 */
export async function handleBusinessProReminders(deps: {
  db: Database;
  sealing: MailSealing;
  now: () => Date;
  switchOn: (key: FeatureSwitch) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  remind?: typeof sendBusinessProReminders;
}): Promise<'skipped' | 'reminded'> {
  if (!(await businessBillingOn(deps.switchOn))) return 'skipped';
  const { queued } = await (deps.remind ?? sendBusinessProReminders)(deps.db, {
    now: deps.now(),
    sealing: deps.sealing,
    autoRenewOn: await deps.switchOn('pro_auto_renew'),
    // Business Pro itself is on: businessBillingOn read it.
    freeLimitsOn: await deps.switchOn('business_free_limits'),
  });
  deps.log?.({ event: 'business_pro.reminders_sent', queued });
  return 'reminded';
}
