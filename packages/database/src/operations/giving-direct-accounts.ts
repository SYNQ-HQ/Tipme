import {
  GIVING_ROUTE_COPY,
  type GivingDirectAccountState,
} from '@tipme/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  givingAdmins,
  givingOrganisations,
  notifications,
  paymentAccounts,
} from '../schema.js';
import { idFromKey } from './collect-guards.js';
import { guarded, OperationError } from './errors.js';
import type { OrganisationAccountRow } from './giving-accounts.js';
import { newId } from './ids.js';

// Giving phase 2, slice 2 (§5.1): an organisation's own merchant account with the payment partner,
// in `payment_accounts` (one merchant row per organisation, provider and environment, 0154).
// People's accounts (payment-accounts.ts) and businesses' are never touched here.

type Environment = (typeof paymentAccounts.$inferSelect)['environment'];

/** A creation that has made no reference for this long is asked again (the same key keeps it safe). */
const CREATION_STALE_MS = 2 * 60_000;
const FEE_COLLECTORS = new Set(['platform', 'connected_account', 'unknown']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const keyOf = (accountId: string) => `tipme-org-acct-${accountId}`;

const merchantOf = (accountId: string) =>
  and(
    eq(paymentAccounts.id, accountId),
    eq(paymentAccounts.receiveOnly, false),
  );

function accountId(value: string): string {
  if (!UUID.test(value)) throw new OperationError('INVALID_INPUT');
  return value;
}

/**
 * Claims the organisation's merchant row before the partner is asked to make an account, so two
 * owners at once ask once. FAILED restarts as CREATING; a CREATING row without a reference older
 * than two minutes, or an UNKNOWN one without a reference, is asked again under the same key (S4).
 */
export function claimOrganisationMerchantAccount(
  db: Database,
  input: {
    organisationId: string;
    provider: string;
    environment: Environment;
    now?: Date;
  },
): Promise<{
  accountId: string;
  create: boolean;
  providerAccountReference: string | null;
  idempotencyKey: string;
}> {
  const now = input.now ?? new Date();
  if (!UUID.test(input.organisationId))
    return Promise.reject(new OperationError('GIVING_ORGANISATION_NOT_FOUND'));
  if (input.environment !== 'sandbox' && input.environment !== 'live')
    return Promise.reject(new OperationError('INVALID_INPUT'));
  return guarded(() =>
    db.transaction(async (tx) => {
      const [org] = await tx
        .select({ status: givingOrganisations.status })
        .from(givingOrganisations)
        .where(eq(givingOrganisations.id, input.organisationId))
        .for('update');
      if (!org) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
      if (org.status === 'suspended')
        throw new OperationError('GIVING_ORGANISATION_SUSPENDED');
      if (org.status !== 'verified')
        throw new OperationError('GIVING_NOT_VERIFIED');
      const [existing] = await tx
        .select()
        .from(paymentAccounts)
        .where(
          and(
            eq(paymentAccounts.organisationId, input.organisationId),
            eq(paymentAccounts.provider, input.provider),
            eq(paymentAccounts.environment, input.environment),
            eq(paymentAccounts.receiveOnly, false),
          ),
        )
        .for('update');
      if (!existing) {
        const id = newId();
        await tx.insert(paymentAccounts).values({
          id,
          organisationId: input.organisationId,
          provider: input.provider,
          environment: input.environment,
          status: 'CREATING',
          createdAt: now,
          updatedAt: now,
        });
        return {
          accountId: id,
          create: true,
          providerAccountReference: null,
          idempotencyKey: keyOf(id),
        };
      }
      const noReference = existing.providerAccountReference === null;
      const stale =
        existing.status === 'CREATING' &&
        noReference &&
        now.getTime() - existing.updatedAt.getTime() >= CREATION_STALE_MS;
      const again =
        existing.status === 'FAILED' ||
        (existing.status === 'UNKNOWN' && noReference) ||
        stale;
      if (again)
        await tx
          .update(paymentAccounts)
          .set(
            existing.status === 'FAILED'
              ? {
                  status: 'CREATING',
                  providerAccountReference: null,
                  chargesEnabled: false,
                  payoutsEnabled: false,
                  feeCollector: 'unknown',
                  requirementsDue: [],
                  lastSyncedAt: null,
                  updatedAt: now,
                }
              : { status: 'CREATING', updatedAt: now },
          )
          .where(eq(paymentAccounts.id, existing.id));
      return {
        accountId: existing.id,
        create: again,
        providerAccountReference: existing.providerAccountReference,
        idempotencyKey: keyOf(existing.id),
      };
    }),
  );
}

/** The organisation's owner, who hears about the account. */
async function ownerOf(tx: Tx, organisationId: string): Promise<string | null> {
  const [row] = await tx
    .select({ userId: givingAdmins.userId })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        eq(givingAdmins.role, 'owner'),
        isNull(givingAdmins.removedAt),
      ),
    );
  return row?.userId ?? null;
}

/**
 * The owner's in-app notice about the direct account, once per `key` (the string the id is made
 * from, `<kind>.<accountId>.<status>.<day>`). Task 8's staff-opened account uses it too.
 */
export async function tellOwnerDirectAccount(
  tx: Tx,
  input: {
    organisationId: string;
    kind: 'giving_direct_account_action_needed';
    key: string;
    now: Date;
  },
): Promise<void> {
  await tellOwner(tx, input);
}

