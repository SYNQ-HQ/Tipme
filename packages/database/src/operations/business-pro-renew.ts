import {
  BUSINESS_PRO_NOTICES,
  type BUSINESS_NOTIFICATION_KINDS,
} from '@tipme/contracts';
import {
  BUSINESS_PRO_REMINDER_DAYS,
  businessLimits,
  lagosDateWords,
  proPeriodEnd,
} from '@tipme/domain';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  businessManagers,
  businessProAutoRenew,
  notifications,
  proPeriods,
  proPurchases,
  users,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import {
  freeLimitAhead,
  promiseFreeLimit,
  readBusinessFreeLimits,
  startFreeLimit,
} from './business-free-limits.js';
import { businessHeadcount } from './business-limits.js';
import { businessManagerUsers } from './business-ops.js';
import { idFromKey } from './collect-guards.js';
import { guarded, OperationError } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import {
  chargeOnce,
  lostCharges,
  resendLostCharges,
  type ProAutoRenewProvider,
  RENEW_LEAD_MS,
  type RenewChecks,
  sameCard,
  type SavedCard,
  tickedSince,
} from './pro-auto-renew.js';
import { lockBusiness } from './pro-periods.js';
import { currentProPrice } from './pro-price.js';
import {
  isOpenPurchase,
  type PurchaseRow,
  requestProPurchase,
} from './pro-purchases.js';

/*
 * Business Pro on a saved naira card (plan Task B2), behind `pro_auto_renew` as personal Pro's is,
 * with its own row (`business_pro_auto_renew`): never the owner's personal one. The card belongs to
 * the owner who ticked it at the checkout (`set_by`), and only while they are still an open owner is
 * it charged. TipMe schedules the charges; the partner's subscriptions are never used.
 */

export interface BusinessAutoRenewState {
  on: boolean;
  source: 'saved_card' | null;
  /** Whose card it is, while on. */
  setBy: string | null;
}

/** The card's owner is still an open owner of the business: only then is it charged. */
const cardOwnerStays = and(
  eq(businessManagers.businessId, businessProAutoRenew.businessId),
  eq(businessManagers.userId, businessProAutoRenew.setBy),
  eq(businessManagers.role, 'owner'),
  isNull(businessManagers.removedAt),
);
const cardReady = and(
  eq(businessProAutoRenew.source, 'saved_card'),
  eq(businessProAutoRenew.enabled, true),
  isNotNull(businessProAutoRenew.paymentMethodReference),
);

/** Whether a card renews the business, and whose. */
export async function businessAutoRenewState(
  db: Database | Tx,
  businessId: string,
): Promise<BusinessAutoRenewState> {
  const [row] = await db
    .select({ setBy: businessProAutoRenew.setBy })
    .from(businessProAutoRenew)
    .innerJoin(businessManagers, cardOwnerStays)
    .where(and(eq(businessProAutoRenew.businessId, businessId), cardReady));
  return row
    ? { on: true, source: 'saved_card', setBy: row.setBy }
    : { on: false, source: null, setBy: null };
}

/**
 * The card that renews a business now, and whose, read under the business's lock; null once off, or
 * while the business isn't verified (suspended).
 */
async function cardOfBusiness(
  tx: Tx,
  businessId: string,
  providerName: string,
): Promise<(SavedCard & { setBy: string }) | null> {
  await lockBusiness(tx, businessId);
  const [row] = await tx
    .select({
      setBy: businessProAutoRenew.setBy,
      customerReference: businessProAutoRenew.customerReference,
      paymentMethodReference: businessProAutoRenew.paymentMethodReference,
    })
    .from(businessProAutoRenew)
    .innerJoin(businessManagers, cardOwnerStays)
    .innerJoin(businesses, eq(businesses.id, businessProAutoRenew.businessId))
    .where(
      and(
        eq(businessProAutoRenew.businessId, businessId),
        eq(businesses.status, 'verified'),
        eq(businessProAutoRenew.provider, providerName),
        cardReady,
      ),
    );
  if (!row?.customerReference || !row.paymentMethodReference) return null;
  return {
    setBy: row.setBy,
    customerReference: row.customerReference,
    paymentMethodReference: row.paymentMethodReference,
  };
}

