import { randomBytes } from 'node:crypto';
import {
  base62,
  CHECKOUT_TTL_MS,
  type PublicCheckoutStatus,
} from '@tipme/contracts';
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { priceAppFee, type AppFeeSetting } from '@tipme/domain';
import { v5 } from 'uuid';
import type { Database, Tx } from '../client.js';
import {
  apiCheckouts,
  apiEvents,
  apiKeys,
  oauthApps,
  oauthGrants,
  paymentIntents,
  profiles,
  tipMessages,
  tipQuotes,
  tips,
} from '../schema.js';
import {
  appFeeCapInForce,
  feeColumnsOf,
  feeSettingOf,
} from './app-fee-settings.js';
import { cardCostInForce } from './card-cost-settings.js';
import { appOwnerOnCollect, collectionModeOf } from './collection-mode.js';
import { OperationError } from './errors.js';
import { appFeeTermsOf, priceQuoteAppFee } from './quotes.js';
import { developerLimits, developerPlanOf, rollChainOf } from './api-keys.js';
import { newId } from './ids.js';
import { openIssue } from './issues.js';
import { tipAmountsOf } from './profiles.js';

/*
 * Public developer API live checkouts (spec 2026-12-16-public-api-design, "Checkouts: hosted pending
 * checkout"; step 3). A live checkout holds no quote, intent or money: it records what the developer
 * asked for. The supporter's Pay on TipMe's page makes the quote and intent through today's checkout
 * service (the app API), and claims the quote here. Paid and failed are read from that quote's tip,
 * so nothing in the payment or webhook code changes. Live keys only: nothing here names a test table.
 */

/** `chk_`, `tip_`, `evt_` and 24 base62 characters (about 143 random bits), as test mode's. */
const publicIdOf = (prefix: 'chk' | 'tip' | 'evt'): string =>
  `${prefix}_${base62(randomBytes(18)).slice(-24)}`;

export const API_CHECKOUT_ID = /^chk_[0-9A-Za-z]{24}$/;

/**
 * A claim with no intent this long after Pay was pressed is released (the press died midway). Longer
 * than a quote lives (15 minutes), so no press can still be writing an intent for it.
 */
export const API_CHECKOUT_STALE_CLAIM_MS = 20 * 60_000;
/** How long a key stays paused after too many failed payments (card testing). */
export const API_KEY_PAUSE_MS = 24 * 3_600_000;
const HOUR_MS = 3_600_000;

/** UUIDv5 namespace for the intent idempotency keys of hosted checkouts (fixed; never change it). */
const INTENT_KEY_NAMESPACE = '6f1d3c2e-4b7a-5e8f-9a0b-1c2d3e4f5a6b';

export interface ApiCheckoutRecord {
  /** Internal; never shown. */
  uuid: string;
  publicId: string;
  userId: string;
  /** Internal; never shown. The key that made it, or null when an OAuth grant did (step 8). */
  keyUuid: string | null;
  /** Internal; never shown. The OAuth grant that made it (step 8), or null for a key's. */
  grantUuid: string | null;
  /** Internal; never shown. The page the tip is for. */
  profileId: string;
  handle: string;
  displayName: string;
  /**
   * The page's photo (an API path), only while the page is public and active, as its public page
   * shows it; null otherwise.
   */
  avatarPath: string | null;
  amountMinor: bigint;
  currency: string;
  supporterName: string | null;
  message: string | null;
  returnUrl: string | null;
  metadata: Record<string, string>;
  status: PublicCheckoutStatus;
  /** Internal; never shown. The quote Pay claimed. */
  quoteId: string | null;
  /** Only once the tip is paid. */
  tipPublicId: string | null;
  /**
   * The tip's receipt id (`/tip/<id>`), only once it is paid, so the hosted page can open the receipt
   * in the tab that paid (which alone holds its status token). Never its token.
   */
  receiptTipId: string | null;
  expiresAt: Date;
  createdAt: Date;
  /** App fees (step 9). Internal: the grant's app, and the fee the app asked (null: its setting). */
  appUuid: string | null;
  appName: string | null;
  appFeeAsked: AppFeeSetting | null;
  /** The claimed quote's app fee (0 with none); null until Pay claims a quote. */
  quoteAppFeeMinor: bigint | null;
}

