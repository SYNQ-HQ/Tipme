import { randomBytes } from 'node:crypto';
import {
  base62,
  type PublicPayoutStatus,
  type PublicTipStatus,
} from '@tipme/contracts';
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  apiCheckouts,
  apiKeys,
  apiPayoutIds,
  apiTipIds,
  paymentIntents,
  payouts,
  profiles,
  tipBusinessShares,
  tipLinkTags,
  tipQuotes,
  tips,
} from '../schema.js';
import { balanceIn } from './balance.js';

/*
 * Public developer API reads, live (spec 2026-12-16-public-api-design, "First public routes"; step 4).
 * The key owner's own creator page only: its paid tips, its balance and its withdrawals. Read only:
 * nothing here changes a tip, a payout or the ledger. The only writes are public ids (`tip_…`,
 * `po_…`) in their own tables, made the first time the API names a tip or payout. Live keys only:
 * nothing here names a test table.
 */

const publicIdOf = (prefix: 'tip' | 'po'): string =>
  `${prefix}_${base62(randomBytes(18)).slice(-24)}`;

export const API_TIP_ID = /^tip_[0-9A-Za-z]{24}$/;
export const API_PAYOUT_ID = /^po_[0-9A-Za-z]{24}$/;

export interface ApiPage<T> {
  items: T[];
  /** The last item's public id when there are more. */
  nextCursor: string | null;
}

/**
 * The public ids of these tips, made now for any that has none. A tip paid through a hosted checkout
 * gets the `tip_…` its checkout already shows; any other a new random one. Safe from several callers
 * at once: the first insert wins and everyone reads it back.
 */
export async function tipPublicIds(
  db: Database | Tx,
  tipIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(tipIds)];
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const read = async (wanted: string[]) => {
    for (const row of await db
      .select({ tipId: apiTipIds.tipId, publicId: apiTipIds.publicId })
      .from(apiTipIds)
      .where(inArray(apiTipIds.tipId, wanted)))
      out.set(row.tipId, row.publicId);
  };
  await read(ids);
  const missing = ids.filter((id) => !out.has(id));
  if (missing.length === 0) return out;
  const fromCheckouts = await db
    .select({ tipId: tips.id, publicId: apiCheckouts.tipPublicId })
    .from(tips)
    .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
    .innerJoin(apiCheckouts, eq(apiCheckouts.quoteId, paymentIntents.quoteId))
    .where(inArray(tips.id, missing));
  const given = new Map(
    fromCheckouts.flatMap((row) =>
      row.publicId ? [[row.tipId, row.publicId] as const] : [],
    ),
  );
  await db
    .insert(apiTipIds)
    .values(
      missing.map((tipId) => ({
        tipId,
        publicId: given.get(tipId) ?? publicIdOf('tip'),
      })),
    )
    .onConflictDoNothing({ target: apiTipIds.tipId });
  await read(missing);
  return out;
}

/** The public ids of these payouts, made now for any that has none. */
export async function payoutPublicIds(
  db: Database | Tx,
  payoutIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(payoutIds)];
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const read = async (wanted: string[]) => {
    for (const row of await db
      .select({
        payoutId: apiPayoutIds.payoutId,
        publicId: apiPayoutIds.publicId,
      })
      .from(apiPayoutIds)
      .where(inArray(apiPayoutIds.payoutId, wanted)))
      out.set(row.payoutId, row.publicId);
  };
  await read(ids);
  const missing = ids.filter((id) => !out.has(id));
  if (missing.length === 0) return out;
  await db
    .insert(apiPayoutIds)
    .values(
      missing.map((payoutId) => ({ payoutId, publicId: publicIdOf('po') })),
    )
    .onConflictDoNothing({ target: apiPayoutIds.payoutId });
  await read(missing);
  return out;
}

// --- Tips ----------------------------------------------------------------------------------------

