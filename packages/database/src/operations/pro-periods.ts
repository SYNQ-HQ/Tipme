import { visibleLinks, type PagePlan } from '@tipme/contracts';
import {
  type BusinessPlan,
  lagosDateWords,
  nextPeriodStart,
  proGraceEnd,
  proPeriodEnd,
} from '@tipme/domain';
import { and, asc, desc, eq, gt, isNotNull, lte, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  givingOrganisations,
  proPeriods,
  profiles,
  PRO_PAID_BY,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { mailBusinessProEnded } from './business-pro-renew.js';
import { givingOwnerUserId } from './giving-access.js';
import { applyGivingLapse, restoreGivingLapse } from './giving-plan.js';
import { givingSettingsInForce } from './giving-settings.js';
import { type MoneyOwner, ownerColumns, personOf } from './owner.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { notePlanChange } from './plan-history.js';
import { legacySocials } from './legacy-socials.js';
import type { MailSealing } from './mail-queue.js';
import { currentProPrice } from './pro-price.js';
import { storeProCovers, storeSubscriptionOf } from './store-pro.js';

/*
 * Paid Pro periods (ADR-0015). `profiles.plan` stays the one field every Pro check reads; this
 * module is the only place it is derived: Pro while staff granted it, while a paid month covers now
 * (its grace included), or while a subscription bought in the phone app does (store-pro.ts). Every function here takes the profile row's lock first, so a staff
 * change, a confirmation and the expiry sweep land one after another.
 */

export type ProPaidBy = (typeof PRO_PAID_BY)[number];
export type ProPeriodStatus = 'SCHEDULED' | 'ACTIVE' | 'GRACE' | 'ENDED';

const DAY_MS = 86_400_000;

async function lockProfile(tx: Tx, profileId: string) {
  const [row] = await tx
    .select({
      id: profiles.id,
      plan: profiles.plan,
      staffPro: profiles.staffPro,
      links: profiles.links,
      handleLower: profiles.handleLower,
    })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .for('update');
  if (!row) throw new OperationError('PROFILE_NOT_FOUND');
  return row;
}

/** Whether a paid month (grace included) covers `now`. */
async function paidCovers(
  tx: Tx | Database,
  profileId: string,
  now: Date,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: proPeriods.id })
    .from(proPeriods)
    .where(
      and(
        eq(proPeriods.profileId, profileId),
        lte(proPeriods.startsAt, now),
        gt(proPeriods.graceEndsAt, now),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Rewrites `profiles.plan` from the staff grant, the paid months and a store's subscription, under the profile lock. When
 * it changes, the legacy `socials` column follows what the plan shows, as a staff change does.
 */
export async function recomputePlan(
  tx: Tx,
  profileId: string,
  now: Date,
): Promise<{ plan: PagePlan; changed: boolean; handleLower: string }> {
  const page = await lockProfile(tx, profileId);
  const plan: PagePlan =
    page.staffPro ||
    (await paidCovers(tx, profileId, now)) ||
    (await storeProCovers(tx, profileId, now))
      ? 'pro'
      : 'free';
  if (plan === page.plan)
    return { plan, changed: false, handleLower: page.handleLower };
  await tx
    .update(profiles)
    .set({
      plan,
      // TODO(social-links): stop writing it in the release that drops the column.
      socials: legacySocials(visibleLinks(page.links, plan)),
    })
    .where(eq(profiles.id, profileId));
  await notePlanChange(tx, profileId, plan, now);
  return { plan, changed: true, handleLower: page.handleLower };
}

/** Sets the staff grant (setPagePlan's half), then the plan. */
export async function setStaffPro(
  tx: Tx,
  profileId: string,
  staffPro: boolean,
  now: Date,
): Promise<{ plan: PagePlan; changed: boolean; grantChanged: boolean }> {
  const page = await lockProfile(tx, profileId);
  const grantChanged = page.staffPro !== staffPro;
  if (grantChanged)
    await tx
      .update(profiles)
      .set({ staffPro })
      .where(eq(profiles.id, profileId));
  const { plan, changed } = await recomputePlan(tx, profileId, now);
  return { plan, changed, grantChanged };
}

type PeriodRow = typeof proPeriods.$inferSelect;
const asStarted = (row: PeriodRow) => ({
  periodId: row.id,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  status: row.status as 'ACTIVE' | 'SCHEDULED',
});

/** Whose months these are: a page's, a business's (Business Pro) or an organisation's (Giving Pro). */
type PeriodSubject = MoneyOwner | { organisationId: string };
const subjectColumn = (subject: PeriodSubject) =>
  'organisationId' in subject
    ? eq(proPeriods.organisationId, subject.organisationId)
    : 'businessId' in subject
      ? eq(proPeriods.businessId, subject.businessId)
      : eq(proPeriods.profileId, subject.profileId);
/** The owner columns a month is written with: one set, the others null. */
const periodColumns = (subject: PeriodSubject) =>
  'organisationId' in subject
    ? {
        profileId: null,
        businessId: null,
        organisationId: subject.organisationId,
      }
    : ownerColumns(subject);

/**
 * The shared half of starting a paid month, for a page, a business or an organisation, under the
 * caller's lock on that subject. The same `purchaseId` again returns the month it started
 * (`already`). Grace is Pro's 3 days unless `graceDays` says otherwise (Giving Pro's setting).
 */
async function startPeriodFor(
  tx: Tx,
  subject: PeriodSubject,
  input: {
    purchaseId: string;
    paidBy: ProPaidBy;
    amountMinor: bigint;
    currency: 'NGN';
    now: Date;
    graceDays?: number;
  },
): Promise<ReturnType<typeof asStarted> & { already: boolean }> {
  const [already] = await tx
    .select()
    .from(proPeriods)
    .where(eq(proPeriods.purchaseId, input.purchaseId));
  if (already) return { ...asStarted(already), already: true };
  const [queued] = await tx
    .select({ id: proPeriods.id })
    .from(proPeriods)
    .where(and(subjectColumn(subject), eq(proPeriods.status, 'SCHEDULED')));
  if (queued) throw new OperationError('PRO_ALREADY_RENEWED');
  const [latest] = await tx
    .select()
    .from(proPeriods)
    .where(subjectColumn(subject))
    .orderBy(desc(proPeriods.endsAt))
    .limit(1);
  const startsAt = nextPeriodStart(input.now, latest ?? null);
  const endsAt = proPeriodEnd(startsAt);
  const status =
    startsAt.getTime() > input.now.getTime() ? 'SCHEDULED' : 'ACTIVE';
  // Paid during grace: the old month is over, this one takes over from its end.
  if (status === 'ACTIVE' && latest && latest.status !== 'ENDED')
    await tx
      .update(proPeriods)
      .set({ status: 'ENDED' })
      .where(eq(proPeriods.id, latest.id));
  const id = newId();
  await tx.insert(proPeriods).values({
    id,
    ...periodColumns(subject),
    purchaseId: input.purchaseId,
    startsAt,
    endsAt,
    graceEndsAt:
      input.graceDays === undefined
        ? proGraceEnd(endsAt)
        : new Date(endsAt.getTime() + input.graceDays * DAY_MS),
    status,
    paidBy: input.paidBy,
    amountMinor: input.amountMinor,
    currency: input.currency,
    createdAt: input.now,
  });
  return { periodId: id, startsAt, endsAt, status, already: false };
}

/**
 * Starts the month one confirmed payment bought, exactly once: the same `purchaseId` again returns
 * the month it started. While a month runs or is in grace, the new one starts at its end (queued
 * when that is later than now); after grace, now. At most one month is queued: another is refused
 * PRO_ALREADY_RENEWED. The plan is recomputed in the same transaction.
 */
export async function startPaidPeriod(
  tx: Tx,
  input: {
    profileId: string;
    purchaseId: string;
    paidBy: ProPaidBy;
    amountMinor: bigint;
    currency: 'NGN';
    now: Date;
  },
): Promise<{
  periodId: string;
  startsAt: Date;
  endsAt: Date;
  status: 'ACTIVE' | 'SCHEDULED';
  planChanged: boolean;
  handleLower: string;
}> {
  const page = await lockProfile(tx, input.profileId);
  const { already, ...started } = await startPeriodFor(
    tx,
    { profileId: input.profileId },
    input,
  );
  if (already)
    return { ...started, planChanged: false, handleLower: page.handleLower };
  const { changed } = await recomputePlan(tx, input.profileId, input.now);
  return { ...started, planChanged: changed, handleLower: page.handleLower };
}

// ---- Business Pro (plan Task A3): a business's months. Never takes a profile lock. ----

export async function lockBusiness(tx: Tx, businessId: string) {
  const [row] = await tx
    .select({
      id: businesses.id,
      slug: businesses.slug,
      plan: businesses.plan,
      proLapsedAt: businesses.proLapsedAt,
    })
    .from(businesses)
    .where(eq(businesses.id, businessId))
    .for('update');
  if (!row) throw new OperationError('BUSINESS_NOT_FOUND');
  return row;
}

/**
 * Rewrites `businesses.plan` from the business's paid months, under the business lock: pro while a
 * paid month covers now (grace included). Pro to free stamps `pro_lapsed_at`; free to pro clears it,
 * and with it the start of Business Free's limits, so everyone paused by them takes tips again at once.
 * A business's Pro never touches its owners' own pages.
 */
export async function recomputeBusinessPlan(
  tx: Tx,
  businessId: string,
  now: Date,
): Promise<{ plan: BusinessPlan; changed: boolean; slug: string }> {
  const business = await lockBusiness(tx, businessId);
  const [covering] = await tx
    .select({ id: proPeriods.id })
    .from(proPeriods)
    .where(
      and(
        eq(proPeriods.businessId, businessId),
        lte(proPeriods.startsAt, now),
        gt(proPeriods.graceEndsAt, now),
      ),
    )
    .limit(1);
  const plan: BusinessPlan = covering ? 'pro' : 'free';
  if (plan === business.plan)
    return { plan, changed: false, slug: business.slug };
  await tx
    .update(businesses)
    .set({
      plan,
      ...(plan === 'free'
        ? { proLapsedAt: now }
        : { proLapsedAt: null, freeLimitStartsAt: null }),
    })
    .where(eq(businesses.id, businessId));
  return { plan, changed: true, slug: business.slug };
}

/** startPaidPeriod for a business: the same rules, under the business lock. */
export async function startBusinessPaidPeriod(
  tx: Tx,
  input: {
    businessId: string;
    purchaseId: string;
    paidBy: ProPaidBy;
    amountMinor: bigint;
    currency: 'NGN';
    now: Date;
  },
): Promise<{
  periodId: string;
  startsAt: Date;
  endsAt: Date;
  status: 'ACTIVE' | 'SCHEDULED';
  planChanged: boolean;
  slug: string;
}> {
  const business = await lockBusiness(tx, input.businessId);
  const { already, ...started } = await startPeriodFor(
    tx,
    { businessId: input.businessId },
    input,
  );
  if (already) return { ...started, planChanged: false, slug: business.slug };
  // A paid month: the start of Business Free's limits its owners were told of no longer holds, and
  // the next end gives its own notice.
  await tx
    .update(businesses)
    .set({ freeLimitStartsAt: null })
    .where(eq(businesses.id, input.businessId));
  const { changed } = await recomputeBusinessPlan(
    tx,
    input.businessId,
    input.now,
  );
  return { ...started, planChanged: changed, slug: business.slug };
}

// ---- Giving Pro (TipMe Giving, Task 13): an organisation's months. Never takes a profile lock. ----

async function lockOrganisation(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({
      id: givingOrganisations.id,
      slug: givingOrganisations.slug,
      name: givingOrganisations.name,
      plan: givingOrganisations.plan,
    })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId))
    .for('update');
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return row;
}

