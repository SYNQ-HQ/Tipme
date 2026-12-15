import {
  defaultKeptAdmin,
  defaultKeptCategories,
  GIVING_FREE_CATEGORY_LIMIT,
} from '@tipme/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingOrganisations, proPeriods, proPurchases } from '../schema.js';
import { givingAdminOf } from './giving-access.js';
import { recordGivingAudit } from './giving-audit.js';
import { guarded, OperationError } from './errors.js';
import { currentProPrice } from './pro-price.js';
import {
  openProCheckout,
  type ProCheckoutProvider,
  type ProPurchaseView,
  requestProPurchase,
  view,
} from './pro-purchases.js';

// TipMe Giving, Task 13 (spec §7): Giving Pro for an organisation, reusing personal Pro's prices,
// purchases and months with the organisation as their subject (as Business Pro does). Only the
// owner reads or buys it (`manage_verification_plan`); anyone else reads as an unknown organisation.
// Paid by card or bank transfer on our payment partner's checkout only, never from gifts or a
// TipMe balance (§9a). TODO(giving-auto-renew): no auto-renew yet (ruling G-R23).

const NEED = { action: 'manage_verification_plan' } as const;

export interface GivingProState {
  plan: 'free' | 'pro';
  /** Kobo, an integer string; null while staff haven't set a price, so it isn't for sale (O3). */
  priceMinor: string | null;
  /** The month covering now, its grace included; GRACE once its end has passed. */
  period: {
    startsAt: Date;
    endsAt: Date;
    graceEndsAt: Date;
    status: 'ACTIVE' | 'GRACE';
  } | null;
  /** A month already paid for after this one. */
  next: { startsAt: Date; endsAt: Date } | null;
  /** A purchase still open (to continue at the checkout, or waiting for the partner). */
  openPurchase: ProPurchaseView | null;
  /** When Giving Pro last ended; null while on Pro or never on it. */
  lapsedAt: Date | null;
}

/** Everything the dashboard's Plan section shows, read at `now`, for the owner only. */
export function givingProState(
  db: Database,
  userId: string,
  organisationId: string,
  now: Date = new Date(),
): Promise<GivingProState> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, NEED);
    const [organisation] = await db
      .select({
        plan: givingOrganisations.plan,
        proLapsedAt: givingOrganisations.proLapsedAt,
      })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, organisationId));
    if (!organisation) throw new OperationError('NOT_A_GIVING_ADMIN');
    const periods = await db
      .select()
      .from(proPeriods)
      .where(eq(proPeriods.organisationId, organisationId))
      .orderBy(asc(proPeriods.startsAt));
    const current =
      periods.find((row) => row.startsAt <= now && now < row.graceEndsAt) ??
      null;
    const next = periods.find((row) => row.status === 'SCHEDULED') ?? null;
    const [open] = await db
      .select()
      .from(proPurchases)
      .where(
        and(
          eq(proPurchases.organisationId, organisationId),
          inArray(proPurchases.status, ['PENDING', 'COLLECTING', 'UNKNOWN']),
        ),
      );
    const price = await currentProPrice(db, now, 'giving');
    const plan = organisation.plan === 'pro' ? 'pro' : 'free';
    return {
      plan,
      priceMinor: price ? String(price.amountMinor) : null,
      period: current
        ? {
            startsAt: current.startsAt,
            endsAt: current.endsAt,
            graceEndsAt: current.graceEndsAt,
            status: now < current.endsAt ? 'ACTIVE' : 'GRACE',
          }
        : null,
      next:
        next && next !== current
          ? { startsAt: next.startsAt, endsAt: next.endsAt }
          : null,
      openPurchase: open ? view(open) : null,
      lapsedAt: plan === 'pro' ? null : organisation.proLapsedAt,
    };
  });
}

/**
 * Whether this copy sells Giving Pro: only through the pretend provider (ruling G-R40, Global
 * Constraints "pretend money only"), as gifts are. Not bachs-sandbox, not bachs-live.
 * TODO(giving-live): lifts when the owner opens Giving to real money (live activation, Task 20 or
 * later); a live allowlist then needs its own answer, since `liveCheckoutOpenFor` keys on a page.
 */
export const givingProSoldThrough = (providerName: string): boolean =>
  providerName === 'mock';

