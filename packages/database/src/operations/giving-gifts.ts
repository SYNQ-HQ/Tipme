import {
  checkoutMethodsFor,
  newGiftReference,
  priceGift,
  givingRefusalCode,
  type GivingRoute,
} from '@tipme/domain';
import {
  purposeAsked,
  type GiftStart,
  type GiftStarted,
} from '@tipme/contracts';
import {
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { giftFeeRatesFor } from './giving-fee-rates.js';
import {
  givingAdmins,
  givingBranches,
  givingCategories,
  givingGiftEvents,
  givingGifts,
  givingOrganisations,
} from '../schema.js';
import { cardCostAt } from './card-cost-settings.js';
import { maskEmail } from './email-address.js';
import { guarded, OperationError, sqlStateOf } from './errors.js';
import { givingFeeWaiver } from './fee-waivers.js';
import {
  givingReadinessFor,
  type RouteAccountCheck,
} from './giving-account-readiness.js';
import { bookGiftPayment } from './giving-money.js';
import {
  providersOf,
  wiredRoutes,
  type GiftCollection,
  type GiftCollections,
  type GiftVerified,
} from './giving-collection.js';
import { resolveGivingAddress } from './giving-public.js';
import { newId } from './ids.js';
import { openIssue } from './issues.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { mailOwner } from './account-mail.js';
import { jsonSafe } from './provider-events.js';
import { openSecret, sealSecret } from './secret-box.js';

// TipMe Giving, Task 18 (spec §4.2, §6.1, §8, §9a): starting a gift, and the read-back that decides
// it. A gift starts only where the giver's page says it can (one resolver: resolveGivingAddress), on
// amounts and fields the server checks again, and is `successful` only when the provider's read-back
// matches it (amount and currency), once, under the gift's row lock. A webhook only triggers a read.

/** A checkout's life at the partner; after it, a gift nobody paid is `failed` (`not_paid`, G8). */
export const GIFT_CHECKOUT_LIFE_MS = 30 * 60_000;
/**
 * How long past its checkout's life a gift the partner still calls `pending` waits before it is
 * `not_paid` (final review A, I-1): the worker's default RECONCILE_MIN_AGE_MS, which reconciliation
 * passes as its own. The pretend provider answers `pending` for an unpaid checkout for as long as it
 * keeps it, so without this an abandoned gift stayed pending for good and, fifty of them, stalled
 * reconciliation for every newer gift.
 */
export const GIFT_PENDING_GRACE_MS = 2 * 60_000;
/**
 * How long after a gift was made a repeat start waits for the first start's checkout before asking
 * the partner itself (with the same idempotency key, so the same checkout).
 */
export const REPLAY_WAIT_MS = 5_000;
export const REPLAY_POLL_MS = 50;

/** The partner's idempotency key: one checkout per gift, however often it is asked. */
export const giftIdempotencyKey = (giftId: string) => `tipme-gift-${giftId}`;

export type GiftRow = typeof givingGifts.$inferSelect;

/**
 * TipMe's own payment page for a gift (`own_checkout_gifts`, 28 Dec 2026), kept in `checkout_url`
 * instead of a partner's address, so a gift made for it stays on it whatever the switch says later.
 * `?ui=…&at=…` is added just before the partner is asked: the page the one payment is for, which never
 * changes again, and when it was last asked for. The gift's half hour then runs from there.
 */
export const ownGiftPage = (giftId: string) => `/give/pay/${giftId}`;
export function giftPageClaim(
  row: Pick<GiftRow, 'id' | 'checkoutUrl'>,
): { ui: 'embedded' | 'hosted'; askedAt: Date } | 'unopened' | null {
  if (!row.checkoutUrl) return null;
  const [path, query] = row.checkoutUrl.split('?', 2);
  if (path !== ownGiftPage(row.id)) return null;
  const claim = new URLSearchParams(query);
  const ui = claim.get('ui');
  const at = Number(claim.get('at'));
  return (ui === 'embedded' || ui === 'hosted') && at > 0
    ? { ui, askedAt: new Date(at) }
    : 'unopened';
}

/** How many references a start draws before giving up (a collision is about 1 in 10^12). */
const REFERENCE_DRAWS = 3;

/** The violated constraint's name, from the driver's error or its causes. */
function constraintOf(error: unknown): string {
  for (let current: unknown = error, depth = 0; current && depth < 5; depth++) {
    const name = (current as { constraint?: unknown }).constraint;
    if (typeof name === 'string') return name;
    current = (current as { cause?: unknown }).cause;
  }
  return '';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts a gift, or answers the gift this `idempotencyKey` already started. Checks, in order: the
 * address (unknown organisation 404; not taking gifts 409; category not found 404), the amount
 * (platform minimum, staff maximum), then what the giver typed (a name only if asked for, a purpose
 * only for Other with the question on). Nothing is stored and the partner is never asked when any
 * check fails, nor while no money flow is chosen. The receipt email and link are sealed before the
 * insert (G-R19). The organisation pays the fee, all-in (P2-5): the giver pays the amount, and the
 * gift stores its price snapshot (`fee_bps`, `fee_minor`, `organisation_minor`) as it starts. The
 * checkout offers what `checkoutMethodsFor` allows on that fee: card only when it covers the card
 * cost (P2-11), else bank transfer only.
 *
 * Fee waivers (Task 19): who pays the gift fee is the Giving rule in force when the gift is made
 * (`givingFeeWaiver`), recorded on the gift (`fee_waiver_id`) and kept by every repeat start. A
 * waived gift has no fee, so bank transfer only. `totalMinor` must be what the giver is charged, the
 * amount, else GIVING_TOTAL_CHANGED and nothing is stored (as Ruling R6's WITHDRAWAL_FEE_CHANGED).
 * A repeat start is priced from the snapshot the gift was made with, never today's plan or rates.
 */
export async function startGift(
  db: Database,
  collections: GiftCollections,
  sealing: MailSealing,
  input: GiftStart & {
    /** Whether `giving_collect` is on (the API reads it once per request). */
    collectOn: boolean;
    /** For tests only: the route account check (routeAccountReady otherwise). */
    accountCheck?: RouteAccountCheck;
    now?: Date;
    urls: { webOrigin: string };
    /** The receipt's status token for a gift id (the API's secret; never stored plain). */
    receiptTokenOf: (giftId: string) => string;
    /** For tests only: draws the gift's reference (newGiftReference otherwise). */
    newReference?: () => string;
    /**
     * The live payments hold is on (spec 2026-12-14): only a retry of a gift this key already made
     * answers (its checkout, or its receipt); a new gift, or a new ask of the partner, is refused
     * with LIVE_PAYMENTS_HELD before anything is stored.
     */
    held?: boolean;
    /** `own_checkout_gifts` is on: a gift TipMe collects is paid on TipMe's own page. */
    ownPage?: boolean;
  },
): Promise<GiftStarted> {
  const now = input.now ?? new Date();
  const origin = new URL(input.urls.webOrigin).origin;

  const resolved = await guarded(() =>
    resolveGivingAddress(
      db,
      input.organisation,
      input.branch ? [input.branch, input.category] : [input.category],
      now,
      {
        wired: wiredRoutes(collections),
        collectOn: input.collectOn,
        providers: providersOf(collections),
        ...(input.accountCheck ? { accountCheck: input.accountCheck } : {}),
      },
    ),
  );
  if (!resolved) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  const { page } = resolved;
  // A repeat start is judged on the gift's own route, never the organisation's now (§5.3): the gift
  // this key already made, if it is this organisation's, decides the route. Order (givingReadiness):
  // an unverified organisation, or a You collect route while giving_collect is off, is "not taking
  // gifts"; only then a route with no collection says "not chosen". Nothing is stored and the partner
  // is never asked. (A key that made another organisation's gift is IDEMPOTENCY_CONFLICT below.)
  const [made] = await guarded(() =>
    db
      .select({
        route: givingGifts.route,
        organisationId: givingGifts.organisationId,
      })
      .from(givingGifts)
      .where(eq(givingGifts.idempotencyKey, input.idempotencyKey)),
  );
  if (input.held && !(made && made.organisationId === resolved.organisationId))
    throw new OperationError('LIVE_PAYMENTS_HELD');
  const notTakingReason =
    made && made.organisationId === resolved.organisationId
      ? (
          await givingReadinessFor(db, {
            organisationId: resolved.organisationId,
            verified: page.organisation.verified,
            route: made.route as GivingRoute,
            readiness: {
              wired: wiredRoutes(collections),
              collectOn: input.collectOn,
              providers: providersOf(collections),
            },
            accountCheck: input.accountCheck,
          })
        ).reason
      : resolved.notTakingReason;
  const refusal = givingRefusalCode(notTakingReason);
  if (refusal) throw new OperationError(refusal);
  if (
    resolved.categoryId === null ||
    page.category?.slug !== input.category.toLowerCase()
  )
    throw new OperationError('GIVING_CATEGORY_NOT_FOUND');
  const amountMinor = BigInt(input.amountMinor);
  if (amountMinor < BigInt(page.minMinor))
    throw new OperationError('GIVING_AMOUNT_TOO_SMALL');
  if (page.maxMinor !== null && amountMinor > BigInt(page.maxMinor))
    throw new OperationError('GIVING_AMOUNT_TOO_LARGE');
  if (input.name !== undefined && !page.askName)
    throw new OperationError('GIVING_NAME_NOT_ASKED');
  if (
    input.purposeNote !== undefined &&
    !purposeAsked({
      asksPurpose: page.asksPurpose,
      categorySlug: page.category.slug,
    })
  )
    throw new OperationError('GIVING_PURPOSE_NOT_ASKED');

  // Priced before anything is stored: a total the giver didn't see stores nothing. The giver pays
  // the amount (P2-5), so the total they saw is the amount.
  const rates = await guarded(() =>
    giftFeeRatesFor(db, { organisationId: resolved.organisationId, now }),
  );
  const quoted = priceGift({
    amountMinor,
    plan: resolved.plan,
    rates,
    customBps: rates.customBps,
    waiver: await guarded(() =>
      givingFeeWaiver(db, {
        fee: 'tip',
        organisationId: resolved.organisationId,
        now,
      }),
    ),
  });
  const requireSeenTotal = (totalMinor: bigint) => {
    // Carries the total charged, so the giver's summary can show it (`currentGiftTotalOf`).
    if (BigInt(input.totalMinor) !== totalMinor)
      throw new OperationError('GIVING_TOTAL_CHANGED', totalMinor.toString());
  };
  if (BigInt(input.totalMinor) !== quoted.giverTotalMinor) {
    // A key already used is judged below against the gift it made (same gift or a conflict).
    const [made] = await guarded(() =>
      db
        .select({ id: givingGifts.id })
        .from(givingGifts)
        .where(eq(givingGifts.idempotencyKey, input.idempotencyKey)),
    );
    if (!made) requireSeenTotal(quoted.giverTotalMinor);
  }

  const id = newId();
  const email = input.email;
  const values: typeof givingGifts.$inferInsert = {
    id,
    organisationId: resolved.organisationId,
    branchId: resolved.branchId,
    categoryId: resolved.categoryId,
    reference: '',
    amountMinor,
    currency: 'NGN',
    status: 'pending',
    source: input.source,
    giverName: input.name ?? null,
    note: input.note ?? null,
    purposeNote: input.purposeNote ?? null,
    // Sealed before it is stored (§8, G-R19): the plain address never reaches a row.
    receiptEmailSealed: email ? sealSecret(sealing.key, email) : null,
    receiptEmailHint: email ? maskEmail(email) : null,
    receiptLinkSealed: email
      ? sealSecret(sealing.key, `/gift/${id}#t=${input.receiptTokenOf(id)}`)
      : null,
    shareContact: input.shareContact,
    // The gift's route is the organisation's now, and stays the gift's (§5.3).
    route: resolved.route,
    provider: collections[resolved.route].name,
    idempotencyKey: input.idempotencyKey,
    feeWaiverId: quoted.feeWaiverId,
    feeBps: Number(quoted.feeBps),
    feeMinor: quoted.feeMinor,
    organisationMinor: quoted.organisationMinor,
    createdAt: now,
    // Nothing is asked of the partner until that page does (openGiftPayment).
    ...(input.ownPage &&
    resolved.route === 'collect' &&
    collections.collect.ownPage
      ? { checkoutUrl: ownGiftPage(id) }
      : {}),
  };
  const draw = input.newReference ?? newGiftReference;
  let inserted: GiftRow[] = [];
  // A reference already taken (about 1 in 10^12 a pair) is drawn again, a few times at most; the
  // idempotency key's conflict is the replay below, never a retry here.
  for (let attempt = 1; ; attempt += 1) {
    values.reference = draw();
    try {
      inserted = await db
        .insert(givingGifts)
        .values(values)
        .onConflictDoNothing({ target: givingGifts.idempotencyKey })
        .returning();
      break;
    } catch (error) {
      if (
        attempt < REFERENCE_DRAWS &&
        sqlStateOf(error) === '23505' &&
        /reference/.test(constraintOf(error))
      )
        continue;
      return guarded(() => Promise.reject(error));
    }
  }
  let row = inserted[0] ?? null;
  if (!row) {
    // The same key again (a double tap, a retry): the same gift, if it is the same gift.
    const [existing] = await guarded(() =>
      db
        .select()
        .from(givingGifts)
        .where(eq(givingGifts.idempotencyKey, input.idempotencyKey)),
    );
    if (
      !existing ||
      existing.organisationId !== resolved.organisationId ||
      existing.categoryId !== resolved.categoryId ||
      existing.branchId !== resolved.branchId ||
      existing.amountMinor !== amountMinor
    )
      throw new OperationError('IDEMPOTENCY_CONFLICT');
    row = await waitForCheckout(db, existing);
  }
  const started = (checkoutUrl: string): GiftStarted => ({
    giftId: row.id,
    receiptToken: input.receiptTokenOf(row.id),
    checkoutUrl: new URL(checkoutUrl, origin).toString(),
  });
  // As the gift was made: every start of it, a repeat one included, is held to the total the gift
  // was priced at, and a checkout is offered the methods its stored fee allows, whatever the plan,
  // rates or waiver are now. A gift made before snapshots existed is priced from its own waiver.
  const price =
    row.feeBps !== null &&
    row.feeMinor !== null &&
    row.organisationMinor !== null
      ? {
          giverTotalMinor: row.amountMinor,
          feeMinor: row.feeMinor,
        }
      : priceGift({
          amountMinor: row.amountMinor,
          plan: resolved.plan,
          waiver: row.feeWaiverId
            ? { payer: 'tipme', ruleId: row.feeWaiverId }
            : { payer: 'default', ruleId: null },
        });
  requireSeenTotal(price.giverTotalMinor);
  // A gift already decided (a double submit after a decline, a retry after paying): its checkout is
  // closed, so the answer is its receipt, which says what happened (and offers to give again), as the
  // pretend checkout does for a decided gift. Never the closed checkout.
  if (row.status !== 'pending') return started(`/gift/${row.id}`);
  if (giftPageClaim(row)) return started(ownGiftPage(row.id));
  if (row.checkoutUrl) return started(row.checkoutUrl);
  // A gift with no checkout yet would ask the partner again: held, that waits too.
  if (input.held) throw new OperationError('LIVE_PAYMENTS_HELD');
  const paymentMethods = checkoutMethodsFor({
    amountMinor: price.giverTotalMinor,
    tipmeShareMinor: price.feeMinor,
    // As the gift was made, so every start of it sends the same list (the key doesn't include it).
    card: await guarded(() => cardCostAt(db, row.createdAt)),
  });
  const back = `${origin}/gift/${row.id}`;
  // Outside any transaction: a slow partner never holds a connection. A lost answer leaves the gift
  // pending with no reference; a retry with the same key asks again with the same idempotency key.
  const created = await collections[row.route as GivingRoute].start({
    giftId: row.id,
    amountMinor: row.amountMinor,
    currency: 'NGN',
    paymentMethods,
    successUrl: back,
    cancelUrl: back,
    idempotencyKey: giftIdempotencyKey(row.id),
    organisationId: row.organisationId,
    feeMinor: row.feeMinor ?? 0n,
  });
  await guarded(() =>
    db.transaction(async (tx) => {
      const locked = await lockGift(tx, row.id);
      if (
        locked.providerReference &&
        locked.providerReference !== created.providerReference
      )
        throw new OperationError('INVALID_INPUT');
      await tx
        .update(givingGifts)
        .set({
          providerReference: created.providerReference,
          checkoutUrl: created.checkoutUrl,
        })
        .where(eq(givingGifts.id, row.id));
    }),
  );
  return started(created.checkoutUrl);
}

/** The total a GIVING_TOTAL_CHANGED refusal says the gift costs now, for the summary; else null. */
export function currentGiftTotalOf(error: unknown): bigint | null {
  if (
    !(error instanceof OperationError) ||
    error.code !== 'GIVING_TOTAL_CHANGED' ||
    !error.detail ||
    !/^(0|[1-9][0-9]{0,15})$/.test(error.detail)
  )
    return null;
  return BigInt(error.detail);
}

/** A repeat start: the first start's checkout, once it has one (or the row as it is after a wait). */
async function waitForCheckout(db: Database, row: GiftRow): Promise<GiftRow> {
  // Only a start still in flight is waited for: a gift older than that asks the partner again.
  const until = row.createdAt.getTime() + REPLAY_WAIT_MS;
  let current = row;
  while (!current.checkoutUrl && current.status === 'pending') {
    if (Date.now() >= until) break;
    await sleep(REPLAY_POLL_MS);
    const [again] = await guarded(() =>
      db.select().from(givingGifts).where(eq(givingGifts.id, row.id)),
    );
    if (!again) break;
    current = again;
  }
  return current;
}

export async function lockGift(tx: Tx, giftId: string): Promise<GiftRow> {
  const [row] = await tx
    .select()
    .from(givingGifts)
    .where(eq(givingGifts.id, giftId))
    .for('update');
  if (!row) throw new OperationError('GIFT_NOT_FOUND');
  return row;
}

/**
 * Stores a verified provider event about a gift, once per provider event id (a repeat delivery is
 * ignored). Matched by the provider's reference recorded when the gift started, never by an id the
 * event claims. The event decides nothing: the caller reads the payment back.
 */
export function recordGiftEvent(
  db: Database,
  input: {
    provider: string;
    providerEventId: string;
    eventType: string;
    providerReference: string;
    payload: unknown;
  },
): Promise<{ giftId: string | null }> {
  return guarded(async () => {
    const [gift] = await db
      .select({ id: givingGifts.id })
      .from(givingGifts)
      .where(
        and(
          eq(givingGifts.provider, input.provider),
          eq(givingGifts.providerReference, input.providerReference),
        ),
      );
    await db
      .insert(givingGiftEvents)
      .values({
        id: newId(),
        provider: input.provider,
        providerEventId: input.providerEventId,
        giftId: gift?.id ?? null,
        eventType: input.eventType,
        payload: jsonSafe(input.payload),
      })
      .onConflictDoNothing({
        target: [givingGiftEvents.provider, givingGiftEvents.providerEventId],
      });
    return { giftId: gift?.id ?? null };
  });
}

const PLATFORM_CHECKOUT = /^platform:[^:]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * C11: the You collect gift a platform-scoped (TipMe's own account) partner event is about, or null.
 * Ranked as matchCollectAttempt ranks a collect tip: TipMe's own reference (the gift id, which the
 * gift's checkout sends), then the checkout (`platform:<checkout_id>`, the gift's provider reference),
 * then the partner's charge recorded when it was paid. Only a `collect` gift on the partner (`bachs`)
 * can match: a pretend gift's events come through the pretend webhook. Two at one rank give null.
 * `providerReference` is the gift's own, null when its start never got an answer.
 */
export function matchCollectGift(
  db: Database,
  i: {
    providerReference: string | null;
    operationReference: string | null;
    chargeReference: string | null;
  },
): Promise<{ giftId: string; providerReference: string | null } | null> {
  return guarded(async () => {
    const byOperation =
      i.operationReference && UUID.test(i.operationReference)
        ? i.operationReference.toLowerCase()
        : null;
    const byCheckout =
      i.providerReference && PLATFORM_CHECKOUT.test(i.providerReference)
        ? i.providerReference
        : null;
    const byCharge = i.chargeReference || null;
    if (!byOperation && !byCheckout && !byCharge) return null;
    const rank = sql<number>`CASE
      WHEN ${givingGifts.id} = ${byOperation}::uuid THEN 1
      WHEN ${givingGifts.providerReference} = ${byCheckout} THEN 2
      ELSE 3 END`;
    const rows = await db
      .select({
        giftId: givingGifts.id,
        providerReference: givingGifts.providerReference,
        rank,
      })
      .from(givingGifts)
      .where(
        and(
          eq(givingGifts.route, 'collect'),
          eq(givingGifts.provider, 'bachs'),
          or(
            // A uuid (checked above), compared as one so the primary key's index is used.
            byOperation
              ? sql`${givingGifts.id} = ${byOperation}::uuid`
              : undefined,
            byCheckout
              ? eq(givingGifts.providerReference, byCheckout)
              : undefined,
            byCharge ? eq(givingGifts.chargeReference, byCharge) : undefined,
          ),
        ),
      )
      .orderBy(rank, givingGifts.id)
      .limit(2);
    const [first, second] = rows;
    if (!first || (second && second.rank === first.rank)) return null;
    return {
      giftId: first.giftId,
      providerReference: first.providerReference,
    };
  });
}

/** A gift by the provider's reference (the pretend checkout page), or null. */
export function findGiftByReference(
  db: Database,
  input: { provider: string; providerReference: string },
): Promise<{
  giftId: string;
  status: string;
  amountMinor: bigint;
  currency: string;
  organisationName: string;
  createdAt: Date;
} | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        giftId: givingGifts.id,
        status: givingGifts.status,
        amountMinor: givingGifts.amountMinor,
        currency: givingGifts.currency,
        organisationName: givingOrganisations.name,
        createdAt: givingGifts.createdAt,
      })
      .from(givingGifts)
      .innerJoin(
        givingOrganisations,
        eq(givingOrganisations.id, givingGifts.organisationId),
      )
      .where(
        and(
          eq(givingGifts.provider, input.provider),
          eq(givingGifts.providerReference, input.providerReference),
        ),
      );
    return row ?? null;
  });
}