/**
 * Rewrites `giving_organisations.plan` from its paid months, under the organisation lock, as
 * recomputeBusinessPlan does: pro while a paid month covers now (its grace included). Pro to free
 * stamps `pro_lapsed_at` and applies the lapse (Task 14: categories and admins beyond Free are
 * marked); free to pro clears it and restores exactly what the lapse marked, in the same
 * transaction. Pro ends only from the expiry sweep, which skips organisations while the `giving`
 * switch is off; a renewal restores from the confirmed payment that starts the month.
 */
export async function recomputeOrganisationPlan(
  tx: Tx,
  organisationId: string,
  now: Date,
): Promise<{ changed: boolean; plan: 'free' | 'pro' }> {
  const organisation = await lockOrganisation(tx, organisationId);
  const [covering] = await tx
    .select({ id: proPeriods.id })
    .from(proPeriods)
    .where(
      and(
        eq(proPeriods.organisationId, organisationId),
        lte(proPeriods.startsAt, now),
        gt(proPeriods.graceEndsAt, now),
      ),
    )
    .limit(1);
  const plan = covering ? 'pro' : 'free';
  if (plan === organisation.plan) return { plan, changed: false };
  await tx
    .update(givingOrganisations)
    .set({ plan, proLapsedAt: plan === 'free' ? now : null })
    .where(eq(givingOrganisations.id, organisationId));
  if (plan === 'free') await applyGivingLapse(tx, organisationId, now);
  else await restoreGivingLapse(tx, organisationId, now);
  return { plan, changed: true };
}