/** Refused while another owner's card renews the business: they turn that off first. */
export async function assertCardIsTheirs(
  db: Database | Tx,
  businessId: string,
  userId: string,
): Promise<void> {
  const { on, setBy } = await businessAutoRenewState(db, businessId);
  if (on && setBy !== userId) throw new OperationError('INVALID_INPUT');
}

/**
 * Before a checkout with auto-renew ticked: the paying owner's customer on TipMe's own partner
 * account, for this business: the one stored when they opted in before, else a new one. Nothing is
 * stored here: rememberBusinessCustomer does that under the business's lock, once the purchase is
 * certain to open, so a checkout already open keeps its own customer.
 */
export async function prepareBusinessCustomer(
  db: Database,
  input: {
    businessId: string;
    userId: string;
    provider: ProAutoRenewProvider;
    providerName: string;
  },
): Promise<string> {
  // The partner forgets a key after a day, so asking again could make a second customer.
  const [stored] = await db
    .select({ customerReference: businessProAutoRenew.customerReference })
    .from(businessProAutoRenew)
    .where(
      and(
        eq(businessProAutoRenew.businessId, input.businessId),
        eq(businessProAutoRenew.setBy, input.userId),
        eq(businessProAutoRenew.provider, input.providerName),
      ),
    );
  if (stored?.customerReference) return stored.customerReference;
  if (!input.provider.createPlatformCustomer)
    throw new OperationError('PRO_AUTO_RENEW_OFF');
  const [owner] = await db
    .select({ email: users.email, name: businesses.name })
    .from(businesses)
    .innerJoin(users, eq(users.id, input.userId))
    .where(
      and(
        eq(businesses.id, input.businessId),
        isNotNull(users.emailVerifiedAt),
      ),
    );
  if (!owner?.email) throw new OperationError('PRO_AUTO_RENEW_NEEDS_EMAIL');
  const { customerReference } = await input.provider.createPlatformCustomer({
    email: owner.email,
    name: owner.name,
    idempotencyKey: `tipme-pro-customer-business-${input.businessId}-${input.userId}`,
  });
  return customerReference;
}

/**
 * Stores the opted-in customer, off until its card is saved. Under the business's lock. A card that
 * works now is never put aside for one that isn't saved yet: its row is left as it is.
 */
export async function rememberBusinessCustomer(
  tx: Tx,
  input: {
    businessId: string;
    userId: string;
    providerName: string;
    customerReference: string;
    now: Date;
  },
): Promise<void> {
  await assertCardIsTheirs(tx, input.businessId, input.userId);
  if ((await businessAutoRenewState(tx, input.businessId)).on) return;
  const row = {
    source: 'saved_card',
    provider: input.providerName,
    customerReference: input.customerReference,
    setBy: input.userId,
    updatedAt: input.now,
  };
  await tx
    .insert(businessProAutoRenew)
    .values({ businessId: input.businessId, enabled: false, ...row })
    .onConflictDoUpdate({
      target: businessProAutoRenew.businessId,
      set: { ...row, enabled: false, paymentMethodReference: null },
      // The same customer again keeps the card it has.
      setWhere: sql`(${businessProAutoRenew.customerReference}, ${businessProAutoRenew.provider})
        IS DISTINCT FROM (${input.customerReference}, ${input.providerName})`,
    });
}

/**
 * The partner saved a card for a customer an owner opted in with: auto-renew goes on. Any other
 * customer is ignored, and so is an event no purchase ticked since the row changed (tickedSince).
 * Returns the business, or null.
 */
export async function recordBusinessSavedCard(
  tx: Database | Tx,
  input: {
    provider: string;
    customerReference: string;
    paymentMethodReference: string;
    now: Date;
  },
): Promise<string | null> {
  const [row] = await tx
    .update(businessProAutoRenew)
    .set({
      paymentMethodReference: input.paymentMethodReference,
      enabled: true,
      failedPeriodId: null,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(businessProAutoRenew.source, 'saved_card'),
        eq(businessProAutoRenew.provider, input.provider),
        eq(businessProAutoRenew.customerReference, input.customerReference),
        tickedSince(
          'business_id',
          businessProAutoRenew.businessId,
          businessProAutoRenew.updatedAt,
        ),
      ),
    )
    .returning({ businessId: businessProAutoRenew.businessId });
  return row?.businessId ?? null;
}