/**
 * The owner buys a month of Giving Pro by card (the partner's checkout also takes bank transfer):
 * opened at the server's giving price, then one checkout on TipMe's own partner account. With no
 * price it is GIVING_PRO_NOT_FOR_SALE and the partner is never asked. The owner check runs again
 * under the organisation's lock. The month starts only from the partner's confirmed payment, read
 * back (confirmProCheckout); a return from the checkout proves nothing.
 */
export async function buyGivingPro(
  db: Database,
  userId: string,
  organisationId: string,
  input: {
    method: 'card';
    expectedAmountMinor: bigint;
    idempotencyKey: string;
  },
  checkout: { provider: ProCheckoutProvider; name: string },
  urls: { successUrl: string; cancelUrl: string },
  now: Date = new Date(),
  /** The live payments hold (spec 2026-12-14): only a replay by this key answers. */
  held = false,
): Promise<ProPurchaseView> {
  await guarded(() => givingAdminOf(db, userId, organisationId, NEED));
  if (input.method !== 'card') throw new OperationError('INVALID_INPUT');
  // Pretend money only (G-R40): any real partner, its sandbox included, is never asked.
  if (!givingProSoldThrough(checkout.name))
    throw new OperationError('GIVING_PRO_NOT_FOR_SALE');
  const { purchase, replayed } = await requestProPurchase(db, {
    subject: { organisationId },
    boughtBy: userId,
    method: 'card',
    expectedAmountMinor: input.expectedAmountMinor,
    idempotencyKey: input.idempotencyKey,
    now,
    ...(held ? { held: true } : {}),
    guard: async (tx) => {
      await givingAdminOf(tx, userId, organisationId, NEED);
    },
  });
  if (replayed) return view(purchase);
  return openProCheckout(db, purchase, {
    provider: checkout.provider,
    providerName: checkout.name,
    successUrl: urls.successUrl,
    cancelUrl: urls.cancelUrl,
    now,
  });
}

/** Where the pretend checkout returns after paying: the organisation's plan, or null for others. */
export async function givingProReturnPath(
  db: Database,
  purchaseId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ organisationId: proPurchases.organisationId })
    .from(proPurchases)
    .where(eq(proPurchases.id, purchaseId));
  return row?.organisationId
    ? `/dashboard/giving?org=${row.organisationId}#plan`
    : null;
}

// ---- Task 14 (spec §7.1, §10): what a lapse keeps, and the marks it sets and a renewal clears ----

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GIFT_WINDOW_MS = 90 * 86_400_000;

/** An organisation category a lapse may keep: organisation-wide, not hidden, not archived. */
export interface LapseKeepCategory {
  id: string;
  name: string;
  icon: string;
  position: number;
  /** Successful gifts in the last 90 days: the default keeps the most (§10). */
  giftsLast90Days: number;
}

/** An HQ admin a lapse may keep (ruling G-R13: only an open, unsuspended `hq_admin`). */
export interface LapseKeepAdmin {
  adminId: string;
  name: string;
  joinedAt: Date;
}

export interface GivingLapseKeep {
  /** How many organisation categories Free keeps (6). */
  limit: number;
  categories: LapseKeepCategory[];
  admins: LapseKeepAdmin[];
  /** Whether the owner has saved a choice; without one the defaults apply. */
  chosen: boolean;
  /**
   * Whether that choice names categories. Without, the categories follow the default at the lapse
   * (the most gifts in the 90 days before it), even when the admin was chosen (fix 1, M3).
   */
  categoriesChosen: boolean;
  /** What a lapse would keep if it happened now. */
  keep: { categoryIds: string[]; adminId: string | null };
  /** What the last lapse paused and a renewal brings back (zero unless lapsed). */
  paused: { categories: number; admins: number };
}

type KeepPlan = Omit<GivingLapseKeep, 'paused'>;

/**
 * What a lapse at `now` keeps. Categories: when more than 6 are active, the owner's saved choice
 * (those still active) first, then the most gifts in the last 90 days, ties to the lower position,
 * until 6. The admin: the saved one while still an open HQ admin, else the longest-serving.
 */