/**
 * startPaidPeriod for a Giving organisation: the same rules, under the organisation lock, with the
 * grace the giving settings in force give (`GIVING_DEFAULT_GRACE_DAYS`, 14, when none is set).
 */
export async function startOrganisationPaidPeriod(
  tx: Tx,
  input: {
    organisationId: string;
    purchaseId: string;
    paidBy: ProPaidBy;
    amountMinor: bigint;
    now: Date;
  },
): Promise<{
  periodId: string;
  startsAt: Date;
  endsAt: Date;
  status: 'ACTIVE' | 'SCHEDULED';
  planChanged: boolean;
}> {
  await lockOrganisation(tx, input.organisationId);
  const { graceDays } = await givingSettingsInForce(tx, input.now);
  const { already, ...started } = await startPeriodFor(
    tx,
    { organisationId: input.organisationId },
    { ...input, currency: 'NGN', graceDays },
  );
  if (already) return { ...started, planChanged: false };
  const { changed } = await recomputeOrganisationPlan(
    tx,
    input.organisationId,
    input.now,
  );
  return { ...started, planChanged: changed };
}

/** Moves one subject's months on with the clock; returns how many rows moved. */
async function moveMonths(
  tx: Tx,
  subject: PeriodSubject,
  now: Date,
  hooks: {
    graceStarted?: (row: PeriodRow) => Promise<void>;
    ended?: (row: PeriodRow) => Promise<void>;
  },
): Promise<number> {
  const rows = await tx
    .select()
    .from(proPeriods)
    .where(and(subjectColumn(subject), ne(proPeriods.status, 'ENDED')))
    .orderBy(asc(proPeriods.startsAt));
  let count = 0;
  const set = async (row: PeriodRow, status: ProPeriodStatus) => {
    await tx
      .update(proPeriods)
      .set({ status })
      .where(eq(proPeriods.id, row.id));
    row.status = status;
    count += 1;
  };
  // A queued month takes over from the one before it, with no grace in between.
  for (const row of rows)
    if (row.status === 'SCHEDULED' && row.startsAt <= now) {
      for (const before of rows)
        if (
          before !== row &&
          before.startsAt < row.startsAt &&
          before.status !== 'ENDED'
        )
          await set(before, 'ENDED');
      await set(row, 'ACTIVE');
    }
  for (const row of rows) {
    if (row.status === 'ACTIVE' && row.endsAt <= now) {
      await set(row, 'GRACE');
      if (row.graceEndsAt > now) await hooks.graceStarted?.(row);
    }
    if (row.status === 'GRACE' && row.graceEndsAt <= now) {
      await set(row, 'ENDED');
      await hooks.ended?.(row);
    }
  }
  return count;
}