/** "Turn off auto-renew", for any owner: the saved card is forgotten, so nothing is charged. */
export async function turnOffBusinessAutoRenew(
  db: Database,
  input: { businessId: string; now: Date },
): Promise<{ on: boolean }> {
  await guarded(() =>
    db.transaction(async (tx) => {
      await lockBusiness(tx, input.businessId);
      await tx
        .update(businessProAutoRenew)
        .set({
          enabled: false,
          paymentMethodReference: null,
          updatedAt: input.now,
        })
        .where(eq(businessProAutoRenew.businessId, input.businessId));
    }),
  );
  return { on: false };
}

// ---- The renewal sweep, reminders and notices ----

type BusinessProNoticeKind = Extract<
  (typeof BUSINESS_NOTIFICATION_KINDS)[number],
  `business_pro_${string}`
>;

/**
 * Queues one mail to each of the business's open owners, and puts the same news in their bell when
 * `notice` has its words (once each: the notice's id is its key); returns how many mails were new.
 */
export async function mailOwners(
  tx: Tx | Database,
  sealing: MailSealing,
  input: {
    businessId: string;
    type: string;
    data: Record<string, unknown>;
    /** The owner's id is added to it. */
    dedupeKey: string;
    notice?: (businessName: string) => {
      kind: BusinessProNoticeKind;
      title: string;
      body: string;
    };
    now: Date;
    /** Called once every owner has been told, unless one had this mail before (in its older words). */
    toldAll?: () => Promise<void>;
  },
): Promise<number> {
  const { businessId, now } = input;
  const [business] = await tx
    .select({ name: businesses.name })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (!business) return 0;
  let queued = 0;
  let before = false;
  for (const userId of await businessManagerUsers(tx, businessId, {
    owners: true,
  })) {
    if (input.notice)
      await tx
        .insert(notifications)
        .values({
          id: idFromKey(`${input.dedupeKey}.${userId}`),
          userId,
          businessId,
          ...input.notice(business.name),
          createdAt: now,
        })
        .onConflictDoNothing();
    const sent = await mailOwner(tx, sealing, {
      userId,
      type: input.type,
      data: { businessId, businessName: business.name, ...input.data },
      dedupeKey: `${input.dedupeKey}.${userId}`,
      now,
    });
    if (sent?.created) queued += 1;
    else if (sent) before = true;
  }
  if (queued > 0 && !before) await input.toldAll?.();
  return queued;
}

/**
 * A renewal refused, in the transaction that failed its purchase: the month is marked, every owner is
 * told once, and the month runs into its grace. The card isn't tried again for it.
 */
export async function businessRenewalFailedIn(
  tx: Tx,
  sealing: MailSealing,
  businessId: string,
  period: { id: string; endsAt: Date; graceEndsAt: Date },
  now: Date,
): Promise<void> {
  await tx
    .update(businessProAutoRenew)
    .set({ failedPeriodId: period.id, updatedAt: now })
    .where(eq(businessProAutoRenew.businessId, businessId));
  const ahead = (await readBusinessFreeLimits(tx))
    ? await freeLimitAhead(tx, { businessId, ...period, now })
    : null;
  await mailOwners(tx, sealing, {
    businessId,
    type: 'business_pro_renewal_failed',
    data: {
      endsOn: lagosDateWords(period.endsAt),
      graceEndsOn: lagosDateWords(period.graceEndsAt),
      ...(ahead ? { freeLimits: ahead.limits } : {}),
    },
    ...(ahead
      ? { toldAll: () => promiseFreeLimit(tx, businessId, ahead.startsAt) }
      : {}),
    dedupeKey: `business_pro_renewal_failed.${period.id}`,
    notice: (name) => ({
      kind: 'business_pro_renewal_failed',
      ...BUSINESS_PRO_NOTICES.renewalFailed(
        name,
        lagosDateWords(period.graceEndsAt),
      ),
    }),
    now,
  });
}

/**
 * The month and its grace are over and the business is on Free: every owner is told, once. With
 * `freeLimitsOn` (the business_free_limits switch) and more than Business Free covers, it says from
 * when only some can take tips there, which is fixed here if no earlier mail gave a date.
 */
