import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type {
  ApiDataResponse,
  OrganisationBankUpdateRequest,
  OrganisationBankView,
  PayoutBank,
  PayoutBankResolveRequest,
  PayoutBankResolveResponse,
  PayoutDestinationCodeRequest,
} from '@tipme/contracts';
import {
  organisationBankUpdateSchema,
  payoutBankResolveSchema,
  payoutDestinationCodeSchema,
  recordedProviderName,
} from '@tipme/contracts';
import {
  assertSettlementNotFrozen,
  claimOrganisationReceiveOnlyAccount,
  givingSettlementOwner,
  givingSettlementSight,
  OperationError,
  organisationBankView,
  organisationSettlementAccounts,
  recordOrganisationReceiveOnlyAccount,
  refreshPendingOrganisationBanks,
  requestPayoutDestinationCode,
  setOrganisationBank,
  settlementRegisteredName,
  spendPayoutDestinationCode,
  type MailSealing,
} from '@tipme/database';
import { compareOrganisationBankName, nameWords } from '@tipme/domain';
import type { Logger } from '@tipme/observability';
import {
  BachsApiError,
  BankCurrencyError,
  type BachsProvider,
  type PayoutPort,
} from '@tipme/payments';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import {
  BACHS_PROVIDER_TOKEN,
  WITHDRAWAL_PROVIDER_TOKEN,
} from '../checkout/payment-provider.provider.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException, codeRefused } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { LOGGER } from '../tokens.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import {
  registerOrganisationBank,
  type OrganisationAccountTarget,
} from './giving-settlement-register.js';

// As the person's and the business's bank screens: the list rarely changes, and each read shares
// the payout rate limit.
const BANK_LIST_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * How often one organisation's bank read may ask the partner again about what it hasn't settled:
 * the reads share the provider key real payouts use, and the worker's sweep reads them too.
 */
const RECHECK_EVERY_MS = 60_000;
/** Pending bank rows one read asks about: an organisation has one per account (two). */
const RECHECK_MAX_BANKS = 4;

type SettlementProvider = Pick<
  PayoutPort,
  | 'listBanks'
  | 'resolveBankAccount'
  | 'addPayoutDestination'
  | 'payoutDestinationStatus'
> & {
  name: string;
  capabilities?: { connectedAccounts: boolean };
};

/**
 * Giving phase 2, slice 3a (spec §8): an organisation's bank and its receive-only partner account,
 * for its owner, who alone changes it (HQ admins, Finance and Viewers may read the bank). Anyone with another seat gets 403 GIVING_SETTLEMENT_NOT_ALLOWED and anyone
 * with none reads an unknown organisation (404), as everywhere in Giving. The bank's account name
 * is read by TipMe itself and checked against the organisation's approved registered name: no
 * words in common is refused with nothing written (here or at the partner), some words go to staff
 * review and hold withdrawals. The full account number passes through to the payment partner and
 * is never stored or logged.
 */