/** What staff see about a page's Pro: who gave it, and until when it is paid. */
export async function proStatusOf(
  db: Database | Tx,
  profileId: string,
  staffPro: boolean,
  now: Date = new Date(),
): Promise<{
  proSource: 'staff' | 'paid' | null;
  paidUntil: string | null;
  graceUntil: string | null;
}> {
  const [latest] = await db
    .select({ endsAt: proPeriods.endsAt, graceEndsAt: proPeriods.graceEndsAt })
    .from(proPeriods)
    .where(
      and(eq(proPeriods.profileId, profileId), gt(proPeriods.graceEndsAt, now)),
    )
    .orderBy(desc(proPeriods.endsAt))
    .limit(1);
  const sub = await storeSubscriptionOf(db, profileId, now);
  const store = sub?.covers
    ? { endsAt: sub.paidUntil, graceEndsAt: sub.coveredUntil }
    : null;
  const paid =
    latest && store && store.endsAt > latest.endsAt ? store : (latest ?? store);
  return {
    proSource: staffPro ? 'staff' : paid ? 'paid' : null,
    paidUntil: paid ? paid.endsAt.toISOString() : null,
    graceUntil: paid ? paid.graceEndsAt.toISOString() : null,
  };
}

/** A page whose plan changed, for the caller to revalidate and signal after commit. */
export interface ProPlanChange {
  profileId: string;
  handleLower: string;
  plan: PagePlan;
}

