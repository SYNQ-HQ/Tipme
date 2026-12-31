import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  browserLockOpenSchema,
  browserLockSetSchema,
  type ApiDataResponse,
  type BrowserLockOn,
  type BrowserLockOpen,
  type BrowserLockSet,
  type BrowserLockView,
} from '@tipme/contracts';
import {
  browserLockView,
  openBrowserLock,
  requestBrowserUnlockCode,
  setBrowserLock,
  stayOpen,
  type MailSealing,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  AllowWhenLocked,
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit, RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException, codeRefused } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';

/**
 * The website's lock (ADR-0026), for this browser only. While the `browser_lock` switch is off every
 * route answers 404. A locked browser may read its state, ask for a code and open itself; turning the
 * lock off, and saying it is in use, need it open. The PIN goes in and never comes back; not logged.
 */
@Controller('v1/me/browser-lock')
@UseGuards(SessionGuard, CsrfGuard)
export class BrowserLockController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
  ) {}

  @Get()
  @AllowWhenLocked()
  @Header('Cache-Control', 'private, no-store')
  async state(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<BrowserLockView>> {
    const data = await browserLockView(this.database.db, auth);
    if (!data) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data };
  }

  @Put()
  async set(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(browserLockSetSchema)) body: BrowserLockSet,
  ): Promise<ApiDataResponse<BrowserLockOn>> {
    const { status } = await setBrowserLock(this.database.db, {
      userId: auth.userId,
      sessionId: auth.sessionId,
      on: body.on,
    });
    refuse(status);
    return { data: { on: body.on } };
  }

  /** The person is here: another 15 minutes. `on` is false for a browser with no lock. */
  @Post('active')
  @HttpCode(200)
  async active(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<BrowserLockOn>> {
    const answer = await stayOpen(this.database.db, {
      sessionId: auth.sessionId,
    });
    if (answer === 'locked')
      throw new CodedHttpException(423, 'BROWSER_LOCKED');
    return { data: { on: answer === 'open' } };
  }

  @Post('code')
  @HttpCode(202)
  @AllowWhenLocked()
  @RateLimit('auth_code')
  async requestCode(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<{ sent: true }>> {
    const answer = await requestBrowserUnlockCode(
      this.database.db,
      this.sealing,
      { userId: auth.userId, secret: this.config.AUTH_CODE_SECRET },
    );
    const wait = codeRefused(answer);
    if (wait) throw wait;
    refuse(answer.status);
    return { data: { sent: true } };
  }

  @Post('open')
  @HttpCode(200)
  @AllowWhenLocked()
  async open(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(browserLockOpenSchema)) body: BrowserLockOpen,
  ): Promise<ApiDataResponse<{ open: true }>> {
    // Per person, as a withdrawal's PIN is: many people share one carrier address.
    await this.limits.consumeForPerson('withdrawal_pin', auth.userId);
    const answer = await openBrowserLock(this.database.db, this.sealing, {
      userId: auth.userId,
      sessionId: auth.sessionId,
      ...body,
      secret: this.config.AUTH_CODE_SECRET,
    });
    if (typeof answer !== 'string')
      throw (
        codeRefused(answer) ?? new CodedHttpException(429, 'SIGN_IN_LOCKED')
      );
    refuse(answer);
    return { data: { open: true } };
  }
}

/** Throws the refusal, if the answer is one. */
function refuse(answer: string): void {
  switch (answer) {
    case 'off':
      throw new CodedHttpException(404, 'NOT_FOUND');
    case 'no_email':
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    case 'signed_out':
      throw new CodedHttpException(401, 'UNAUTHENTICATED');
    case 'expired':
      throw new CodedHttpException(400, 'CODE_EXPIRED');
    case 'invalid':
      throw new CodedHttpException(400, 'CODE_INVALID');
  }
}
