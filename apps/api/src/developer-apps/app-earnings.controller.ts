import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  appEarningsWithdrawalSchema,
  OAUTH_CLIENT_ID_PATTERN,
  type ApiDataResponse,
  type AppEarningsView,
  type AppEarningsWithdrawal,
  type AppEarningsWithdrawalInput,
  type AppFeeLinePage,
} from '@tipme/contracts';
import {
  appEarnings,
  appFeeLines,
  appFeeLinesCsv,
  myProfileId,
  requestAppEarningsWithdrawal,
  type MailSealing,
} from '@tipme/database';
import type { Response } from 'express';
import { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  PARTNER_QUOTE_CACHE,
  type RedisPartnerQuoteCache,
} from '../infra/partner-quote-cache.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import {
  PAYOUT_PROVIDERS_TOKEN,
  type PayoutProviderSet,
} from '../checkout/payment-provider.provider.js';

const clientIdOf = (raw: string): string => {
  if (!OAUTH_CLIENT_ID_PATTERN.test(raw))
    throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
  return raw;
};

/** As tip withdrawals: the client's key is a UUID. */
const idempotencyKeyPipe = new ZodValidationPipe(z.uuid());

/**
 * App earnings (public API step 9, F2–F4): an app's own fees, read and withdrawn by its owner only
 * (anyone else: 404). Owner, 21 Dec 2026: the fees move to the owner's receive-only account like tip
 * shares, and Withdraw (F3) is a normal payout from there, with the payment partner this copy pays
 * out with.
 */
@Controller('v1/me/developer/apps/:clientId/earnings')
// M-3 (round 4 ruling): no DeveloperOpenGuard / OAuthAppsOpenGuard here. Money already earned stays
// readable and withdrawable whatever those switches say, as with developer_app_fees going off.
// The owner’s You collect limits still apply inside the withdrawal.
@UseGuards(SessionGuard, CsrfGuard)
export class AppEarningsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly providers: PayoutProviderSet,
    @Inject(PARTNER_QUOTE_CACHE)
    private readonly partnerCache: RedisPartnerQuoteCache,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
  ) {}

  /**
   * M-9: an app payout spends from the owner's own receive-only account, so the owner's withdrawal
   * quote must ask the partner again (as a tip withdrawal does, dashboard.controller.ts).
   */
  private async invalidateQuotes(userId: string): Promise<void> {
    const profileId = await myProfileId(this.database.db, userId);
    await Promise.all(
      [this.providers.active, ...this.providers.withdrawOnly].map((provider) =>
        this.partnerCache.invalidate({ provider: provider.name, profileId }),
      ),
    );
  }

  /**
   * F3: withdraw App earnings (the ₦50 fee from the amount, ₦2,000 at least). While the
   * `withdrawal_pin` switch is on it needs the owner's PIN (ADR-0017).
   */
  @Post('withdrawals')
  async withdraw(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(appEarningsWithdrawalSchema))
    body: AppEarningsWithdrawalInput,
  ): Promise<ApiDataResponse<AppEarningsWithdrawal>> {
    const clientId = clientIdOf(raw);
    const key = idempotencyKeyPipe.transform(idempotencyKey, {
      type: 'custom',
      data: 'idempotency-key',
    });
    if (body.pin !== undefined)
      await this.limits.consumeForPerson('withdrawal_pin', auth.userId);
    const active = this.providers.active;
    await this.invalidateQuotes(auth.userId);
    const result = await requestAppEarningsWithdrawal(this.database.db, {
      clientId,
      ownerUserId: auth.userId,
      amountMinor: BigInt(body.amountMinor),
      idempotencyKey: key,
      provider: {
        name: active.name,
        ...(active.capabilities ? { capabilities: active.capabilities } : {}),
      },
      pin: {
        entered: body.pin,
        secret: this.config.AUTH_CODE_SECRET,
        sealing: this.sealing,
      },
    });
    await this.invalidateQuotes(auth.userId);
    return { data: result };
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
  ): Promise<ApiDataResponse<AppEarningsView>> {
    const view = await appEarnings(this.database.db, {
      clientId: clientIdOf(raw),
      ownerUserId: auth.userId,
    });
    if (!view) throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
    return { data: view };
  }

  @Get('fees')
  @Header('Cache-Control', 'private, no-store')
  async fees(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
    @Query('cursor') cursor?: string,
  ): Promise<ApiDataResponse<AppFeeLinePage>> {
    const page = await appFeeLines(this.database.db, {
      clientId: clientIdOf(raw),
      ownerUserId: auth.userId,
      ...(cursor ? { cursor: cursor.slice(0, 200) } : {}),
    });
    if (!page) throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
    return { data: page };
  }

  /** F4's "Download as CSV": the app's fees, tip by tip; never a supporter's name or message. */
  @Get('fees.csv')
  @Header('Cache-Control', 'private, no-store')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async csv(
    @CurrentUser() auth: AuthContext,
    @Param('clientId') raw: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const csv = await appFeeLinesCsv(this.database.db, {
      clientId: clientIdOf(raw),
      ownerUserId: auth.userId,
    });
    if (csv === null) throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
    const day = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="tipme-app-fees-${day}.csv"`,
    );
    return `﻿${csv}`;
  }
}