const methodOf = (verified: GiftVerified): 'card' | 'bank_transfer' | null =>
  verified.method === 'NGN_CARD'
    ? 'card'
    : verified.method === 'NGN_BANK_TRANSFER'
      ? 'bank_transfer'
      : null;

/**
 * Applies a read-back to a gift, once, under its row lock. Succeeded with the gift's amount and
 * currency: `successful`, booked on the gift's own route (`bookGiftPayment`, in the same transaction
 * as the status change, so the status is the once-only guard), the giver's receipt if they left an
 * email, and the organisation's first-gift email on its first. Succeeded with anything else: `failed`
 * (`amount_mismatch`) and a money issue for staff. A You collect gift whose partner fee is outside
 * 0..amount books nothing: it stays pending with a money issue for staff. Failed: `declined`, or
 * `not_paid` once the checkout's 30 minutes are over; not found after them is `not_paid` too, and so
 * is pending once the grace after them is over too; before, pending or not found proves nothing.
 * Pending with the money taken (`collected`) is never `not_paid`, whatever its age. A gift already
 * decided answers `already`, except a late payment after `declined` or `not_paid`: the money was
 * taken, so it is recorded.
 *
 * Neither switch off (`givingOn: false`, `giving_collect`) nor a suspended organisation ever stops a
 * paid gift being recorded, booked or receipted (the money was taken; the email carries the whole
 * receipt); only the organisation's first-gift email, which points at a dashboard that is off, is not
 * sent while `giving` is off.
 */
