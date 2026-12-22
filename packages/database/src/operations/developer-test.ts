import { randomBytes } from 'node:crypto';
import { base62, CHECKOUT_TTL_MS } from '@tipme/contracts';
import { feePolicyForPlan, planShareBps, priceTip } from '@tipme/domain';
import { and, desc, eq, gt, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  apiKeys,
  devTestCheckouts,
  devTestEvents,
  devTestTips,
  oauthApps,
  oauthGrants,
  profiles,
} from '../schema.js';
import { newId } from './ids.js';
import { planFeeRatesInForce } from './plan-fee-rates.js';
import { tipAmountsOf } from './profiles.js';

/*
 * Public developer API test mode (spec 2026-12-16-public-api-design, "Test and live isolation").
 * Everything here reads and writes the dev_test_* tables only, plus public page details and the plan
 * fee rates (settings, not money). Nothing here touches tips, intents, quotes, attempts, the ledger,
 * balances, payouts, the outbox, the payment partner or the mock provider: a test key can't reach
 * live money because no operation it calls can.
 */

/** `chk_`, `tip_`, `evt_` and 24 base62 characters (about 143 random bits). */
const publicIdOf = (prefix: 'chk' | 'tip' | 'evt'): string =>
  `${prefix}_${base62(randomBytes(18)).slice(-24)}`;

export const TEST_CHECKOUT_ID = /^chk_[0-9A-Za-z]{24}$/;

export type TestCheckoutStatus = 'pending' | 'paid' | 'failed' | 'expired';

export interface TestCheckoutRecord {
  /** Internal; never shown. */
  uuid: string;
  publicId: string;
  userId: string;
  handle: string;
  displayName: string;
  amountMinor: bigint;
  currency: string;
  supporterName: string | null;
  message: string | null;
  returnUrl: string | null;
  metadata: Record<string, string>;
  status: TestCheckoutStatus;
  expiresAt: Date;
  decidedAt: Date | null;
  createdAt: Date;
  tipPublicId: string | null;
  /** Internal: the app grant that made it (step 8), or null for a key's. */
  grantUuid: string | null;
  /** Step 9 (F5): the app's fee as test money, fixed when it was made; null with none. */
  appFeeMinor: bigint | null;
  /** The app's name, for an app's checkout; null for a key's. */
  appName: string | null;
}

export interface TestCheckoutPage {
  profileId: string;
  handle: string;
  displayName: string;
  minMinor: bigint;
  plan: 'free' | 'pro';
}

/** The account's own page with this handle, if it is live, active and public; else null. */
export async function testCheckoutPage(
  db: Database | Tx,
  userId: string,
  handleLower: string,
): Promise<TestCheckoutPage | null> {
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
    plan: page.plan === 'pro' ? 'pro' : 'free',
  };
}

export interface CreateTestCheckoutInput {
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
  /** Step 9 (F5): the app's fee as test money, priced by `testCheckoutAppFee`. */
  appFeeMinor?: bigint | null;
  now: Date;
}

export async function createTestCheckout(
  db: Database | Tx,
  input: CreateTestCheckoutInput,
): Promise<TestCheckoutRecord> {
  const publicId = publicIdOf('chk');
  await db.insert(devTestCheckouts).values({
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
    appFeeMinor:
      input.appFeeMinor && input.appFeeMinor > 0n ? input.appFeeMinor : null,
    expiresAt: new Date(input.now.getTime() + CHECKOUT_TTL_MS),
    createdAt: input.now,
  });
  const created = await readTestCheckout(db, publicId);
  if (!created) throw new Error('test checkout vanished');
  return created;
}

async function readTestCheckout(
  db: Database | Tx,
  publicId: string,
  userId?: string,
): Promise<TestCheckoutRecord | null> {
  const [record] = await selectTestCheckouts(
    db,
    and(
      eq(devTestCheckouts.publicId, publicId),
      userId === undefined ? undefined : eq(devTestCheckouts.userId, userId),
    ),
  );
  return record ?? null;
}