export async function mailBusinessProEnded(
  tx: Tx,
  sealing: MailSealing,
  input: {
    businessId: string;
    periodId: string;
    now: Date;
    freeLimitsOn?: boolean;
  },
): Promise<void> {
  const { businessId, now } = input;
  const free = businessLimits('free');
  const freeLimits = input.freeLimitsOn
    ? await startFreeLimit(tx, businessId, now)
    : null;
  await mailOwners(tx, sealing, {
    businessId,
    type: 'business_pro_ended',
    data: {
      ...(await businessHeadcount(tx, businessId, now)),
      staffLimit: free.staff,
      locationLimit: free.locations,
      ...(freeLimits ? { freeLimits } : {}),
    },
    dedupeKey: `business_pro_ended.${input.periodId}`,
    notice: (name) => ({
      kind: 'business_pro_ended',
      ...(freeLimits
        ? BUSINESS_PRO_NOTICES.endedOverFree(name, freeLimits.startsOn)
        : BUSINESS_PRO_NOTICES.ended(name)),
    }),
    now,
  });
}

/**
 * Business Pro's renewal sweep, as renewProAutomatically is personal Pro's: each month in its last
 * day whose business has a card on, with no month queued and no purchase open, gets exactly one
 * `saved_card` purchase at the server's business price and one charge, sent only by the sweep that
 * opened it. A charge whose answer was lost is looked up at the partner first and sent again, with the
 * same key and reference, only if the partner doesn't have it (resendLostCharges), never past 23
 * hours (flagLostCharges). Just before each send, the switches are read again and, under the business's
 * lock, that it is verified and auto-renew is on with the same card and its owner still an owner.
 * `held` (live payments held): no new charge, lost ones still followed up. `holds`: months whose last
 * day fell in a past hold are caught up while still in their grace.
 */
export async function renewBusinessesAutomatically(
  db: Database,
  input: {
    provider: ProAutoRenewProvider;
    providerName: string;
    now: Date;
    sealing: MailSealing;
    limit?: number;
    held?: boolean;
    holds?: { from: Date; to: Date }[];
  } & RenewChecks,
): Promise<{ charged: number; retried: number }> {
  const { now, provider, providerName, sealing } = input;
  const clock = input.clock ?? (() => now);
  const totals = { charged: 0, retried: 0 };
  const due = input.held ? [] : await dueBusinessRenewals(db, input);
  const price =
    due.length > 0 ? await currentProPrice(db, now, 'business') : null;
  for (const row of due) {
    if (!price || !row.businessId) break;
    if (!row.customerReference || !row.paymentMethodReference) continue;
    if (input.mayCharge && !(await input.mayCharge())) break;
    const { businessId, setBy } = row;
    const card: SavedCard = {
      customerReference: row.customerReference,
      paymentMethodReference: row.paymentMethodReference,
    };
    let purchase: PurchaseRow;
    try {
      const opened = await requestProPurchase(db, {
        subject: { businessId },
        boughtBy: setBy,
        method: 'saved_card',
        expectedAmountMinor: price.amountMinor,
        // One per month: a second run finds the purchase and stops (renews_period_id is unique).
        idempotencyKey: `pro-renew.${row.periodId}`,
        status: 'COLLECTING',
        extra: { renewsPeriodId: row.periodId, provider: providerName },
        guard: async (tx) => {
          const ready = await cardOfBusiness(tx, businessId, providerName);
          if (ready?.setBy !== setBy || !sameCard(ready, card))
            throw new OperationError('PRO_AUTO_RENEW_OFF');
        },
        now: clock(),
      });
      // Another sweep opened it and may have sent it: only the lost-charge path below may send it now.
      if (opened.replayed) continue;
      ({ purchase } = opened);
    } catch (error) {
      // A purchase opened by hand, a month queued meanwhile, a business suspended, a price changed
      // this moment, auto-renew turned off or its card's owner gone: nothing to renew now. Anything else is trouble the job should report.
      if (error instanceof OperationError) continue;
      throw error;
    }
    await chargeOnce(db, {
      provider,
      purchase,
      ...card,
      sealing,
      now: clock(),
    });
    totals.charged += 1;
  }
  const lost = await db
    .select({ id: proPurchases.id, lastCheckedAt: proPurchases.lastCheckedAt })
    .from(proPurchases)
    .innerJoin(
      businessProAutoRenew,
      // The same owner's card as was first charged: never another's for an answer lost.
      and(
        eq(businessProAutoRenew.businessId, proPurchases.businessId),
        eq(businessProAutoRenew.setBy, proPurchases.boughtBy),
      ),
    )
    .innerJoin(businessManagers, cardOwnerStays)
    .where(
      and(cardReady, lostCharges(now), eq(proPurchases.provider, providerName)),
    )
    .orderBy(asc(proPurchases.updatedAt))
    .limit(input.limit ?? 50);
  totals.retried = await resendLostCharges(db, {
    provider,
    lost,
    card: async (tx, { businessId, boughtBy }) => {
      if (!businessId) return null;
      const ready = await cardOfBusiness(tx, businessId, providerName);
      return ready?.setBy === boughtBy ? ready : null;
    },
    mayRetry: input.mayRetry,
    clock,
    sealing,
  });
  return totals;
}