export interface ApiTipRecord {
  /** Internal; never shown. */
  uuid: string;
  publicId: string;
  status: PublicTipStatus;
  handle: string;
  amountMinor: bigint;
  feeMinor: bigint;
  shareMinor: bigint;
  netMinor: bigint;
  /** The app's fee on top (step 9); 0 with none. */
  appFeeMinor: bigint;
  supporterName: string | null;
  /** Only when asked for; null when there is none or it is hidden or reported. */
  message: string | null;
  keyPublicId: string | null;
  checkoutPublicId: string | null;
  /** The tip link's source tag (`?src=`, public API step 7), or null. */
  tag: string | null;
  createdAt: Date;
  paidAt: Date;
}

/**
 * Refunded or charged back, from the tip's reversal postings (never shown): a refund's key starts
 * `reversal.refund.` (or `collect_refund.` for a You collect tip); any other reversal is a chargeback
 * (reversals.ts `isRefund`), which wins over a refund.
 */
const tipStatusSql = sql<PublicTipStatus>`(
  SELECT CASE
    WHEN bool_or(NOT (starts_with(lt.operation_key, 'reversal.refund.') OR starts_with(lt.operation_key, 'collect_refund.'))) THEN 'reversed'
    WHEN count(*) > 0 THEN 'refunded'
    ELSE 'paid' END
  FROM ledger_transactions lt
  WHERE lt.tip_id = ${tips.id} AND lt.operation_type = 'reversal')`;

/** The note, as the dashboard shows it: never while hidden or reported. */
const tipMessageSql = sql<string | null>`(
  SELECT m.body FROM tip_messages m
  WHERE m.tip_id = ${tips.id}
    AND NOT EXISTS (SELECT 1 FROM message_flags f WHERE f.tip_id = m.tip_id))`;

async function selectApiTips(
  db: Database | Tx,
  where: SQL | undefined,
  { withMessage, limit }: { withMessage: boolean; limit?: number },
): Promise<ApiTipRecord[]> {
  const query = db
    .select({
      uuid: tips.id,
      status: tipStatusSql,
      handle: profiles.handle,
      amountMinor: tipQuotes.tipMinor,
      quotedNetMinor: tipQuotes.recipientNetMinor,
      shareMinor: tipBusinessShares.shareMinor,
      appFeeMinor: tipQuotes.appFeeMinor,
      supporterName: tips.payerDisplayLabel,
      message: withMessage ? tipMessageSql : sql<string | null>`NULL::text`,
      keyPublicId: apiKeys.publicId,
      checkoutPublicId: apiCheckouts.publicId,
      tag: tipLinkTags.tag,
      createdAt: tips.createdAt,
      paidAt: tips.completedAt,
    })
    .from(tips)
    .innerJoin(profiles, eq(profiles.id, tips.profileId))
    .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
    .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
    .leftJoin(tipBusinessShares, eq(tipBusinessShares.tipId, tips.id))
    .leftJoin(apiCheckouts, eq(apiCheckouts.quoteId, paymentIntents.quoteId))
    .leftJoin(apiKeys, eq(apiKeys.id, apiCheckouts.keyId))
    .leftJoin(tipLinkTags, eq(tipLinkTags.tipId, tips.id))
    .where(and(eq(tips.status, 'SUCCEEDED'), where))
    .orderBy(desc(tips.createdAt), desc(tips.id));
  const rows = await (limit === undefined ? query : query.limit(limit));
  const ids = await tipPublicIds(
    db,
    rows.map((row) => row.uuid),
  );
  return rows.map(({ quotedNetMinor, shareMinor, paidAt, ...row }) => {
    const share = shareMinor ?? 0n;
    return {
      ...row,
      publicId: ids.get(row.uuid)!,
      // TipMe's fee, processing included: what the quote kept from the tip.
      feeMinor: row.amountMinor - quotedNetMinor,
      shareMinor: share,
      netMinor: quotedNetMinor - share,
      paidAt: paidAt ?? row.createdAt,
    };
  });
}

