import { canTransition, TIP_TRANSITIONS } from '@tipme/domain';
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { paymentAttempts, paymentIntents, tipQuotes, tips } from '../schema.js';
import { markAttemptInitiated } from './attempts.js';
import { guarded } from './errors.js';
import { activeTraceId } from './ids.js';
import { recordProviderEvent } from './provider-events.js';
import { quotedShare, type TransactionVerifier } from './reconcile.js';
import { recordTransition } from './transitions.js';

const EXPIRABLE = ['CREATED', 'INITIATED'] as const;

/**
 * How long after its quote ended an opened tip the provider still calls unpaid may yet be paid. A
 * page can open up to 15 minutes after the quote (until this job cancels the tip) and takes payment
 * for 30 (the adapter's limit); the rest is for the provider's own clock and a slow transfer.
 */
export const PAGE_MAY_BE_OPEN_MS = 60 * 60_000;

/** Most address keys one expiry run clears. */
export const ADDRESS_KEY_SWEEP_LIMIT = 500;

/** Reconciliation's verifier, plus a lookup by TipMe's own attempt id (the merchant reference). */
export interface PaymentLookup extends TransactionVerifier {
  name: string;
  /** Absent, or true: findPayment can answer. */
  capabilities?: { lookupByOperationReference: boolean };
  findPayment(attemptId: string): Promise<{ providerReference: string } | null>;
}

/**
 * Cancels tips that were never paid: attempts still CREATED/INITIATED whose quote expired more
 * than `graceMs` ago. The provider is always asked first, so a tip that was in fact paid is
 * recorded as paid (verified evidence), never cancelled. One it says ended unpaid is cancelled at
 * once; one it still calls pending is left until its page can't be open any more
 * (PAGE_MAY_BE_OPEN_MS), since cancelling a tip closes nothing at the provider. An attempt with no
 * provider reference (its start timed out or failed) is looked up by its own id: the provider may
 * have started it.
 * One the provider can't look up by id is cancelled unasked only while it is CREATED with no
 * provider: every start at such a provider is claimed first (claimAttemptStart), so none was asked.
 */
export async function expireStaleTips(input: {
  db: Database;
  provider: PaymentLookup | ((provider: string | null) => PaymentLookup);
  now: Date;
  graceMs?: number;
  limit?: number;
}): Promise<{
  expired: number;
  paid: number;
  errors: number;
  /** The tips cancelled here, so the caller can tell their receipts after the commit. */
  expiredTipIds: string[];
}> {
  const { db, now } = input;
  const cutoff = new Date(now.getTime() - (input.graceMs ?? 15 * 60_000));
  const candidates = await guarded(() =>
    db
      .select({
        attemptId: paymentAttempts.id,
        status: paymentAttempts.status,
        provider: paymentAttempts.provider,
        providerReference: paymentAttempts.providerReference,
        platformFeeMinor: tipQuotes.platformFeeMinor,
        providerFeeMinor: tipQuotes.providerFeeMinor,
        collectionMode: tipQuotes.collectionMode,
        quoteExpiresAt: tipQuotes.expiresAt,
      })
      .from(paymentAttempts)
      .innerJoin(
        paymentIntents,
        eq(paymentIntents.id, paymentAttempts.intentId),
      )
      .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
      .where(
        and(
          inArray(paymentAttempts.status, [...EXPIRABLE]),
          lt(tipQuotes.expiresAt, cutoff),
        ),
      )
      // Least recently checked first, so checks that keep failing cannot starve newer tips.
      .orderBy(
        sql`${paymentAttempts.lastReconciledAt} ASC NULLS FIRST`,
        asc(paymentAttempts.createdAt),
      )
      .limit(input.limit ?? 50),
  );
  let expired = 0;
  let paid = 0;
  let errors = 0;
  const expiredTipIds: string[] = [];
  for (const candidate of candidates) {
    try {
      const provider =
        typeof input.provider === 'function'
          ? input.provider(candidate.provider)
          : input.provider;
      const neverOpened =
        candidate.status === 'CREATED' &&
        candidate.provider === null &&
        candidate.providerReference === null &&
        provider.capabilities?.lookupByOperationReference === false;
      if (!candidate.providerReference && !neverOpened) {
        const found = await provider.findPayment(candidate.attemptId);
        if (found) {
          // Record the reference first, so a webhook for it can be matched from now on.
          const recorded = await markAttemptInitiated(db, {
            attemptId: candidate.attemptId,
            provider: provider.name,
            providerReference: found.providerReference,
          });
          // Something else moved the attempt meanwhile; leave it to the next run.
          if (recorded === 'conflict' || recorded === 'not_found') continue;
          candidate.provider = provider.name;
          candidate.providerReference = found.providerReference;
        }
      }
      if (candidate.provider && candidate.providerReference) {
        // A collect tip is TipMe's own checkout: no platform fee to expect, as in reconciliation.
        const answer = await provider.verifyTransaction(
          candidate.providerReference,
          candidate.collectionMode === 'collect'
            ? undefined
            : quotedShare(candidate),
        );
        if (answer.status === 'pending' && answer.collected) {
          // The provider took the money but its settlement evidence is not final: never cancel
          // a paid tip. Mark it pending (unbooked) so reconciliation and the issue inbox follow it.
          await recordProviderEvent(db, {
            provider: candidate.provider,
            providerEventId: `expiry.${candidate.attemptId}.collected`,
            eventType: 'payment.pending',
            attemptId: candidate.attemptId,
            providerReference: candidate.providerReference,
            signatureVerified: true,
            payload: { source: 'expiry', collected: true },
            now,
          });
          continue;
        }
        if (
          answer.status === 'pending' &&
          now.getTime() - candidate.quoteExpiresAt.getTime() <=
            PAGE_MAY_BE_OPEN_MS
        )
          continue;
        if (
          answer.status === 'succeeded' ||
          (answer.status === 'failed' && !answer.ended)
        ) {
          // Same deterministic ID as reconciliation, so the two can never both apply it.
          const result = await recordProviderEvent(db, {
            provider: candidate.provider,
            providerEventId: `reconcile.${candidate.attemptId}.${answer.status}`,
            eventType:
              answer.status === 'succeeded'
                ? 'payment.succeeded'
                : 'payment.failed',
            attemptId: candidate.attemptId,
            providerReference: candidate.providerReference,
            amountMinor: answer.amountMinor,
            currency: answer.currency,
            providerFeeMinor: answer.feeMinor,
            environment: provider.environment,
            ...(answer.chargeReference
              ? { chargeReference: answer.chargeReference }
              : {}),
            ...(answer.method ? { method: answer.method } : {}),
            signatureVerified: true,
            payload: { source: 'expiry' },
            now,
          });
          if (answer.status === 'succeeded' && result.outcome === 'applied')
            paid += 1;
          continue;
        }
      }
      const cancelled = await expire(db, candidate.attemptId, neverOpened);
      if (cancelled) {
        expired += 1;
        expiredTipIds.push(cancelled);
      }
    } catch {
      // One failing check must not stop the batch; the tip stays as it was.
      errors += 1;
    } finally {
      await db
        .update(paymentAttempts)
        .set({ lastReconciledAt: now })
        .where(eq(paymentAttempts.id, candidate.attemptId))
        .catch(() => undefined);
    }
  }
  // Last, so the tips cancelled above lose their key in this same run.
  await clearFinishedAddressKeys(db).catch(() => {
    errors += 1;
  });
  return { expired, paid, errors, expiredTipIds };
}