export function confirmGift(
  db: Database,
  input: {
    giftId: string;
    verified: GiftVerified;
    sealing: MailSealing;
    now: Date;
    givingOn?: boolean;
    /** Past the checkout's life, how long `pending` still proves nothing (GIFT_PENDING_GRACE_MS). */
    pendingGraceMs?: number;
    /**
     * The partner's reference for a gift whose start never got its answer (a payment webhook names
     * it): stored as `provider_reference` only when the gift has none, never replacing one. A gift
     * that already has another answers `still_pending`: the read was of another checkout.
     */
    adoptReference?: string;
    /**
     * The environment the payment was confirmed in (the webhook's adapter, or reconciliation's
     * collection): a You collect gift's transfer is sent in it. The pretend provider's needs none.
     */
    environment?: 'sandbox' | 'live' | undefined;
  },
): Promise<{
  outcome: 'successful' | 'failed' | 'still_pending' | 'already';
  organisationSlug: string;
}> {
  const { verified, now } = input;
  return guarded(() =>
    db.transaction(async (tx) => {
      const row = await lockGift(tx, input.giftId);
      if (input.adoptReference && row.providerReference === null) {
        await tx
          .update(givingGifts)
          .set({ providerReference: input.adoptReference })
          .where(eq(givingGifts.id, row.id));
        row.providerReference = input.adoptReference;
      }
      const [organisation] = await tx
        .select({
          slug: givingOrganisations.slug,
          name: givingOrganisations.name,
        })
        .from(givingOrganisations)
        .where(eq(givingOrganisations.id, row.organisationId));
      const organisationSlug = organisation?.slug ?? '';
      const done = (
        outcome: 'successful' | 'failed' | 'still_pending' | 'already',
      ) => ({ outcome, organisationSlug });
      // A gift failed as declined or not paid that the provider then says succeeded with its amount
      // (a late bank transfer): the money was taken, so it is recorded. A mismatch stays for staff.
      const late =
        row.status === 'failed' &&
        (row.failure === 'not_paid' || row.failure === 'declined');
      if (
        row.status !== 'pending' &&
        !(late && verified.status === 'succeeded')
      )
        return done('already');
      // The caller read back the checkout it asked to adopt, but the gift already has another (its
      // start's answer landed meanwhile): that read proves nothing about this gift, so it waits for
      // its own checkout's read.
      if (
        input.adoptReference &&
        row.providerReference !== input.adoptReference
      )
        return done('still_pending');
      const fail = async (
        failure: 'declined' | 'not_paid' | 'amount_mismatch',
      ) => {
        await tx
          .update(givingGifts)
          .set({
            status: 'failed',
            failure,
            // A late payment can still succeed after a decline or "not paid", and its receipt needs
            // the link; a mismatch never becomes a gift. Retention clears links on failed gifts
            // after GIVING_RECEIPT_LINK_DAYS (deleteStaleReceiptLinks).
            ...(failure === 'amount_mismatch'
              ? { receiptLinkSealed: null }
              : {}),
          })
          .where(eq(givingGifts.id, row.id));
        return done('failed');
      };
      // The checkout's life runs from when it was opened: for TipMe's own page that is later.
      const claim = giftPageClaim(row);
      const opened =
        claim && claim !== 'unopened' ? claim.askedAt : row.createdAt;
      const ageMs = now.getTime() - opened.getTime();
      const over = ageMs > GIFT_CHECKOUT_LIFE_MS;
      // Still pending well after its checkout's life: nobody paid it (an abandoned checkout). A late
      // payment is still recorded by the `late` path above. The partner saying the money is taken
      // but not settled (`collected`) is never "not paid", however long that takes.
      if (verified.status === 'pending')
        return verified.collected ||
          ageMs <=
            GIFT_CHECKOUT_LIFE_MS +
              (input.pendingGraceMs ?? GIFT_PENDING_GRACE_MS)
          ? done('still_pending')
          : fail('not_paid');
      if (verified.status === 'not_found')
        return over ? fail('not_paid') : done('still_pending');
      if (verified.status === 'failed')
        return fail(over ? 'not_paid' : 'declined');
      // Succeeded: the money was taken. Only an exact match is a gift. The checkout asked for the
      // gift's amount, which is also the giver's total: the organisation pays
      // the fee out of it (P2-5), so the giver is never charged more.
      if (
        verified.amountMinor !== row.amountMinor ||
        verified.currency !== row.currency
      ) {
        await openIssue(tx, {
          dedupeKey: `giving.gift_mismatch.${row.id}`,
          kind: 'payment_mismatch',
          subject: { organisationId: row.organisationId, giftId: row.id },
          now,
        });
        return fail('amount_mismatch');
      }
      // A gift is booked with what the partner took, so a fee it can't have taken (below nothing, or
      // above the gift) is not booked: the gift waits, and staff look.
      const route = row.route as GivingRoute;
      if (verified.feeMinor < 0n || verified.feeMinor > row.amountMinor) {
        await openIssue(tx, {
          dedupeKey: `giving.gift_fee.${row.id}`,
          kind: 'payment_mismatch',
          subject: { organisationId: row.organisationId, giftId: row.id },
          note: `The partner's fee read back was ${verified.feeMinor} kobo on a ${row.amountMinor} kobo gift.`,
          now,
        });
        return done('still_pending');
      }
      await tx
        .update(givingGifts)
        .set({
          status: 'successful',
          failure: null,
          method: methodOf(verified),
          verifiedAt: now,
          receiptLinkSealed: null,
          chargeReference: verified.chargeReference ?? null,
          lastReadAt: now,
        })
        .where(eq(givingGifts.id, row.id));
      await bookGiftPayment(
        tx,
        { ...row, route },
        verified.feeMinor,
        input.environment,
      );
      if (row.receiptEmailSealed && row.receiptLinkSealed)
        await queueReceipt(
          tx,
          input.sealing,
          row,
          organisation?.name ?? '',
          now,
        );
      if (input.givingOn !== false)
        await mailFirstGift(
          tx,
          input.sealing,
          row,
          organisation?.name ?? '',
          now,
        );
      return done('successful');
    }),
  );
}

