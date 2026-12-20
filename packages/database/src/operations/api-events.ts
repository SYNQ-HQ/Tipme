import { randomBytes } from 'node:crypto';
import { base62, type PublicApiEventType } from '@tipme/contracts';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  apiCheckouts,
  apiEvents,
  oauthGrants,
  paymentIntents,
  payouts,
  profiles,
  tips,
} from '../schema.js';
import {
  hasLiveApiKey,
  pageOf,
  payoutPublicIds,
  tipPublicIds,
  type ApiPage,
} from './api-reads.js';
import { newId } from './ids.js';

/*
 * The public API's live event catalogue (spec 2026-12-16-public-api-design, "Webhooks"; step 4).
 * Events are recorded where today's code makes a money state final, in that same transaction, and
 * read by `GET /v1/events`; step 5 delivers them. A row holds the type, the object's public id and a
 * link to the object, never a body: the body is the object as it stands when read or sent.
 *
 *   tip.paid, checkout.paid  a tip moved to SUCCEEDED on the payment partner's verified event
 *                            (provider-events.ts); checkout.paid when it came through a hosted checkout
 *   tip.refunded             a refund's reversal was posted (reversals.ts, tip-refunds.ts)
 *   tip.reversed             a chargeback's reversal was posted (reversals.ts, disputes.ts)
 *   payout.paid              a payout moved to PAID on the partner's verified event (payouts.ts)
 *   payout.failed            a payout's failure was made final and its money released (payouts.ts)
 *   checkout.expired         a hosted checkout expired unpaid (api-checkouts.ts, step 3)
 *
 * Recording never fails the money work it follows: it runs in a savepoint, and any error in it is
 * rolled back to that savepoint and logged (type, object id and database error code only). One of each type per object (unique type and object id),
 * so a repeat of the same partner event, or a second partial refund, records nothing new.
 */

const eventIdOf = (): string => `evt_${base62(randomBytes(18)).slice(-24)}`;

export const API_EVENT_ID = /^evt_[0-9A-Za-z]{24}$/;

/** Live events are kept, and shown, for 30 days (spec "First public routes"). */
export const API_EVENT_DAYS = 30;

