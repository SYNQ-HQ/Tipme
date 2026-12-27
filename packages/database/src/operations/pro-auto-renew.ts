import { lagosDateWords } from '@tipme/domain';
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
  type SQLWrapper,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  proAutoRenew,
  proPeriods,
  proPurchases,
  profiles,
  users,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { businessRenewalFailedIn } from './business-pro-renew.js';
import { type MoneyOwner, personOf } from './owner.js';
import { guarded, OperationError } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { enqueueOutbox } from './outbox.js';
import {
  aboutPurchase,
  isOpenPurchase,
  lockPurchase,
  move,
  proIdempotencyKey,
  requestProPurchase,
  type PurchaseRow,
} from './pro-purchases.js';
import { currentProPrice } from './pro-price.js';

/*
 * Auto-renew on a saved naira card (plan Task 10; ruling 9), behind PRO_AUTO_RENEW (off by default).
 * The partner bills subscriptions in USD only, so TipMe renews by itself: the person ticks it on a
 * card checkout (the card is saved as they pay), then one off-session charge a day before the month
 * ends, once per month (`renews_period_id` is unique) with the key `tipme-pro-<purchaseId>`. A
 * refusal sends `pro_renewal_failed` and the month runs into its grace as usual; nothing is tried
 * again for it. Turning it off forgets the saved card, so nothing more can be charged.
 */

/** The partner calls auto-renew needs. */
export interface ProAutoRenewProvider {
  createPlatformCustomer?(input: {
    email: string;
    name: string;
    idempotencyKey: string;
  }): Promise<{ customerReference: string }>;
  chargeSavedCard?(input: {
    customerReference: string;
    paymentMethodReference: string;
    amountMinor: bigint;
    currency: 'NGN';
    reference: string;
    idempotencyKey: string;
  }): Promise<{
    providerReference: string;
    status: 'succeeded' | 'pending' | 'failed';
  }>;
  findSavedCardCharge?: FindSavedCardCharge;
}

/**
 * Asks the partner for the saved-card charge with TipMe's own `reference` (the purchase's id), in
 * whatever state it is. Null only when the partner clearly has none; any doubt is thrown.
 */
export type FindSavedCardCharge = (input: {
  reference: string;
}) => Promise<{ providerReference: string } | null>;

export interface ProAutoRenewState {
  /** The person wants it, and a card is saved to charge. */
  on: boolean;
  cardSaved: boolean;
}

/** One day before the month ends (the plan's `ends_at − 24h`). */
export const RENEW_LEAD_MS = 24 * 3_600_000;
/**
 * A lost charge the partner doesn't have is sent again (same key and reference) no sooner than this
 * after it was last sent. The request gives up after 10 seconds (at most 2 minutes, the client's
 * limit) and the partner settles most charges in seconds, so one not there by now never arrived.
 */
const RESEND_AFTER_MS = 30 * 60_000;
/** A charge opened this long ago with no answer stored was left by a worker that died: none is running. */
const ABANDONED_AFTER_MS = 10 * 60_000;
/**
 * The partner keeps an Idempotency-Key for 24 hours (ADR-0004); after that the same key could charge
 * again. So a lost charge is never sent again from 23 hours after it was opened: staff are told.
 */
const GIVE_UP_AFTER_MS = 23 * 3_600_000;

const ago = (at: Date, ms: number) => new Date(at.getTime() - ms);

/**
 * Saved-card charges whose answer was lost, or never stored, old enough at `at` to be sent again if
 * the partner doesn't have them. An UNKNOWN one's `last_checked_at` is when it was last sent: looking
 * it up doesn't move it.
 */
export const lostCharges = (at: Date): SQL =>
  and(
    eq(proPurchases.method, 'saved_card'),
    gt(proPurchases.startClaimedAt, ago(at, GIVE_UP_AFTER_MS)),
    or(
      and(
        eq(proPurchases.status, 'UNKNOWN'),
        lte(proPurchases.lastCheckedAt, ago(at, RESEND_AFTER_MS)),
      ),
      and(
        eq(proPurchases.status, 'COLLECTING'),
        lte(proPurchases.startClaimedAt, ago(at, RESEND_AFTER_MS)),
      ),
    ),
  )!;

