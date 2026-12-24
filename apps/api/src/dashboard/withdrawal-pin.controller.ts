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
  withdrawalPinSetSchema,
  type ApiDataResponse,
  type WithdrawalPinSetRequest,
  type WithdrawalPinState,
} from '@tipme/contracts';
import {
  requestWithdrawalPinCode,
  setWithdrawalPin,
  withdrawalPinState,
  type MailSealing,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  CodedHttpException,
  codeRefused,
  WithdrawalPinHeldException,
} from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';

/**
 * The signed-in person's withdrawal PIN (ADR-0017): whether one is needed and set, the emailed code,
 * and setting it. The PIN goes in and never comes back; it is not logged. While the `withdrawal_pin`
 * switch is off, asking for a code and setting a PIN answer 404. The PIN is checked by the withdrawal
 * itself; no route here says whether a PIN is right. A person needs no page: a business's owner may
 * have none.
 */
@Controller('v1/me/withdrawal-pin')
@UseGuards(SessionGuard, CsrfGuard)
export class WithdrawalPinController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async state(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<WithdrawalPinState>> {
    return {
      data: await withdrawalPinState(this.database.db, { userId: auth.userId }),
    };
  }

  @Post('code')
  @HttpCode(202)
  @RateLimit('auth_code')
  async requestCode(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<{ sent: true }>> {
    const answer = await requestWithdrawalPinCode(
      this.database.db,
      this.sealing,
      { userId: auth.userId, secret: this.config.AUTH_CODE_SECRET },
    );
    refuse(answer);
    return { data: { sent: true } };
  }

  @Put()
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('auth_verify')
  async set(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(withdrawalPinSetSchema))
    body: WithdrawalPinSetRequest,
  ): Promise<ApiDataResponse<WithdrawalPinState>> {
    const answer = await setWithdrawalPin(this.database.db, this.sealing, {
      userId: auth.userId,
      pin: body.pin,
      code: body.emailCode,
      secret: this.config.AUTH_CODE_SECRET,
    });
    refuse(answer);
    return this.state(auth);
  }
}

/** Throws the refusal both routes share, if the answer is one. */
function refuse(
  answer: { status: string; retryAt?: Date } | { status: 'held'; until: Date },
): void {
  if ('until' in answer)
    throw new WithdrawalPinHeldException(answer.until.toISOString());
  const wait = codeRefused(answer);
  if (wait) throw wait;
  switch (answer.status) {
    case 'off':
      throw new CodedHttpException(404, 'NOT_FOUND');
    case 'no_email':
      throw new CodedHttpException(409, 'EMAIL_VERIFICATION_REQUIRED');
    case 'expired':
      throw new CodedHttpException(400, 'CODE_EXPIRED');
    case 'invalid':
      throw new CodedHttpException(400, 'CODE_INVALID');
  }
}