/** The tip a public id names, if it is one of the account's paid tips. */
async function apiTipUuid(
  db: Database | Tx,
  userId: string,
  publicId: string,
): Promise<string | null> {
  if (!API_TIP_ID.test(publicId)) return null;
  const [mapped] = await db
    .select({ uuid: apiTipIds.tipId })
    .from(apiTipIds)
    .where(eq(apiTipIds.publicId, publicId));
  // A hosted checkout's tip may be named before an event or read mapped it.
  const [viaCheckout] = mapped
    ? [undefined]
    : await db
        .select({ uuid: tips.id })
        .from(apiCheckouts)
        .innerJoin(
          paymentIntents,
          eq(paymentIntents.quoteId, apiCheckouts.quoteId),
        )
        .innerJoin(tips, eq(tips.intentId, paymentIntents.id))
        .where(eq(apiCheckouts.tipPublicId, publicId));
  const uuid = mapped?.uuid ?? viaCheckout?.uuid;
  if (!uuid) return null;
  const [mine] = await db
    .select({ uuid: tips.id })
    .from(tips)
    .innerJoin(profiles, eq(profiles.id, tips.profileId))
    .where(
      and(
        eq(tips.id, uuid),
        eq(profiles.userId, userId),
        eq(tips.status, 'SUCCEEDED'),
      ),
    );
  return mine?.uuid ?? null;
}

/** The account's paid tips, newest first; null when the cursor is not one of them. */
export async function listApiTips(
  db: Database | Tx,
  userId: string,
  {
    limit,
    cursor,
    withMessage,
  }: { limit: number; cursor?: string; withMessage: boolean },
): Promise<ApiPage<ApiTipRecord> | null> {
  let after: SQL | undefined;
  if (cursor !== undefined) {
    const uuid = await apiTipUuid(db, userId, cursor);
    if (!uuid) return null;
    after = sql`(${tips.createdAt}, ${tips.id}) < (SELECT created_at, id FROM ${tips} WHERE id = ${uuid})`;
  }
  const rows = await selectApiTips(
    db,
    and(eq(profiles.userId, userId), after),
    { withMessage, limit: limit + 1 },
  );
  return pageOf(rows, limit);
}

/** One of the account's paid tips by its public id. */
export async function findApiTip(
  db: Database | Tx,
  userId: string,
  publicId: string,
  { withMessage }: { withMessage: boolean },
): Promise<ApiTipRecord | null> {
  const uuid = await apiTipUuid(db, userId, publicId);
  if (!uuid) return null;
  const [tip] = await selectApiTips(
    db,
    and(eq(profiles.userId, userId), eq(tips.id, uuid)),
    { withMessage, limit: 1 },
  );
  return tip ?? null;
}

/** The account's paid tips with these ids (for event bodies). */
export async function apiTipsByIds(
  db: Database | Tx,
  userId: string,
  uuids: string[],
  { withMessage }: { withMessage: boolean },
): Promise<ApiTipRecord[]> {
  if (uuids.length === 0) return [];
  return selectApiTips(
    db,
    and(eq(profiles.userId, userId), inArray(tips.id, uuids)),
    { withMessage },
  );
}

// --- Balance -------------------------------------------------------------------------------------

export interface ApiBalance {
  availableMinor: bigint;
  waitingMinor: bigint;
  heldMinor: bigint;
}

/**
 * The account's page's balance, read as the dashboard reads it (`balanceIn`, unchanged): `waiting` is
 * what the payment partner is still confirming plus You collect money on its way (with what is still on
 * an old account they moved from); `held` is You
 * collect money kept until bank details are added plus everything the dashboard shows under On
 * hold: what a refund holds (taken back, or reserved before its transfer back is paid) and what a
 * dispute holds (G1 items 2 and 3, 18 Dec 2026), each the balance's own part, so counted once.
 * Zero without a page.
 */
export async function apiBalanceOf(
  db: Database | Tx,
  userId: string,
): Promise<ApiBalance> {
  const [page] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  if (!page) return { availableMinor: 0n, waitingMinor: 0n, heldMinor: 0n };
  const balance = await balanceIn(db, page.id);
  return {
    availableMinor: balance.availableMinor,
    waitingMinor:
      balance.confirmingMinor + balance.onItsWayMinor + balance.movingMinor,
    heldMinor:
      balance.keptMinor +
      balance.refundHeldMinor +
      balance.refundReservedMinor +
      balance.disputeHeldMinor,
  };
}