/**
 * You collect (ruling P34, fix round 4): a supporter's address key is needed only while their tip
 * is unfinished, since only unfinished tips count against the per-address limit. Once the tip is
 * final, however it got there (booked, failed, cancelled here or by a provider event), the key is
 * cleared. One sweep after the expiry pass covers every path; it reads only the intents still
 * holding a key (`payment_intents_address_key_held`), which are few.
 */
export async function clearFinishedAddressKeys(
  db: Database,
  limit: number = ADDRESS_KEY_SWEEP_LIMIT,
): Promise<number> {
  // Bounded per run (the job runs every minute), so a day of worker downtime never becomes one
  // statement that row-locks every key; leftovers are cleared on the next run. The subselect keeps
  // the partial index in use.
  const result = await guarded(() =>
    db.execute(sql`
      UPDATE payment_intents SET address_key = NULL
       WHERE payment_intents.id IN (
         SELECT pi.id FROM payment_intents pi
          WHERE pi.address_key IS NOT NULL
            AND EXISTS (SELECT 1 FROM tips
                         WHERE tips.intent_id = pi.id
                           AND tips.status IN ('SUCCEEDED', 'FAILED', 'CANCELLED'))
          LIMIT ${limit})`),
  );
  return result.rowCount ?? 0;
}

/**
 * Attempt → EXPIRED and tip → CANCELLED together, only if nothing moved them meanwhile. The
 * cancelled tip's id, or null when nothing changed. `neverOpened`: only while it still is, since the
 * provider was not asked.
 */
function expire(
  db: Database,
  attemptId: string,
  neverOpened: boolean,
): Promise<string | null> {
  const traceId = activeTraceId();
  return guarded(() =>
    db.transaction(async (tx) => {
      // Attempt before tip: the same lock order as provider events.
      const [attempt] = await tx
        .select({
          status: paymentAttempts.status,
          provider: paymentAttempts.provider,
          intentId: paymentAttempts.intentId,
        })
        .from(paymentAttempts)
        .where(eq(paymentAttempts.id, attemptId))
        .for('update');
      if (
        !attempt ||
        !(EXPIRABLE as readonly string[]).includes(attempt.status) ||
        (neverOpened &&
          (attempt.status !== 'CREATED' || attempt.provider !== null))
      )
        return null;
      const [tip] = await tx
        .select({ id: tips.id, status: tips.status })
        .from(tips)
        .where(eq(tips.intentId, attempt.intentId))
        .for('update');
      if (!tip || !canTransition(TIP_TRANSITIONS, tip.status, 'CANCELLED'))
        return null;
      await tx
        .update(paymentAttempts)
        .set({ status: 'EXPIRED' })
        .where(eq(paymentAttempts.id, attemptId));
      await recordTransition(tx, {
        entityType: 'attempt',
        entityId: attemptId,
        fromStatus: attempt.status,
        toStatus: 'EXPIRED',
        cause: 'expiry',
        traceId,
      });
      await tx
        .update(tips)
        .set({ status: 'CANCELLED' })
        .where(eq(tips.id, tip.id));
      await recordTransition(tx, {
        entityType: 'tip',
        entityId: tip.id,
        fromStatus: tip.status,
        toStatus: 'CANCELLED',
        cause: 'expiry',
        traceId,
      });
      return tip.id;
    }),
  );
}
