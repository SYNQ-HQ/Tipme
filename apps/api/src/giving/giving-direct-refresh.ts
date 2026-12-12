import {
  directAccountSetupOf,
  errorName,
  markOrganisationPayoutSetup,
  recordOrganisationMerchantAccount,
  type Database,
} from '@tipme/database';
import {
  organisationMerchantReadiness,
  type BachsProvider,
  type BachsRecipientAccount,
} from '@tipme/payments';

/**
 * What TipMe asks of the payment partner for an organisation's own merchant account: the pretend
 * provider's, or the partner's sandbox adapter. A live copy has none (slice 3, S6).
 */
export interface DirectAccountPort {
  /** The pretend provider's name, or the sandbox adapter's. Rows record `recordedProviderName(name)` (R1). */
  name: string;
  environment: 'sandbox' | 'live';
  createRecipientAccount: BachsProvider['createRecipientAccount'];
  getRecipientAccount: BachsProvider['getRecipientAccount'];
  createOnboardingLink: BachsProvider['createOnboardingLink'];
  holdLocalCurrency: BachsProvider['holdLocalCurrency'];
  setManualPayouts(ref: string): Promise<void>;
  payoutCapability(ref: string): Promise<{ status: string }>;
  requestPayoutCapabilities(ref: string): Promise<void>;
}

/** What a refresh asks of the partner: a subset of the port, so a webhook's adapter handle fits. */
export type DirectRefreshPort = Pick<
  DirectAccountPort,
  | 'getRecipientAccount'
  | 'holdLocalCurrency'
  | 'setManualPayouts'
  | 'payoutCapability'
  | 'requestPayoutCapabilities'
>;

/** The database functions a refresh uses; a test passes fakes. */
export interface DirectAccountOps {
  setupOf: typeof directAccountSetupOf;
  markPayoutSetup: typeof markOrganisationPayoutSetup;
  record: typeof recordOrganisationMerchantAccount;
}

const REAL_OPS: DirectAccountOps = {
  setupOf: directAccountSetupOf,
  markPayoutSetup: markOrganisationPayoutSetup,
  record: recordOrganisationMerchantAccount,
};

type Account = BachsRecipientAccount;

/**
 * Read back from the partner, record, and make payouts TipMe-controlled, as people's accounts are:
 * each setup step stands alone and is marked only once the partner has answered, so a failure
 * leaves it for the next refresh (both calls are safe to repeat). A failed manual-payouts call
 * leaves `manualPayouts` false and the account not ready, and the owner is not told it is ready:
 * an account the partner calls active is recorded as still onboarding until payouts are TipMe's
 * and it holds naira (a failed hold is the same, tried again next refresh).
 * A failed read throws; the caller answers for it. Logs carry error names only.
 */
export async function refreshDirectAccount(deps: {
  db: Database;
  port: DirectRefreshPort;
  accountId: string;
  reference: string;
  now: Date;
  log?: (e: Record<string, unknown>) => void;
  ops?: DirectAccountOps;
}): Promise<{
  organisationId: string;
  status: string;
  becameReady: boolean;
  manualPayouts: boolean;
}> {
  const { db, port, accountId, reference, now, log } = deps;
  const ops = deps.ops ?? REAL_OPS;
  const failed = (event: string, error: unknown) =>
    log?.({ event, error: errorName(error) });

  let remote: Account = await port.getRecipientAccount(reference);
  // A new account may hold only USD, and a naira gift to it never confirms. Safe to repeat.
  if (remote.holdsLocalCurrency === false) {
    try {
      remote = await port.holdLocalCurrency(reference);
    } catch (error) {
      failed('giving_direct_account.local_currency_failed', error);
    }
  }

  const setup = await ops.setupOf(db, accountId);
  let manualPayouts = setup.manualPayouts;
  // Capabilities first: the partner may need them before it accepts a payout schedule.
  if (!setup.capabilitiesRequested) {
    try {
      const { status } = await port.payoutCapability(reference);
      if (status === 'missing') await port.requestPayoutCapabilities(reference);
      await ops.markPayoutSetup(db, {
        accountId,
        capabilitiesRequested: true,
        now,
      });
    } catch (error) {
      failed('giving_direct_account.capabilities_failed', error);
    }
  }
  if (!manualPayouts) {
    try {
      await port.setManualPayouts(reference);
      await ops.markPayoutSetup(db, { accountId, manualPayouts: true, now });
      manualPayouts = true;
    } catch (error) {
      failed('giving_direct_account.manual_payouts_failed', error);
    }
  }

  const readiness = organisationMerchantReadiness(remote);
  // Not ready until payouts are TipMe's and the account holds naira: a USD-only account never
  // confirms a naira gift. Both are retried on the next refresh.
  const held =
    readiness.status === 'ACTIVE' &&
    (!manualPayouts || remote.holdsLocalCurrency === false);
  const recorded = await ops.record(db, {
    accountId,
    providerAccountReference: remote.accountReference,
    status: held ? 'ONBOARDING' : readiness.status,
    chargesEnabled: held ? false : readiness.chargesEnabled,
    feeCollector: remote.feeCollector,
    requirementsDue: remote.requirementsDue,
    now,
  });
  return {
    organisationId: recorded.organisationId,
    status: recorded.status,
    becameReady: recorded.becameReady,
    manualPayouts,
  };
}
