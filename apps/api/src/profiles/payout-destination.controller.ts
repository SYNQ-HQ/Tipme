import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type {
  ApiDataResponse,
  OwnPayoutDestinationState,
  OwnPayoutDestinationView,
  PayoutBank,
  PayoutBankResolveRequest,
  PayoutBankResolveResponse,
  PayoutDestinationCodeRequest,
  PayoutDestinationUpdateRequest,
} from '@tipme/contracts';
import {
  payoutBankResolveSchema,
  payoutDestinationCodeSchema,
  payoutDestinationUpdateSchema,
  recordedProviderName,
} from '@tipme/contracts';
import {
  bankAccountAt,
  bankAccountHash,
  cleanAccountName,
  collectionModeOf,
  getBachsAccountRecoveryTarget,
  getPaymentAccountRecipient,
  getPayoutDestination,
  payoutAccountNameOf,
  payoutBankChangesFrom,
  reportProviderKeyRefused,
  refreshPendingDestination,
  withdrawalsFrozen,
  requestPayoutDestinationCode,
  setPayoutDestination,
  spendPayoutDestinationCode,
  type MailSealing,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import {
  BachsApiError,
  BankCurrencyError,
  bachsEnvironment,
  type PayoutPort,
} from '@tipme/payments';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import {
  PAYOUT_PROVIDERS_TOKEN,
  WITHDRAWAL_PROVIDER_TOKEN,
} from '../checkout/payment-provider.provider.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException, codeRefused } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  PARTNER_QUOTE_CACHE,
  type RedisPartnerQuoteCache,
} from '../infra/partner-quote-cache.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { LOGGER } from '../tokens.js';
import {
  activeFirst,
  registerBankEverywhere,
} from './register-bank-everywhere.js';

// Banks rarely change, and each read of the list is a provider call that shares a rate limit with
// payouts. A refused or new bank code is the provider's to answer, so a day's staleness is harmless.
const BANK_LIST_TTL_MS = 24 * 60 * 60 * 1000;

type DestinationProvider = Pick<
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
 * The bank account a recipient is paid to. The full number passes through to the provider and is
 * never stored or logged; the recipient sees only the bank's name and the last four digits.
 */
