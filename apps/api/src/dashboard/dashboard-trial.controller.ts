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
  DASHBOARD_TRIAL_HEADER,
  myDashboardTrialSetSchema,
  type ApiDataResponse,
  type DashboardTrialCheck,
  type MyDashboardTrial,
  type MyDashboardTrialSetRequest,
} from '@tipme/contracts';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DashboardTrial } from './dashboard-trial.js';

/**
 * The side-by-side trial of the redesigned dashboard (25 Dec 2026). What a person sees comes on
 * `GET /v1/me/dashboard-preview`, which every dashboard load already asks.
 */
@Controller()
export class DashboardTrialController {
  constructor(@Inject(DashboardTrial) private readonly trial: DashboardTrial) {}

  /** The new group's choice. 404 for anyone else, and once the switch is on for everyone. */
  @Put('v1/me/dashboard-trial')
  @UseGuards(SessionGuard, CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  async choose(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(myDashboardTrialSetSchema))
    body: MyDashboardTrialSetRequest,
  ): Promise<ApiDataResponse<MyDashboardTrial>> {
    const mine = await this.trial.choose(auth.userId, body.useNew);
    if (!mine) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: mine };
  }

  /**
   * For the web server, on each dashboard page load that carries a trial ticket: read from the
   * database each time, so a move or a removal takes effect on the next load. Rate-limited per
   * address (the web server's, in practice). Says nothing about the switch (/health/release does).
   */
  @Get('v1/dashboard-trial')
  @Header('Cache-Control', 'no-store')
  @RateLimit('dashboard_trial')
  async check(
    @Headers(DASHBOARD_TRIAL_HEADER) ticket: string | undefined,
  ): Promise<ApiDataResponse<DashboardTrialCheck>> {
    return { data: { on: await this.trial.ticketOn(ticket) } };
  }
}