/** The giver's receipt: the facts of the gift and its link, nothing about the giver (§6.1, §8). */
async function queueReceipt(
  tx: Tx,
  sealing: MailSealing,
  row: GiftRow,
  organisationName: string,
  now: Date,
): Promise<void> {
  const [category] = await tx
    .select({ name: givingCategories.name })
    .from(givingCategories)
    .where(eq(givingCategories.id, row.categoryId));
  const [branch] = row.branchId
    ? await tx
        .select({ name: givingBranches.name })
        .from(givingBranches)
        .where(eq(givingBranches.id, row.branchId))
    : [];
  await enqueueMail(tx, sealing, {
    type: 'gift_receipt',
    to: openSecret(sealing.key, row.receiptEmailSealed as string),
    data: {
      organisationName,
      branch: branch?.name ?? null,
      category: category?.name ?? '',
      amount: row.amountMinor.toString(),
      reference: row.reference,
      time: row.createdAt.toISOString(),
      receiptPath: openSecret(sealing.key, row.receiptLinkSealed as string),
    },
    dedupeKey: `gift_receipt:${row.id}`,
    now,
  });
}

/**
 * To the organisation's owner on its first successful gift (§6.6). The dedupe key makes it once per
 * organisation, whichever of two first gifts commits first.
 */
