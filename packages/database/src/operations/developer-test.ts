import { randomBytes } from 'node:crypto';
import { base62, CHECKOUT_TTL_MS } from '@tipme/contracts';
import { feePolicyForPlan, planShareBps, priceTip } from '@tipme/domain';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  devTestCheckouts,
  devTestEvents,
  devTestTips,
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
  keyUuid: string;
  profileId: string;
  amountMinor: bigint;
  supporterName: string | null;
  message: string | null;
  returnUrl: string | null;
  metadata: Record<string, string>;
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
    profileId: input.profileId,
    amountMinor: input.amountMinor,
    currency: 'NGN',
    supporterName: input.supporterName,
    message: input.message,
    returnUrl: input.returnUrl,
    metadata: input.metadata,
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
  const [row] = await db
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
    })
    .from(devTestCheckouts)
    .innerJoin(profiles, eq(profiles.id, devTestCheckouts.profileId))
    .leftJoin(devTestTips, eq(devTestTips.checkoutId, devTestCheckouts.id))
    .where(
      and(
        eq(devTestCheckouts.publicId, publicId),
        userId === undefined ? undefined : eq(devTestCheckouts.userId, userId),
      ),
    )
    .limit(1);
  if (!row) return null;
  return { ...row, status: row.status as TestCheckoutStatus };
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