/**
 * Saved-card charges reconciliation looks up: the answer was lost before `before`, or never stored
 * by a worker that has died since.
 */
export const chargesToLookUp = (at: Date, before: Date): SQL =>
  and(
    eq(proPurchases.method, 'saved_card'),
    isNull(proPurchases.providerReference),
    or(
      and(
        eq(proPurchases.status, 'UNKNOWN'),
        or(
          isNull(proPurchases.lastCheckedAt),
          lte(proPurchases.lastCheckedAt, before),
        ),
      ),
      and(
        eq(proPurchases.status, 'COLLECTING'),
        lte(proPurchases.startClaimedAt, ago(at, ABANDONED_AFTER_MS)),
      ),
    ),
  )!;

/**
 * Looks one lost charge up. It goes to the back of the queue first (`updated_at`, which lost charges
 * are read in the order of), so one that is never found can't hold up the others. `last_checked_at`,
 * when it was last sent, stays.
 */
export async function lookUpCharge(
  db: Database,
  find: FindSavedCardCharge,
  input: { purchaseId: string; now: Date },
): Promise<{ providerReference: string } | null> {
  await db
    .update(proPurchases)
    .set({ updatedAt: input.now })
    .where(eq(proPurchases.id, input.purchaseId));
  return find({ reference: input.purchaseId });
}

/**
 * Stores the charge the partner has for a lost one, so it is read back like any other and can't be
 * sent again. Anything decided meanwhile stands.
 */
export function attachFoundCharge(
  db: Database,
  input: { purchaseId: string; providerReference: string; now: Date },
): Promise<void> {
  const { providerReference, now } = input;
  return guarded(() =>
    db.transaction(async (tx) => {
      const row = await lockPurchase(tx, input.purchaseId);
      if (row.method !== 'saved_card' || row.providerReference) return;
      if (row.status !== 'COLLECTING' && row.status !== 'UNKNOWN') return;
      await move(tx, row, 'PENDING', {
        now,
        cause: 'system',
        set: { providerReference },
      });
    }),
  );
}

export interface LostCharge {
  id: string;
  /** As read before the lookup: a send since makes the lookup's answer worthless. */
  lastCheckedAt: Date | null;
}

/**
 * Sends lost charges again, one by one, a page's or a business's, only once the partner has said it
 * has no charge with that reference. One it has is left for reconciliation, which reads and settles
 * it; a lookup that failed, or that this partner doesn't offer, sends nothing. The switches, the
 * purchase and the card are all read again after the lookup.
 */
export async function resendLostCharges(
  db: Database,
  input: {
    provider: ProAutoRenewProvider;
    lost: LostCharge[];
    card: (tx: Tx, row: PurchaseRow) => Promise<SavedCard | null>;
    mayRetry?: (() => Promise<boolean>) | undefined;
    clock: () => Date;
    sealing: MailSealing;
  },
): Promise<number> {
  const { provider, clock, card, sealing } = input;
  const find = provider.findSavedCardCharge?.bind(provider);
  if (!find) return 0;
  let retried = 0;
  for (const { id, lastCheckedAt } of input.lost) {
    try {
      if (await lookUpCharge(db, find, { purchaseId: id, now: clock() }))
        continue;
    } catch {
      // Not an answer: looked up again next run.
      continue;
    }
    if (input.mayRetry && !(await input.mayRetry())) break;
    const claimed = await claimLostCharge(db, {
      purchaseId: id,
      lastCheckedAt,
      at: clock(),
      card,
    });
    if (!claimed) continue;
    await chargeOnce(db, {
      provider,
      purchase: claimed.purchase,
      customerReference: claimed.card.customerReference,
      paymentMethodReference: claimed.card.paymentMethodReference,
      sealing,
      now: clock(),
    });
    retried += 1;
  }
  return retried;
}

export interface SavedCard {
  customerReference: string;
  paymentMethodReference: string;
}

