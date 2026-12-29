import { createHash } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  ledgerTransactions,
  paymentIntents,
  payoutItems,
  payouts,
  profiles,
  tipBusinessShares,
  tipQuotes,
  tips,
} from '../schema.js';
import {
  collectWithdrawalRoom,
  refuseOverCollectLimits,
} from './collect-guards.js';
import { guarded, OperationError } from './errors.js';
import { activeTraceId, newId } from './ids.js';
import { recordTransition } from './transitions.js';

export interface PayoutResult {
  payoutId: string;
  amountMinor: bigint;
  currency: string;
  replayed: boolean;
}

/**
 * For local tests and the pretend payment script only: people withdraw with `requestWithdrawal`,
 * which checks holds, limits and the PIN. Not exported from the package's index.
 *
 * Requests a payout of the recipient's net for succeeded tips. Each tip can be in only one active
 * payout (partial unique index); the idempotency key makes retries return the original payout.
 */
export async function createPayout(
  db: Database,
  input: {
    profileId: string;
    tipIds: string[];
    idempotencyKey: string;
    traceId?: string | null;
  },
): Promise<PayoutResult> {
  const traceId = input.traceId ?? activeTraceId();
  const ids = [...new Set(input.tipIds)].sort();
  // A reused key must describe the same request (same recipient, same tips) to replay.
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([input.profileId, ids]))
    .digest('hex');
  return guarded(() =>
    db.transaction(async (tx) => {
      const replay = async (): Promise<PayoutResult | null> => {
        const [existing] = await tx
          .select()
          .from(payouts)
          .where(eq(payouts.idempotencyKey, input.idempotencyKey));
        if (!existing) return null;
        if (existing.requestFingerprint !== fingerprint)
          throw new OperationError('IDEMPOTENCY_CONFLICT');
        return {
          payoutId: existing.id,
          amountMinor: existing.amountMinor,
          currency: existing.currency,
          replayed: true,
        };
      };
      const earlier = await replay();
      if (earlier) return earlier;

      if (ids.length === 0) throw new OperationError('TIP_NOT_PAYABLE');
      const rows = await tx
        .select({
          id: tips.id,
          profileId: tips.profileId,
          status: tips.status,
          currency: tips.currency,
          net: tipQuotes.recipientNetMinor,
          // Business release 2: the business's share of the net is never the person's to withdraw.
          share: tipBusinessShares.shareMinor,
          // ...and a tip a refund or chargeback took back (in part) is not paid out tip by tip.
          reversed: sql<boolean>`EXISTS (SELECT 1 FROM ledger_transactions r
            WHERE r.tip_id = ${tips.id} AND r.operation_type = 'reversal')`,
          // You collect: read with the tips, so a direct recipient's payout asks nothing more.
          collecting: sql<boolean>`${profiles.collectionMode} IS NOT DISTINCT FROM 'collect'`,
        })
        .from(tips)
        .innerJoin(profiles, eq(profiles.id, tips.profileId))
        .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
        .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
        .leftJoin(tipBusinessShares, eq(tipBusinessShares.tipId, tips.id))
        .where(inArray(tips.id, ids))
        .for('update', { of: tips });
      // The same request may have committed while this one waited for the tips' locks.
      const afterLock = await replay();
      if (afterLock) return afterLock;
      // A reversal holds the tip's lock until it commits, and the locked read above saw the
      // reversals as they were when it began: read them again now (R2-A review finding 4).
      const reversedNow = await tx
        .select({ tipId: ledgerTransactions.tipId })
        .from(ledgerTransactions)
        .where(
          and(
            inArray(ledgerTransactions.tipId, ids),
            eq(ledgerTransactions.operationType, 'reversal'),
          ),
        )
        .limit(1);
      if (reversedNow.length > 0) throw new OperationError('TIP_NOT_PAYABLE');
      const claimed = await tx
        .select({ tipId: payoutItems.tipId })
        .from(payoutItems)
        .where(
          and(inArray(payoutItems.tipId, ids), eq(payoutItems.active, true)),
        );
      if (
        rows.length !== ids.length ||
        claimed.length > 0 ||
        rows.some(
          (row) =>
            row.profileId !== input.profileId ||
            row.status !== 'SUCCEEDED' ||
            row.reversed,
        )
      ) {
        throw new OperationError('TIP_NOT_PAYABLE');
      }
      const currencies = new Set(rows.map((row) => row.currency));
      const [currency] = currencies;
      if (currencies.size !== 1 || !currency)
        throw new OperationError('CURRENCY_MISMATCH');
      const amountMinor = rows.reduce(
        (sum, row) => sum + row.net - (row.share ?? 0n),
        0n,
      );
      // You collect (Task 12, spec §8): the same new-account limits as a withdrawal request.
      if (rows.some((row) => row.collecting))
        refuseOverCollectLimits(
          amountMinor,
          await collectWithdrawalRoom(tx, input.profileId, new Date()),
        );

      const payoutId = newId();
      const inserted = await tx
        .insert(payouts)
        .values({
          id: payoutId,
          profileId: input.profileId,
          currency,
          amountMinor,
          status: 'REQUESTED',
          idempotencyKey: input.idempotencyKey,
          requestFingerprint: fingerprint,
        })
        .onConflictDoNothing({ target: payouts.idempotencyKey })
        .returning({ id: payouts.id });
      if (inserted.length === 0) {
        const raced = await replay();
        if (raced) return raced;
        throw new OperationError('IDEMPOTENCY_CONFLICT');
      }
      await tx
        .insert(payoutItems)
        .values(ids.map((tipId) => ({ payoutId, tipId })));
      await recordTransition(tx, {
        entityType: 'payout',
        entityId: payoutId,
        fromStatus: null,
        toStatus: 'REQUESTED',
        cause: 'system',
        traceId,
      });
      return { payoutId, amountMinor, currency, replayed: false };
    }),
  );
}
