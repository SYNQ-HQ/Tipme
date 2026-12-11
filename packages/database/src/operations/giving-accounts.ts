import { and, desc, eq } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { paymentAccounts } from '../schema.js';
import { guarded } from './errors.js';
import type { PaymentAccountStatus } from './payment-accounts.js';

// Giving phase 2 (foundation Task 3): an organisation's partner accounts, read in one place. An
// organisation holds a merchant account (it takes charges) and may hold a receive-only one (it
// only receives transfers), at most one of each per provider and environment.

export interface OrganisationAccountRow {
  id: string;
  status: PaymentAccountStatus;
  providerAccountReference: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  requirementsDue: string[];
  /** `manual_payouts_at IS NOT NULL`. */
  manualPayouts: boolean;
}

export interface OrganisationAccounts {
  /** `receive_only = false`. */
  merchant: OrganisationAccountRow | null;
  /** `receive_only = true`. */
  receiveOnly: OrganisationAccountRow | null;
}

/**
 * An organisation's accounts at one provider. One copy holds one environment's accounts (as
 * issues.ts assumes), so the provider alone picks them. `provider` is the recorded name (`'mock'`
 * or `'bachs'`). If more than one row of a kind exists, the newest `created_at` wins.
 */
export function organisationPaymentAccounts(
  db: Database | Tx,
  input: { organisationId: string; provider: string },
): Promise<OrganisationAccounts> {
  return guarded(async () => {
    const rows = await db
      .select({
        id: paymentAccounts.id,
        status: paymentAccounts.status,
        providerAccountReference: paymentAccounts.providerAccountReference,
        chargesEnabled: paymentAccounts.chargesEnabled,
        payoutsEnabled: paymentAccounts.payoutsEnabled,
        requirementsDue: paymentAccounts.requirementsDue,
        manualPayoutsAt: paymentAccounts.manualPayoutsAt,
        receiveOnly: paymentAccounts.receiveOnly,
      })
      .from(paymentAccounts)
      .where(
        and(
          eq(paymentAccounts.organisationId, input.organisationId),
          eq(paymentAccounts.provider, input.provider),
        ),
      )
      .orderBy(desc(paymentAccounts.createdAt));
    const rowOf = (receiveOnly: boolean): OrganisationAccountRow | null => {
      const row = rows.find(
        (candidate) => candidate.receiveOnly === receiveOnly,
      );
      return row
        ? {
            id: row.id,
            status: row.status,
            providerAccountReference: row.providerAccountReference,
            chargesEnabled: row.chargesEnabled,
            payoutsEnabled: row.payoutsEnabled,
            requirementsDue: row.requirementsDue,
            manualPayouts: row.manualPayoutsAt !== null,
          }
        : null;
    };
    return { merchant: rowOf(false), receiveOnly: rowOf(true) };
  });
}