export interface ApiCheckoutPage {
  profileId: string;
  handle: string;
  displayName: string;
  minMinor: bigint;
}

/** The account's own page with this handle, if it is live, active and public; else null. */
export async function apiCheckoutPage(
  db: Database | Tx,
  userId: string,
  handleLower: string,
): Promise<ApiCheckoutPage | null> {
  const [page] = await db
    .select({
      profileId: profiles.id,
      handle: profiles.handle,
      displayName: profiles.displayName,
      plan: profiles.plan,
      tipPresetsMinor: profiles.tipPresetsMinor,
      minTipMinor: profiles.minTipMinor,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.userId, userId),
        eq(profiles.handleLower, handleLower),
        eq(profiles.status, 'active'),
        eq(profiles.pageState, 'live'),
        eq(profiles.visibility, 'public'),
      ),
    )
    .limit(1);
  if (!page) return null;
  return {
    profileId: page.profileId,
    handle: page.handle,
    displayName: page.displayName,
    minMinor: BigInt(tipAmountsOf(page).minMinor),
  };
}

export interface CreateApiCheckoutInput {
  userId: string;
  /** Exactly one of the two (step 8): the key that made it, or the OAuth grant. */
  keyUuid: string | null;
  grantUuid?: string | null;
  profileId: string;
  amountMinor: bigint;
  supporterName: string | null;
  message: string | null;
  returnUrl: string | null;
  metadata: Record<string, string>;
  now: Date;
  /** App fees (step 9): the `app_fee` asked, already checked by `checkApiCheckoutAppFee`. */
  appFee?: AppFeeSetting | null;
}

export async function createApiCheckout(
  db: Database | Tx,
  input: CreateApiCheckoutInput,
): Promise<ApiCheckoutRecord> {
  const publicId = publicIdOf('chk');
  await db.insert(apiCheckouts).values({
    id: newId(),
    publicId,
    userId: input.userId,
    keyId: input.keyUuid,
    grantId: input.grantUuid ?? null,
    profileId: input.profileId,
    amountMinor: input.amountMinor,
    currency: 'NGN',
    supporterName: input.supporterName,
    message: input.message,
    returnUrl: input.returnUrl,
    metadata: input.metadata,
    ...(input.appFee && input.appFee.kind !== 'none'
      ? (({ kind, bps, amountMinor }) => ({
          appFeeKind: kind,
          appFeeBps: bps,
          appFeeAmountMinor: amountMinor,
        }))(feeColumnsOf(input.appFee))
      : {}),
    expiresAt: new Date(input.now.getTime() + CHECKOUT_TTL_MS),
    createdAt: input.now,
  });
  const created = await readApiCheckout(db, publicId);
  if (!created) throw new Error('live checkout vanished');
  return created;
}

/** The public status: stored pending and expired as they are; paying until its tip is final. */
function statusOf(
  stored: string,
  tipStatus: string | null,
): PublicCheckoutStatus {
  if (stored !== 'paying') return stored === 'expired' ? 'expired' : 'pending';
  if (tipStatus === 'SUCCEEDED') return 'paid';
  if (tipStatus === 'FAILED' || tipStatus === 'CANCELLED') return 'failed';
  return 'paying';
}

async function readApiCheckout(
  db: Database | Tx,
  publicId: string,
  userId?: string,
): Promise<ApiCheckoutRecord | null> {
  const [record] = await selectApiCheckouts(
    db,
    and(
      eq(apiCheckouts.publicId, publicId),
      userId === undefined ? undefined : eq(apiCheckouts.userId, userId),
    ),
  );
  return record ?? null;
}