async function tellOwner(
  tx: Tx,
  input: {
    organisationId: string;
    kind: 'giving_direct_account_ready' | 'giving_direct_account_action_needed';
    key: string;
    now: Date;
  },
): Promise<void> {
  const userId = await ownerOf(tx, input.organisationId);
  if (!userId) return;
  const [org] = await tx
    .select({ name: givingOrganisations.name })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, input.organisationId));
  if (!org) return;
  const notices = GIVING_ROUTE_COPY.notices;
  const ready = input.kind === 'giving_direct_account_ready';
  await tx
    .insert(notifications)
    .values({
      id: idFromKey(input.key),
      userId,
      kind: input.kind,
      givingOrganisationId: input.organisationId,
      title: ready
        ? notices.accountReadyTitle(org.name)
        : notices.accountActionTitle(org.name),
      body: ready ? '' : notices.accountActionBody,
      createdAt: input.now,
    })
    .onConflictDoNothing();
}

/**
 * Stores only the partner's normalised answer. The reference is immutable once set. Tells the
 * owner in-app when the account becomes ACTIVE or is newly RESTRICTED, once per account, state and
 * day.
 */
export function recordOrganisationMerchantAccount(
  db: Database,
  input: {
    accountId: string;
    providerAccountReference: string;
    status: 'ACTIVE' | 'ONBOARDING' | 'RESTRICTED';
    chargesEnabled: boolean;
    feeCollector: 'platform' | 'connected_account' | 'unknown';
    requirementsDue: string[];
    now?: Date;
  },
): Promise<{ organisationId: string; becameReady: boolean; status: string }> {
  const now = input.now ?? new Date();
  if (
    !UUID.test(input.accountId) ||
    input.providerAccountReference.trim() === '' ||
    input.requirementsDue.length > 50 ||
    input.requirementsDue.some(
      (requirement) =>
        requirement.trim() === '' ||
        requirement.length > 100 ||
        /[\r\n]/.test(requirement),
    ) ||
    !FEE_COLLECTORS.has(input.feeCollector) ||
    (input.status === 'ACTIVE' && !input.chargesEnabled)
  )
    return Promise.reject(new OperationError('INVALID_INPUT'));
  return guarded(() =>
    db.transaction(async (tx) => {
      const [account] = await tx
        .select()
        .from(paymentAccounts)
        .where(merchantOf(input.accountId))
        .for('update');
      if (!account?.organisationId)
        throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
      if (
        account.providerAccountReference !== null &&
        account.providerAccountReference !== input.providerAccountReference
      )
        throw new OperationError('IDEMPOTENCY_CONFLICT');
      await tx
        .update(paymentAccounts)
        .set({
          providerAccountReference: input.providerAccountReference,
          status: input.status,
          chargesEnabled: input.chargesEnabled,
          payoutsEnabled: input.status === 'ACTIVE',
          feeCollector: input.feeCollector,
          requirementsDue: [...input.requirementsDue],
          lastSyncedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentAccounts.id, account.id));
      const day = now.toISOString().slice(0, 10);
      const becameReady =
        input.status === 'ACTIVE' && account.status !== 'ACTIVE';
      if (becameReady)
        await tellOwner(tx, {
          organisationId: account.organisationId,
          kind: 'giving_direct_account_ready',
          key: `giving_direct_account_ready.${account.id}.${input.status}.${day}`,
          now,
        });
      if (input.status === 'RESTRICTED' && account.status !== 'RESTRICTED')
        await tellOwner(tx, {
          organisationId: account.organisationId,
          kind: 'giving_direct_account_action_needed',
          key: `giving_direct_account_action_needed.${account.id}.${input.status}.${day}`,
          now,
        });
      return {
        organisationId: account.organisationId,
        becameReady,
        status: input.status,
      };
    }),
  );
}

/** The partner's answer to a creation was a definite no (FAILED) or none at all (UNKNOWN). */
export function markOrganisationMerchantAccount(
  db: Database,
  input: { accountId: string; outcome: 'FAILED' | 'UNKNOWN'; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    accountId(input.accountId);
    await db
      .update(paymentAccounts)
      .set({ status: input.outcome, updatedAt: now })
      .where(
        and(
          merchantOf(input.accountId),
          // Only a creation still in flight: an account the partner has answered for stays as it is.
          eq(paymentAccounts.status, 'CREATING'),
        ),
      );
  });
}

/** Stamps payout_capabilities_requested_at / manual_payouts_at once the partner has answered. */
export function markOrganisationPayoutSetup(
  db: Database,
  input: {
    accountId: string;
    capabilitiesRequested?: true;
    manualPayouts?: true;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    accountId(input.accountId);
    const [row] = await db
      .select({
        requested: paymentAccounts.payoutCapabilitiesRequestedAt,
        manual: paymentAccounts.manualPayoutsAt,
      })
      .from(paymentAccounts)
      .where(merchantOf(input.accountId));
    if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
    await db
      .update(paymentAccounts)
      .set({
        payoutSetupAttemptedAt: now,
        ...(input.capabilitiesRequested && !row.requested
          ? { payoutCapabilitiesRequestedAt: now }
          : {}),
        ...(input.manualPayouts && !row.manual ? { manualPayoutsAt: now } : {}),
        updatedAt: now,
      })
      .where(merchantOf(input.accountId));
  });
}

/** Shared by the dashboard and ops: the state words key. */
export function directAccountStateOf(
  merchant: OrganisationAccountRow | null,
): GivingDirectAccountState {
  if (!merchant) return 'none';
  if (merchant.status === 'RESTRICTED') return 'needs_action';
  if (
    merchant.status === 'ACTIVE' &&
    merchant.chargesEnabled &&
    merchant.providerAccountReference !== null &&
    merchant.manualPayouts
  )
    return 'ready';
  return 'setting_up';
}