/** A business whose plan changed (Business Pro), for the caller to signal after commit. */
export interface BusinessPlanChange {
  businessId: string;
  slug: string;
  plan: BusinessPlan;
}

/**
 * A Giving organisation whose plan changed (Giving Pro), for the caller to revalidate its giving
 * page after commit (the look and the categories follow the plan). No live signal goes for one
 * (ruling G-R26).
 */
export interface OrganisationPlanChange {
  organisationId: string;
  plan: 'free' | 'pro';
  slug: string;
}

const DUE = (now: Date) =>
  sql`((${proPeriods.status} = 'SCHEDULED' AND ${proPeriods.startsAt} <= ${now})
        OR (${proPeriods.status} = 'ACTIVE' AND ${proPeriods.endsAt} <= ${now})
        OR (${proPeriods.status} = 'GRACE' AND ${proPeriods.graceEndsAt} <= ${now}))`;

/**
 * The expiry sweep (every minute): queued months whose start has come become ACTIVE, months whose
 * end has come go into GRACE ("grace started" once), and months whose grace has ended are ENDED
 * ("Pro ended" once, unless something else still keeps Pro on). One profile per transaction, under
 * its lock, so a confirmation racing it lands wholly before or after. Business months (Business
 * Pro) are swept the same way, one business per transaction under the business lock, with "Business
 * Pro ended" to every owner once. Organisation months (Giving Pro) too, under the organisation
 * lock, with "grace started" and "Giving Pro ended" to the owner once each.
 */