async function keepPlan(
  tx: Tx | Database,
  organisationId: string,
  now: Date,
): Promise<KeepPlan> {
  const since = new Date(now.getTime() - GIFT_WINDOW_MS);
  const [org] = (
    await tx.execute<{
      lapse_keep_category_ids: string[] | null;
      lapse_keep_admin_id: string | null;
    }>(sql`
      SELECT lapse_keep_category_ids, lapse_keep_admin_id FROM giving_organisations
       WHERE id = ${organisationId}`)
  ).rows;
  const categories = (
    await tx.execute<{
      id: string;
      name: string;
      icon: string;
      position: number;
      gifts: number;
    }>(sql`
      SELECT c.id, c.name, c.icon, c.position,
             (SELECT count(*) FROM giving_gifts g
               WHERE g.organisation_id = c.organisation_id AND g.category_id = c.id
                 AND g.status = 'successful' AND g.created_at > ${since})::int AS gifts
        FROM giving_categories c
       WHERE c.organisation_id = ${organisationId} AND c.branch_id IS NULL AND NOT c.hidden
         AND c.archived_at IS NULL AND c.lapse_archived_at IS NULL
       ORDER BY c.position, c.id`)
  ).rows.map((row) => ({
    id: row.id,
    name: row.name,
    icon: row.icon,
    position: row.position,
    giftsLast90Days: row.gifts,
  }));
  const admins = (
    await tx.execute<{
      id: string;
      display_name: string | null;
      created_at: Date | string;
    }>(sql`
      SELECT a.id, p.display_name, a.created_at
        FROM giving_admins a
        LEFT JOIN profiles p ON p.user_id = a.user_id AND p.page_state <> 'deleted'
       WHERE a.organisation_id = ${organisationId} AND a.role = 'hq_admin'
         AND a.removed_at IS NULL AND a.lapse_suspended_at IS NULL
       ORDER BY a.created_at, a.id`)
  ).rows.map((row) => ({
    adminId: row.id,
    name: row.display_name || 'A TipMe user',
    joinedAt: new Date(row.created_at),
  }));
  const saved = org?.lapse_keep_category_ids ?? [];
  const active = new Set(categories.map((row) => row.id));
  const picked = saved.filter((id) => active.has(id));
  const rest = defaultKeptCategories(
    categories.filter((row) => !picked.includes(row.id)),
    GIVING_FREE_CATEGORY_LIMIT - picked.length,
  );
  const savedAdmin = org?.lapse_keep_admin_id ?? null;
  return {
    limit: GIVING_FREE_CATEGORY_LIMIT,
    categories,
    admins,
    chosen: saved.length > 0 || savedAdmin !== null,
    categoriesChosen: saved.length > 0,
    keep: {
      categoryIds: [...picked, ...rest],
      adminId: admins.some((row) => row.adminId === savedAdmin)
        ? savedAdmin
        : defaultKeptAdmin(
            admins.map((row) => ({ id: row.adminId, createdAt: row.joinedAt })),
          ),
    },
  };
}

/** The Plan section's "what to keep" (owner only), read at `now`. */
export function givingLapseKeep(
  db: Database,
  userId: string,
  organisationId: string,
  now: Date = new Date(),
): Promise<GivingLapseKeep> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, NEED);
    const plan = await keepPlan(db, organisationId, now);
    const [paused] = (
      await db.execute<{ categories: number; admins: number }>(sql`
        SELECT (SELECT count(*) FROM giving_categories
                 WHERE organisation_id = ${organisationId} AND lapse_archived_at IS NOT NULL)::int
                 AS categories,
               (SELECT count(*) FROM giving_admins
                 WHERE organisation_id = ${organisationId} AND removed_at IS NULL
                   AND lapse_suspended_at IS NOT NULL)::int AS admins`)
    ).rows;
    return { ...plan, paused: paused ?? { categories: 0, admins: 0 } };
  });
}

/**
 * The owner saves what a lapse keeps (spec §7.1: "before or during the grace period"): up to 6
 * organisation-wide categories of this organisation that givers see (not hidden, not archived, by
 * hand or by a lapse: fix 1, M2), and one open HQ admin (G-R13)
 * or null for the longest-serving. Anything else is INVALID_INPUT (VALIDATION_FAILED). Places left
 * are filled by the default when the lapse comes, so an empty list means "the default". Under the
 * organisation's lock, the owner re-checked there. Writes `plan.change`.
 */
