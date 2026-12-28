import type {
  GiftPaymentOpened,
  GiftPaymentRequest,
  GiftPaymentView,
} from '@tipme/contracts';
import {
  checkoutMethodsFor,
  givingRefusalCode,
  type GivingRoute,
} from '@tipme/domain';
import { eq } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  givingBranches,
  givingCategories,
  givingGifts,
  givingOrganisations,
} from '../schema.js';
import { cardCostAt } from './card-cost-settings.js';
import { guarded, OperationError } from './errors.js';
import {
  givingReadinessFor,
  type RouteAccountCheck,
} from './giving-account-readiness.js';
import {
  providersOf,
  wiredRoutes,
  type GiftCollections,
  type GiftOwnPage,
  type GiftPaymentSession,
} from './giving-collection.js';
import {
  GIFT_CHECKOUT_LIFE_MS,
  giftIdempotencyKey,
  giftPageClaim,
  lockGift,
  ownGiftPage,
  REPLAY_POLL_MS,
  REPLAY_WAIT_MS,
  type GiftRow,
} from './giving-gifts.js';
import { resolveGivingAddress } from './giving-public.js';
import { giftReceiptView } from './giving-receipts.js';

// Paying a gift on TipMe's own page (owner, 28 Dec 2026; spec 2026-12-22-own-checkout-design, for
// gifts TipMe collects). A gift has one payment, for the page that was asked for first: that is written
// on the gift before the partner is asked, and every ask sends the same thing with the same key. The
// caller has checked the gift's receipt token. What lets a browser pay is returned, never stored.

type Ui = GiftPaymentRequest['ui'];

const readGift = async (
  db: Database,
  giftId: string,
): Promise<GiftRow | null> => {
  const [row] = await guarded(() =>
    db.select().from(givingGifts).where(eq(givingGifts.id, giftId)),
  );
  return row ?? null;
};

/** The ways to pay a gift, as `startGift` offers them: on the fee stored with it, at that day's cost. */
async function giftMethods(db: Database, row: GiftRow) {
  return checkoutMethodsFor({
    amountMinor: row.amountMinor,
    tipmeShareMinor: row.feeMinor ?? 0n,
    card: await guarded(() => cardCostAt(db, row.createdAt)),
  });
}

/**
 * What the payment page shows, or null for an unknown gift. `payment` is what the gift has open: the
 * partner's reference, the partner's own page (`'partner'`: the gift was made for it), or null.
 */
export async function giftPaymentView(
  db: Database,
  giftId: string,
): Promise<{
  gift: Pick<
    GiftPaymentView,
    | 'status'
    | 'organisation'
    | 'branch'
    | 'category'
    | 'currency'
    | 'amountMinor'
    | 'methods'
  >;
  payment: { reference: string } | 'partner' | null;
} | null> {
  const [row, shown] = await Promise.all([
    readGift(db, giftId),
    giftReceiptView(db, giftId),
  ]);
  if (!row || !shown) return null;
  const own = giftPageClaim(row) !== null;
  return {
    gift: {
      status: shown.status,
      organisation: shown.organisation,
      branch: shown.branch,
      category: shown.category,
      currency: row.currency,
      amountMinor: shown.amountMinor,
      methods: await giftMethods(db, row),
    },
    payment:
      row.status !== 'pending'
        ? null
        : !own
          ? 'partner'
          : row.providerReference
            ? { reference: row.providerReference }
            : null,
  };
}

/** What refuses a new gift, asked again: the organisation, its branch and purpose, and the limits. */
async function refuseClosed(
  db: Database,
  row: GiftRow,
  input: {
    collections: GiftCollections;
    collectOn: boolean;
    accountCheck?: RouteAccountCheck | undefined;
    now: Date;
  },
): Promise<void> {
  const [at] = await guarded(() =>
    db
      .select({
        organisation: givingOrganisations.slug,
        category: givingCategories.slug,
        branch: givingBranches.slug,
      })
      .from(givingGifts)
      .innerJoin(
        givingOrganisations,
        eq(givingOrganisations.id, givingGifts.organisationId),
      )
      .innerJoin(
        givingCategories,
        eq(givingCategories.id, givingGifts.categoryId),
      )
      .leftJoin(givingBranches, eq(givingBranches.id, givingGifts.branchId))
      .where(eq(givingGifts.id, row.id)),
  );
  if (!at) throw new OperationError('GIFT_NOT_FOUND');
  const readiness = {
    wired: wiredRoutes(input.collections),
    providers: providersOf(input.collections),
    collectOn: input.collectOn,
  };
  const resolved = await guarded(() =>
    resolveGivingAddress(
      db,
      at.organisation,
      at.branch ? [at.branch, at.category] : [at.category],
      input.now,
      readiness,
    ),
  );
  if (!resolved) throw new OperationError('GIVING_NOT_TAKING_GIFTS');
  // On the gift's own route, never the organisation's now (as a repeat start, §5.3).
  const { reason } = await guarded(() =>
    givingReadinessFor(db, {
      organisationId: row.organisationId,
      verified: resolved.page.organisation.verified,
      route: row.route as GivingRoute,
      readiness,
      accountCheck: input.accountCheck,
    }),
  );
  const refusal = givingRefusalCode(reason);
  if (refusal) throw new OperationError(refusal);
  if (
    resolved.categoryId !== row.categoryId ||
    resolved.branchId !== row.branchId
  )
    throw new OperationError('GIVING_CATEGORY_NOT_FOUND');
  if (row.amountMinor < BigInt(resolved.page.minMinor))
    throw new OperationError('GIVING_AMOUNT_TOO_SMALL');
  if (
    resolved.page.maxMinor !== null &&
    row.amountMinor > BigInt(resolved.page.maxMinor)
  )
    throw new OperationError('GIVING_AMOUNT_TOO_LARGE');
}

