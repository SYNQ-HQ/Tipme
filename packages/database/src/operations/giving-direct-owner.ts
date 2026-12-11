import { eq } from 'drizzle-orm';
import type { Database } from '../client.js';
import { givingOrganisations, paymentAccounts, users } from '../schema.js';
import { givingOwnerUserId } from './giving-access.js';
import { guarded, OperationError } from './errors.js';

// Giving phase 2, slice 2 (Task 4): what the API needs to ask the payment partner for an
// organisation's merchant account, and what it has already done for one.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GivingDirectFacts {
  name: string;
  country: string;
  route: 'direct' | 'collect';
  verified: boolean;
  /** The owner's verified address, which only the partner sees. Null when there is none. */
  ownerEmail: string | null;
}

/** Throws GIVING_ORGANISATION_NOT_FOUND for an unknown organisation. */
export function givingDirectFacts(
  db: Database,
  organisationId: string,
): Promise<GivingDirectFacts> {
  return guarded(async () => {
    if (!UUID.test(organisationId))
      throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
    const [org] = await db
      .select({
        name: givingOrganisations.name,
        country: givingOrganisations.country,
        route: givingOrganisations.givingRoute,
        status: givingOrganisations.status,
      })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, organisationId));
    if (!org) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
    const ownerId = await givingOwnerUserId(db, organisationId);
    const [owner] = ownerId
      ? await db
          .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
          .from(users)
          .where(eq(users.id, ownerId))
      : [];
    return {
      name: org.name,
      country: org.country,
      route: org.route === 'collect' ? 'collect' : 'direct',
      verified: org.status === 'verified',
      ownerEmail: owner?.email && owner.verifiedAt ? owner.email : null,
    };
  });
}

/** Which payout-setup steps the partner has already answered for a merchant account. */
export function directAccountSetupOf(
  db: Database,
  accountId: string,
): Promise<{ capabilitiesRequested: boolean; manualPayouts: boolean }> {
  return guarded(async () => {
    if (!UUID.test(accountId)) throw new OperationError('INVALID_INPUT');
    const [row] = await db
      .select({
        requested: paymentAccounts.payoutCapabilitiesRequestedAt,
        manual: paymentAccounts.manualPayoutsAt,
      })
      .from(paymentAccounts)
      .where(eq(paymentAccounts.id, accountId));
    if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
    return {
      capabilitiesRequested: row.requested !== null,
      manualPayouts: row.manual !== null,
    };
  });
}