export async function expireDuePeriods(
  db: Database,
  input: {
    now: Date;
    sealing: MailSealing;
    limit?: number;
    /**
     * The `giving` switch: organisation months are swept (and their owners mailed) only while it
     * is on, so Giving off behaves as before it existed. A month skipped meanwhile is swept, and
     * its plan recomputed, on the first run after it comes back on.
     */
    givingOn?: boolean;
    /** The business_free_limits switch: "Business Pro ended" then says who can still take tips. */
    freeLimitsOn?: boolean;
  },
): Promise<{
  changed: ProPlanChange[];
  businessChanges: BusinessPlanChange[];
  organisationChanges: OrganisationPlanChange[];
  moved: number;
}> {
  const { now } = input;
  const due = await db
    .selectDistinct({ profileId: proPeriods.profileId })
    .from(proPeriods)
    .where(sql`${proPeriods.profileId} IS NOT NULL AND ${DUE(now)}`)
    .limit(input.limit ?? 200);
  const changed: ProPlanChange[] = [];
  let moved = 0;
  for (const { profileId: pageId } of due) {
    const profileId = personOf(pageId);
    const result = await guarded(() =>
      db.transaction(async (tx) => {
        const before = await lockProfile(tx, profileId);
        const count = await moveMonths(tx, { profileId }, now, {
          graceStarted: async (row) => {
            // Paid through the phone's store meanwhile: nothing to renew here.
            if (await storeProCovers(tx, profileId, now)) return;
            await mailOwner(tx, input.sealing, {
              profileId,
              type: 'pro_grace_started',
              data: { graceEndDate: lagosDateWords(row.graceEndsAt) },
              dedupeKey: `pro_grace_started.${row.id}`,
              now,
            });
          },
          ended: async (row) => {
            const plan = await recomputePlan(tx, profileId, now);
            if (plan.plan === 'free')
              await mailOwner(tx, input.sealing, {
                profileId,
                type: 'pro_ended',
                data: {},
                dedupeKey: `pro_ended.${row.id}`,
                now,
              });
          },
        });
        const plan = await recomputePlan(tx, profileId, now);
        return {
          change:
            plan.plan === before.plan
              ? null
              : { profileId, handleLower: plan.handleLower, plan: plan.plan },
          count,
        };
      }),
    );
    moved += result.count;
    if (result.change) changed.push(result.change);
  }
  const dueBusinesses = await db
    .selectDistinct({ businessId: proPeriods.businessId })
    .from(proPeriods)
    .where(sql`${proPeriods.businessId} IS NOT NULL AND ${DUE(now)}`)
    .limit(input.limit ?? 200);
  const businessChanges: BusinessPlanChange[] = [];
  for (const { businessId } of dueBusinesses) {
    if (businessId === null) continue;
    const result = await guarded(() =>
      db.transaction(async (tx) => {
        const before = await lockBusiness(tx, businessId);
        const count = await moveMonths(tx, { businessId }, now, {
          ended: async (row) => {
            const { plan } = await recomputeBusinessPlan(tx, businessId, now);
            if (plan === 'free')
              await mailBusinessProEnded(tx, input.sealing, {
                businessId,
                periodId: row.id,
                now,
                freeLimitsOn: input.freeLimitsOn ?? false,
              });
          },
        });
        const plan = await recomputeBusinessPlan(tx, businessId, now);
        return {
          change:
            plan.plan === before.plan
              ? null
              : { businessId, slug: plan.slug, plan: plan.plan },
          count,
        };
      }),
    );
    moved += result.count;
    if (result.change) businessChanges.push(result.change);
  }
  const dueOrganisations = input.givingOn
    ? await db
        .selectDistinct({ organisationId: proPeriods.organisationId })
        .from(proPeriods)
        .where(sql`${proPeriods.organisationId} IS NOT NULL AND ${DUE(now)}`)
        .limit(input.limit ?? 200)
    : [];
  const organisationChanges: OrganisationPlanChange[] = [];
  for (const { organisationId } of dueOrganisations) {
    if (organisationId === null) continue;
    const result = await guarded(() =>
      db.transaction(async (tx) => {
        const before = await lockOrganisation(tx, organisationId);
        const mail = async (
          type: 'giving_pro_grace_started' | 'giving_pro_ended',
          row: PeriodRow,
          data: Record<string, unknown>,
        ) => {
          const userId = await givingOwnerUserId(tx, organisationId);
          if (userId)
            await mailOwner(tx, input.sealing, {
              userId,
              type,
              data: { organisationName: before.name, organisationId, ...data },
              dedupeKey: `${type}.${row.id}`,
              now,
            });
        };
        const count = await moveMonths(tx, { organisationId }, now, {
          graceStarted: (row) =>
            mail('giving_pro_grace_started', row, {
              graceEndDate: lagosDateWords(row.graceEndsAt),
            }),
          ended: async (row) => {
            const plan = await recomputeOrganisationPlan(
              tx,
              organisationId,
              now,
            );
            if (plan.plan === 'free') await mail('giving_pro_ended', row, {});
          },
        });
        const plan = await recomputeOrganisationPlan(tx, organisationId, now);
        return {
          change:
            plan.plan === before.plan
              ? null
              : { organisationId, plan: plan.plan, slug: before.slug },
          count,
        };
      }),
    );
    moved += result.count;
    if (result.change) organisationChanges.push(result.change);
  }
  return { changed, businessChanges, organisationChanges, moved };
}

/**
 * Renewal reminders (every 15 minutes): 7 days and 1 day before a month ends, once each per month
 * (deduplicated mail keys), and none while the next month is already queued. The price in the
 * email is the server's current price for a new month. Pages first, then Giving organisations.
 */