/**
 * The account's live checkouts with these ids (step 4: an event's body is its checkout as it stands).
 * Never expires one: a checkout an event names is already expired or paid for.
 */
export async function apiCheckoutsByIds(
  db: Database | Tx,
  userId: string,
  uuids: string[],
): Promise<ApiCheckoutRecord[]> {
  if (uuids.length === 0) return [];
  return selectApiCheckouts(
    db,
    and(eq(apiCheckouts.userId, userId), inArray(apiCheckouts.id, uuids)),
  );
}

async function selectApiCheckouts(
  db: Database | Tx,
  where: SQL | undefined,
): Promise<ApiCheckoutRecord[]> {
  const rows = await db
    .select({
      uuid: apiCheckouts.id,
      publicId: apiCheckouts.publicId,
      userId: apiCheckouts.userId,
      keyUuid: apiCheckouts.keyId,
      grantUuid: apiCheckouts.grantId,
      profileId: apiCheckouts.profileId,
      handle: profiles.handle,
      displayName: profiles.displayName,
      photo: profiles.avatarPath,
      pageVisibility: profiles.visibility,
      pageStatus: profiles.status,
      amountMinor: apiCheckouts.amountMinor,
      currency: apiCheckouts.currency,
      supporterName: apiCheckouts.supporterName,
      message: apiCheckouts.message,
      returnUrl: apiCheckouts.returnUrl,
      metadata: apiCheckouts.metadata,
      stored: apiCheckouts.status,
      quoteId: apiCheckouts.quoteId,
      tipPublicId: apiCheckouts.tipPublicId,
      tipStatus: tips.status,
      tipUuid: tips.id,
      expiresAt: apiCheckouts.expiresAt,
      createdAt: apiCheckouts.createdAt,
      appUuid: oauthApps.id,
      appName: oauthApps.name,
      askedKind: apiCheckouts.appFeeKind,
      askedBps: apiCheckouts.appFeeBps,
      askedAmountMinor: apiCheckouts.appFeeAmountMinor,
      quoteAppFeeMinor: tipQuotes.appFeeMinor,
    })
    .from(apiCheckouts)
    .innerJoin(profiles, eq(profiles.id, apiCheckouts.profileId))
    .leftJoin(oauthGrants, eq(oauthGrants.id, apiCheckouts.grantId))
    .leftJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .leftJoin(tipQuotes, eq(tipQuotes.id, apiCheckouts.quoteId))
    // The claimed quote's intent and tip, if Pay got that far (a quote funds exactly one tip).
    .leftJoin(paymentIntents, eq(paymentIntents.quoteId, apiCheckouts.quoteId))
    .leftJoin(tips, eq(tips.intentId, paymentIntents.id))
    .where(where);
  return rows.map(
    ({
      stored,
      tipStatus,
      tipPublicId,
      tipUuid,
      photo,
      pageVisibility,
      pageStatus,
      askedKind,
      askedBps,
      askedAmountMinor,
      ...rest
    }) => {
      const status = statusOf(stored, tipStatus);
      return {
        ...rest,
        appFeeAsked:
          askedKind === null
            ? null
            : feeSettingOf({
                kind: askedKind,
                bps: askedBps,
                amountMinor: askedAmountMinor,
              }),
        avatarPath:
          pageVisibility === 'public' && pageStatus === 'active' ? photo : null,
        status,
        tipPublicId: status === 'paid' ? tipPublicId : null,
        receiptTipId: status === 'paid' ? tipUuid : null,
      };
    },
  );
}

/**
 * Marks due pending checkouts expired and records one `checkout.expired` each, in one transaction.
 * Safe from several processes at once: a row is expired by one UPDATE only, and the event is unique
 * per checkout. With `publicId`, just that checkout. A paying checkout never expires here: once Pay
 * is pressed, the quote's own expiry and the payment flow take over (spec).
 */