@Controller('v1/giving/organisations/:organisationId/settlement')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingSettlementController {
  private banksCache: { banks: PayoutBank[]; at: number } | null = null;
  /** When each organisation's bank was last re-read at the partner, by this process. */
  private readonly rechecked = new Map<string, number>();

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(WITHDRAWAL_PROVIDER_TOKEN)
    private readonly provider: SettlementProvider,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(BACHS_PROVIDER_TOKEN)
    private readonly bachs: BachsProvider | null,
  ) {}

  /**
   * The bank with its name check and the 24 hours after a change, or null before one is added.
   * The owner, HQ admins, Finance and Viewers read it; the rest of the routes are the owner's.
   */
  @Get('bank')
  @Header('Cache-Control', 'private, no-store')
  async bank(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
  ): Promise<ApiDataResponse<OrganisationBankView | null>> {
    await givingSettlementSight(this.database.db, auth.userId, organisationId);
    await this.recheck(organisationId);
    return { data: await this.view(organisationId) };
  }

  /**
   * What the partner hadn't settled when the bank was saved is asked again, at most once a minute
   * per organisation: the receive-only account while it isn't ACTIVE (its capabilities), and each of
   * the organisation's banks still `pending_review` (a read right after the add can lag at the
   * partner). Reads only; each failure is logged and the view answers with what is stored.
   */
  private async recheck(organisationId: string): Promise<void> {
    const now = Date.now();
    const last = this.rechecked.get(organisationId);
    if (last !== undefined && now - last < RECHECK_EVERY_MS) return;
    this.rechecked.set(organisationId, now);
    if (this.rechecked.size > 1_000)
      for (const [id, at] of this.rechecked)
        if (now - at >= RECHECK_EVERY_MS) this.rechecked.delete(id);
    const bachs = this.liveAccounts();
    if (bachs)
      try {
        const { receiveOnly } = await organisationSettlementAccounts(
          this.database.db,
          { organisationId, provider: 'bachs', environment: bachs.environment },
        );
        if (
          receiveOnly?.providerAccountReference &&
          receiveOnly.status !== 'ACTIVE'
        )
          await this.syncAccount(
            organisationId,
            receiveOnly.providerAccountReference,
            false,
          );
      } catch (error) {
        this.logFailure('recheck_account', error);
      }
    await refreshPendingOrganisationBanks(this.database.db, this.provider, {
      organisationId,
      environment: bachs ? bachs.environment : null,
      limit: RECHECK_MAX_BANKS,
      log: (entry) => this.logger.warn(entry),
    }).catch((error: unknown) => this.logFailure('recheck_banks', error));
  }

  /** The bank's own name for an account, for the owner to confirm before adding it. */
  @Post('bank/resolve')
  @HttpCode(200)
  @RateLimit('bank_resolve')
  async resolve(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
    @Body(new ZodValidationPipe(payoutBankResolveSchema))
    body: PayoutBankResolveRequest,
  ): Promise<ApiDataResponse<PayoutBankResolveResponse>> {
    await this.owner(auth, organisationId);
    const resolved = await this.calling('resolve', () =>
      this.provider.resolveBankAccount(body),
    );
    return {
      data: resolved
        ? { resolved: true, accountName: resolved.accountName }
        : { resolved: false },
    };
  }

  /** The code goes to the acting owner's own verified address, as for a person's bank. */
  @Post('bank/code')
  @HttpCode(202)
  @RateLimit('auth_code')
  async code(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
    @Body(new ZodValidationPipe(payoutDestinationCodeSchema))
    body: PayoutDestinationCodeRequest,
  ): Promise<ApiDataResponse<{ sent: true }>> {
    await this.owner(auth, organisationId);
    // The email names the bank, so it is one from our list, never words the browser sent.
    const bank = (await this.listBanks()).find(
      ({ code }) => code === body.bankCode,
    );
    if (!bank) throw new CodedHttpException(400, 'PAYOUT_DESTINATION_REFUSED');
    const answer = await requestPayoutDestinationCode(
      this.database.db,
      this.sealing,
      {
        userId: auth.userId,
        secret: this.config.AUTH_CODE_SECRET,
        bank: { ...body, owner: { organisationId }, bankName: bank.name },
      },
    );
    if (answer.status === 'no_email')
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    if (answer.status === 'held')
      throw new CodedHttpException(409, 'BANK_CHANGE_HELD');
    const refused = codeRefused(answer);
    if (refused) throw refused;
    return { data: { sent: true } };
  }

  /**
   * Adds or changes the organisation's bank, in this order:
   * 1. what can be refused without spending the code is: the organisation must be verified with an
   *    approved registered name, the bank must be listed, and a copy that talks to the partner
   *    must be able to make accounts. Then the owner's email code is spent;
   * 2. the account's name is read at the active provider and compared with the registered name.
   *    No words in common is 409 GIVING_BANK_NAME_MISMATCH, with nothing written to the partner
   *    or to TipMe (the code stays spent: a refusal by name is an answer);
   * 3. on a partner with connected accounts, the receive-only account is claimed and made once
   *    (the key is `tipme-org-acct-<row id>`) and set to pay out by hand. The pretend provider has
   *    no accounts: the organisation's id stands in;
   * 4. the bank is registered on every account the organisation has at that provider, one
   *    `payout_destinations` row each, all one change;
   * 5. a partial match is saved `review` and opens one staff review, a full match is `matched`;
   * 6. a new bank supersedes an open review, and one that replaces a bank waits 24 hours;
   * 7. the Giving audit `giving.bank_saved` and the bank-change email to the owner are written by
   *    the save itself.
   */
  @Put('bank')
  @RateLimit('auth_verify')
  async update(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
    @Body(new ZodValidationPipe(organisationBankUpdateSchema))
    body: OrganisationBankUpdateRequest,
  ): Promise<ApiDataResponse<OrganisationBankView | null>> {
    const { db } = this.database;
    await this.owner(auth, organisationId);
    await assertSettlementNotFrozen(db, auth.userId);
    const registeredName = await settlementRegisteredName(db, organisationId);
    const bank = (await this.listBanks()).find(
      ({ code }) => code === body.bankCode,
    );
    if (!bank) throw new CodedHttpException(400, 'PAYOUT_DESTINATION_REFUSED');
    const accounts = this.hasAccounts();
    if (accounts && !this.bachs)
      throw new CodedHttpException(409, 'PAYOUT_SETUP_NEEDED');
    const checked = await spendPayoutDestinationCode(db, {
      userId: auth.userId,
      code: body.emailCode,
      secret: this.config.AUTH_CODE_SECRET,
      bank: {
        owner: { organisationId },
        bankCode: body.bankCode,
        accountNumber: body.accountNumber,
      },
    });
    // With when the lock ends, as the 429 on a code request (review of #550, m2).
    const locked = codeRefused(checked);
    if (locked) throw locked;
    if (checked === 'no_email')
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    if (checked === 'held')
      throw new CodedHttpException(409, 'BANK_CHANGE_HELD');
    if (checked === 'expired')
      throw new CodedHttpException(400, 'CODE_EXPIRED');
    if (checked !== 'ok') throw new CodedHttpException(400, 'CODE_INVALID');

    // The bank's own name for the account, read by TipMe and never taken from the browser.
    const resolved = await this.calling('resolve', () =>
      this.provider.resolveBankAccount({
        accountNumber: body.accountNumber,
        bankCode: body.bankCode,
      }),
    );
    if (!resolved || nameWords(resolved.accountName).length === 0)
      throw new CodedHttpException(422, 'BANK_NAME_UNKNOWN');
    const outcome = compareOrganisationBankName(
      registeredName,
      resolved.accountName,
    );
    this.logger.warn({ event: 'giving_settlement.name_check', outcome });
    if (outcome === 'none')
      throw new OperationError('GIVING_BANK_NAME_MISMATCH');

    const targets = await this.targets(organisationId, auth.userId);
    await registerOrganisationBank({
      db,
      organisationId,
      provider: this.provider,
      accounts: targets,
      bank: {
        accountNumber: body.accountNumber,
        accountName: resolved.accountName,
        bankCode: bank.code,
        bankName: bank.name,
      },
      callActive: (step, call) => this.calling(step, call),
      onFirstUnread: (error) => this.logFailure('read', error),
      log: (entry) => this.logger.warn(entry),
      save: async (added, status, changeId, account, first) => {
        // A bank the partner refused is never saved: nothing would show it was not usable.
        if (status === 'rejected')
          throw new OperationError('PAYOUT_DESTINATION_REFUSED');
        await setOrganisationBank(db, {
          organisationId,
          userId: auth.userId,
          provider: recordedProviderName(this.provider.name),
          paymentAccountId: account.paymentAccountId,
          destinationRef: added.destinationRef,
          bankCode: bank.code,
          bankName: bank.name,
          last4: body.accountNumber.slice(-4),
          status,
          nameCheck: outcome === 'match' ? 'matched' : 'review',
          ...(outcome === 'partial' && first
            ? {
                review: {
                  bankAccountName: resolved.accountName,
                  registeredName,
                },
              }
            : {}),
          changeId,
          sealing: this.sealing,
        });
      },
    });
    // A bank in the organisation's name is what live asks for: the account may now be ready.
    const bachs = this.liveAccounts();
    if (bachs && targets[0]?.paymentAccountId)
      await this.syncAccount(
        organisationId,
        targets[0].accountReference,
        false,
      ).catch((error: unknown) => this.logFailure('sync_account', error));
    return { data: await this.view(organisationId) };
  }

  /** Owners only; no seat is an unknown organisation, another seat is refused. */
  private owner(auth: AuthContext, organisationId: string): Promise<void> {
    return givingSettlementOwner(this.database.db, auth.userId, organisationId);
  }

  /** The pretend provider has no partner accounts: the organisation's own id stands in for one. */
  private hasAccounts(): boolean {
    return this.provider.capabilities?.connectedAccounts !== false;
  }

  /** The partner adapter that can make accounts, when this copy talks to one. */
  private liveAccounts(): BachsProvider | null {
    return this.hasAccounts() ? this.bachs : null;
  }

  /**
   * The accounts the bank is registered on, the receive-only one (withdrawals are paid from it)
   * first, then the merchant account if the organisation has one with a reference. With the
   * pretend provider, the organisation itself.
   */
  private async targets(
    organisationId: string,
    userId: string,
  ): Promise<OrganisationAccountTarget[]> {
    const bachs = this.liveAccounts();
    if (!bachs)
      return [{ paymentAccountId: null, accountReference: organisationId }];
    const { id, reference } = await this.receiveOnlyAccount(
      organisationId,
      userId,
      bachs,
    );
    // This copy's environment only: an account in the other one is not this copy's to write to.
    const { merchant } = await organisationSettlementAccounts(
      this.database.db,
      { organisationId, provider: 'bachs', environment: bachs.environment },
    );
    return [
      { paymentAccountId: id, accountReference: reference },
      ...(merchant?.providerAccountReference
        ? [
            {
              paymentAccountId: merchant.id,
              accountReference: merchant.providerAccountReference,
            },
          ]
        : []),
    ];
  }

  /**
   * The organisation's receive-only account, claimed first and made once: a lost answer is asked
   * again with the SAME key, so the partner answers the same account and an organisation never gets
   * two. Payouts become TipMe's to make, and its capabilities are read.
   */
  private async receiveOnlyAccount(
    organisationId: string,
    userId: string,
    bachs: BachsProvider,
  ): Promise<{ id: string; reference: string }> {
    const where = {
      organisationId,
      provider: 'bachs',
      environment: bachs.environment,
    };
    const claim = await claimOrganisationReceiveOnlyAccount(this.database.db, {
      ...where,
      userId,
    });
    let reference = claim.account.providerAccountReference;
    if (claim.created || !reference) {
      if (!claim.contactEmail)
        throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
      try {
        const made = await bachs.createReceiveOnlyAccount({
          contactEmail: claim.contactEmail,
          country: 'NG',
          displayName: claim.registeredName,
          idempotencyKey: `tipme-org-acct-${claim.account.id}`,
        });
        reference = made.accountReference;
        if (made.holdsLocalCurrency === false)
          await bachs
            .holdLocalCurrency(reference)
            .catch((error: unknown) =>
              this.logFailure('local_currency', error),
            );
      } catch (error) {
        this.logFailure('create_account', error);
        await recordOrganisationReceiveOnlyAccount(this.database.db, {
          ...where,
          status: error instanceof BachsApiError ? 'FAILED' : 'UNKNOWN',
        });
        throw new CodedHttpException(
          503,
          error instanceof BachsApiError
            ? 'DEPENDENCY_UNAVAILABLE'
            : 'PROVIDER_OUTCOME_UNKNOWN',
        );
      }
    }
    if (!reference)
      throw new CodedHttpException(503, 'PROVIDER_OUTCOME_UNKNOWN');
    await this.syncAccount(organisationId, reference, true);
    return { id: claim.account.id, reference };
  }

  /**
   * Payouts become TipMe's to make (manual), then the account's payout and transfer capabilities
   * decide whether it is ready. Both calls are safe to repeat.
   */
  private async syncAccount(
    organisationId: string,
    reference: string,
    setManual: boolean,
  ) {
    const bachs = this.liveAccounts()!;
    const where = {
      organisationId,
      provider: 'bachs',
      environment: bachs.environment,
    };
    const { receiveOnly } = await organisationSettlementAccounts(
      this.database.db,
      where,
    );
    let manual = receiveOnly?.manualPayouts ?? false;
    if (!manual && setManual) {
      await this.calling('manual_payouts', () =>
        bachs.setManualPayouts(reference),
      );
      manual = true;
    }
    const capability = await this.calling('capability', () =>
      bachs.payoutCapability(reference),
    );
    return recordOrganisationReceiveOnlyAccount(this.database.db, {
      ...where,
      providerAccountReference: reference,
      status:
        capability.status === 'active'
          ? 'ACTIVE'
          : capability.status === 'restricted'
            ? 'RESTRICTED'
            : 'ONBOARDING',
      requirementsDue: capability.requirementsDue,
      manualPayouts: manual,
    });
  }

  private view(organisationId: string): Promise<OrganisationBankView | null> {
    return organisationBankView(this.database.db, {
      organisationId,
      provider: recordedProviderName(this.provider.name),
      now: new Date(),
      environment: this.liveAccounts()?.environment,
    });
  }

  private async listBanks(): Promise<PayoutBank[]> {
    const now = Date.now();
    if (this.banksCache && now - this.banksCache.at < BANK_LIST_TTL_MS)
      return this.banksCache.banks;
    const banks = await this.calling('banks', () =>
      this.provider.listBanks('NG'),
    );
    if (banks.length > 0) this.banksCache = { banks, at: now };
    return banks;
  }

  /** Any partner failure here is "unavailable": no payout is involved, so nothing is retried. */
  private async calling<T>(step: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logFailure(step, error);
      if (error instanceof BankCurrencyError)
        throw new CodedHttpException(422, 'PAYOUT_DESTINATION_REFUSED');
      throw new CodedHttpException(503, 'PAYOUT_PROVIDER_UNAVAILABLE');
    }
  }

  // The error's type only: a partner message could repeat what it was sent.
  private logFailure(step: string, error: unknown): void {
    this.logger.warn({
      event: 'giving_settlement.provider_failed',
      step,
      error: error instanceof Error ? error.name : typeof error,
    });
  }
}