async function selectTestCheckouts(
  db: Database | Tx,
  where: SQL | undefined,
): Promise<TestCheckoutRecord[]> {
  const rows = await db
    .select({
      uuid: devTestCheckouts.id,
      publicId: devTestCheckouts.publicId,
      userId: devTestCheckouts.userId,
      handle: profiles.handle,
      displayName: profiles.displayName,
      amountMinor: devTestCheckouts.amountMinor,
      currency: devTestCheckouts.currency,
      supporterName: devTestCheckouts.supporterName,
      message: devTestCheckouts.message,
      returnUrl: devTestCheckouts.returnUrl,
      metadata: devTestCheckouts.metadata,
      status: devTestCheckouts.status,
      expiresAt: devTestCheckouts.expiresAt,
      decidedAt: devTestCheckouts.decidedAt,
      createdAt: devTestCheckouts.createdAt,
      tipPublicId: devTestTips.publicId,
      grantUuid: devTestCheckouts.grantId,
      appFeeMinor: devTestCheckouts.appFeeMinor,
      appName: oauthApps.name,
    })
    .from(devTestCheckouts)
    .innerJoin(profiles, eq(profiles.id, devTestCheckouts.profileId))
    .leftJoin(devTestTips, eq(devTestTips.checkoutId, devTestCheckouts.id))
    .leftJoin(oauthGrants, eq(oauthGrants.id, devTestCheckouts.grantId))
    .leftJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .where(where);
  return rows.map((row) => ({
    ...row,
    status: row.status as TestCheckoutStatus,
  }));
}

/**
 * Marks due pending checkouts expired and records one `checkout.expired` each, in one transaction.
 * Safe to run from several processes at once: a row is expired by one UPDATE only, and the event is
 * unique per checkout. With `publicId`, just that checkout (a read or a decision on it).
 */
