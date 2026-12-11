import { and, desc, eq } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingOrganisations, paymentAccounts, users } from '../schema.js';
import { guarded, OperationError } from './errors.js';
import {
  givingSettlementOwner,
  registeredNameOf,
} from './giving-settlement-bank.js';
import { newId } from './ids.js';
import type {
  OrganisationAccountRow,
  OrganisationAccounts,
} from './giving-accounts.js';
import type { PaymentAccountEnvironment } from './payment-accounts.js';

/*
 * Giving phase 2, slice 3a: an organisation's own receive-only partner account, modelled on a
 * business's (business-payment-account.ts). It only receives (payouts and transfers), so it needs
 * no selfie check or review; live, the partner asks for the organisation's registered name and a
 * payout account in that name. It is ACTIVE once the partner says it can pay out and receive
 * transfers and TipMe has switched its payouts to manual (so only TipMe's withdrawals spend it).
 * Its partner key is `tipme-org-acct-<row id>`. An organisation may hold a merchant account too
 * (slice 2's); the two are told apart by `receive_only`.
 */

type Where = {
  organisationId: string;
  provider: string;
  environment: PaymentAccountEnvironment;
};

const owned = (input: Where) =>
  and(
    eq(paymentAccounts.organisationId, input.organisationId),
    eq(paymentAccounts.provider, input.provider),
    eq(paymentAccounts.environment, input.environment),
    eq(paymentAccounts.receiveOnly, true),
  );

const view = (
  row: typeof paymentAccounts.$inferSelect,
): OrganisationAccountRow => ({
  id: row.id,
  status: row.status as OrganisationAccountRow['status'],
  providerAccountReference: row.providerAccountReference,
  chargesEnabled: row.chargesEnabled,
  payoutsEnabled: row.payoutsEnabled,
  requirementsDue: row.requirementsDue,
  manualPayouts: row.manualPayoutsAt !== null,
});

/**
 * Claims the organisation's receive-only account row before the partner is asked to make one, so
 * two owners at once ask once (the key is `tipme-org-acct-<row id>`). A row that failed definitely
 * starts again. The acting user must be the owner (GIVING_SETTLEMENT_NOT_ALLOWED), the organisation
 * verified (GIVING_NOT_VERIFIED) with an approved registered name (GIVING_REGISTERED_NAME_MISSING),
 * the name the account is made with; the owner's verified address (which only the partner sees) is
 * the account's contact.
 */
export function claimOrganisationReceiveOnlyAccount(
  db: Database,
  input: Where & { userId: string; now?: Date },
): Promise<{
  created: boolean;
  account: OrganisationAccountRow;
  registeredName: string;
  contactEmail: string | null;
}> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const [organisation] = await tx
        .select({ status: givingOrganisations.status })
        .from(givingOrganisations)
        .where(eq(givingOrganisations.id, input.organisationId))
        .for('update');
      if (!organisation) throw new OperationError('NOT_A_GIVING_ADMIN');
      await givingSettlementOwner(tx, input.userId, input.organisationId);
      const registeredName = await registeredNameOf(tx, input.organisationId);
      if (!registeredName)
        throw new OperationError('GIVING_REGISTERED_NAME_MISSING');
      if (organisation.status !== 'verified')
        throw new OperationError('GIVING_NOT_VERIFIED');
      const [owner] = await tx
        .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, input.userId));
      const contactEmail =
        owner?.email && owner.verifiedAt ? owner.email : null;
      const extra = { registeredName, contactEmail };
      const [existing] = await tx
        .select()
        .from(paymentAccounts)
        .where(owned(input))
        .for('update');
      if (existing && existing.status !== 'FAILED')
        return { created: false, account: view(existing), ...extra };
      if (!contactEmail)
        throw new OperationError('EMAIL_VERIFICATION_REQUIRED');
      if (existing) {
        const [restarted] = await tx
          .update(paymentAccounts)
          .set({
            status: 'CREATING',
            providerAccountReference: null,
            requirementsDue: [],
            updatedAt: now,
          })
          .where(eq(paymentAccounts.id, existing.id))
          .returning();
        return { created: true, account: view(restarted!), ...extra };
      }
      const [account] = await tx
        .insert(paymentAccounts)
        .values({
          id: newId(),
          organisationId: input.organisationId,
          provider: input.provider,
          environment: input.environment,
          status: 'CREATING',
          receiveOnly: true,
          feeCollector: 'platform',
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return { created: true, account: view(account!), ...extra };
    }),
  );
}

/**
 * The organisation's merchant and receive-only accounts at a provider in ONE environment, newest
 * first, as `organisationPaymentAccounts` reads them across both: a copy writes only to the accounts
 * of the environment it runs in.
 */
export function organisationSettlementAccounts(
  db: Database | Tx,
  input: Where,
): Promise<OrganisationAccounts> {
  return guarded(async () => {
    const rows = await db
      .select()
      .from(paymentAccounts)
      .where(
        and(
          eq(paymentAccounts.organisationId, input.organisationId),
          eq(paymentAccounts.provider, input.provider),
          eq(paymentAccounts.environment, input.environment),
        ),
      )
      .orderBy(desc(paymentAccounts.createdAt));
    const rowOf = (receiveOnly: boolean) => {
      const row = rows.find((one) => one.receiveOnly === receiveOnly);
      return row ? view(row) : null;
    };
    return { merchant: rowOf(false), receiveOnly: rowOf(true) };
  });
}

/** What the partner said about the organisation's receive-only account. A reference, once written, never changes. */
export function recordOrganisationReceiveOnlyAccount(
  db: Database,
  input: Where & {
    status: 'ONBOARDING' | 'ACTIVE' | 'RESTRICTED' | 'FAILED' | 'UNKNOWN';
    providerAccountReference?: string;
    requirementsDue?: string[];
    manualPayouts?: boolean;
    now?: Date;
  },
): Promise<OrganisationAccountRow> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(paymentAccounts)
        .where(owned(input))
        .for('update');
      if (!row) throw new OperationError('PAYOUT_SETUP_NEEDED');
      if (
        input.providerAccountReference &&
        row.providerAccountReference &&
        row.providerAccountReference !== input.providerAccountReference
      )
        throw new OperationError('INVALID_INPUT');
      // ACTIVE only once payouts are TipMe's to make: else the partner could pay it out by itself.
      const manual =
        row.manualPayoutsAt !== null || input.manualPayouts === true;
      const status =
        input.status === 'ACTIVE' && !manual ? 'ONBOARDING' : input.status;
      const [updated] = await tx
        .update(paymentAccounts)
        .set({
          status,
          receiveOnly: true,
          payoutsEnabled: status === 'ACTIVE',
          ...(input.providerAccountReference
            ? { providerAccountReference: input.providerAccountReference }
            : {}),
          ...(input.requirementsDue
            ? { requirementsDue: input.requirementsDue.slice(0, 50) }
            : {}),
          ...(input.manualPayouts && !row.manualPayoutsAt
            ? { manualPayoutsAt: now }
            : {}),
          lastSyncedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentAccounts.id, row.id))
        .returning();
      return view(updated!);
    }),
  );
}