/**
 * Claims one lost charge just before it is sent again, under the purchase's lock: still lost, not
 * sent since `lastCheckedAt` was read (before the lookup), still inside its time, and its card still
 * there to charge (`card` reads that under the page's or the business's lock). Two sweeps at once
 * send once. Null: leave it alone.
 */
function claimLostCharge(
  db: Database,
  input: {
    purchaseId: string;
    lastCheckedAt: Date | null;
    at: Date;
    card: (tx: Tx, row: PurchaseRow) => Promise<SavedCard | null>;
  },
): Promise<{ purchase: PurchaseRow; card: SavedCard } | null> {
  const { purchaseId, at } = input;
  return guarded(() =>
    db.transaction(async (tx) => {
      const purchase = await lockPurchase(tx, purchaseId);
      const [due] = await tx
        .select({ id: proPurchases.id })
        .from(proPurchases)
        .where(and(eq(proPurchases.id, purchaseId), lostCharges(at)));
      if (!due) return null;
      if (purchase.lastCheckedAt?.getTime() !== input.lastCheckedAt?.getTime())
        return null;
      const card = await input.card(tx, purchase);
      if (!card) return null;
      await tx
        .update(proPurchases)
        .set({ lastCheckedAt: at })
        .where(eq(proPurchases.id, purchaseId));
      if (purchase.status === 'COLLECTING')
        await move(tx, purchase, 'UNKNOWN', { now: at, cause: 'system' });
      return { purchase, card };
    }),
  );
}

/**
 * Renewal charges still not settled after 23 hours, whether their answer was lost or the partner has
 * them but never said paid or failed: one alert each, for staff to look the charge up at the partner.
 * Whatever the switches or the card now say. The purchase stays open, so nothing else can be bought
 * while the money is uncertain; the partner's own event still settles it.
 */
export async function flagLostCharges(
  db: Database,
  input: { now: Date; limit?: number },
): Promise<{ flagged: number }> {
  const rows = await db
    .select({ id: proPurchases.id })
    .from(proPurchases)
    .where(
      and(
        eq(proPurchases.method, 'saved_card'),
        inArray(proPurchases.status, ['PENDING', 'UNKNOWN', 'COLLECTING']),
        lte(proPurchases.startClaimedAt, ago(input.now, GIVE_UP_AFTER_MS)),
        sql`NOT EXISTS (SELECT 1 FROM outbox_events told
               WHERE told.dedupe_key = 'pro.charge_unknown.' || ${proPurchases.id})`,
      ),
    )
    .limit(input.limit ?? 50);
  let flagged = 0;
  for (const { id } of rows)
    await guarded(() =>
      db.transaction(async (tx) => {
        const row = await lockPurchase(tx, id);
        if (!isOpenPurchase(row.status)) return;
        const told = await enqueueOutbox(tx, {
          eventType: 'pro.charge_unknown',
          aggregateId: id,
          payload: aboutPurchase(row),
        });
        if (told) flagged += 1;
      }),
    );
  return { flagged };
}

/**
 * The purchase a "card saved" event is about. The event names only the customer, and the partner may
 * give one customer to a person's page and their business, so the card counts only for a purchase that
 * ticked auto-renew since this row last changed. A repeated event, or one from before it was turned
 * off, finds none. A purchase paid by bank transfer saved no card.
 */
export const tickedSince = (
  owner: 'profile_id' | 'business_id',
  ownerId: SQLWrapper,
  updatedAt: SQLWrapper,
): SQL => sql`EXISTS (
  SELECT 1 FROM pro_purchases ticked
   WHERE ticked.${sql.identifier(owner)} = ${ownerId} AND ticked.save_card
     AND ticked.status IN ('PENDING', 'UNKNOWN', 'PAID')
     AND ticked.created_at >= ${updatedAt}
     AND NOT EXISTS (SELECT 1 FROM pro_periods month
           WHERE month.purchase_id = ticked.id AND month.paid_by = 'bank_transfer'))`;

export async function proAutoRenewState(
  db: Database | Tx,
  profileId: string,
): Promise<ProAutoRenewState> {
  const [row] = await db
    .select()
    .from(proAutoRenew)
    .where(eq(proAutoRenew.profileId, profileId));
  const cardSaved = Boolean(row?.paymentMethodReference);
  return { on: Boolean(row?.enabled) && cardSaved, cardSaved };
}

