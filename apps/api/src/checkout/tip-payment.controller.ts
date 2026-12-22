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
} from '@nestjs/common';
import {
  tipPaymentRequestSchema,
  type ApiDataResponse,
  type TipPaymentOpened,
  type TipPaymentRequest,
  type TipPaymentView,
} from '@tipme/contracts';
import type { Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DeferredZodValidation } from '../http/zod-validation.pipe.js';
import { CheckoutService } from './checkout.service.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { requireStatusToken } from './status-token.js';

/** Checked after the token, so a request without one learns nothing about the route. */
const paymentBody = new DeferredZodValidation(tipPaymentRequestSchema, false);

/**
 * TipMe's own payment page (spec 2026-12-22-own-checkout-design): what it shows, and opening the
 * tip's payment. Only for the holder of the tip's receipt token, refused exactly as the status route
 * refuses (404). An opened payment's secret is in the POST's answer and nowhere else: never stored,
 * logged or cached.
 */
@Controller('v1/tips')
export class TipPaymentController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(CheckoutService) private readonly checkout: CheckoutService,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
  ) {}

  @Get(':tipId/payment')
  async view(
    @Param('tipId') tipId: string,
    @Headers('authorization') authorization: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<TipPaymentView>> {
    await this.admit(tipId, authorization, response);
    return { data: await this.checkout.payment(tipId) };
  }

  @Post(':tipId/payment')
  @HttpCode(200)
  async open(
    @Param('tipId') tipId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body(paymentBody) body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<TipPaymentOpened>> {
    await this.admit(tipId, authorization, response);
    const { ui }: TipPaymentRequest = paymentBody.check(body);
    return { data: await this.checkout.openPayment(tipId, ui) };
  }

  private async admit(
    tipId: string,
    authorization: string | undefined,
    response: Response,
  ): Promise<void> {
    response.setHeader('Cache-Control', 'private, no-store');
    requireStatusToken(this.config.STATUS_TOKEN_SECRET, tipId, authorization);
    await this.limits.consumeTipPayment(tipId);
  }
}