@Controller('v1')
@UseGuards(SessionGuard, CsrfGuard)
export class PayoutDestinationController {
  private banksCache: { banks: PayoutBank[]; at: number } | null = null;
  /**
   * The holder-name lookup's limit (review M1): it runs after the email code is spent, so a slow
   * partner skips the name instead of holding the bank change. Public only for tests.
   */
  holderNameTimeoutMs = 3_000;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(WITHDRAWAL_PROVIDER_TOKEN)
    private readonly provider: DestinationProvider,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(PARTNER_QUOTE_CACHE)
    private readonly partnerCache: RedisPartnerQuoteCache,
    /** Every configured provider: a bank change is registered at each one holding the owner's money. */
    // Optional only for tests that build the controller by hand; Nest always injects it.
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly providers?: {
      active: DestinationProvider;
      withdrawOnly: readonly DestinationProvider[];
    },
  ) {}

  @Get('payout-banks')
  @RateLimit('bank_list')
  async banks(): Promise<ApiDataResponse<PayoutBank[]>> {
    return { data: await this.listBanks() };
  }

  @Post('me/payout-destination/resolve')
  @HttpCode(200)
  // Each lookup costs a provider call, and repeated ones could map strangers' accounts to names.
  @RateLimit('bank_resolve')
  async resolve(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(payoutBankResolveSchema))
    body: PayoutBankResolveRequest,
  ): Promise<ApiDataResponse<PayoutBankResolveResponse>> {
    const { profileId, verifiedEmail } = await this.recipient(auth.userId);
    if (!verifiedEmail)
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    const { reference } = await this.accountRoute(profileId);
    if (!reference) throw new CodedHttpException(409, 'PAYOUT_SETUP_NEEDED');
    const resolved = await this.calling('resolve', () =>
      this.provider.resolveBankAccount(body),
    );
    return {
      data: resolved
        ? { resolved: true, accountName: resolved.accountName }
        : { resolved: false },
    };
  }

  @Post('me/payout-destination/code')
  @HttpCode(202)
  @RateLimit('auth_code')
  async requestCode(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(payoutDestinationCodeSchema))
    body: PayoutDestinationCodeRequest,
  ): Promise<ApiDataResponse<{ sent: true }>> {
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
        bank: { ...body, owner: 'me', bankName: bank.name },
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

  @Get('me/payout-destination')
  @Header('Cache-Control', 'no-store')
  @RateLimit('bank_read')
  async current(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<OwnPayoutDestinationState>> {
    const { profileId } = await this.recipient(auth.userId);
    const { reference } = await this.accountRoute(profileId);
    await refreshPendingDestination(this.database.db, this.provider, {
      profileId,
      accountReference: reference,
      log: (entry) => this.logger.warn(entry),
    });
    const changesFrom = await payoutBankChangesFrom(this.database.db, {
      userId: auth.userId,
    });
    return {
      data: {
        destination: await this.view(profileId),
        bankChangesFrom: changesFrom?.toISOString() ?? null,
      },
    };
  }

  @Put('me/payout-destination')
  @RateLimit('auth_verify')
  async update(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(payoutDestinationUpdateSchema))
    body: PayoutDestinationUpdateRequest,
  ): Promise<ApiDataResponse<OwnPayoutDestinationView | null>> {
    const recipient = await this.recipient(auth.userId);
    // You collect (Task 13): a collect recipient's bank goes through /v1/me/collect/bank, where our
    // payment partner checks it against their locked name. This form is not theirs.
    if (
      (await collectionModeOf(this.database.db, recipient.profileId)) ===
      'collect'
    )
      throw new CodedHttpException(404, 'NOT_FOUND');
    if (!recipient.verifiedEmail)
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    const { profileId } = recipient;
    // Everything that can be refused without spending the code is refused first.
    if (await withdrawalsFrozen(this.database.db, { profileId }))
      throw new CodedHttpException(409, 'WITHDRAWALS_PAUSED');
    const { reference } = await this.accountRoute(profileId);
    if (!reference) throw new CodedHttpException(409, 'PAYOUT_SETUP_NEEDED');
    const bank = (await this.listBanks()).find(
      ({ code }) => code === body.bankCode,
    );
    if (!bank) throw new CodedHttpException(400, 'PAYOUT_DESTINATION_REFUSED');

    const checked = await spendPayoutDestinationCode(this.database.db, {
      userId: auth.userId,
      code: body.emailCode,
      secret: this.config.AUTH_CODE_SECRET,
      bank: {
        owner: 'me',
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

    // The holder name shown to them (owner, 13 Dec 2026) is the bank's own answer, never the one
    // the browser sent. Best effort, within holderNameTimeoutMs: no answer, a timeout, a 429 or any
    // failure saves the bank with none, as before, and the backfill can fill it later.
    const accountName = await this.holderName(body);

    // Spec 2026-12-05 §4.5: the same-bank check covers direct pages. The keyed hash comes from the
    // number in this request, and is all of it that is kept beyond the last four digits.
    const accountHash = bankAccountHash(
      this.sealing,
      body.bankCode,
      body.accountNumber,
    );
    // Spec §6: the active provider decides the answer, as before; every other provider holding
    // the person's money gets the same bank, and one that refuses leaves only its part to fix.
    const owner = { profileId };
    const providers = activeFirst(this.provider, this.providers);
    await registerBankEverywhere({
      db: this.database.db,
      owner,
      providers,
      accountRefFor: (provider) =>
        provider === this.provider
          ? Promise.resolve(reference)
          : bankAccountAt(this.database.db, owner, provider),
      bank: {
        accountNumber: body.accountNumber,
        accountName: body.accountName,
        bankCode: body.bankCode,
        bankName: bank.name,
      },
      callActive: (step, call) => this.calling(step, call),
      onActiveUnread: (error) => this.logFailure('read', error),
      log: (entry) => this.logger.warn(entry),
      save: async (provider, added, status, changeId, accountReference) => {
        await setPayoutDestination(this.database.db, {
          sealing: this.sealing,
          profileId,
          provider: recordedProviderName(provider.name),
          destinationRef: added.destinationRef,
          bankCode: bank.code,
          bankName: bank.name,
          last4: body.accountNumber.slice(-4),
          status,
          changeId,
          // A reset that archived this account meanwhile refuses the save (spec §4.6).
          accountReference,
          // A page saving an account another page uses is the one held (spec 2026-12-05 §4.5, D10).
          accountHash,
          ...(accountName ? { accountName } : {}),
        });
      },
    });
    // The quote's provider figures belong to the old bank, at every provider. The new destination
    // rows change the cache keys anyway, so a failed invalidation still never shows the old answer.
    await Promise.all(
      providers.map((provider) =>
        this.partnerCache.invalidate({ provider: provider.name, profileId }),
      ),
    );
    return { data: await this.view(profileId) };
  }

  /** Their own bank, with its holder name: this route's signed-in owner only. */
  private async view(
    profileId: string,
  ): Promise<OwnPayoutDestinationView | null> {
    const provider = recordedProviderName(this.provider.name);
    const current = await getPayoutDestination(this.database.db, {
      profileId,
      provider,
    });
    return (
      current && {
        status: current.status,
        bankName: current.bankName,
        last4: current.last4,
        accountName: await payoutAccountNameOf(this.database.db, {
          profileId,
          provider,
          sealing: this.sealing,
          log: (entry) => this.logger.warn(entry),
        }),
      }
    );
  }

  /**
   * The bank's holder name for the account, or null. Never throws, never logs the name, and never
   * reports the key (a 401/403 here is left to the add that follows, which does).
   */
  private async holderName(account: {
    accountNumber: string;
    bankCode: string;
  }): Promise<string | null> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error('Holder name lookup timed out');
        error.name = 'TimeoutError';
        reject(error);
      }, this.holderNameTimeoutMs);
    });
    try {
      const resolved = await Promise.race([
        this.provider.resolveBankAccount({
          accountNumber: account.accountNumber,
          bankCode: account.bankCode,
        }),
        timeout,
      ]);
      return resolved ? cleanAccountName(resolved.accountName) : null;
    } catch (error) {
      this.logFailure('account_name', error);
      return null;
    } finally {
      clearTimeout(timer);
    }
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

  /** The account destinations hang from; the pretend provider has none, so the profile stands in. */
  private async accountRoute(
    profileId: string,
  ): Promise<{ reference: string | null }> {
    if (this.provider.capabilities?.connectedAccounts === false)
      return { reference: profileId };
    const environment = bachsEnvironment(this.provider.name);
    if (!environment) return { reference: null };
    const account = await getBachsAccountRecoveryTarget(
      this.database.db,
      profileId,
      environment,
    );
    return { reference: account?.providerAccountReference ?? null };
  }

  private async recipient(userId: string) {
    const recipient = await getPaymentAccountRecipient(
      this.database.db,
      userId,
    );
    if (!recipient) throw new CodedHttpException(404, 'NOT_FOUND');
    return recipient;
  }

  /** A provider's refusal of the bank details is a 400-level answer; anything else is it being unreachable. */
  private async calling<T>(step: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logFailure(step, error);
      if (error instanceof BankCurrencyError)
        throw new CodedHttpException(422, 'PAYOUT_DESTINATION_REFUSED');
      // Our key, not their bank: they try again later and staff are told. No payout is involved.
      if (
        error instanceof BachsApiError &&
        (error.statusCode === 401 || error.statusCode === 403)
      ) {
        await reportProviderKeyRefused(this.database.db, {}).catch(() =>
          this.logFailure('report_key_refused', new Error('not recorded')),
        );
        throw new CodedHttpException(503, 'PAYOUT_PROVIDER_UNAVAILABLE');
      }
      if (
        error instanceof BachsApiError &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        error.statusCode !== 429
      )
        throw new CodedHttpException(422, 'PAYOUT_DESTINATION_REFUSED');
      throw new CodedHttpException(503, 'PAYOUT_PROVIDER_UNAVAILABLE');
    }
  }

  // The error's type only: a provider message could repeat what it was sent.
  private logFailure(step: string, error: unknown): void {
    this.logger.warn({
      event: 'payout_destination.provider_failed',
      step,
      error: error instanceof Error ? error.name : typeof error,
    });
  }
}