/**
 * The saved card was refused for the latest paid month while auto-renew stays on: it isn't tried
 * again for that month, so only paying by hand keeps Pro. Over once a later month is paid, or once
 * the days to pay have passed. A page's or a business's own row.
 */
export async function renewalRefused(
  db: Database | Tx,
  owner: MoneyOwner,
  now: Date,
): Promise<boolean> {
  const [renew, id, column] =
    'businessId' in owner
      ? [sql`business_pro_auto_renew`, owner.businessId, sql`business_id`]
      : [sql`pro_auto_renew`, owner.profileId, sql`profile_id`];
  const { rows } = await db.execute(sql`
    SELECT 1 FROM ${renew} r JOIN pro_periods p ON p.id = r.failed_period_id
     WHERE r.${column} = ${id} AND r.enabled AND p.grace_ends_at > ${now}
       AND NOT EXISTS (SELECT 1 FROM pro_periods later
             WHERE later.${column} = ${id} AND later.ends_at > p.ends_at)`);
  return rows.length > 0;
}

/**
 * Before a checkout with auto-renew ticked: the person's customer on TipMe's own partner account,
 * made once (its key is the page's) and kept. The email is the account's own; the name the page's.
 */
export async function prepareProAutoRenew(
  db: Database,
  input: {
    profileId: string;
    provider: ProAutoRenewProvider;
    providerName: string;
  },
): Promise<string> {
  const [existing] = await db
    .select()
    .from(proAutoRenew)
    .where(eq(proAutoRenew.profileId, input.profileId));
  if (existing?.customerReference && existing.provider === input.providerName)
    return existing.customerReference;
  if (!input.provider.createPlatformCustomer)
    throw new OperationError('PRO_AUTO_RENEW_OFF');
  const [owner] = await db
    .select({ email: users.email, name: profiles.displayName })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(eq(profiles.id, input.profileId));
  if (!owner?.email) throw new OperationError('PRO_AUTO_RENEW_NEEDS_EMAIL');
  const { customerReference } = await input.provider.createPlatformCustomer({
    email: owner.email,
    name: owner.name || 'TipMe member',
    idempotencyKey: `tipme-pro-customer-${input.profileId}`,
  });
  await guarded(() =>
    db
      .insert(proAutoRenew)
      .values({
        profileId: input.profileId,
        provider: input.providerName,
        enabled: false,
        customerReference,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: proAutoRenew.profileId,
        set: {
          provider: input.providerName,
          customerReference,
          paymentMethodReference: null,
          enabled: false,
          updatedAt: new Date(),
        },
      }),
  );
  return customerReference;
}

/**
 * The partner saved a card on TipMe's own account (`payment_method.saved`, or the pretend partner's
 * read-back). Only a customer the person opted in with turns auto-renew on, for a purchase that ticked
 * it (tickedSince); any other, or the same event again, is ignored.
 */
export async function recordSavedCardIn(
  tx: Database | Tx,
  input: {
    provider: string;
    customerReference: string;
    paymentMethodReference: string;
    now: Date;
  },
): Promise<string | null> {
  const [row] = await tx
    .update(proAutoRenew)
    .set({
      paymentMethodReference: input.paymentMethodReference,
      enabled: true,
      failedPeriodId: null,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(proAutoRenew.provider, input.provider),
        eq(proAutoRenew.customerReference, input.customerReference),
        tickedSince(
          'profile_id',
          proAutoRenew.profileId,
          proAutoRenew.updatedAt,
        ),
      ),
    )
    .returning({ profileId: proAutoRenew.profileId });
  return row?.profileId ?? null;
}

export function recordSavedCard(
  db: Database,
  input: {
    provider: string;
    customerReference: string;
    paymentMethodReference: string;
    now: Date;
  },
): Promise<string | null> {
  return guarded(() => recordSavedCardIn(db, input));
}

/** The lock a renewal and turning it off both take, so whichever is second sees the first. */
const lockPage = (tx: Tx, profileId: string) =>
  tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .for('update');

