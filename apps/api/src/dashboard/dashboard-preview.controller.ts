import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  DASHBOARD_PREVIEW_HEADER,
  myDashboardPreviewSetSchema,
  type ApiDataResponse,
  type DashboardPreviewCheck,
  type MyDashboardPreview,
  type MyDashboardPreviewSetRequest,
} from '@tipme/contracts';
import {
  dashboardPreviewFor,
  setDashboardPreviewChoice,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { DashboardTrial } from './dashboard-trial.js';
import {
  dashboardPreviewKey,
  readDashboardPreviewTicket,
  signDashboardPreviewTicket,
} from './dashboard-preview-ticket.js';

/**
 * Preview emails for the new dashboard (owner, 13 Dec 2026). With the dashboard_poster switch on,
 * everyone sees the new dashboard, as before. With it off, a person whose verified email staff
 * listed chooses (the new one by default); anyone else sees today's. /health/release is unchanged
 * and never carries the list.
 */
@Controller()
export class DashboardPreviewController {
  private readonly key: Buffer;

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(DashboardTrial) private readonly trial: DashboardTrial,
  ) {
    this.key = dashboardPreviewKey(config.AUTH_CODE_SECRET);
  }

  private async view(userId: string): Promise<MyDashboardPreview> {
    const [global, mine, trial] = await Promise.all([
      this.switches.on('dashboard_poster'),
      dashboardPreviewFor(this.database.db, userId),
      this.trial.mine(userId),
    ]);
    const canChoose = mine.listed && !global;
    return {
      canChoose,
      useNew: mine.useNew,
      on: global || mine.useNew,
      // A fresh one on every read: each dashboard visit renews the 30 days while listed.
      ticket:
        canChoose && mine.useNew && mine.entryId
          ? signDashboardPreviewTicket(this.key, {
              entryId: mine.entryId,
              userId,
              issuedAt: Date.now(),
            })
          : null,
      // Absent, not false, for everyone else: nothing says there is a trial.
      ...(trial ? { trial } : {}),
    };
  }

  /** The signed-in person's own answer, for the toggle and the web's cookie. */
  @Get('v1/me/dashboard-preview')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  async mine(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<MyDashboardPreview>> {
    return { data: await this.view(auth.userId) };
  }

  /** A listed person's choice. Anyone not listed gets 404: the preview is not theirs to know of. */
  @Put('v1/me/dashboard-preview')
  @UseGuards(SessionGuard, CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  async choose(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(myDashboardPreviewSetSchema))
    body: MyDashboardPreviewSetRequest,
  ): Promise<ApiDataResponse<MyDashboardPreview>> {
    const saved = await setDashboardPreviewChoice(this.database.db, {
      userId: auth.userId,
      useNew: body.useNew,
    });
    if (!saved) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: await this.view(auth.userId) };
  }

  /**
   * For the web server, on each dashboard page load: the ticket from its cookie, in a header. True
   * only while the ticket's person is listed under the same entry it was issued for and chose the new
   * dashboard, read from the database each time, so a removal (or a removal and re-adding) takes
   * effect on the next load. A missing, bad or expired ticket is false, decided before any database
   * read. Rate-limited per address (the web server's, in practice). Says nothing about the switch
   * (/health/release does).
   */
  @Get('v1/dashboard-preview')
  @Header('Cache-Control', 'no-store')
  @RateLimit('dashboard_preview')
  async check(
    @Headers(DASHBOARD_PREVIEW_HEADER) ticket: string | undefined,
  ): Promise<ApiDataResponse<DashboardPreviewCheck>> {
    const facts = readDashboardPreviewTicket(this.key, ticket, Date.now());
    if (!facts) return { data: { on: false } };
    const mine = await dashboardPreviewFor(this.database.db, facts.userId);
    return {
      data: { on: mine.useNew && mine.entryId === facts.entryId },
    };
  }
}
