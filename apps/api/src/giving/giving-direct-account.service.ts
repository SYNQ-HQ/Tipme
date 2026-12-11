import { Inject, Injectable, type Provider } from '@nestjs/common';
import {
  recordedProviderName,
  type GivingDirectAccountStart,
  type GivingDirectAccountState,
} from '@tipme/contracts';
import {
  claimOrganisationMerchantAccount,
  directAccountStateOf,
  givingDirectFacts,
  markOrganisationMerchantAccount,
  OperationError,
  organisationPaymentAccounts,
  recordGivingAudit,
  type OrganisationAccountRow,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import {
  BachsApiError,
  wiredPaymentProvider,
  type BachsProvider,
  type MockProvider,
  type PaymentProviderName,
} from '@tipme/payments';
import {
  BACHS_PROVIDER_TOKEN,
  PAYMENT_PROVIDER_TOKEN,
} from '../checkout/payment-provider.provider.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import {
  refreshDirectAccount,
  type DirectAccountPort,
} from './giving-direct-refresh.js';
import { GivingPageRefresher } from './giving-page-refresher.js';

export type { DirectAccountPort } from './giving-direct-refresh.js';

/**
 * Giving phase 2, slice 2 (§5.1, S6): what an organisation's own merchant account is made on.
 * The pretend provider on `mock`, the partner's sandbox adapter on `bachs-sandbox`, and nothing on
 * `bachs-live` (production takes no real money until slice 3): every set-up there answers
 * 409 GIVING_ROUTE_UNAVAILABLE. Building it never throws, so the API still starts.
 */
export const DIRECT_ACCOUNT_PORT = Symbol('DIRECT_ACCOUNT_PORT');

const errorName = (error: unknown) =>
  error instanceof Error ? error.name : typeof error;

/** Methods are wrapped, not copied, so each call runs on its own adapter. */
function portOf(
  adapter: MockProvider | BachsProvider,
  name: string,
): DirectAccountPort {
  return {
    name,
    environment: adapter.environment === 'live' ? 'live' : 'sandbox',
    createRecipientAccount: (input) => adapter.createRecipientAccount(input),
    getRecipientAccount: (reference) => adapter.getRecipientAccount(reference),
    createOnboardingLink: (input) => adapter.createOnboardingLink(input),
    holdLocalCurrency: (reference) => adapter.holdLocalCurrency(reference),
    setManualPayouts: (reference) => adapter.setManualPayouts(reference),
    payoutCapability: (reference) => adapter.payoutCapability(reference),
    requestPayoutCapabilities: (reference) =>
      adapter.requestPayoutCapabilities(reference),
  };
}

export function directAccountPortFor(
  name: PaymentProviderName,
  deps: { mock: MockProvider; bachs: BachsProvider | null },
): DirectAccountPort | null {
  const wired = wiredPaymentProvider(name);
  if (wired === 'mock') return portOf(deps.mock, deps.mock.name);
  if (wired === 'bachs-sandbox' && deps.bachs?.name === 'bachs-sandbox')
    return portOf(deps.bachs, deps.bachs.name);
  // TODO(giving-live): slice 3, and only with the P2-9 agreement on file.
  return null;
}

export const directAccountPortProvider: Provider<DirectAccountPort | null> = {
  provide: DIRECT_ACCOUNT_PORT,
  inject: [API_CONFIG, PAYMENT_PROVIDER_TOKEN, BACHS_PROVIDER_TOKEN],
  useFactory: (
    config: ApiConfig,
    mock: MockProvider,
    bachs: BachsProvider | null,
  ) => directAccountPortFor(config.PAYMENT_PROVIDER, { mock, bachs }),
};

/**
 * The owner's set-up of the organisation's merchant account, mirroring how people's accounts are
 * made (payment-accounts.controller.ts): claim the row first, create under its key, read back,
 * record, make payouts TipMe-controlled, and only then hand out a link.
 */
@Injectable()
export class GivingDirectAccountService {
  private readonly webOrigin: string;

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(DIRECT_ACCOUNT_PORT) readonly port: DirectAccountPort | null,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(GivingPageRefresher) private readonly pages: GivingPageRefresher,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  /** The recorded provider name this copy's rows carry (R1). */
  providerName(): string | null {
    return this.port ? recordedProviderName(this.port.name) : null;
  }