export function setLapseKeep(
  db: Database,
  userId: string,
  organisationId: string,
  input: { categoryIds: string[]; adminId: string | null },
  now: Date = new Date(),
): Promise<void> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, NEED);
    const ids = input.categoryIds;
    if (
      ids.length > GIVING_FREE_CATEGORY_LIMIT ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => UUID.test(id)) ||
      (input.adminId !== null && !UUID.test(input.adminId))
    )
      throw new OperationError('INVALID_INPUT');
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        SELECT id FROM giving_organisations WHERE id = ${organisationId} FOR UPDATE`);
      await givingAdminOf(tx, userId, organisationId, NEED);
      if (ids.length > 0) {
        const found = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM giving_categories
           WHERE organisation_id = ${organisationId} AND branch_id IS NULL
             AND NOT hidden AND archived_at IS NULL AND lapse_archived_at IS NULL
             AND id IN (${sql.join(
               ids.map((id) => sql`${id}::uuid`),
               sql`, `,
             )})`);
        if ((found.rows[0]?.n ?? 0) !== ids.length)
          throw new OperationError('INVALID_INPUT');
      }
      if (input.adminId !== null) {
        const admin = await tx.execute(sql`
          SELECT 1 FROM giving_admins
           WHERE id = ${input.adminId} AND organisation_id = ${organisationId}
             AND role = 'hq_admin' AND removed_at IS NULL AND lapse_suspended_at IS NULL`);
        if (admin.rows.length === 0) throw new OperationError('INVALID_INPUT');
      }
      await tx
        .update(givingOrganisations)
        .set({
          lapseKeepCategoryIds: ids.length > 0 ? ids : null,
          lapseKeepAdminId: input.adminId,
        })
        .where(eq(givingOrganisations.id, organisationId));
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'plan.change',
        subjectId: organisationId,
        now,
      });
    });
  });
}

/**
 * Giving Pro's grace has ended (spec §7.1). Call it under the organisation's lock, in the
 * transaction that sets the plan to free (recomputeOrganisationPlan). It sets `lapse_archived_at`
 * on every branch-only category and on the active organisation categories outside the keep plan,
 * and `lapse_suspended_at` on every open non-owner admin but the kept HQ admin: other HQ admins,
 * Finance, Viewer and every branch admin. Nothing else changes: branches, slugs, gifts and their
 * attribution, and the stored look stay (the page reads Classic while on Free). Hand-archived
 * and hidden categories keep their own state, so a renewal leaves them as they were.
 */
export async function applyGivingLapse(
  tx: Tx,
  organisationId: string,
  now: Date,
): Promise<void> {
  const plan = await keepPlan(tx, organisationId, now);
  const kept = plan.keep.categoryIds;
  await tx.execute(sql`
    UPDATE giving_categories SET lapse_archived_at = ${now}
     WHERE organisation_id = ${organisationId} AND archived_at IS NULL
       AND lapse_archived_at IS NULL
       AND (branch_id IS NOT NULL
            OR (NOT hidden AND ${
              kept.length > 0
                ? sql`id NOT IN (${sql.join(
                    kept.map((id) => sql`${id}::uuid`),
                    sql`, `,
                  )})`
                : sql`true`
            }))`);
  await tx.execute(sql`
    UPDATE giving_admins SET lapse_suspended_at = ${now}
     WHERE organisation_id = ${organisationId} AND role <> 'owner'
       AND removed_at IS NULL AND lapse_suspended_at IS NULL
       AND id IS DISTINCT FROM ${plan.keep.adminId}::uuid`);
  await recordGivingAudit(tx, {
    organisationId,
    actorUserId: null,
    action: 'plan.change',
    subjectId: organisationId,
    now,
  });
}

/**
 * Giving Pro is back (a renewal): clears exactly the marks a lapse set. `lapse_archived_at` and
 * `lapse_suspended_at` are written only by applyGivingLapse, so categories archived or hidden by
 * hand, and admins removed, stay as they are. Call it under the organisation's lock.
 */
export async function restoreGivingLapse(
  tx: Tx,
  organisationId: string,
  now: Date,
): Promise<void> {
  const categories = await tx.execute(sql`
    UPDATE giving_categories SET lapse_archived_at = NULL
     WHERE organisation_id = ${organisationId} AND lapse_archived_at IS NOT NULL
     RETURNING id`);
  const admins = await tx.execute(sql`
    UPDATE giving_admins SET lapse_suspended_at = NULL
     WHERE organisation_id = ${organisationId} AND lapse_suspended_at IS NOT NULL
     RETURNING id`);
  if (categories.rows.length + admins.rows.length > 0)
    await recordGivingAudit(tx, {
      organisationId,
      actorUserId: null,
      action: 'plan.change',
      subjectId: organisationId,
      now,
    });
}