export async function expireApiCheckouts(
  db: Database,
  now: Date,
  { publicId, limit = 500 }: { publicId?: string; limit?: number } = {},
): Promise<number> {
  return db.transaction(async (tx) => {
    const due = tx
      .select({ id: apiCheckouts.id })
      .from(apiCheckouts)
      .where(
        and(
          eq(apiCheckouts.status, 'pending'),
          lte(apiCheckouts.expiresAt, now),
          publicId === undefined
            ? undefined
            : eq(apiCheckouts.publicId, publicId),
        ),
      )
      .limit(limit);
    const expired = await tx
      .update(apiCheckouts)
      .set({ status: 'expired', decidedAt: now })
      .where(
        and(inArray(apiCheckouts.id, due), eq(apiCheckouts.status, 'pending')),
      )
      .returning({
        id: apiCheckouts.id,
        publicId: apiCheckouts.publicId,
        userId: apiCheckouts.userId,
      });
    if (expired.length > 0)
      await tx
        .insert(apiEvents)
        .values(
          expired.map((row) => ({
            id: newId(),
            publicId: publicIdOf('evt'),
            userId: row.userId,
            checkoutId: row.id,
            type: 'checkout.expired',
            objectId: row.publicId,
            createdAt: now,
          })),
        )
        .onConflictDoNothing();
    return expired.length;
  });
}

/** A live checkout, expired first if it is due. With `userId`, only that account's. */
export async function findApiCheckout(
  db: Database,
  publicId: string,
  { userId, now = new Date() }: { userId?: string; now?: Date } = {},
): Promise<ApiCheckoutRecord | null> {
  if (!API_CHECKOUT_ID.test(publicId)) return null;
  await expireApiCheckouts(db, now, { publicId });
  return readApiCheckout(db, publicId, userId);
}

/**
 * Pay's claim: the quote today's checkout service just made becomes this checkout's, once. Only a
 * pending, unexpired, unclaimed checkout is claimed; otherwise the checkout as it stands (a race's
 * winner's quote, or expired) comes back with `claimed: false`.
 */
export async function claimApiCheckout(
  db: Database,
  publicId: string,
  quoteId: string,
  now: Date,
): Promise<{ claimed: boolean; record: ApiCheckoutRecord | null }> {
  if (!API_CHECKOUT_ID.test(publicId)) return { claimed: false, record: null };
  await expireApiCheckouts(db, now, { publicId });
  const claimed = await db
    .update(apiCheckouts)
    .set({
      status: 'paying',
      quoteId,
      tipPublicId: publicIdOf('tip'),
      payStartedAt: now,
    })
    .where(
      and(
        eq(apiCheckouts.publicId, publicId),
        eq(apiCheckouts.status, 'pending'),
        isNull(apiCheckouts.quoteId),
        sql`${apiCheckouts.expiresAt} > ${now}`,
      ),
    )
    .returning({ id: apiCheckouts.id });
  return {
    claimed: claimed.length > 0,
    record: await readApiCheckout(db, publicId),
  };
}

/** No intent was made for this quote (so no tip exists for it, and none can be paid through it). */
const noIntentFor = (quoteId: string) =>
  sql`NOT EXISTS (SELECT 1 FROM ${paymentIntents} WHERE ${paymentIntents.quoteId} = ${quoteId})`;

/**
 * Gives a claim back after today's checkout service refused the intent (the hold, a closed page, an
 * address limit, an expired quote): pending again, so the supporter can press Pay again for a fresh
 * quote. Never while an intent uses the claimed quote: that tip is the checkout's, whatever happens.
 */
export async function releaseApiCheckoutClaim(
  db: Database,
  publicId: string,
  quoteId: string,
): Promise<boolean> {
  const released = await db
    .update(apiCheckouts)
    .set({
      status: 'pending',
      quoteId: null,
      tipPublicId: null,
      payStartedAt: null,
    })
    .where(
      and(
        eq(apiCheckouts.publicId, publicId),
        eq(apiCheckouts.status, 'paying'),
        eq(apiCheckouts.quoteId, quoteId),
        noIntentFor(quoteId),
      ),
    )
    .returning({ id: apiCheckouts.id });
  return released.length > 0;
}

