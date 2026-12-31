import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  DASHBOARD_TRIAL_HEADER,
  myDashboardTrialSetSchema,
  trialAnswerSchema,
  trialNotNowSchema,
  trialShownSchema,
  type ApiDataResponse,
  type DashboardTrialCheck,
  type MyDashboardTrial,
  type MyDashboardTrialSetRequest,
  type MyTrialApp,
  type TrialAnswerRequest,
  type TrialNotNowRequest,
  type TrialSaved,
  type TrialShownRequest,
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

  /** For the phone app's Home. `ask` is false for anyone outside the trial, so nothing tells them of one. */
  @Get('v1/me/dashboard-trial/app')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  async app(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<MyTrialApp>> {
    return { data: await this.trial.app(auth.userId) };
  }

  /**
   * An answer on one of the trial's question cards (owner, 25 Dec 2026). Sent again, it is still one
   * answer. 404 for anyone the card isn't for. `comment` is their own words: never logged.
   */
  @Post('v1/me/dashboard-trial/answers')
  @HttpCode(200)
  @UseGuards(SessionGuard, CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  async answer(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(trialAnswerSchema)) body: TrialAnswerRequest,
  ): Promise<ApiDataResponse<TrialSaved>> {
    if (!(await this.trial.answer(auth.userId, body)))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: { saved: true } };
  }

  /** The card is on their Home: they have been asked. Sent again, it is still one. */
  @Post('v1/me/dashboard-trial/shown')
  @HttpCode(200)
  @UseGuards(SessionGuard, CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  async shown(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(trialShownSchema)) body: TrialShownRequest,
  ): Promise<ApiDataResponse<TrialSaved>> {
    if (!(await this.trial.shown(auth.userId, body.card)))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: { saved: true } };
  }

  /** "Not now": the card is put away for good, on every device. */
  @Post('v1/me/dashboard-trial/not-now')
  @HttpCode(200)
  @UseGuards(SessionGuard, CsrfGuard)
  @Header('Cache-Control', 'private, no-store')
  async notNow(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(trialNotNowSchema)) body: TrialNotNowRequest,
  ): Promise<ApiDataResponse<TrialSaved>> {
    if (!(await this.trial.notNow(auth.userId, body.card)))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: { saved: true } };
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