/** A closed account's card is never charged, even if its row was left behind. */
const pageStillOpen = sql`EXISTS (SELECT 1 FROM profiles page
       WHERE page.id = ${proAutoRenew.profileId} AND page.page_state <> 'deleted')`;

/** The card that renews a page now, read under the page's lock; null once it is off or closed. */
async function cardOfPage(
  tx: Tx,
  profileId: string,
  providerName: string,
): Promise<SavedCard | null> {
  await lockPage(tx, profileId);
  const [row] = await tx
    .select()
    .from(proAutoRenew)
    .where(and(eq(proAutoRenew.profileId, profileId), pageStillOpen));
  if (!row?.enabled || row.provider !== providerName) return null;
  const { customerReference, paymentMethodReference } = row;
  return customerReference && paymentMethodReference
    ? { customerReference, paymentMethodReference }
    : null;
}

export const sameCard = (now: SavedCard | null, read: SavedCard): boolean =>
  now !== null &&
  now.customerReference === read.customerReference &&
  now.paymentMethodReference === read.paymentMethodReference;

/** "Turn off auto-renew": always allowed; the saved card is forgotten, so nothing is charged. */
export async function turnOffProAutoRenew(
  db: Database,
  input: { profileId: string; now: Date },
): Promise<ProAutoRenewState> {
  await guarded(() =>
    db.transaction(async (tx) => {
      await lockPage(tx, input.profileId);
      await tx
        .update(proAutoRenew)
        .set({
          enabled: false,
          paymentMethodReference: null,
          updatedAt: input.now,
        })
        .where(eq(proAutoRenew.profileId, input.profileId));
    }),
  );
  return proAutoRenewState(db, input.profileId);
}

/**
 * A renewal refused: the email once per month, and the month marked, so its reminders go as usual.
 * Called in the transaction that failed the purchase.
 */
export async function renewalFailedIn(
  tx: Tx,
  sealing: MailSealing,
  row: Pick<PurchaseRow, 'profileId' | 'businessId' | 'renewsPeriodId'>,
  now: Date,
): Promise<void> {
  if (!row.renewsPeriodId) return;
  const [period] = await tx
    .select()
    .from(proPeriods)
    .where(eq(proPeriods.id, row.renewsPeriodId));
  if (!period) return;
  // A business's own card (Business Pro): its owners are told, never a page.
  if (row.businessId !== null)
    return businessRenewalFailedIn(tx, sealing, row.businessId, period, now);
  await tx
    .update(proAutoRenew)
    .set({ failedPeriodId: period.id, updatedAt: now })
    .where(eq(proAutoRenew.profileId, personOf(row.profileId)));
  await mailOwner(tx, sealing, {
    profileId: personOf(row.profileId),
    type: 'pro_renewal_failed',
    data: {
      endDate: lagosDateWords(period.endsAt),
      graceEndDate: lagosDateWords(period.graceEndsAt),
    },
    dedupeKey: `pro_renewal_failed.${period.id}`,
    now,
  });
}

/** Whether the saved card is the reason nothing would ever be charged (no card, removed). */
function definitelyNotCharged(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'SavedCardRefusedError' ||
    error.name === 'BachsRequestNotSentError'
  );
}

/** Applies the partner's answer to one charge request (or its loss). */
async function afterCharge(
  db: Database,
  input: {
    purchaseId: string;
    sealing: MailSealing;
    now: Date;
    outcome:
      | { kind: 'answered'; providerReference: string; status: string }
      | { kind: 'refused' }
      | { kind: 'lost' };
  },
): Promise<void> {
  await guarded(() =>
    db.transaction(async (tx) => {
      const row = await lockPurchase(tx, input.purchaseId);
      if (row.status !== 'COLLECTING' && row.status !== 'UNKNOWN') return;
      const { outcome, now } = input;
      await tx
        .update(proPurchases)
        .set({ lastCheckedAt: now })
        .where(eq(proPurchases.id, row.id));
      if (outcome.kind === 'lost') {
        if (row.status === 'COLLECTING')
          await move(tx, row, 'UNKNOWN', { now, cause: 'system' });
        return;
      }
      if (outcome.kind === 'refused' || outcome.status === 'failed') {
        await move(tx, row, 'FAILED', {
          now,
          cause: 'system',
          ...(outcome.kind === 'answered'
            ? { set: { providerReference: outcome.providerReference } }
            : {}),
        });
        await renewalFailedIn(tx, input.sealing, row, now);
        return;
      }
      // Processing is not success: the read-back (webhook or reconciliation) decides.
      await move(tx, row, 'PENDING', {
        now,
        cause: 'system',
        set: { providerReference: outcome.providerReference },
      });
    }),
  );
}

