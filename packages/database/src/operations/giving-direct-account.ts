import { and, desc, eq } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { paymentAccounts } from '../schema.js';

/**
 * Whether an organisation's partner account is ready to take gifts straight to it (§5.1: Direct):
 * its merchant account on `provider` is active, can take charges, has a reference, collects the
 * fees on TipMe's side and has payouts under TipMe's control (manual), so only TipMe's
 * withdrawals spend it (S2). A receive-only account never counts.
 */
export async function directAccountReady(
  db: Database | Tx,
  input: { organisationId: string; provider: string },
): Promise<boolean> {
  const [row] = await db
    .select({
      status: paymentAccounts.status,
      chargesEnabled: paymentAccounts.chargesEnabled,
      reference: paymentAccounts.providerAccountReference,
      feeCollector: paymentAccounts.feeCollector,
      manualPayoutsAt: paymentAccounts.manualPayoutsAt,
    })
    .from(paymentAccounts)
    .where(
      and(
        eq(paymentAccounts.organisationId, input.organisationId),
        eq(paymentAccounts.provider, input.provider),
        eq(paymentAccounts.receiveOnly, false),
      ),
    )
    .orderBy(desc(paymentAccounts.createdAt))
    .limit(1);
  return (
    row !== undefined &&
    row.status === 'ACTIVE' &&
    row.chargesEnabled &&
    row.reference !== null &&
    row.feeCollector === 'platform' &&
    row.manualPayoutsAt !== null
  );
}