/**
 * Claims whose Pay died before an intent was made (a crash between the quote and the intent), released
 * after 15 minutes by the public app's sweep so the checkout can be paid or expire as usual.
 */
export async function releaseStaleApiCheckoutClaims(
  db: Database,
  now: Date,
  limit = 500,
): Promise<number> {
  const released = await db
    .update(apiCheckouts)
    .set({
      status: 'pending',
      quoteId: null,
      tipPublicId: null,
      payStartedAt: null,
    })
    .where(
      inArray(
        apiCheckouts.id,
        db
          .select({ id: apiCheckouts.id })
          .from(apiCheckouts)
          .where(
            and(
              eq(apiCheckouts.status, 'paying'),
              lte(
                apiCheckouts.payStartedAt,
                new Date(now.getTime() - API_CHECKOUT_STALE_CLAIM_MS),
              ),
              sql`NOT EXISTS (SELECT 1 FROM ${paymentIntents} WHERE ${paymentIntents.quoteId} = ${apiCheckouts.quoteId})`,
            ),
          )
          .limit(limit),
      ),
    )
    .returning({ id: apiCheckouts.id });
  return released.length;
}

/**
 * The idempotency key Pay gives today's intent route: a UUIDv5 of the checkout and its claimed quote
 * (spec "Conventions": a caller's key mapped to a stable UUID). A second press replays the same tip;
 * after a released claim, the new quote gets a new key.
 */
export function apiCheckoutIntentKey(record: {
  uuid: string;
  quoteId: string | null;
}): string {
  if (!record.quoteId) throw new Error('checkout not claimed');
  return v5(`${record.uuid}:${record.quoteId}`, INTENT_KEY_NAMESPACE);
}

/**
 * The name and message the checkout's tip was made with, once Pay made one; null before. The hosted
 * page lets the supporter change the site's words before Pay (owner, 20 Dec 2026), so after it every
 * later press sends these again (the intent replays rather than conflicts) and the page shows them.
 */
export async function apiCheckoutSentWords(
  db: Database | Tx,
  record: { uuid: string; quoteId: string | null },
): Promise<{ supporterName: string | null; message: string | null } | null> {
  if (!record.quoteId) return null;
  const [row] = await db
    .select({ name: tips.payerDisplayLabel, message: tipMessages.body })
    .from(paymentIntents)
    .innerJoin(tips, eq(tips.intentId, paymentIntents.id))
    .leftJoin(tipMessages, eq(tipMessages.tipId, tips.id))
    .where(
      and(
        eq(paymentIntents.quoteId, record.quoteId),
        eq(paymentIntents.idempotencyKey, apiCheckoutIntentKey(record)),
      ),
    );
  return row ? { supporterName: row.name, message: row.message } : null;
}

/**
 * How many unpaid, unexpired checkouts a key holds, with every key in its roll chain (step 6a: a roll
 * never resets the count), under a lock on the chain until the transaction ends, so two checkouts made
 * at once can't both pass the cap (spec "Limits by plan": per key or app). Paying ones don't count:
 * they are tips under today's limits.
 */
export async function openApiCheckoutsOf(
  tx: Tx,
  keyUuid: string,
  now: Date,
): Promise<number> {
  const chain = await rollChainOf(tx, keyUuid, now);
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`api_open:${chain[0] ?? keyUuid}`}, 0))`,
  );
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(apiCheckouts)
    .where(
      and(
        inArray(apiCheckouts.keyId, chain.length ? chain : [keyUuid]),
        eq(apiCheckouts.status, 'pending'),
        sql`${apiCheckouts.expiresAt} > ${now}`,
      ),
    );
  return row?.n ?? 0;
}

/** openApiCheckoutsOf for an OAuth grant (step 8): its own count and lock, per grant. */
export async function openGrantApiCheckoutsOf(
  tx: Tx,
  grantUuid: string,
  now: Date,
): Promise<number> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`api_open_grant:${grantUuid}`}, 0))`,
  );
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(apiCheckouts)
    .where(
      and(
        eq(apiCheckouts.grantId, grantUuid),
        eq(apiCheckouts.status, 'pending'),
        sql`${apiCheckouts.expiresAt} > ${now}`,
      ),
    );
  return row?.n ?? 0;
}

