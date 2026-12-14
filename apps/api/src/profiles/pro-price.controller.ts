import { Controller, Get, Header, Inject } from '@nestjs/common';
import type {
  ApiDataResponse,
  ProPrice,
  PublicProPrice,
} from '@tipme/contracts';
import { currentProPrice, featureOn } from '@tipme/database';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';

/** The old price shown struck through, only when staff set one (owner, 13 Dec 2026). */
export const oldPriceOf = (price: {
  oldAmountMinor: bigint | null;
}): { oldAmountMinor?: string } =>
  price.oldAmountMinor === null
    ? {}
    : { oldAmountMinor: String(price.oldAmountMinor) };

/**
 * Paid Pro (ADR-0015): what a month of Pro costs today, for anyone. The server is the only source
 * of the price; the web app shows what this says and never a number of its own. `billingOn` is
 * only the copy's switch: live money's own gates per page are in `GET /v1/me/pro`.
 */
@Controller('v1/pro')
export class ProPriceController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get('price')
  @Header('Cache-Control', 'public, max-age=60')
  async price(): Promise<ApiDataResponse<PublicProPrice>> {
    const price = await currentProPrice(this.database.db);
    if (!price) throw new CodedHttpException(404, 'PRO_PRICE_NOT_SET');
    return {
      data: {
        amountMinor: String(price.amountMinor),
        ...oldPriceOf(price),
        currency: price.currency,
        interval: 'month',
        billingOn: await featureOn(this.database.db, 'pro_billing'),
      },
    };
  }

  /**
   * What a month of Business Pro costs today, for anyone: the dashboard Home's business band says
   * it (plan 2026-12-12-dashboard-home-fidelity, Task 9). Same shape as the personal price, without
   * the buying switch, which the band does not need.
   */
  @Get('business-price')
  @Header('Cache-Control', 'public, max-age=60')
  async businessPrice(): Promise<ApiDataResponse<ProPrice>> {
    const price = await currentProPrice(
      this.database.db,
      new Date(),
      'business',
    );
    if (!price) throw new CodedHttpException(404, 'BUSINESS_PRO_PRICE_NOT_SET');
    return {
      data: {
        amountMinor: String(price.amountMinor),
        ...oldPriceOf(price),
        currency: price.currency,
        interval: 'month',
      },
    };
  }
}
