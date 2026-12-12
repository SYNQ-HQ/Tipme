import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  ApiDataResponse,
  GivingPage,
  OrganisationWithdrawalRow,
  WithdrawalQuoteResponse,
  WithdrawalRequestResult,
} from '@tipme/contracts';
import {
  organisationWithdrawalRequestSchema,
  organisationWithdrawalsQuerySchema,
  type OrganisationWithdrawalRequest,
} from '@tipme/contracts';
import {
  givingSeatOf,
  givingWithdrawalKeyUsed,
  listOrganisationWithdrawals,
  mayWithdrawUnderLock,
  OperationError,
  organisationWithdrawalQuote,
  requestGivingWithdrawalCode,
  requestOrganisationWithdrawal,
  safeError,
  spendGivingWithdrawalCode,
  withdrawalInReview,
  withdrawalsSwitchedOff,
  type MailSealing,
  type PayoutProviderSet,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { PAYOUT_PROVIDERS_TOKEN } from '../checkout/payment-provider.provider.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { withdrawalRequestResult } from '../dashboard/withdrawal-request-result.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { LOGGER } from '../tokens.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

const idempotencyKeyPipe = new ZodValidationPipe(z.uuid());

/**
 * Giving phase 2, slice 3b (spec §8): an organisation's withdrawals. The owner always may, and an
 * HQ admin the owner allowed; Finance, Viewers and branch admins may not (403
 * GIVING_WITHDRAW_NOT_ALLOWED). The owner, HQ admins and Finance read the list; any other seat gets
 * 403 GIVING_SETTLEMENT_NOT_ALLOWED. Anyone with no seat reads an unknown organisation (404). A
 * request needs a fresh code emailed to the asker's own address, spent once, and an
 * Idempotency-Key. Everything else (fee, limits, bank checks, partner accounts) is decided by
 * `requestOrganisationWithdrawal`. No answer here names the payment partner.
 */
@Controller('v1/giving/organisations/:organisationId/settlement')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingWithdrawController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly providers: PayoutProviderSet,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** What the organisation can withdraw now and, if nothing, why. Never moves money. */
  @Get('quote')
  @Header('Cache-Control', 'private, no-store')
  async quote(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
  ): Promise<ApiDataResponse<WithdrawalQuoteResponse>> {
    await this.mayWithdraw(auth, organisationId);
    const [quote, inReview] = await Promise.all([
      organisationWithdrawalQuote(this.database.db, {
        organisationId,
        providers: this.providers,
        onReadFailure: this.logReadFailure('quote'),
      }),
      withdrawalInReview(this.database.db, { organisationId }),
    ]);
    return {
      data:
        quote.state === 'ready'
          ? {
              ...quote,
              inReview,
              withdrawableMinor: quote.withdrawableMinor.toString(),
              ledgerMinor: quote.ledgerMinor.toString(),
              providerMinor: quote.providerMinor.toString(),
              capsMinor: quote.capsMinor.map((minor) => minor.toString()),
              feeMinor: quote.feeMinor.toString(),
              feePaidBy: quote.feePaidBy,
              feeParts: quote.feeParts.map((part) => ({
                capMinor: part.capMinor.toString(),
                feeMinor: part.feeMinor.toString(),
                feePaidBy: part.feePaidBy,
              })),
            }
          : { ...quote, inReview },
    };
  }

  /** The code goes to the asker's own verified address. */
  @Post('withdrawals/code')
  @HttpCode(202)
  @RateLimit('auth_code')
  async code(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
  ): Promise<ApiDataResponse<{ sent: true }>> {
    await this.mayWithdraw(auth, organisationId);
    const { status } = await requestGivingWithdrawalCode(
      this.database.db,
      this.sealing,
      { userId: auth.userId, secret: this.config.AUTH_CODE_SECRET },
    );
    if (status === 'no_email')
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    if (status === 'rate_limited')
      throw new CodedHttpException(429, 'TOO_MANY_CODES');
    if (status === 'locked')
      throw new CodedHttpException(429, 'SIGN_IN_LOCKED');
    return { data: { sent: true } };
  }

  /**
   * Recorded and queued here; the worker starts each payout, and TipMe never retries one. In order:
   * who may ask, the Idempotency-Key, the withdrawals switch, then the code is spent (a key already
   * used by this organisation is a replay, which needs no new code), then the request.
   */
  @Post('withdrawals')
  @RateLimit('auth_verify')
  async withdraw(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(organisationWithdrawalRequestSchema))
    body: OrganisationWithdrawalRequest,
  ): Promise<ApiDataResponse<WithdrawalRequestResult>> {
    const { db } = this.database;
    const key = idempotencyKeyPipe.transform(idempotencyKey, {
      type: 'custom',
      data: 'idempotency-key',
    });
    await this.mayWithdraw(auth, organisationId);
    // A paused switch refuses before the code is spent: the code would be wasted.
    if (await withdrawalsSwitchedOff(db))
      throw new OperationError('WITHDRAWALS_SWITCHED_OFF');
    if (!(await this.isReplay(organisationId, key))) {
      const checked = await spendGivingWithdrawalCode(db, {
        userId: auth.userId,
        code: body.emailCode,
        secret: this.config.AUTH_CODE_SECRET,
      });
      if (checked === 'locked')
        throw new CodedHttpException(429, 'SIGN_IN_LOCKED');
      if (checked === 'no_email')
        throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
      if (checked !== 'ok') throw new CodedHttpException(400, 'CODE_INVALID');
    }
    const result = await requestOrganisationWithdrawal(db, {
      organisationId,
      userId: auth.userId,
      amountMinor: BigInt(body.amountMinor),
      idempotencyKey: key,
      ...(body.feePaidBy ? { feePaidBy: body.feePaidBy } : {}),
      providers: this.providers,
      onReadFailure: this.logReadFailure('request'),
    });
    return { data: withdrawalRequestResult(result) };
  }

  /** Newest first; the cursor is the last row's group id. */
  @Get('withdrawals')
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
    @Param('organisationId') organisationId: string,
    @Query(new ZodValidationPipe(organisationWithdrawalsQuerySchema))
    query: { cursor?: string },
  ): Promise<ApiDataResponse<GivingPage<OrganisationWithdrawalRow>>> {
    return {
      data: await listOrganisationWithdrawals(this.database.db, {
        userId: auth.userId,
        organisationId,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }),
    };
  }

  /** No seat is an unknown organisation (404); any seat that may not withdraw is refused. */
  private async mayWithdraw(
    auth: AuthContext,
    organisationId: string,
  ): Promise<void> {
    await givingSeatOf(this.database.db, auth.userId, organisationId);
    await mayWithdrawUnderLock(this.database.db, auth.userId, organisationId);
  }

  /** This organisation already has a payout under the key: asking again is a replay. */
  private isReplay(organisationId: string, key: string): Promise<boolean> {
    return givingWithdrawalKeyUsed(this.database.db, { organisationId, key });
  }

  /** Names the provider in staff logs only, never in what the asker is sent. */
  private logReadFailure(during: 'quote' | 'request') {
    return (failure: ReturnType<typeof safeError>, provider: string) =>
      this.logger.warn({
        event: 'giving_withdrawal.provider_read_failed',
        during,
        provider,
        ...failure,
      });
  }
}