/** One charge of a saved card for a purchase already opened, a page's or a business's. */
export async function chargeOnce(
  db: Database,
  input: {
    provider: ProAutoRenewProvider;
    purchase: PurchaseRow;
    customerReference: string;
    paymentMethodReference: string;
    sealing: MailSealing;
    now: Date;
  },
): Promise<void> {
  const charge = input.provider.chargeSavedCard;
  if (!charge) return;
  let outcome: Parameters<typeof afterCharge>[1]['outcome'];
  try {
    const answer = await charge.call(input.provider, {
      customerReference: input.customerReference,
      paymentMethodReference: input.paymentMethodReference,
      amountMinor: input.purchase.amountMinor,
      currency: 'NGN',
      reference: input.purchase.id,
      idempotencyKey: proIdempotencyKey(input.purchase.id),
    });
    outcome = {
      kind: 'answered',
      providerReference: answer.providerReference,
      status: answer.status,
    };
  } catch (error) {
    outcome = definitelyNotCharged(error)
      ? { kind: 'refused' }
      : { kind: 'lost' };
  }
  await afterCharge(db, {
    purchaseId: input.purchase.id,
    sealing: input.sealing,
    now: input.now,
    outcome,
  });
}

/** What a sweep asks again before each charge: it can run for minutes. */
export interface RenewChecks {
  /** The switches a new charge needs, read again just before it. */
  mayCharge?: () => Promise<boolean>;
  /** The switches a lost charge needs to be sent again. */
  mayRetry?: () => Promise<boolean>;
  /** The time each charge is opened or sent again; `now` when left out. */
  clock?: () => Date;
}

/**
 * The renewal sweep (`pro.renew`, every 15 minutes, only with PRO_AUTO_RENEW on). Each month in its
 * last day whose page has auto-renew on, with no month queued and no purchase open, gets exactly one
 * `saved_card` purchase and one charge. A charge whose answer was lost is looked up at the partner by
 * its reference first (the same key is no protection after a server error), and sent again, with the
 * same key and reference, only if the partner doesn't have it (resendLostCharges), never past 23
 * hours (flagLostCharges). Just before each send, the switches are read again and, under the page's
 * lock, that auto-renew is still on with the card read.
 *
 * The live payments hold (spec 2026-12-14): while `held`, no new renewal starts; lost answers are
 * still looked up and sent again (a payment already started). Once it is back on, `holds` (livePaymentsHolds)
 * catches up a month whose last day overlapped a hold only while it is still in its grace, is the
 * page's latest month and nothing has renewed it: charged once. A month whose grace ended during the
 * hold lapses as it would have, and is never charged later (coordinator ruling, 14 Dec 2026).
 */