/**
 * The account's live checkouts made at or after `since`, and when the oldest of them was (for
 * Retry-After). Per account, as the spec's "Checkouts created per hour (live)" row (step 6a; review of
 * #542): under a lock on the account until the transaction ends, so checkouts from two keys at once
 * can't both pass the limit.
 */
export async function apiCheckoutsMadeSince(
  tx: Tx,
  userId: string,
  since: Date,
): Promise<{ count: number; oldest: Date | null }> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`api_hour:${userId}`}, 0))`,
  );
  const [row] = await tx
    .select({
      n: sql<number>`count(*)::int`,
      oldest: sql<Date | null>`min(${apiCheckouts.createdAt})`.mapWith(
        (value: string | Date | null) =>
          value === null ? null : new Date(value),
      ),
    })
    .from(apiCheckouts)
    .where(
      and(eq(apiCheckouts.userId, userId), gte(apiCheckouts.createdAt, since)),
    );
  return { count: row?.n ?? 0, oldest: row?.oldest ?? null };
}

/**
 * The checkout's key was revoked, or was rolled out and its 24 hours ended (step 6a): its checkouts
 * take no new Pay (review of #526).
 */
export async function apiCheckoutKeyRevoked(
  db: Database | Tx,
  keyUuid: string,
  now = new Date(),
): Promise<boolean> {
  const [key] = await db
    .select({ revokedAt: apiKeys.revokedAt, expiresAt: apiKeys.expiresAt })
    .from(apiKeys)
    .where(eq(apiKeys.id, keyUuid));
  return (
    !key ||
    key.revokedAt !== null ||
    (key.expiresAt !== null && key.expiresAt <= now)
  );
}

/**
 * Card testing (spec "Abuse and security"): whether the key is paused now. Failed tips are counted
 * over the whole account's live checkouts, Pay pressed within the last hour (re-review of #542, m1: so
 * neither a roll nor revoking and making a new key gives a fresh count). At the plan's
 * `failed_payments_per_hour`, every working live key of the account is paused for 24 hours and a
 * `developer_key_paused` issue is opened for staff, once per pause. A key made later starts unpaused,
 * but its failures add to the same count. The pause ends by itself; Ops' screen to lift it early is
 * step 10.
 */
export async function cardTestingPause(
  db: Database,
  keyUuid: string,
  now: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [key] = await tx
      .select({
        publicId: apiKeys.publicId,
        userId: apiKeys.userId,
        pausedUntil: apiKeys.pausedUntil,
      })
      .from(apiKeys)
      .where(eq(apiKeys.id, keyUuid));
    if (!key) return false;
    if (key.pausedUntil && key.pausedUntil > now) return true;
    // One account's pause decided in turn.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`api_card_testing:${key.userId}`}, 0))`,
    );
    const [current] = await tx
      .select({ pausedUntil: apiKeys.pausedUntil })
      .from(apiKeys)
      .where(eq(apiKeys.id, keyUuid));
    if (current?.pausedUntil && current.pausedUntil > now) return true;
    const hourAgo = new Date(now.getTime() - HOUR_MS);
    const [failed] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(apiCheckouts)
      .innerJoin(
        paymentIntents,
        eq(paymentIntents.quoteId, apiCheckouts.quoteId),
      )
      .innerJoin(tips, eq(tips.intentId, paymentIntents.id))
      .where(
        and(
          eq(apiCheckouts.userId, key.userId),
          // Pay is pressed before the checkout's 60 minutes end, so one paid for within the last hour
          // was made within the last two: this bound lets api_checkouts_user serve the count.
          gte(apiCheckouts.createdAt, new Date(now.getTime() - 2 * HOUR_MS)),
          eq(apiCheckouts.status, 'paying'),
          gte(apiCheckouts.payStartedAt, hourAgo),
          lte(apiCheckouts.payStartedAt, now),
          eq(tips.status, 'FAILED'),
        ),
      );
    const { failed_payments_per_hour: allowed } = await developerLimits(
      tx,
      await developerPlanOf(tx, key.userId),
    );
    if ((failed?.n ?? 0) < allowed) return false;
    const until = new Date(now.getTime() + API_KEY_PAUSE_MS);
    await tx
      .update(apiKeys)
      .set({ pausedUntil: until })
      .where(
        and(
          eq(apiKeys.userId, key.userId),
          eq(apiKeys.mode, 'live'),
          isNull(apiKeys.revokedAt),
          or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
        ),
      );
    const [page] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.userId, key.userId))
      .limit(1);
    await openIssue(tx, {
      // One issue per pause.
      dedupeKey: `developer_key_paused.${key.publicId}.${until.toISOString()}`,
      kind: 'developer_key_paused',
      subject: {
        userId: key.userId,
        apiKeyId: key.publicId,
        ...(page ? { profileId: page.id } : {}),
      },
      now,
    });
    return true;
  });
}

