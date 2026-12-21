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
  OAUTH_CLIENT_ID_PATTERN,
  type ApiDataResponse,
  type AppEarningsView,
  type AppFeeLinePage,
} from '@tipme/contracts';
import { appEarnings, appFeeLines, appFeeLinesCsv } from '@tipme/database';
import type { Response } from 'express';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { DeveloperOpenGuard } from '../developer-webhooks/developer-open.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { OAuthAppsOpenGuard } from './oauth-apps-open.guard.js';

const clientIdOf = (raw: string): string => {
  if (!OAUTH_CLIENT_ID_PATTERN.test(raw))
    throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
  return raw;
};

/**
 * App earnings (public API step 9, F2 and F4): an app's own fees, read by its owner only (anyone
 * else: 404). The withdrawal (F3) is not here yet: it waits on the owner's call on plan decision 6
 * (transfer from TipMe's account, then the payout), so `developer_app_fees` stays not built.
 */
@Controller('v1/me/developer/apps/:clientId/earnings')
@UseGuards(DeveloperOpenGuard, OAuthAppsOpenGuard, SessionGuard, CsrfGuard)
export class AppEarningsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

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