export async function expireTestCheckouts(
  db: Database,
  now: Date,
  { publicId, limit = 500 }: { publicId?: string; limit?: number } = {},
): Promise<number> {
  return db.transaction(async (tx) => {
    const due = tx
      .select({ id: devTestCheckouts.id })
      .from(devTestCheckouts)
      .where(
        and(
          eq(devTestCheckouts.status, 'pending'),
          lte(devTestCheckouts.expiresAt, now),
          publicId === undefined
            ? undefined
            : eq(devTestCheckouts.publicId, publicId),
        ),
      )
      .limit(limit);
    const expired = await tx
      .update(devTestCheckouts)
      .set({ status: 'expired', decidedAt: now })
      .where(
        and(
          inArray(devTestCheckouts.id, due),
          eq(devTestCheckouts.status, 'pending'),
        ),
      )
      .returning({
        id: devTestCheckouts.id,
        publicId: devTestCheckouts.publicId,
        userId: devTestCheckouts.userId,
      });
    if (expired.length > 0)
      await tx
        .insert(devTestEvents)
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

/** A test checkout, expired first if it is due. With `userId`, only that account's. */
export async function findTestCheckout(
  db: Database,
  publicId: string,
  { userId, now = new Date() }: { userId?: string; now?: Date } = {},
): Promise<TestCheckoutRecord | null> {
  if (!TEST_CHECKOUT_ID.test(publicId)) return null;
  await expireTestCheckouts(db, now, { publicId });
  return readTestCheckout(db, publicId, userId);
}

/**
 * The pretend pay page's choice. First wins: only a pending, unexpired checkout is decided, so a
 * repeat, a double tap or a race returns what was decided. Pay makes the test tip (TipMe's fee at the
 * page's plan rate in force; waivers and staff deals are not simulated) and its `tip.paid` event in
 * the same transaction. Null when there is no such checkout.
 */
export async function decideTestCheckout(
  db: Database,
  publicId: string,
  outcome: 'pay' | 'fail',
  now = new Date(),
): Promise<TestCheckoutRecord | null> {
  if (!TEST_CHECKOUT_ID.test(publicId)) return null;
  await expireTestCheckouts(db, now, { publicId });
  await db.transaction(async (tx) => {
    const [decided] = await tx
      .update(devTestCheckouts)
      .set({ status: outcome === 'pay' ? 'paid' : 'failed', decidedAt: now })
      .where(
        and(
          eq(devTestCheckouts.publicId, publicId),
          eq(devTestCheckouts.status, 'pending'),
          sql`${devTestCheckouts.expiresAt} > ${now}`,
        ),
      )
      .returning({
        id: devTestCheckouts.id,
        userId: devTestCheckouts.userId,
        profileId: devTestCheckouts.profileId,
        amountMinor: devTestCheckouts.amountMinor,
      });
    if (!decided || outcome !== 'pay') return;
    const [page] = await tx
      .select({ plan: profiles.plan })
      .from(profiles)
      .where(eq(profiles.id, decided.profileId));
    const plan = page?.plan === 'pro' ? 'pro' : 'free';
    const rates = await planFeeRatesInForce(tx, now);
    const policy = feePolicyForPlan(plan, rates);
    const { bps } = planShareBps(plan, null, rates);
    // The amount was checked against the page's minimum when the checkout was made, so a page that
    // later raised its own still prices here: only the policy's floor applies now.
    const price = priceTip(decided.amountMinor, policy, { shareBps: bps });
    const tipPublicId = publicIdOf('tip');
    await tx.insert(devTestTips).values({
      id: newId(),
      publicId: tipPublicId,
      checkoutId: decided.id,
      userId: decided.userId,
      profileId: decided.profileId,
      tipMinor: price.tipMinor,
      // TipMe's whole share, processing included: what the recipient does not receive.
      feeMinor: price.tipMinor - price.recipientNetMinor,
      netMinor: price.recipientNetMinor,
      currency: 'NGN',
      createdAt: now,
    });
    await tx
      .insert(devTestEvents)
      .values({
        id: newId(),
        publicId: publicIdOf('evt'),
        userId: decided.userId,
        checkoutId: decided.id,
        type: 'tip.paid',
        objectId: tipPublicId,
        createdAt: now,
      })
      .onConflictDoNothing();
    // Step 4: the checkout's own event, as a live checkout's tip records `checkout.paid` too.
    await tx
      .insert(devTestEvents)
      .values({
        id: newId(),
        publicId: publicIdOf('evt'),
        userId: decided.userId,
        checkoutId: decided.id,
        type: 'checkout.paid',
        objectId: publicId,
        createdAt: now,
      })
      .onConflictDoNothing();
  });
  return readTestCheckout(db, publicId);
}

/**
 * Deletes test checkouts made before `before` (30 days), in batches; their tips and events go with
 * them (ON DELETE CASCADE), so an event recorded after its checkout never outlives it. Returns how
 * many checkouts.
 */
export async function purgeDeveloperTestData(
  db: Database,
  before: Date,
  batch = 5_000,
): Promise<number> {
  let total = 0;
  for (;;) {
    const deleted = await db.execute(sql`
      DELETE FROM ${devTestCheckouts} WHERE id IN (
        SELECT id FROM ${devTestCheckouts} WHERE created_at < ${before} LIMIT ${batch}
      )`);
    const count = deleted.rowCount ?? 0;
    total += count;
    if (count < batch) return total;
  }
}

/**
 * How many unpaid, unexpired checkouts a key holds, under a lock on that key until the transaction
 * ends, so two checkouts made at once can't both pass the cap (spec "Limits by plan").
 */
export async function openTestCheckoutsOf(
  tx: Tx,
  keyUuid: string,
  now: Date,
): Promise<number> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`dev_test_open:${keyUuid}`}, 0))`,
  );
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(devTestCheckouts)
    .where(
      and(
        eq(devTestCheckouts.keyId, keyUuid),
        eq(devTestCheckouts.status, 'pending'),
        sql`${devTestCheckouts.expiresAt} > ${now}`,
      ),
    );
  return row?.n ?? 0;
}

/** openTestCheckoutsOf for an OAuth grant (step 8): its own count and lock, per grant. */
export async function openGrantTestCheckoutsOf(
  tx: Tx,
  grantUuid: string,
  now: Date,
): Promise<number> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`dev_test_open_grant:${grantUuid}`}, 0))`,
  );
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(devTestCheckouts)
    .where(
      and(
        eq(devTestCheckouts.grantId, grantUuid),
        eq(devTestCheckouts.status, 'pending'),
        sql`${devTestCheckouts.expiresAt} > ${now}`,
      ),
    );
  return row?.n ?? 0;
}