/** The months to renew now, each with the card that renews it. */
function dueBusinessRenewals(
  db: Database,
  input: {
    providerName: string;
    now: Date;
    limit?: number;
    holds?: { from: Date; to: Date }[];
  },
) {
  const { now } = input;
  const inLastDay = and(
    eq(proPeriods.status, 'ACTIVE'),
    gt(proPeriods.endsAt, now),
    lte(proPeriods.endsAt, new Date(now.getTime() + RENEW_LEAD_MS)),
  );
  const keptBack = (input.holds ?? []).map((hold) =>
    and(
      inArray(proPeriods.status, ['ACTIVE', 'GRACE']),
      lte(proPeriods.endsAt, now),
      gt(proPeriods.graceEndsAt, now),
      gt(proPeriods.endsAt, hold.from),
      lt(proPeriods.endsAt, new Date(hold.to.getTime() + RENEW_LEAD_MS)),
      // Still the latest month: one bought by hand since replaces it.
      sql`NOT EXISTS (SELECT 1 FROM pro_periods later
             WHERE later.business_id = ${proPeriods.businessId} AND later.ends_at > ${proPeriods.endsAt})`,
    ),
  );
  return db
    .select({
      periodId: proPeriods.id,
      businessId: proPeriods.businessId,
      setBy: businessProAutoRenew.setBy,
      customerReference: businessProAutoRenew.customerReference,
      paymentMethodReference: businessProAutoRenew.paymentMethodReference,
    })
    .from(proPeriods)
    .innerJoin(
      businessProAutoRenew,
      eq(businessProAutoRenew.businessId, proPeriods.businessId),
    )
    .innerJoin(businessManagers, cardOwnerStays)
    .where(
      and(
        or(inLastDay, ...keptBack) as SQL,
        cardReady,
        eq(businessProAutoRenew.provider, input.providerName),
        sql`NOT EXISTS (SELECT 1 FROM pro_purchases r WHERE r.renews_period_id = ${proPeriods.id})`,
        noMonthQueued,
      ),
    )
    .orderBy(asc(proPeriods.endsAt))
    .limit(input.limit ?? 50);
}

const noMonthQueued = sql`NOT EXISTS (SELECT 1 FROM pro_periods queued
  WHERE queued.business_id = ${proPeriods.businessId} AND queued.status = 'SCHEDULED')`;

/**
 * Business Pro's reminder (plan Task B2): once per month, from 7 days before it ends, to every open
 * owner of a verified business, and none while the next month is queued or the month renews itself.
 * After a refused renewal none goes either: its own mail said so. The worker sends these only while
 * Business Pro can be bought.
 */