export async function sendProReminders(
  db: Database,
  input: {
    now: Date;
    sealing: MailSealing;
    /**
     * PRO_AUTO_RENEW is on (plan Task 10): a month that renews itself on a saved card gets no
     * reminder, unless its renewal was refused, when the reminders go as usual.
     */
    autoRenewOn?: boolean;
    /** The `giving` switch: Giving Pro's reminders go only while it is on. */
    givingOn?: boolean;
  },
): Promise<{ queued: number }> {
  const { now } = input;
  const horizon = new Date(now.getTime() + 7 * DAY_MS);
  const rows = await db
    .select()
    .from(proPeriods)
    .where(
      and(
        // A business's months have their own reminders (sendBusinessProReminders).
        isNotNull(proPeriods.profileId),
        eq(proPeriods.status, 'ACTIVE'),
        gt(proPeriods.endsAt, now),
        lte(proPeriods.endsAt, horizon),
        sql`NOT EXISTS (SELECT 1 FROM pro_periods queued
               WHERE queued.profile_id = ${proPeriods.profileId} AND queued.status = 'SCHEDULED')`,
        input.autoRenewOn
          ? sql`NOT EXISTS (SELECT 1 FROM pro_auto_renew renew
               WHERE renew.profile_id = ${proPeriods.profileId} AND renew.enabled
                 AND renew.payment_method_reference IS NOT NULL
                 AND renew.failed_period_id IS DISTINCT FROM ${proPeriods.id})`
          : sql`true`,
      ),
    );
  const price = rows.length > 0 ? await currentProPrice(db, now) : null;
  let queued = 0;
  for (const row of rows) {
    const left = row.endsAt.getTime() - now.getTime();
    const which = left <= DAY_MS ? '1d' : '7d';
    if (await storeProCovers(db, personOf(row.profileId), now)) continue;
    const sent = await mailOwner(db, input.sealing, {
      profileId: personOf(row.profileId),
      type: 'pro_renewal_reminder',
      data: {
        daysLeft: which === '1d' ? 1 : 7,
        endDate: lagosDateWords(row.endsAt),
        graceEndDate: lagosDateWords(row.graceEndsAt),
        ...(price ? { priceMinor: String(price.amountMinor) } : {}),
      },
      dedupeKey: `pro_reminder.${row.id}.${which}`,
      now,
    });
    if (sent) queued += 1;
  }
  if (!input.givingOn) return { queued };
  return { queued: queued + (await sendOrganisationReminders(db, input)) };
}

/**
 * Giving Pro's reminders (Task 13, spec §7.1): 7 days and 1 day before an organisation's month
 * ends, once each per month, to its owner only, and none while the next month is already queued.
 * TODO(giving-auto-renew): no month renews itself yet (ruling G-R23), so every month gets them.
 */
async function sendOrganisationReminders(
  db: Database,
  input: { now: Date; sealing: MailSealing },
): Promise<number> {
  const { now } = input;
  const horizon = new Date(now.getTime() + 7 * DAY_MS);
  const rows = await db
    .select({
      id: proPeriods.id,
      organisationId: proPeriods.organisationId,
      endsAt: proPeriods.endsAt,
      graceEndsAt: proPeriods.graceEndsAt,
      organisationName: givingOrganisations.name,
    })
    .from(proPeriods)
    .innerJoin(
      givingOrganisations,
      eq(givingOrganisations.id, proPeriods.organisationId),
    )
    .where(
      and(
        eq(proPeriods.status, 'ACTIVE'),
        gt(proPeriods.endsAt, now),
        lte(proPeriods.endsAt, horizon),
        sql`NOT EXISTS (SELECT 1 FROM pro_periods queued
               WHERE queued.organisation_id = ${proPeriods.organisationId} AND queued.status = 'SCHEDULED')`,
      ),
    );
  if (rows.length === 0) return 0;
  const price = await currentProPrice(db, now, 'giving');
  let queued = 0;
  for (const row of rows) {
    const organisationId = row.organisationId!;
    const userId = await givingOwnerUserId(db, organisationId);
    if (!userId) continue;
    const which = row.endsAt.getTime() - now.getTime() <= DAY_MS ? '1d' : '7d';
    const sent = await mailOwner(db, input.sealing, {
      userId,
      type: 'giving_pro_reminder',
      data: {
        organisationName: row.organisationName,
        organisationId,
        daysLeft: which === '1d' ? 1 : 7,
        endDate: lagosDateWords(row.endsAt),
        graceEndDate: lagosDateWords(row.graceEndsAt),
        ...(price ? { priceMinor: String(price.amountMinor) } : {}),
      },
      dedupeKey: `giving_pro_reminder.${row.id}.${which}`,
      now,
    });
    if (sent) queued += 1;
  }
  return queued;
}