async function mailFirstGift(
  tx: Tx,
  sealing: MailSealing,
  row: GiftRow,
  organisationName: string,
  now: Date,
): Promise<void> {
  const [others] = await tx
    .select({ n: count() })
    .from(givingGifts)
    .where(
      and(
        eq(givingGifts.organisationId, row.organisationId),
        eq(givingGifts.status, 'successful'),
        ne(givingGifts.id, row.id),
      ),
    );
  if ((others?.n ?? 0) > 0) return;
  const [owner] = await tx
    .select({ userId: givingAdmins.userId })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, row.organisationId),
        eq(givingAdmins.role, 'owner'),
        isNull(givingAdmins.removedAt),
      ),
    )
    .limit(1);
  if (!owner) return;
  await mailOwner(tx, sealing, {
    userId: owner.userId,
    type: 'giving_first_gift',
    data: { organisationName },
    dedupeKey: `giving_first_gift:${row.organisationId}`,
    now,
  });
}

/** C8: how long after it was made a failed gift is still read back for a late payment. */
export const GIFT_LATE_WINDOW_MS = 24 * 3_600_000;
/** C8: how often, at most, one failed gift is read back. */
export const GIFT_LATE_EVERY_MS = 3_600_000;

/**
 * Reconciliation (in the worker's payments tick): reads back every pending gift of this collection
 * older than `minAgeMs` and applies it with `confirmGift`. A gift whose start never got an answer
 * (no reference) is `not_paid` once its 30 minutes are over, and one still `pending` once they and
 * `minAgeMs` are, so abandoned gifts leave the window instead of filling it. The window is the
 * least recently read first (never read before all, then oldest), so a gift that stays pending
 * however often it is read never keeps another from being read.
 *
 * C8 (late payments, §10): it also reads back `failed` gifts (`not_paid` or `declined`) that have a
 * reference, for `lateWindowMs` after they were made and at most once every `lateEveryMs`
 * (`last_read_at`, set on every read), `lateLimit` a run: a bank transfer that lands after the
 * checkout closed is still recorded (confirmGift's late path). One gift's trouble never stops the
 * others; it is asked again next run.
 */