/**
 * The receipt's "Back to <site>" link for a tip paid through a hosted checkout: the registered return
 * URL with `checkout_id=chk_…`, once the tip is final (paid, failed or cancelled). Null otherwise.
 */
export async function apiCheckoutReturnLink(
  db: Database,
  tipId: string,
): Promise<string | null> {
  return (await apiCheckoutReturnOf(db, tipId))?.link ?? null;
}

/**
 * Where a tip made through a hosted checkout goes back to: the registered return URL's host from the
 * start (the receipt says a link will appear), the address (`url`, for the payment page's way back),
 * and the receipt's link (as apiCheckoutReturnLink) only once the tip is final. Null for a tip with no checkout, or a checkout with no return URL.
 */
export async function apiCheckoutReturnOf(
  db: Database,
  tipId: string,
): Promise<{ host: string; url: string; link: string | null } | null> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      tipId,
    )
  )
    return null;
  const [row] = await db
    .select({
      publicId: apiCheckouts.publicId,
      returnUrl: apiCheckouts.returnUrl,
      tipStatus: tips.status,
    })
    .from(tips)
    .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
    .innerJoin(apiCheckouts, eq(apiCheckouts.quoteId, paymentIntents.quoteId))
    .where(eq(tips.id, tipId))
    .limit(1);
  if (!row?.returnUrl) return null;
  const url = new URL(row.returnUrl);
  url.searchParams.set('checkout_id', row.publicId);
  const final = ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(row.tipStatus);
  return {
    host: url.host,
    url: url.toString(),
    link: final ? url.toString() : null,
  };
}

/**
 * App fees at creation (step 9, plan decisions 2 and 4): a checkout's explicit `app_fee` is refused
 * with APP_FEE_UNAVAILABLE unless it was made by an OAuth grant whose person allowed a fee, for a
 * recipient TipMe collects for now, with the switch on and a cap stored; and with APP_FEE_TOO_HIGH
 * above the app's setting, the allowed fee or the cap for this tip. Pay never refuses (quotes.ts).
 */