/**
 * Opens a gift's payment for the page asking, or answers the one already open, whichever page that is
 * for. A payment already open is answered even while payments are held or the organisation has stopped
 * taking gifts, so it can finish. A lost partner answer throws the provider's own error: the gift
 * waits, and the next ask repeats the same one.
 */
export async function openGiftPayment(
  db: Database,
  collections: GiftCollections,
  input: {
    giftId: string;
    ui: Ui;
    /** `own_checkout_gifts` now. Off: a payment not opened yet is opened on the partner's page. */
    ownPage: boolean;
    /** The live payments hold is on. */
    held: boolean;
    collectOn: boolean;
    webOrigin: string;
    now?: Date;
    /** For tests only: the route account check (routeAccountReady otherwise). */
    accountCheck?: RouteAccountCheck;
  },
): Promise<GiftPaymentOpened> {
  const { giftId } = input;
  const origin = new URL(input.webOrigin).origin;
  const answer = (session: GiftPaymentSession): GiftPaymentOpened => {
    if (!session.open) throw new OperationError('GIFT_NOT_PAYABLE');
    return session.ui === 'hosted'
      ? {
          ui: 'hosted',
          checkoutUrl: new URL(session.checkoutUrl, origin).toString(),
        }
      : {
          ui: 'embedded',
          clientSecret: session.clientSecret,
          expiresAt: session.expiresAt?.toISOString() ?? null,
        };
  };

  const row = await readGift(db, giftId);
  if (!row) throw new OperationError('GIFT_NOT_FOUND');
  if (row.status !== 'pending') throw new OperationError('GIFT_NOT_PAYABLE');
  // Made for the partner's page (the switch was off, or the money is the organisation's own).
  if (row.checkoutUrl && !giftPageClaim(row))
    return {
      ui: 'hosted',
      checkoutUrl: new URL(row.checkoutUrl, origin).toString(),
    };
  const partner: GiftOwnPage | undefined =
    collections[row.route as GivingRoute].ownPage;
  // No address yet: its start is still being answered, or was lost; the giver's form asks again.
  if (!row.checkoutUrl || !partner)
    throw new OperationError('GIVING_COLLECTION_NOT_CHOSEN');
  if (row.providerReference)
    return answer(await partner.read(row.providerReference));

  if (input.held) throw new OperationError('LIVE_PAYMENTS_HELD');
  const now = input.now ?? new Date();
  if (now.getTime() - row.createdAt.getTime() > GIFT_CHECKOUT_LIFE_MS)
    throw new OperationError('GIFT_NOT_PAYABLE');
  await refuseClosed(db, row, { ...input, collections, now });

  const claimed = await claimPage(
    db,
    giftId,
    input.ownPage ? input.ui : 'hosted',
  );
  if ('reference' in claimed)
    return answer(await partner.read(claimed.reference));
  const back = `${origin}/gift/${giftId}`;
  // Outside any transaction: a slow partner never holds a connection.
  const { providerReference, session } = await partner.open({
    giftId,
    amountMinor: row.amountMinor,
    currency: 'NGN',
    paymentMethods: await giftMethods(db, row),
    successUrl: back,
    cancelUrl: back,
    idempotencyKey: giftIdempotencyKey(giftId),
    organisationId: row.organisationId,
    feeMinor: row.feeMinor ?? 0n,
    ui: claimed.ui,
  });
  const status = await guarded(() =>
    db.transaction(async (tx) => {
      const locked = await lockGift(tx, giftId);
      if (
        locked.providerReference &&
        locked.providerReference !== providerReference
      )
        throw new OperationError('INVALID_INPUT');
      // Kept even when the gift was decided meanwhile, so a payment made on it is still found.
      await tx
        .update(givingGifts)
        .set({ providerReference })
        .where(eq(givingGifts.id, giftId));
      return locked.status;
    }),
  );
  if (status !== 'pending') throw new OperationError('GIFT_NOT_PAYABLE');
  return answer(session);
}

/**
 * Writes which page the gift's payment is for, before the partner is asked: the first one asked for,
 * for good. While another request is asking, waits for its answer, then asks for that same page.
 */
async function claimPage(
  db: Database,
  giftId: string,
  wanted: Ui,
): Promise<{ ui: Ui } | { reference: string }> {
  for (;;) {
    const found = await guarded(() =>
      db.transaction(async (tx) => {
        const row = await lockGift(tx, giftId);
        if (row.status !== 'pending')
          throw new OperationError('GIFT_NOT_PAYABLE');
        if (row.providerReference) return { reference: row.providerReference };
        const claim = giftPageClaim(row);
        const askedAt = new Date();
        if (claim && claim !== 'unopened') {
          const waits =
            claim.askedAt.getTime() + REPLAY_WAIT_MS - askedAt.getTime();
          if (waits > 0) return 'asking' as const;
        }
        const ui = claim && claim !== 'unopened' ? claim.ui : wanted;
        await tx
          .update(givingGifts)
          .set({
            checkoutUrl: `${ownGiftPage(giftId)}?ui=${ui}&at=${askedAt.getTime()}`,
          })
          .where(eq(givingGifts.id, giftId));
        return { ui };
      }),
    );
    if (found !== 'asking') return found;
    await new Promise((resolve) => setTimeout(resolve, REPLAY_POLL_MS));
  }
}
