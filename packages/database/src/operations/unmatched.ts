import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../client.js';
import { unmatchedProviderEvents } from '../schema.js';
import { guarded } from './errors.js';
import { newId } from './ids.js';
import { jsonSafe } from './provider-events.js';

/** Keeps a verified provider message that matches nothing we know, so none is ever lost. */
export function recordUnmatchedEvent(
  db: Database,
  input: {
    provider: string;
    providerEventId: string;
    eventType: string;
    payload: unknown;
    /**
     * `unknown_account`: an account event for an account TipMe does not have (not an issue).
     * `collect_event`: a refund or dispute on a collect tip, which TipMe does not model yet (plan
     * Tasks 9 and 10); kept for staff, never sent to Pro billing.
     * `gift_event`: an event on a You collect gift TipMe doesn't apply (a refund or dispute, which
     * Giving phase 2 slice 1 doesn't model, or a payment naming another gift's checkout); kept for
     * staff, never sent to Pro billing or booked.
     */
    reason:
      | 'unknown_attempt'
      | 'unknown_payout'
      | 'unknown_account'
      | 'collect_event'
      | 'gift_event';
  },
): Promise<'stored' | 'duplicate' | 'conflict'> {
  return guarded(async () => {
    const payload = jsonSafe(input.payload ?? {});
    const payloadHash = createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');
    const inserted = await db
      .insert(unmatchedProviderEvents)
      .values({
        id: newId(),
        provider: input.provider,
        providerEventId: input.providerEventId,
        eventType: input.eventType,
        payloadHash,
        payload,
        reason: input.reason,
      })
      .onConflictDoNothing()
      .returning({ id: unmatchedProviderEvents.id });
    if (inserted.length > 0) return 'stored';
    // Same ID seen before: a duplicate only if the content is identical.
    const [original] = await db
      .select({
        eventType: unmatchedProviderEvents.eventType,
        payloadHash: unmatchedProviderEvents.payloadHash,
      })
      .from(unmatchedProviderEvents)
      .where(
        and(
          eq(unmatchedProviderEvents.provider, input.provider),
          eq(unmatchedProviderEvents.providerEventId, input.providerEventId),
        ),
      );
    return original &&
      original.eventType === input.eventType &&
      original.payloadHash === payloadHash
      ? 'duplicate'
      : 'conflict';
  });
}