export async function sendBusinessProReminders(
  db: Database,
  input: {
    now: Date;
    sealing: MailSealing;
    autoRenewOn: boolean;
    /** The business_free_limits switch: the mail then says who will stop taking tips, and when. */
    freeLimitsOn?: boolean;
  },
): Promise<{ queued: number }> {
  const { now } = input;
  const horizon = new Date(
    now.getTime() + BUSINESS_PRO_REMINDER_DAYS * 86_400_000,
  );
  const rows = await db
    .select({
      id: proPeriods.id,
      businessId: businesses.id,
      endsAt: proPeriods.endsAt,
      graceEndsAt: proPeriods.graceEndsAt,
    })
    .from(proPeriods)
    .innerJoin(businesses, eq(businesses.id, proPeriods.businessId))
    .where(
      and(
        eq(businesses.status, 'verified'),
        eq(proPeriods.status, 'ACTIVE'),
        gt(proPeriods.endsAt, now),
        lte(proPeriods.endsAt, horizon),
        noMonthQueued,
        sql`NOT EXISTS (SELECT 1 FROM business_pro_auto_renew failed
               WHERE failed.business_id = ${proPeriods.businessId}
                 AND failed.failed_period_id = ${proPeriods.id})`,
        input.autoRenewOn
          ? sql`NOT EXISTS (
              SELECT 1 FROM business_pro_auto_renew renew
                JOIN business_managers m ON m.business_id = renew.business_id
                 AND m.user_id = renew.set_by AND m.role = 'owner' AND m.removed_at IS NULL
               WHERE renew.business_id = ${proPeriods.businessId} AND renew.enabled
                 AND renew.source = 'saved_card' AND renew.payment_method_reference IS NOT NULL)`
          : sql`true`,
      ),
    );
  if (rows.length === 0) return { queued: 0 };
  const price = await currentProPrice(db, now, 'business');
  let queued = 0;
  const remind = async (tx: Tx | Database, row: (typeof rows)[number]) => {
    const ahead = input.freeLimitsOn
      ? await freeLimitAhead(tx, { ...row, now })
      : null;
    return mailOwners(tx, input.sealing, {
      businessId: row.businessId,
      type: 'business_pro_reminder',
      data: {
        endsOn: lagosDateWords(row.endsAt),
        graceEndsOn: lagosDateWords(row.graceEndsAt),
        ...(price ? { priceMinor: String(price.amountMinor) } : {}),
        ...(ahead ? { freeLimits: ahead.limits } : {}),
      },
      ...(ahead
        ? {
            toldAll: () =>
              promiseFreeLimit(tx as Tx, row.businessId, ahead.startsAt),
          }
        : {}),
      dedupeKey: `business_pro_reminder.${row.id}`,
      notice: (name) => ({
        kind: 'business_pro_ending',
        ...BUSINESS_PRO_NOTICES.ending(name, lagosDateWords(row.endsAt)),
      }),
      now,
    });
  };
  for (const row of rows)
    // The date is kept only if the mails that give it are. The business first, as everywhere: the
    // bell's notices only share its row, and the date then needs it alone.
    queued += input.freeLimitsOn
      ? await guarded(() =>
          db.transaction(async (tx) => {
            await lockBusiness(tx, row.businessId);
            return remind(tx, row);
          }),
        )
      : await remind(db, row);
  return { queued };
}

/**
 * After a price change, in its transaction: every owner of each business that renews by itself is
 * told the old price, the new one and when it is next charged, once per price. Whatever the
 * auto-renew switch says, since the card is charged when it comes back on.
 */
export async function queueBusinessProPriceNotices(
  tx: Tx,
  sealing: MailSealing | undefined,
  input: { priceId: string; fromMinor: bigint; toMinor: bigint; now: Date },
): Promise<number> {
  const { now } = input;
  const renewing = await tx
    .select({ businessId: businessProAutoRenew.businessId })
    .from(businessProAutoRenew)
    .innerJoin(businessManagers, cardOwnerStays)
    .where(cardReady);
  let queued = 0;
  for (const { businessId } of renewing) {
    const [latest] = await tx
      .select({
        endsAt: proPeriods.endsAt,
        renewal: proPurchases.status,
      })
      .from(proPeriods)
      .leftJoin(proPurchases, eq(proPurchases.renewsPeriodId, proPeriods.id))
      .where(
        and(
          eq(proPeriods.businessId, businessId),
          gt(proPeriods.graceEndsAt, now),
        ),
      )
      .orderBy(sql`${proPeriods.endsAt} DESC`)
      .limit(1);
    // No month left to renew, or its renewal was refused: the card isn't charged.
    if (!latest) continue;
    if (latest.renewal !== null && !isOpenPurchase(latest.renewal)) continue;
    // A charge already on its way took the old price: the new one starts a month later.
    const ends =
      latest.renewal === null ? latest.endsAt : proPeriodEnd(latest.endsAt);
    const renewsAt = new Date(
      Math.max(ends.getTime() - RENEW_LEAD_MS, now.getTime()),
    );
    if (!sealing) throw new OperationError('INVALID_INPUT');
    queued += await mailOwners(tx, sealing, {
      businessId,
      type: 'business_pro_price_notice',
      data: {
        fromMinor: String(input.fromMinor),
        toMinor: String(input.toMinor),
        renewsOn: lagosDateWords(renewsAt),
      },
      dedupeKey: `business_pro_price.${input.priceId}.${businessId}`,
      now,
    });
  }
  return queued;
}