/** A database error's code (Postgres SQLSTATE), also when the driver wraps it; never its message. */
function errorCodeOf(error: unknown): string | undefined {
  for (let e = error, depth = 0; e && depth < 3; depth += 1) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * Runs `work` in a savepoint of the caller's transaction. If it fails, nothing of it is kept, the
 * money work goes on, and the loss is logged with the event type, the object's internal id and the
 * error code: no message, so no personal data. False when nothing was recorded.
 */
async function safely(
  tx: Tx,
  event: { type: string; objectId: string },
  work: (savepoint: Tx) => Promise<boolean>,
): Promise<boolean> {
  try {
    return await tx.transaction(work);
  } catch (error) {
    console.warn('[api-events] not recorded', {
      type: event.type,
      objectId: event.objectId,
      code: errorCodeOf(error),
    });
    return false;
  }
}

/**
 * Who live events are recorded for: an account with a working live key, or (step 8, fix round 1) one
 * that connected an app to its live account (an active live grant), so the app's webhooks get them.
 */
async function usesLiveApi(tx: Tx, userId: string): Promise<boolean> {
  if (await hasLiveApiKey(tx, userId)) return true;
  const [grant] = await tx
    .select({ id: oauthGrants.id })
    .from(oauthGrants)
    .where(
      and(
        eq(oauthGrants.userId, userId),
        eq(oauthGrants.mode, 'live'),
        isNull(oauthGrants.revokedAt),
      ),
    )
    .limit(1);
  return grant !== undefined;
}

/**
 * Records a tip's event for its page's account, when that account uses the live API (an unrevoked
 * live key) or the tip came through a hosted checkout. A paid tip from a checkout records
 * `checkout.paid` too. Call it after the tip's money state is final, in the same transaction.
 */
export function recordTipEvent(
  tx: Tx,
  input: {
    tipId: string;
    type: 'tip.paid' | 'tip.refunded' | 'tip.reversed';
    now?: Date;
  },
): Promise<boolean> {
  return safely(tx, { type: input.type, objectId: input.tipId }, async (sp) => {
    const now = input.now ?? new Date();
    const [tip] = await sp
      .select({
        userId: profiles.userId,
        checkoutId: apiCheckouts.id,
        checkoutPublicId: apiCheckouts.publicId,
        checkoutUserId: apiCheckouts.userId,
      })
      .from(tips)
      .innerJoin(profiles, eq(profiles.id, tips.profileId))
      .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
      .leftJoin(apiCheckouts, eq(apiCheckouts.quoteId, paymentIntents.quoteId))
      .where(eq(tips.id, input.tipId));
    if (!tip?.userId) return false;
    if (!tip.checkoutId && !(await usesLiveApi(sp, tip.userId))) return false;
    const publicId = (await tipPublicIds(sp, [input.tipId])).get(input.tipId);
    if (!publicId) return false;
    await sp
      .insert(apiEvents)
      .values({
        id: newId(),
        publicId: eventIdOf(),
        userId: tip.userId,
        tipId: input.tipId,
        type: input.type,
        objectId: publicId,
        createdAt: now,
      })
      .onConflictDoNothing();
    if (
      input.type === 'tip.paid' &&
      tip.checkoutId &&
      tip.checkoutPublicId &&
      tip.checkoutUserId
    )
      await sp
        .insert(apiEvents)
        .values({
          id: newId(),
          publicId: eventIdOf(),
          userId: tip.checkoutUserId,
          checkoutId: tip.checkoutId,
          type: 'checkout.paid',
          objectId: tip.checkoutPublicId,
          createdAt: now,
        })
        .onConflictDoNothing();
    return true;
  });
}

/**
 * Records a person's payout event, when their account uses the live API. A business's or an
 * organisation's payout records nothing (not in the v1 API). Call it after the payout's state is
 * final, in the same transaction.
 */
export function recordPayoutEvent(
  tx: Tx,
  input: {
    payoutId: string;
    type: 'payout.paid' | 'payout.failed';
    now?: Date;
  },
): Promise<boolean> {
  return safely(
    tx,
    { type: input.type, objectId: input.payoutId },
    async (sp) => {
      const [payout] = await sp
        .select({ userId: profiles.userId })
        .from(payouts)
        .innerJoin(profiles, eq(profiles.id, payouts.profileId))
        .where(eq(payouts.id, input.payoutId));
      if (!payout?.userId || !(await usesLiveApi(sp, payout.userId)))
        return false;
      const publicId = (await payoutPublicIds(sp, [input.payoutId])).get(
        input.payoutId,
      );
      if (!publicId) return false;
      await sp
        .insert(apiEvents)
        .values({
          id: newId(),
          publicId: eventIdOf(),
          userId: payout.userId,
          payoutId: input.payoutId,
          type: input.type,
          objectId: publicId,
          createdAt: input.now ?? new Date(),
        })
        .onConflictDoNothing();
      return true;
    },
  );
}

export interface ApiEventRecord {
  /** Internal; never shown. */
  uuid: string;
  publicId: string;
  type: PublicApiEventType;
  objectId: string;
  /** Internal links to the object; never shown. */
  checkoutId: string | null;
  tipId: string | null;
  payoutId: string | null;
  createdAt: Date;
}

const eventColumns = {
  uuid: apiEvents.id,
  publicId: apiEvents.publicId,
  type: sql<PublicApiEventType>`${apiEvents.type}`,
  objectId: apiEvents.objectId,
  checkoutId: apiEvents.checkoutId,
  tipId: apiEvents.tipId,
  payoutId: apiEvents.payoutId,
  createdAt: apiEvents.createdAt,
};

/**
 * The account's live events of these types since `since`, newest first; null when the cursor is not
 * one of them.
 */
export async function listApiEvents(
  db: Database | Tx,
  userId: string,
  {
    types,
    since,
    limit,
    cursor,
    checkoutsOfGrant,
  }: {
    types: string[];
    since: Date;
    limit: number;
    cursor?: string;
    /** An app's call (fix round 1, M-2): checkout events only for checkouts its grant made. */
    checkoutsOfGrant?: string;
  },
): Promise<ApiPage<ApiEventRecord> | null> {
  if (types.length === 0)
    return cursor === undefined ? pageOf([], limit) : null;
  const mine = and(
    eq(apiEvents.userId, userId),
    inArray(apiEvents.type, types),
    gt(apiEvents.createdAt, since),
    liveCheckoutsOf(checkoutsOfGrant),
  );
  if (cursor !== undefined) {
    if (!API_EVENT_ID.test(cursor)) return null;
    const [known] = await db
      .select({ id: apiEvents.id })
      .from(apiEvents)
      .where(and(mine, eq(apiEvents.publicId, cursor)));
    if (!known) return null;
  }
  const rows = await db
    .select(eventColumns)
    .from(apiEvents)
    .where(
      and(
        mine,
        cursor === undefined
          ? undefined
          : sql`(${apiEvents.createdAt}, ${apiEvents.id}) < (SELECT created_at, id FROM ${apiEvents} WHERE public_id = ${cursor})`,
      ),
    )
    .orderBy(desc(apiEvents.createdAt), desc(apiEvents.id))
    .limit(limit + 1);
  return pageOf(rows, limit);
}

/**
 * For an app's call (fix round 1, M-2): checkout events only about checkouts its grant made, as its
 * webhooks (decision 16). Tip and payout events are the account's, read by scope as for a key.
 */
const liveCheckoutsOf = (grantUuid: string | undefined) =>
  grantUuid === undefined
    ? undefined
    : sql`(${apiEvents.type} NOT LIKE 'checkout.%' OR EXISTS (
        SELECT 1 FROM ${apiCheckouts} c WHERE c.id = ${apiEvents.checkoutId} AND c.grant_id = ${grantUuid}))`;

/** One of the account's live events of these types since `since`. */
export async function findApiEvent(
  db: Database | Tx,
  userId: string,
  publicId: string,
  {
    types,
    since,
    checkoutsOfGrant,
  }: { types: string[]; since: Date; checkoutsOfGrant?: string },
): Promise<ApiEventRecord | null> {
  if (types.length === 0 || !API_EVENT_ID.test(publicId)) return null;
  const [event] = await db
    .select(eventColumns)
    .from(apiEvents)
    .where(
      and(
        eq(apiEvents.userId, userId),
        eq(apiEvents.publicId, publicId),
        inArray(apiEvents.type, types),
        gt(apiEvents.createdAt, since),
        liveCheckoutsOf(checkoutsOfGrant),
      ),
    );
  return event ?? null;
}

/**
 * Deletes live events made before `before` (30 days), in batches. Returns how many. Only events the
 * webhook job has already fanned out (step 5), so a stuck fan-out never loses one before delivery.
 */
export async function purgeApiEvents(
  db: Database,
  before: Date,
  batch = 5_000,
): Promise<number> {
  let total = 0;
  for (;;) {
    const deleted = await db.execute(sql`
      DELETE FROM ${apiEvents} WHERE id IN (
        SELECT id FROM ${apiEvents}
        WHERE created_at < ${before} AND fanned_out_at IS NOT NULL
        LIMIT ${batch}
      )`);
    const count = deleted.rowCount ?? 0;
    total += count;
    if (count < batch) return total;
  }
}