export async function renewProAutomatically(
  db: Database,
  input: {
    provider: ProAutoRenewProvider;
    providerName: string;
    now: Date;
    sealing: MailSealing;
    limit?: number;
    /** The live payments hold is on now: no new renewal charge. */
    held?: boolean;
    /** Past holds, oldest first: months whose last day fell in one are renewed now. */
    holds?: { from: Date; to: Date }[];
  } & RenewChecks,
): Promise<{ charged: number; retried: number }> {
  const { now } = input;
  const clock = input.clock ?? (() => now);
  // Due now: in its last day. Kept back by a hold: its last day overlapped one, it has ended, and
  // its grace is still running now.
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
      // Still the page's latest month: one bought by hand since replaces it.
      sql`NOT EXISTS (SELECT 1 FROM pro_periods later
             WHERE later.profile_id = ${proPeriods.profileId} AND later.ends_at > ${proPeriods.endsAt})`,
    ),
  );
  const due = input.held
    ? []
    : await dueRenewals(db, input, or(inLastDay, ...keptBack) as SQL);
  let charged = 0;
  const price = due.length > 0 ? await currentProPrice(db, now) : null;
  for (const row of due) {
    if (!price || !row.customerReference || !row.paymentMethodReference) break;
    if (input.mayCharge && !(await input.mayCharge())) break;
    const profileId = personOf(row.profileId);
    const card: SavedCard = {
      customerReference: row.customerReference,
      paymentMethodReference: row.paymentMethodReference,
    };
    let purchase: PurchaseRow;
    try {
      const opened = await requestProPurchase(db, {
        subject: { profileId },
        method: 'saved_card',
        expectedAmountMinor: price.amountMinor,
        // One per month: a second run finds the purchase and stops (renews_period_id is unique).
        idempotencyKey: `pro-renew.${row.periodId}`,
        status: 'COLLECTING',
        extra: { renewsPeriodId: row.periodId, provider: input.providerName },
        guard: async (tx) => {
          if (
            !sameCard(await cardOfPage(tx, profileId, input.providerName), card)
          )
            throw new OperationError('PRO_AUTO_RENEW_OFF');
        },
        now: clock(),
      });
      // Another sweep opened it and may have sent it: only the lost-charge path below may send it now.
      if (opened.replayed) continue;
      ({ purchase } = opened);
    } catch {
      // A purchase opened by hand, one under review, a month queued, auto-renew turned off meanwhile:
      // nothing to renew now.
      continue;
    }
    await chargeOnce(db, {
      provider: input.provider,
      purchase,
      ...card,
      sealing: input.sealing,
      now: clock(),
    });
    charged += 1;
  }
  // Lost answers. Turned off since: the card is forgotten, so nothing is sent; reconciliation still
  // looks the charge up, and staff are told at 23 hours.
  const lost = await db
    .select({ id: proPurchases.id, lastCheckedAt: proPurchases.lastCheckedAt })
    .from(proPurchases)
    .innerJoin(proAutoRenew, eq(proAutoRenew.profileId, proPurchases.profileId))
    .where(
      and(
        lostCharges(now),
        eq(proPurchases.provider, input.providerName),
        isNotNull(proAutoRenew.paymentMethodReference),
      ),
    )
    .orderBy(asc(proPurchases.updatedAt))
    .limit(input.limit ?? 50);
  const retried = await resendLostCharges(db, {
    provider: input.provider,
    lost,
    card: (tx, row) =>
      cardOfPage(tx, personOf(row.profileId), input.providerName),
    mayRetry: input.mayRetry,
    clock,
    sealing: input.sealing,
  });
  return { charged, retried };
}

/** The months to renew: `when` picks them; auto-renew on with a card, nothing renewed or queued. */
function dueRenewals(
  db: Database,
  input: { providerName: string; limit?: number },
  when: SQL,
) {
  return db
    .select({
      periodId: proPeriods.id,
      profileId: proPeriods.profileId,
      customerReference: proAutoRenew.customerReference,
      paymentMethodReference: proAutoRenew.paymentMethodReference,
    })
    .from(proPeriods)
    .innerJoin(proAutoRenew, eq(proAutoRenew.profileId, proPeriods.profileId))
    .where(
      and(
        when,
        eq(proAutoRenew.enabled, true),
        pageStillOpen,
        eq(proAutoRenew.provider, input.providerName),
        isNotNull(proAutoRenew.paymentMethodReference),
        sql`NOT EXISTS (SELECT 1 FROM pro_purchases r WHERE r.renews_period_id = ${proPeriods.id})`,
        sql`NOT EXISTS (SELECT 1 FROM pro_periods queued
               WHERE queued.profile_id = ${proPeriods.profileId} AND queued.status = 'SCHEDULED')`,
      ),
    )
    .orderBy(asc(proPeriods.endsAt))
    .limit(input.limit ?? 50);
}
