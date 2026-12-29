import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  giftListQuerySchema,
  givingAuditQuerySchema,
  givingPeriodQuerySchema,
  type ApiDataResponse,
  type GiftDetailWithSettlement,
  type GiftListQuery,
  type GiftReceipt,
  type GiftRow,
  type GivingAuditRow,
  type GivingOverview,
  type GivingPage,
  type GivingPeriodQuery,
} from '@tipme/contracts';
import {
  OperationError,
  assertGiftInScope,
  exportGiftsCsv,
  giftDetail,
  giftReceiptView,
  givingOverview,
  listGifts,
  listGivingAudit,
  type MailSealing,
} from '@tipme/database';
import type { Response } from 'express';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/**
 * TipMe Giving, Task 11 (spec §6.5, §8): the organisation's dashboard. Reads only, signed in, under
 * `/v1/me/`. Successful gifts only in totals; a branch admin's every answer is their branch's; the
 * giver's email appears only when they shared it. Whoever may not see a thing gets exactly an
 * unknown organisation's answer. A gift's detail carries its fee and Paid out time; the Paid out
 * figure is the settlement's (`GET .../settlement/paid-out`), never mixed in here. No refund route:
 * TODO(slice 4). With the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/me/giving/organisations/:id')
@UseGuards(GivingEnabledGuard, SessionGuard)
export class GivingDashboardController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  async overview(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Query(new ZodValidationPipe(givingPeriodQuerySchema))
    query: GivingPeriodQuery,
  ): Promise<ApiDataResponse<GivingOverview>> {
    return {
      data: await givingOverview(
        this.database.db,
        auth.userId,
        organisationId,
        query,
      ),
    };
  }

  @Get('gifts')
  @Header('Cache-Control', 'private, no-store')
  async gifts(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Query(new ZodValidationPipe(giftListQuerySchema)) query: GiftListQuery,
  ): Promise<ApiDataResponse<GivingPage<GiftRow>>> {
    return {
      data: await listGifts(
        this.database.db,
        auth.userId,
        organisationId,
        query,
      ),
    };
  }

  /** The list's filters as CSV; needs `export`. Writes `export.csv` to the audit log. */
  @Get('gifts.csv')
  @RateLimit('giving_reports')
  @Header('Cache-Control', 'private, no-store')
  async csv(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Query(new ZodValidationPipe(giftListQuerySchema)) query: GiftListQuery,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const csv = await exportGiftsCsv(
      this.database.db,
      this.sealing,
      auth.userId,
      organisationId,
      { ...query, cursor: undefined, limit: undefined },
    );
    // The Lagos date (UTC+1, no daylight saving).
    const day = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    // Set only on success, so a refusal is the usual JSON error, not one labelled CSV.
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="tipme-giving-${day}.csv"`,
    );
    // A byte-order mark so spreadsheet apps read the naira sign and names as UTF-8.
    return `﻿${csv}`;
  }

  @Get('gifts/:giftId')
  @Header('Cache-Control', 'private, no-store')
  async gift(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('giftId') giftId: string,
  ): Promise<ApiDataResponse<GiftDetailWithSettlement>> {
    return {
      data: await giftDetail(
        this.database.db,
        this.sealing,
        auth.userId,
        organisationId,
        giftId,
      ),
    };
  }

  /**
   * The gift's receipt for the organisation to print (ruling G-R22): the giver's receipt fields,
   * never a contact. Seen only by whoever may see the gift (the branch scope included). The giver's
   * own token route (`/v1/gifts/:giftId/receipt`) is unchanged.
   */
  @Get('gifts/:giftId/receipt')
  @Header('Cache-Control', 'private, no-store')
  async receipt(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Param('giftId') giftId: string,
  ): Promise<ApiDataResponse<GiftReceipt>> {
    // Scope only: nothing about the giver is read, so no shared email is opened here.
    await assertGiftInScope(
      this.database.db,
      auth.userId,
      organisationId,
      giftId,
    );
    const view = await giftReceiptView(this.database.db, giftId);
    if (!view) throw new OperationError('NOT_A_GIVING_ADMIN');
    return { data: view };
  }

  @Get('audit')
  @Header('Cache-Control', 'private, no-store')
  async audit(
    @CurrentUser() auth: AuthContext,
    @Param('id') organisationId: string,
    @Query(new ZodValidationPipe(givingAuditQuerySchema))
    query: { cursor?: string },
  ): Promise<ApiDataResponse<GivingPage<GivingAuditRow>>> {
    return {
      data: await listGivingAudit(
        this.database.db,
        auth.userId,
        organisationId,
        query.cursor,
      ),
    };
  }
}