/*
 * Step 4 (reads): a test key's tips, balance and events, from the test tables only. Lists are newest
 * first and page by the last item's public id; a cursor that names nothing of this account's is
 * refused (null), never read as "from the start".
 */

export interface TestTipRecord {
  publicId: string;
  handle: string;
  amountMinor: bigint;
  feeMinor: bigint;
  netMinor: bigint;
  supporterName: string | null;
  /** The checkout's message; read only when asked for. */
  message: string | null;
  /** Null for a checkout an OAuth grant made (step 8). */
  keyPublicId: string | null;
  checkoutPublicId: string;
  /** Step 9 (F5): the app's fee on its checkout, as test money; null with none. */
  appFeeMinor: bigint | null;
  createdAt: Date;
}

export interface TestPage<T> {
  items: T[];
  /** The last item's public id when there are more. */
  nextCursor: string | null;
}

async function selectTestTips(
  db: Database | Tx,
  where: SQL | undefined,
  { withMessage, limit }: { withMessage: boolean; limit?: number },
): Promise<TestTipRecord[]> {
  const query = db
    .select({
      publicId: devTestTips.publicId,
      handle: profiles.handle,
      amountMinor: devTestTips.tipMinor,
      feeMinor: devTestTips.feeMinor,
      netMinor: devTestTips.netMinor,
      supporterName: devTestCheckouts.supporterName,
      message: withMessage
        ? devTestCheckouts.message
        : sql<string | null>`NULL::text`,
      keyPublicId: apiKeys.publicId,
      checkoutPublicId: devTestCheckouts.publicId,
      appFeeMinor: devTestCheckouts.appFeeMinor,
      createdAt: devTestTips.createdAt,
    })
    .from(devTestTips)
    .innerJoin(
      devTestCheckouts,
      eq(devTestCheckouts.id, devTestTips.checkoutId),
    )
    .innerJoin(profiles, eq(profiles.id, devTestTips.profileId))
    // A left join (step 8): a checkout an OAuth grant made has no key.
    .leftJoin(apiKeys, eq(apiKeys.id, devTestCheckouts.keyId))
    .where(where)
    .orderBy(desc(devTestTips.createdAt), desc(devTestTips.id));
  return limit === undefined ? query : query.limit(limit);
}

/** The account's test tips, newest first; null when the cursor is not one of its tips. */
export async function listTestTips(
  db: Database | Tx,
  userId: string,
  {
    limit,
    cursor,
    withMessage,
  }: { limit: number; cursor?: string; withMessage: boolean },
): Promise<TestPage<TestTipRecord> | null> {
  if (cursor !== undefined) {
    const [known] = await db
      .select({ id: devTestTips.id })
      .from(devTestTips)
      .where(
        and(eq(devTestTips.publicId, cursor), eq(devTestTips.userId, userId)),
      );
    if (!known) return null;
  }
  const rows = await selectTestTips(
    db,
    and(
      eq(devTestTips.userId, userId),
      cursor === undefined
        ? undefined
        : sql`(${devTestTips.createdAt}, ${devTestTips.id}) < (SELECT created_at, id FROM ${devTestTips} WHERE public_id = ${cursor})`,
    ),
    { withMessage, limit: limit + 1 },
  );
  return pageOf(rows, limit);
}

