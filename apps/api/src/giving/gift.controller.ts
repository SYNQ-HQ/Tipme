import {
  Body,
  Controller,
  Headers,
  Inject,
  Post,
  Req,
  Res,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  giftStartSchema,
  type ApiDataResponse,
  type GiftStart,
  type GiftStarted,
} from '@tipme/contracts';
import {
  currentGiftTotalOf,
  featureOn,
  OperationError,
  PersistenceError,
  startGift,
  type GiftCollections,
  type MailSealing,
} from '@tipme/database';
import type { Request, Response } from 'express';
import { RATE_LIMIT_ROUTE } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  CodedHttpException,
  GiftTotalChangedException,
} from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { GIFT_COLLECTIONS } from './gift-collection.provider.js';
import { givingReadinessNow } from './giving-readiness.js';
import { GiftRateLimit } from './gift-rate-limit.js';
import { giftTokenOf } from './gift-token.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/**
 * `POST /v1/gifts` (Task 18, spec §6.1 step 5): a guest starts a gift. No session and no CSRF token
 * (a giver has no account), never cached. The server checks the address, amount and fields again
 * (startGift) and answers where to pay and the receipt's token. The same `idempotencyKey` is the same
 * gift and checkout. Limited per device, organisation and address (gift-rate-limit.ts). With the
 * `giving` switch off it is an unknown path.
 */
@Controller('v1/gifts')
@UseGuards(GivingEnabledGuard)
export class GiftController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(GIFT_COLLECTIONS) private readonly collections: GiftCollections,
    @Inject(GiftRateLimit) private readonly limits: GiftRateLimit,
  ) {}

  @Post()
  // For the route docs only: the limit is GiftRateLimit's (per device, organisation and address),
  // counted in the handler once the organisation is known, not RateLimitGuard's.
  @SetMetadata(RATE_LIMIT_ROUTE, 'gift_start')
  async start(
    @Body(new ZodValidationPipe(giftStartSchema)) body: GiftStart,
    @Headers('x-tipme-device') device: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<GiftStarted>> {
    response.setHeader('Cache-Control', 'no-store');
    // The live payments hold (spec 2026-12-14): no new gift starts and the partner isn't asked; a
    // retry by its key still gets the gift it made, so a checkout already started can finish. The
    // giver reads general "opens soon" words, never that the organisation isn't taking gifts.
    const held = !(await featureOn(this.database.db, 'live_payments'));
    await this.limits.consume({
      device,
      ip: request.ip,
      organisation: body.organisation,
    });
    try {
      return {
        data: await startGift(
          this.database.db,
          this.collections,
          this.sealing,
          {
            ...body,
            collectOn: (
              await givingReadinessNow(this.database.db, this.collections)
            ).collectOn,
            urls: { webOrigin: this.config.WEB_ORIGIN },
            ...(held ? { held: true } : {}),
            ...((await featureOn(this.database.db, 'own_checkout_gifts'))
              ? { ownPage: true }
              : {}),
            receiptTokenOf: (giftId) =>
              giftTokenOf(this.config.STATUS_TOKEN_SECRET, giftId),
          },
        ),
      };
    } catch (error) {
      const total = currentGiftTotalOf(error);
      if (total !== null) throw new GiftTotalChangedException(total.toString());
      if (
        error instanceof OperationError &&
        error.code === 'LIVE_PAYMENTS_HELD'
      )
        throw new CodedHttpException(409, 'GIVING_NOT_OPEN');
      if (error instanceof OperationError || error instanceof PersistenceError)
        throw error;
      // The provider's answer never came: the gift waits, and the same key asks again.
      throw new CodedHttpException(503, 'PROVIDER_OUTCOME_UNKNOWN');
    }
  }
}
