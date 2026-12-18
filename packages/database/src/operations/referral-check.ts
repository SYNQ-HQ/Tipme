import { REFERRAL_CHECK_EVENT } from '@tipme/contracts';
import type { Tx } from '../client.js';
import { enqueueOutbox } from './outbox.js';

/*
 * Referrals' instant stages (owner, 18 Dec 2026): the change that may move a referral queues a check
 * in its own transaction; the worker runs `advanceReferralsFor` (referral-stages.ts) once it has
 * committed. Kept apart from referral-stages so the money and page paths import nothing else.
 */

/**
 * What moved: a tip (its page's owner, and the owners of the business it was made at or for), a
 * page (its owner) or a business (its open owners). */
export type ReferralScope =
  { tipId: string } | { profileId: string } | { businessId: string };

export { REFERRAL_CHECK_EVENT };

/**
 * Queues a referral check for `scope`, in the caller's transaction, so it runs once that commits
 * (the outbox relay) and never inside it. `because` makes each change its own job: a page's first
 * publication, a business's verification, a refund, a dispute. A repeat of the same change queues
 * nothing new. An insert into the outbox is all it adds to the caller's transaction.
 */
export async function queueReferralCheck(
  tx: Tx,
  scope: ReferralScope,
  because: string,
): Promise<void> {
  await enqueueOutbox(tx, {
    eventType: REFERRAL_CHECK_EVENT,
    aggregateId: Object.values(scope)[0] as string,
    dedupeSuffix: because,
    payload: { ...scope },
  });
}