export async function checkApiCheckoutAppFee(
  db: Database | Tx,
  input: {
    grantUuid: string | null;
    profileId: string;
    amountMinor: bigint;
    asked: AppFeeSetting;
    feesOn: boolean;
    now: Date;
  },
): Promise<void> {
  if (input.grantUuid === null || !input.feesOn)
    throw new OperationError('APP_FEE_UNAVAILABLE');
  const cap = await appFeeCapInForce(db, input.now);
  if (!cap) throw new OperationError('APP_FEE_UNAVAILABLE');
  if ((await collectionModeOf(db, input.profileId)) !== 'collect')
    throw new OperationError('APP_FEE_UNAVAILABLE');
  const [grant] = await db
    .select({ appId: oauthGrants.appId })
    .from(oauthGrants)
    .where(eq(oauthGrants.id, input.grantUuid));
  // I-3 (owner, 21 Dec 2026, option 1): only an app whose owner is on You collect charges a fee.
  if (!grant || !(await appOwnerOnCollect(db, grant.appId)))
    throw new OperationError('APP_FEE_UNAVAILABLE');
  const terms = await appFeeTermsOf(db, grant.appId, input.grantUuid);
  if (!terms || terms.allowed.kind === 'none')
    throw new OperationError('APP_FEE_UNAVAILABLE');
  const { cost } = await cardCostInForce(db, input.now);
  const priced = priceAppFee({
    tipMinor: input.amountMinor,
    setting: terms.setting,
    allowed: terms.allowed,
    asked: input.asked,
    capBps: BigInt(cap.capBps),
    processing: { payer: cap.processingPayer, rateBps: cost.rateBps },
  });
  if ('refused' in priced) throw new OperationError('APP_FEE_TOO_HIGH');
}

/**
 * Board F5 (round 4): an app's test checkout carries its fee as test money, priced as Pay's quote
 * would price it now (the app's setting or the asked fee, cut to the person's allowed fee and the
 * cap; only to a recipient TipMe collects for, with the switch on). Fixed when the checkout is made:
 * test mode has no Pay quote. An asked fee is checked first, as live (`checkApiCheckoutAppFee`).
 */
export async function testCheckoutAppFee(
  db: Database | Tx,
  input: {
    grantUuid: string;
    profileId: string;
    amountMinor: bigint;
    asked: AppFeeSetting | null;
    feesOn: boolean;
    now: Date;
  },
): Promise<bigint | null> {
  if (input.asked !== null)
    await checkApiCheckoutAppFee(db, { ...input, asked: input.asked });
  if (!input.feesOn) return null;
  if ((await collectionModeOf(db, input.profileId)) !== 'collect') return null;
  const [grant] = await db
    .select({ appId: oauthGrants.appId })
    .from(oauthGrants)
    .where(eq(oauthGrants.id, input.grantUuid));
  if (!grant) return null;
  const priced = await priceQuoteAppFee(
    db,
    {
      appId: grant.appId,
      grantId: input.grantUuid,
      asked: input.asked,
      feesOn: true,
    },
    input.amountMinor,
    input.now,
  );
  return priced ? priced.feeMinor : null;
}

/**
 * App fees (step 9, board F6): the fee TipMe's hosted page shows before Pay, priced exactly as Pay's
 * quote will price it (the app's setting or the asked fee, cut to the person's allowed fee and the
 * cap in force; only to a recipient TipMe collects for, with the switch on). Once Pay claimed a
 * quote, that quote's fee, whatever has changed since. Null for a key's checkout and with no fee.
 */
export async function hostedAppFeeOf(
  db: Database | Tx,
  record: ApiCheckoutRecord,
  i: { feesOn: boolean; now: Date },
): Promise<{ appName: string; feeMinor: bigint } | null> {
  if (record.grantUuid === null || record.appUuid === null) return null;
  if (record.status !== 'pending')
    return record.quoteAppFeeMinor !== null && record.quoteAppFeeMinor > 0n
      ? { appName: record.appName ?? '', feeMinor: record.quoteAppFeeMinor }
      : null;
  if (!i.feesOn) return null;
  if ((await collectionModeOf(db, record.profileId)) !== 'collect') return null;
  const priced = await priceQuoteAppFee(
    db,
    {
      appId: record.appUuid,
      grantId: record.grantUuid,
      asked: record.appFeeAsked,
      feesOn: true,
    },
    record.amountMinor,
    i.now,
  );
  return priced ? { appName: priced.appName, feeMinor: priced.feeMinor } : null;
}