// --- Payouts -------------------------------------------------------------------------------------

export interface ApiPayoutRecord {
  /** Internal; never shown. */
  uuid: string;
  publicId: string;
  status: PublicPayoutStatus;
  amountMinor: bigint;
  /** The withdrawal fee the account paid (0 when TipMe paid it). */
  feeMinor: bigint;
  createdAt: Date;
  paidAt: Date | null;
}

const PAYOUT_STATUS: Record<string, PublicPayoutStatus> = {
  REQUESTED: 'requested',
  PROCESSING: 'processing',
  PAID: 'paid',
  FAILED: 'failed',
  REVERSED: 'reversed',
};

async function selectApiPayouts(
  db: Database | Tx,
  where: SQL | undefined,
  limit?: number,
): Promise<ApiPayoutRecord[]> {
  const query = db
    .select({
      uuid: payouts.id,
      status: payouts.status,
      amountMinor: payouts.amountMinor,
      feeMinor: payouts.userFeeMinor,
      createdAt: payouts.createdAt,
      paidAt: payouts.paidAt,
    })
    .from(payouts)
    .innerJoin(profiles, eq(profiles.id, payouts.profileId))
    .where(where)
    .orderBy(desc(payouts.createdAt), desc(payouts.id));
  const rows = await (limit === undefined ? query : query.limit(limit));
  const ids = await payoutPublicIds(
    db,
    rows.map((row) => row.uuid),
  );
  return rows.map((row) => ({
    ...row,
    publicId: ids.get(row.uuid)!,
    status: PAYOUT_STATUS[row.status] ?? 'processing',
  }));
}

/** The account's page's withdrawals, newest first; null when the cursor is not one of them. */
export async function listApiPayouts(
  db: Database | Tx,
  userId: string,
  { limit, cursor }: { limit: number; cursor?: string },
): Promise<ApiPage<ApiPayoutRecord> | null> {
  let after: SQL | undefined;
  if (cursor !== undefined) {
    if (!API_PAYOUT_ID.test(cursor)) return null;
    const [mine] = await db
      .select({ uuid: payouts.id })
      .from(apiPayoutIds)
      .innerJoin(payouts, eq(payouts.id, apiPayoutIds.payoutId))
      .innerJoin(profiles, eq(profiles.id, payouts.profileId))
      .where(
        and(eq(apiPayoutIds.publicId, cursor), eq(profiles.userId, userId)),
      );
    if (!mine) return null;
    after = sql`(${payouts.createdAt}, ${payouts.id}) < (SELECT created_at, id FROM ${payouts} WHERE id = ${mine.uuid})`;
  }
  const rows = await selectApiPayouts(
    db,
    and(eq(profiles.userId, userId), after),
    limit + 1,
  );
  return pageOf(rows, limit);
}

/** The account's withdrawals with these ids (for event bodies). */
export async function apiPayoutsByIds(
  db: Database | Tx,
  userId: string,
  uuids: string[],
): Promise<ApiPayoutRecord[]> {
  if (uuids.length === 0) return [];
  return selectApiPayouts(
    db,
    and(eq(profiles.userId, userId), inArray(payouts.id, uuids)),
  );
}

/**
 * Whether the account has a live key that still works: not revoked, and not a rolled-out key past
 * its end (who live events are recorded for).
 */
export async function hasLiveApiKey(
  db: Database | Tx,
  userId: string,
  now = new Date(),
): Promise<boolean> {
  const [key] = await db
    .select({ id: apiKeys.id })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.userId, userId),
        eq(apiKeys.mode, 'live'),
        isNull(apiKeys.revokedAt),
        or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
      ),
    )
    .limit(1);
  return key !== undefined;
}

export function pageOf<T extends { publicId: string }>(
  rows: T[],
  limit: number,
): ApiPage<T> {
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor:
      rows.length > limit ? (items[items.length - 1]?.publicId ?? null) : null,
  };
}
