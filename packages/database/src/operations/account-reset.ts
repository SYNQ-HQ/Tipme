import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { guarded } from './errors.js';

// Account reset (spec 2026-11-27): staff start it, the person confirms it, and the page starts again.

/** What a reset does with the page's payment setup: archive it (never used) or keep it as it is. */
export type ResetPaymentSetup = 'clear' | 'keep';

/**
 * Each current person account of the page (`payment_accounts.profile_id`), by id: true when it has
 * received money (spec §4.1, plus ruling T3-I1's unmatched provider events). Each signal is a fact recorded against the account's reference, never
 * inferred; an account without a reference (a FAILED creation) has received nothing. Each account is
 * judged on its own, so one used provider doesn't keep another's never-used account. A business's
 * accounts (`business_id`) are never the person's.
 *
 * The charge match is `starts_with(reference || ':')`, not LIKE, so `_` and `%` in a reference are
 * literal. Every direct Bachs attempt stores the scoped `<account>:<checkout>` form (re-checked for
 * plan Task 3), so no bare-id fallback is needed.
 */
export function paymentSetupUsed(
  db: Database | Tx,
  profileId: string,
): Promise<Map<string, boolean>> {
  return guarded(async () => {
    const result = await db.execute<{ id: string; used: boolean }>(sql`
      SELECT a.id,
             a.provider_account_reference IS NOT NULL AND (
               -- 1. A tip charged on it (failed and expired charges took nothing).
               EXISTS (SELECT 1 FROM payment_attempts t
                        WHERE starts_with(t.provider_reference, a.provider_account_reference || ':')
                          AND t.status NOT IN ('VERIFIED_FAILED', 'EXPIRED'))
               -- 2. A withdrawal from it, in any status: a failed one still had money to send.
               OR EXISTS (SELECT 1 FROM payouts p
                           WHERE p.account_reference = a.provider_account_reference)
               -- 3. A You collect transfer to it that left.
               OR EXISTS (SELECT 1 FROM collect_transfers c
                           WHERE c.account_reference = a.provider_account_reference
                             AND (c.sent_at IS NOT NULL OR c.status = 'paid'))
               -- 4. A fee top-up to it.
               OR EXISTS (SELECT 1 FROM provider_fee_credits f
                           WHERE f.account_reference = a.provider_account_reference)
               -- 5. A Pro month paid from it.
               OR EXISTS (SELECT 1 FROM pro_purchases u
                           WHERE u.account_reference = a.provider_account_reference)
               -- 6. A business-share transfer from it: these rows carry no account reference, so any
               --    row of the page at this provider counts.
               OR EXISTS (SELECT 1 FROM share_transfers s
                           WHERE s.profile_id = a.profile_id AND s.provider = a.provider)
               -- 7. A provider event about it that matched nothing of TipMe's (ruling T3-I1): the
               --    webhook stores only the normalised event, naming the account in its accountReference
               --    or only in a scoped providerReference. Account events move no money.
               OR EXISTS (SELECT 1 FROM unmatched_provider_events e
                           WHERE e.provider = a.provider
                             AND e.payload->>'kind' IS DISTINCT FROM 'account'
                             AND (e.payload->>'accountReference' = a.provider_account_reference
                                  OR starts_with(e.payload->>'providerReference',
                                                 a.provider_account_reference || ':')))
             ) AS used
        FROM payment_accounts a
       WHERE a.profile_id = ${profileId}
       ORDER BY a.created_at, a.id`);
    return new Map(result.rows.map((row) => [row.id, row.used === true]));
  });
}

/** 'keep' when any account is used, otherwise 'clear', including no accounts at all (plan R3). */
export function paymentSetupSummary(
  used: Map<string, boolean>,
): ResetPaymentSetup {
  for (const isUsed of used.values()) if (isUsed) return 'keep';
  return 'clear';
}