/** One of the account's test tips by its public id. */
export async function findTestTip(
  db: Database | Tx,
  userId: string,
  publicId: string,
  { withMessage }: { withMessage: boolean },
): Promise<TestTipRecord | null> {
  const [tip] = await selectTestTips(
    db,
    and(eq(devTestTips.userId, userId), eq(devTestTips.publicId, publicId)),
    { withMessage, limit: 1 },
  );
  return tip ?? null;
}

/** The account's test tips with these public ids (for event bodies). */
export async function testTipsByPublicIds(
  db: Database | Tx,
  userId: string,
  publicIds: string[],
  { withMessage }: { withMessage: boolean },
): Promise<TestTipRecord[]> {
  if (publicIds.length === 0) return [];
  return selectTestTips(
    db,
    and(
      eq(devTestTips.userId, userId),
      inArray(devTestTips.publicId, publicIds),
    ),
    { withMessage },
  );
}

/** The account's test checkouts with these public ids (for event bodies). Never expires one here. */
export async function testCheckoutsByPublicIds(
  db: Database | Tx,
  userId: string,
  publicIds: string[],
): Promise<TestCheckoutRecord[]> {
  if (publicIds.length === 0) return [];
  return selectTestCheckouts(
    db,
    and(
      eq(devTestCheckouts.userId, userId),
      inArray(devTestCheckouts.publicId, publicIds),
    ),
  );
}

/** A test balance: what the account's test tips (kept 30 days) would have given it. */
export async function testAvailableMinor(
  db: Database | Tx,
  userId: string,
): Promise<bigint> {
  const [row] = await db
    .select({
      net: sql<string>`COALESCE(SUM(${devTestTips.netMinor}), 0)::text`,
    })
    .from(devTestTips)
    .where(eq(devTestTips.userId, userId));
  return BigInt(row?.net ?? '0');
}

export interface TestEventRecord {
  publicId: string;
  type: string;
  objectId: string;
  createdAt: Date;
}

const testEventColumns = {
  publicId: devTestEvents.publicId,
  type: devTestEvents.type,
  objectId: devTestEvents.objectId,
  createdAt: devTestEvents.createdAt,
};

/**
 * The account's test events of these types since `since`, newest first; null when the cursor is not
 * one of them.
 */
export async function listTestEvents(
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
): Promise<TestPage<TestEventRecord> | null> {
  if (types.length === 0)
    return cursor === undefined ? pageOf([], limit) : null;
  const mine = and(
    eq(devTestEvents.userId, userId),
    inArray(devTestEvents.type, types),
    gt(devTestEvents.createdAt, since),
    testCheckoutsOf(checkoutsOfGrant),
  );
  if (cursor !== undefined) {
    const [known] = await db
      .select({ id: devTestEvents.id })
      .from(devTestEvents)
      .where(and(mine, eq(devTestEvents.publicId, cursor)));
    if (!known) return null;
  }
  const rows = await db
    .select(testEventColumns)
    .from(devTestEvents)
    .where(
      and(
        mine,
        cursor === undefined
          ? undefined
          : sql`(${devTestEvents.createdAt}, ${devTestEvents.id}) < (SELECT created_at, id FROM ${devTestEvents} WHERE public_id = ${cursor})`,
      ),
    )
    .orderBy(desc(devTestEvents.createdAt), desc(devTestEvents.id))
    .limit(limit + 1);
  return pageOf(rows, limit);
}

/** As api-events.ts liveCheckoutsOf, on the test tables (fix round 1, M-2). */
const testCheckoutsOf = (grantUuid: string | undefined) =>
  grantUuid === undefined
    ? undefined
    : sql`(${devTestEvents.type} NOT LIKE 'checkout.%' OR EXISTS (
        SELECT 1 FROM ${devTestCheckouts} c WHERE c.id = ${devTestEvents.checkoutId} AND c.grant_id = ${grantUuid}))`;