  /**
   * Claim, create (key from the claim) or read, hold naira if needed, refresh, then a link unless
   * ACTIVE. No link goes out before manual payouts are marked (as people's accounts).
   */
  async open(
    organisationId: string,
    opts: { returnPath: string; actorUserId?: string },
  ): Promise<GivingDirectAccountStart> {
    const port = this.requirePort();
    const db = this.database.db;
    const provider = recordedProviderName(port.name);
    const facts = await givingDirectFacts(db, organisationId);
    const existing = await this.merchantOf(organisationId, provider);
    // The partner is given the owner's verified address only when it is asked to make an account.
    if (
      facts.verified &&
      !existing?.providerAccountReference &&
      !facts.ownerEmail
    )
      throw new OperationError('EMAIL_VERIFICATION_REQUIRED');

    const now = new Date();
    const claim = await claimOrganisationMerchantAccount(db, {
      organisationId,
      provider,
      environment: port.environment,
      now,
    });
    if (!existing)
      await recordGivingAudit(db, {
        organisationId,
        actorUserId: opts.actorUserId ?? null,
        action: 'direct_account.started',
        subjectId: claim.accountId,
        now,
      });

    let reference = claim.providerAccountReference;
    if (claim.create) {
      reference = await this.create(port, claim, {
        contactEmail: facts.ownerEmail,
        country: facts.country,
        displayName: facts.name,
      });
    } else if (!reference) {
      // Another press is creating it right now: nothing to read or link yet.
      throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
    }

    const state = await this.readBack(
      port,
      organisationId,
      claim.accountId,
      reference,
      existing ? directAccountStateOf(existing) : 'none',
    );
    if (state.account.status === 'ACTIVE' && state.manualPayouts)
      return { state: state.state };
    // A bank entered on the hosted page could be paid out on the partner's schedule, so no link goes
    // out until payouts are TipMe-controlled: a failure here is tried again on the next press.
    if (!state.manualPayouts)
      throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
    const page =
      port.name === 'mock'
        ? opts.returnPath
        : new URL(opts.returnPath, this.webOrigin).toString();
    try {
      const onboardingUrl = await port.createOnboardingLink({
        accountReference: reference,
        refreshUrl: page,
        returnUrl: page,
      });
      return { state: state.state, onboardingUrl };
    } catch (error) {
      this.logger.warn({
        event: 'giving_direct_account.onboarding_link_failed',
        error: errorName(error),
      });
      throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
    }
  }

  /** Reads the account back and records it. With none (or none made yet) there is nothing to read. */
  async refresh(organisationId: string): Promise<GivingDirectAccountState> {
    const port = this.requirePort();
    const merchant = await this.merchantOf(
      organisationId,
      recordedProviderName(port.name),
    );
    if (!merchant) return 'none';
    if (!merchant.providerAccountReference)
      return directAccountStateOf(merchant);
    const { state } = await this.readBack(
      port,
      organisationId,
      merchant.id,
      merchant.providerAccountReference,
      directAccountStateOf(merchant),
    );
    return state;
  }

  private requirePort(): DirectAccountPort {
    if (!this.port) throw new OperationError('GIVING_ROUTE_UNAVAILABLE');
    return this.port;
  }

  private async merchantOf(
    organisationId: string,
    provider: string,
  ): Promise<OrganisationAccountRow | null> {
    return (
      await organisationPaymentAccounts(this.database.db, {
        organisationId,
        provider,
      })
    ).merchant;
  }

  /**
   * One creation under the claim's key. A definite refusal is FAILED; anything else leaves the
   * outcome unknown, and the next press asks again with the same key, which finds the same account.
   */
  private async create(
    port: DirectAccountPort,
    claim: { accountId: string; idempotencyKey: string },
    input: {
      contactEmail: string | null;
      country: string;
      displayName: string;
    },
  ): Promise<string> {
    const db = this.database.db;
    const { contactEmail } = input;
    if (!contactEmail) {
      await markOrganisationMerchantAccount(db, {
        accountId: claim.accountId,
        outcome: 'FAILED',
      });
      throw new OperationError('EMAIL_VERIFICATION_REQUIRED');
    }
    try {
      const account = await port.createRecipientAccount({
        contactEmail,
        country: input.country,
        displayName: input.displayName,
        entityType: 'company',
        idempotencyKey: claim.idempotencyKey,
      });
      return account.accountReference;
    } catch (error) {
      const refused = error instanceof BachsApiError;
      await markOrganisationMerchantAccount(db, {
        accountId: claim.accountId,
        outcome: refused ? 'FAILED' : 'UNKNOWN',
      });
      this.logger.warn({
        event: refused
          ? 'giving_direct_account.creation_rejected'
          : 'giving_direct_account.creation_unknown',
        error: errorName(error),
      });
      throw new CodedHttpException(
        503,
        refused ? 'DEPENDENCY_UNAVAILABLE' : 'PROVIDER_OUTCOME_UNKNOWN',
      );
    }
  }

  private async readBack(
    port: DirectAccountPort,
    organisationId: string,
    accountId: string,
    reference: string,
    before: GivingDirectAccountState,
  ): Promise<{
    state: GivingDirectAccountState;
    manualPayouts: boolean;
    account: { status: string };
  }> {
    let result;
    try {
      result = await refreshDirectAccount({
        db: this.database.db,
        port,
        accountId,
        reference,
        now: new Date(),
        log: (entry) => this.logger.warn(entry),
      });
    } catch (error) {
      // Our own refusals (a reference that changed) keep their answer; a failed partner read is
      // only ever "try again", and the log carries the error's name.
      if (error instanceof OperationError) throw error;
      this.logger.warn({
        event: 'giving_direct_account.read_failed',
        error: errorName(error),
      });
      throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
    }
    const merchant = await this.merchantOf(
      organisationId,
      recordedProviderName(port.name),
    );
    const state = directAccountStateOf(merchant);
    // The public page says whether gifts can be taken; this may have just changed the answer.
    if (state !== before) this.pages.refresh(organisationId);
    return {
      state,
      manualPayouts: result.manualPayouts,
      account: { status: result.status },
    };
  }
}
