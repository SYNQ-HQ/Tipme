import {
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { ApiDataResponse, GiftReceipt } from '@tipme/contracts';
import { giftReceiptView } from '@tipme/database';
import type { Response } from 'express';
import { z } from 'zod';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { verifyGiftToken } from './gift-token.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

const giftIdSchema = z.uuid();

/**
 * A giver's receipt (Task 12, spec §6.1 "Receipts"). Readable only with the gift's status token; a
 * wrong or missing token is indistinguishable from an unknown gift (404), so it reveals nothing.
 * This route is the giver's own; the organisation's admins download a receipt from their dashboard
 * (Task 11, G-R22). It reads what is stored: a gift is `successful` only once the server has read the
 * payment back (Task 18), never because someone came back to this page. With the `giving` switch off
 * it is an unknown path.
 */
@Controller('v1/gifts')
@UseGuards(GivingEnabledGuard)
export class GiftReceiptController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get(':giftId/receipt')
  async receipt(
    @Param('giftId') giftId: string,
    @Headers('authorization') authorization: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<GiftReceipt>> {
    response.setHeader('Cache-Control', 'private, no-store');
    const token = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(
      authorization ?? '',
    )?.[1];
    if (
      !token ||
      !giftIdSchema.safeParse(giftId).success ||
      !verifyGiftToken(this.config.STATUS_TOKEN_SECRET, giftId, token)
    )
      throw new CodedHttpException(404, 'NOT_FOUND');
    const view = await giftReceiptView(this.database.db, giftId);
    if (!view) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: view };
  }
}