/** One of the account's test events of these types since `since`. */
export async function findTestEvent(
  db: Database | Tx,
  userId: string,
  publicId: string,
  {
    types,
    since,
    checkoutsOfGrant,
  }: { types: string[]; since: Date; checkoutsOfGrant?: string },
): Promise<TestEventRecord | null> {
  if (types.length === 0) return null;
  const [event] = await db
    .select(testEventColumns)
    .from(devTestEvents)
    .where(
      and(
        eq(devTestEvents.userId, userId),
        eq(devTestEvents.publicId, publicId),
        inArray(devTestEvents.type, types),
        gt(devTestEvents.createdAt, since),
        testCheckoutsOf(checkoutsOfGrant),
      ),
    );
  return event ?? null;
}

function pageOf<T extends { publicId: string }>(
  rows: T[],
  limit: number,
): TestPage<T> {
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor:
      rows.length > limit ? (items[items.length - 1]?.publicId ?? null) : null,
  };
}

/** Whether the account ever paid one of its test checkouts (board D1's third step; step 6a). */
export async function hasPaidTestCheckout(
  db: Database,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: devTestCheckouts.id })
    .from(devTestCheckouts)
    .where(
      and(
        eq(devTestCheckouts.userId, userId),
        eq(devTestCheckouts.status, 'paid'),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Step 8: the open test checkouts these OAuth grants made expire now (a revoked or suspended app),
 * each with its test `checkout.expired`. Paid ones stay.
 */
export async function expireGrantTestCheckouts(
  tx: Tx,
  grantIds: string[],
  now: Date,
): Promise<void> {
  if (grantIds.length === 0) return;
  const expired = await tx
    .update(devTestCheckouts)
    .set({ status: 'expired', decidedAt: now })
    .where(
      and(
        inArray(devTestCheckouts.grantId, grantIds),
        eq(devTestCheckouts.status, 'pending'),
      ),
    )
    .returning({
      id: devTestCheckouts.id,
      publicId: devTestCheckouts.publicId,
      userId: devTestCheckouts.userId,
    });
  if (expired.length > 0)
    await tx
      .insert(devTestEvents)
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
}

/** Step 8: which OAuth grant made each of these test checkouts (null: a key did), by public id. */
export async function testCheckoutGrants(
  tx: Tx,
  publicIds: string[],
): Promise<Map<string, string | null>> {
  if (publicIds.length === 0) return new Map();
  const rows = await tx
    .select({
      publicId: devTestCheckouts.publicId,
      grantId: devTestCheckouts.grantId,
    })
    .from(devTestCheckouts)
    .where(inArray(devTestCheckouts.publicId, publicIds));
  return new Map(rows.map((row) => [row.publicId, row.grantId]));
}

/**
 * Step 10 (Ops → Developers' overview in test mode): the test checkouts these keys made in a window,
 * and how many were marked paid. Counts only: no checkout, page or person is read.
 */
export async function testCheckoutCountsByKey(
  db: Database | Tx,
  keyIds: string[],
  from: Date,
  to: Date,
): Promise<{ keyId: string | null; made: number; paid: number }[]> {
  if (keyIds.length === 0) return [];
  return db
    .select({
      keyId: devTestCheckouts.keyId,
      made: sql<number>`count(*)::int`,
      paid: sql<number>`(count(*) FILTER (WHERE ${devTestCheckouts.status} = 'paid'))::int`,
    })
    .from(devTestCheckouts)
    .where(
      and(
        inArray(devTestCheckouts.keyId, keyIds),
        gt(devTestCheckouts.createdAt, from),
        lte(devTestCheckouts.createdAt, to),
      ),
    )
    .groupBy(devTestCheckouts.keyId);
}
