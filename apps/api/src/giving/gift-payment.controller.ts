import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  giftPaymentRequestSchema,
  type ApiDataResponse,
  type GiftPaymentOpened,
  type GiftPaymentRequest,
  type GiftPaymentView,
} from '@tipme/contracts';
import {
  featureOn,
  giftPaymentView,
  openGiftPayment,
  OperationError,
  PersistenceError,
  type GiftCollections,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Response } from 'express';
import { classifyBachsStartError } from '../checkout/checkout.service.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DeferredZodValidation } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import { GIFT_COLLECTIONS } from './gift-collection.provider.js';
import { requireGiftToken } from './gift-token.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/** Checked after the token, so a request without one learns nothing about the route. */
const paymentBody = new DeferredZodValidation(giftPaymentRequestSchema, false);

/**
 * Paying a gift on TipMe's own page (owner, 28 Dec 2026; spec 2026-12-22-own-checkout-design), as
 * tip-payment.controller.ts is for tips: what the page shows, and opening the gift's one payment. Only
 * for the holder of the gift's receipt token. An opened payment's secret is in the POST's answer and
 * nowhere else: never stored, logged or cached. With the `giving` switch off it is an unknown path.
 */
@Controller('v1/gifts')
@UseGuards(GivingEnabledGuard)
export class GiftPaymentController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(GIFT_COLLECTIONS) private readonly collections: GiftCollections,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Get(':giftId/payment')
  async view(
    @Param('giftId') giftId: string,
    @Headers('authorization') authorization: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<GiftPaymentView>> {
    await this.admit(giftId, authorization, response);
    const found = await giftPaymentView(this.database.db, giftId);
    if (!found) throw new CodedHttpException(404, 'NOT_FOUND');
    return {
      data: {
        ...found.gift,
        now: new Date().toISOString(),
        payment: await this.payment(giftId, found.payment),
        scriptUrl: this.collections.collect.ownPage?.scriptUrl ?? null,
      },
    };
  }

  @Post(':giftId/payment')
  @HttpCode(200)
  async open(
    @Param('giftId') giftId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body(paymentBody) body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<GiftPaymentOpened>> {
    await this.admit(giftId, authorization, response);
    const { ui }: GiftPaymentRequest = paymentBody.check(body);
    const { db } = this.database;
    const [live, collectOn, ownPage] = await Promise.all([
      featureOn(db, 'live_payments'),
      featureOn(db, 'giving_collect'),
      featureOn(db, 'own_checkout_gifts'),
    ]);
    try {
      return {
        data: await openGiftPayment(db, this.collections, {
          giftId,
          ui,
          ownPage,
          held: !live,
          collectOn,
          webOrigin: this.config.WEB_ORIGIN,
        }),
      };
    } catch (error) {
      if (
        error instanceof OperationError &&
        error.code === 'LIVE_PAYMENTS_HELD'
      )
        throw new CodedHttpException(409, 'GIVING_NOT_OPEN');
      if (error instanceof OperationError || error instanceof PersistenceError)
        throw error;
      // The partner refused, or its answer never came. Then the gift waits, and the next ask repeats
      // the same one (openGiftPayment).
      const { outcome, diagnostic } = classifyBachsStartError(error);
      this.logger.warn({
        event:
          outcome === 'failed'
            ? 'payment.start_rejected'
            : 'payment.start_unknown',
        gift_id: giftId,
        ui,
        ...diagnostic,
      });
      if (outcome === 'failed')
        throw new CodedHttpException(502, 'PAYMENT_START_REJECTED');
      throw new CodedHttpException(503, 'PROVIDER_OUTCOME_UNKNOWN');
    }
  }

  private async payment(
    giftId: string,
    found: { reference: string } | 'partner' | null,
  ): Promise<GiftPaymentView['payment']> {
    if (found === null) return { open: false, ui: null, expiresAt: null };
    const { ownPage } = this.collections.collect;
    if (found === 'partner' || !ownPage)
      return { open: true, ui: 'hosted', expiresAt: null };
    try {
      const { open, ui, expiresAt } = await ownPage.read(found.reference);
      return { open, ui, expiresAt: expiresAt?.toISOString() ?? null };
    } catch (error) {
      // The page still shows the gift; what is open is then only what TipMe itself recorded.
      this.logger.warn({
        event: 'payment.read_failed',
        gift_id: giftId,
        error: error instanceof Error ? error.name : typeof error,
      });
      return { open: true, ui: null, expiresAt: null };
    }
  }

  private async admit(
    giftId: string,
    authorization: string | undefined,
    response: Response,
  ): Promise<void> {
    response.setHeader('Cache-Control', 'private, no-store');
    requireGiftToken(this.config.STATUS_TOKEN_SECRET, giftId, authorization);
    await this.limits.consumeGiftPayment(giftId);
  }
}