export async function reconcileGifts(
  db: Database,
  input: {
    collection: GiftCollection;
    sealing: MailSealing;
    now: Date;
    minAgeMs: number;
    givingOn?: boolean;
    limit?: number;
    lateWindowMs?: number;
    lateEveryMs?: number;
    lateLimit?: number;
  },
): Promise<{
  checked: number;
  successful: number;
  failed: number;
  errors: number;
}> {
  const { now, collection } = input;
  const before = new Date(now.getTime() - input.minAgeMs);
  const columns = {
    id: givingGifts.id,
    providerReference: givingGifts.providerReference,
  };
  // Both lists are taken before any read, so a gift this run fails isn't read again as a late one.
  const pending = await guarded(() =>
    db
      .select(columns)
      .from(givingGifts)
      .where(
        and(
          eq(givingGifts.status, 'pending'),
          eq(givingGifts.provider, collection.name),
          lte(givingGifts.createdAt, before),
        ),
      )
      // Least recently read first, never read before all: a gift that stays pending however often
      // it is read (a read-back that always throws, a fee out of range) can't hold the window.
      .orderBy(
        sql`${givingGifts.lastReadAt} ASC NULLS FIRST`,
        asc(givingGifts.createdAt),
      )
      .limit(input.limit ?? 50),
  );
  const madeSince = new Date(
    now.getTime() - (input.lateWindowMs ?? GIFT_LATE_WINDOW_MS),
  );
  const readBefore = new Date(
    now.getTime() - (input.lateEveryMs ?? GIFT_LATE_EVERY_MS),
  );
  const late = await guarded(() =>
    db
      .select(columns)
      .from(givingGifts)
      .where(
        and(
          eq(givingGifts.status, 'failed'),
          inArray(givingGifts.failure, ['not_paid', 'declined']),
          eq(givingGifts.provider, collection.name),
          isNotNull(givingGifts.providerReference),
          gt(givingGifts.createdAt, madeSince),
          or(
            isNull(givingGifts.lastReadAt),
            lte(givingGifts.lastReadAt, readBefore),
          ),
        ),
      )
      .orderBy(asc(givingGifts.createdAt))
      .limit(input.lateLimit ?? 20),
  );
  const rows = [...pending, ...late];
  const totals = { checked: rows.length, successful: 0, failed: 0, errors: 0 };
  for (const row of rows) {
    try {
      let verified: GiftVerified;
      if (row.providerReference) {
        // Marked before the read: a failed gift the partner can't read back now waits its hour too.
        await guarded(() =>
          db
            .update(givingGifts)
            .set({ lastReadAt: now })
            .where(eq(givingGifts.id, row.id)),
        );
        verified = await collection.verify(row.providerReference);
      } else {
        // Never reached the partner: nothing to read; it ends with its checkout's life.
        verified = {
          status: 'not_found',
          amountMinor: 0n,
          currency: 'XXX',
          feeMinor: 0n,
        };
      }
      const result = await confirmGift(db, {
        giftId: row.id,
        verified,
        sealing: input.sealing,
        now,
        pendingGraceMs: input.minAgeMs,
        environment: collection.environment,
        ...(input.givingOn === undefined ? {} : { givingOn: input.givingOn }),
      });
      if (result.outcome === 'successful') totals.successful += 1;
      if (result.outcome === 'failed') totals.failed += 1;
    } catch {
      totals.errors += 1;
    }
  }
  return totals;
}
