import { and, eq, lt, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { apiIdempotencyKeys } from '../schema.js';
import { OperationError } from './errors.js';

/** A key is kept 24 hours (spec "Conventions"); after that it may be used again. */
export const IDEMPOTENCY_KEEP_MS = 24 * 60 * 60 * 1000;

export interface IdempotencyCaller {
  /** The API key's internal id: keys are never shared between API keys, even of one account. */
  keyId: string | null;
  /** Or the OAuth grant's (step 8), for an app's call: exactly one of the two is set. */
  grantId?: string | null;
  key: string;
  /** SHA-256 of the request (method, route, body): the same key with another request conflicts. */
  requestHash: Buffer;
  now: Date;
}

/**
 * Runs `run` once per caller and `Idempotency-Key` and stores its answer in the same transaction, so
 * a refusal (anything `run` throws) stores nothing and may be retried. A second request with the same
 * key waits on the first's row (the insert's lock), then replays its stored answer; with a different
 * request it is IDEMPOTENCY_CONFLICT. Kept per API key: a publishable key (public by design) can never
 * claim a secret key's, and test and live keys never share one.
 */
export async function withIdempotency<T>(
  db: Database,
  caller: IdempotencyCaller,
  run: (tx: Tx) => Promise<{ status: number; body: T }>,
): Promise<{ status: number; body: T; replayed: boolean }> {
  return db.transaction(async (tx) => {
    const grantId = caller.keyId === null ? (caller.grantId ?? null) : null;
    if ((caller.keyId === null) === (grantId === null))
      throw new Error(
        'idempotency caller needs exactly one of keyId and grantId',
      );
    const where = and(
      caller.keyId !== null
        ? eq(apiIdempotencyKeys.keyId, caller.keyId)
        : eq(apiIdempotencyKeys.grantId, grantId!),
      eq(apiIdempotencyKeys.key, caller.key),
    );
    // An expired key is free again.
    await tx
      .delete(apiIdempotencyKeys)
      .where(
        and(
          where,
          lt(
            apiIdempotencyKeys.createdAt,
            new Date(caller.now.getTime() - IDEMPOTENCY_KEEP_MS),
          ),
        ),
      );
    const claimed = await tx
      .insert(apiIdempotencyKeys)
      .values({
        keyId: caller.keyId,
        grantId,
        key: caller.key,
        requestHash: caller.requestHash,
        createdAt: caller.now,
      })
      .onConflictDoNothing()
      .returning({ key: apiIdempotencyKeys.key });
    if (claimed.length === 0) {
      const [stored] = await tx
        .select({
          requestHash: apiIdempotencyKeys.requestHash,
          status: apiIdempotencyKeys.responseStatus,
          body: apiIdempotencyKeys.responseBody,
        })
        .from(apiIdempotencyKeys)
        .where(where);
      if (
        !stored ||
        !stored.requestHash.equals(caller.requestHash) ||
        stored.status === null
      )
        throw new OperationError('IDEMPOTENCY_CONFLICT');
      return { status: stored.status, body: stored.body as T, replayed: true };
    }
    const answer = await run(tx);
    await tx
      .update(apiIdempotencyKeys)
      .set({
        responseStatus: answer.status,
        responseBody: sql`${JSON.stringify(answer.body)}::jsonb`,
      })
      .where(where);
    return { ...answer, replayed: false };
  });
}

/** Deletes keys older than `before`, in batches; returns how many. */
export async function purgeIdempotencyKeys(
  db: Database,
  before: Date,
  batch = 5_000,
): Promise<number> {
  let total = 0;
  for (;;) {
    const deleted = await db.execute(sql`
      DELETE FROM ${apiIdempotencyKeys} WHERE ctid IN (
        SELECT ctid FROM ${apiIdempotencyKeys} WHERE created_at < ${before} LIMIT ${batch}
      )`);
    const count = deleted.rowCount ?? 0;
    total += count;
    if (count < batch) return total;
  }
}
