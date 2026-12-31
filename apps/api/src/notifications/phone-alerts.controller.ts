import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  phoneAlertsRequestSchema,
  type ApiDataResponse,
  type MyPhoneAlerts,
  type PhoneAlertsRequest,
} from '@tipme/contracts';
import {
  featureOn,
  forgetPhone,
  myPhoneAlerts,
  savePhone,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';

/** Notifications on the phone the caller signed in on (ADR-0020). It is only ever that phone's own. */
@Controller('v1/me/phone-alerts')
@UseGuards(CsrfGuard, SessionGuard)
export class PhoneAlertsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(RateLimitGuard) private readonly rateLimit: RateLimitGuard,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<MyPhoneAlerts>> {
    return { data: await myPhoneAlerts(this.database.db, auth) };
  }

  @Put()
  async save(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(phoneAlertsRequestSchema))
    body: PhoneAlertsRequest,
  ): Promise<ApiDataResponse<MyPhoneAlerts>> {
    if (!(await featureOn(this.database.db, 'phone_alerts')))
      throw new CodedHttpException(404, 'NOT_FOUND');
    await this.rateLimit.consumeForPerson('phone_alerts', auth.userId);
    const phone = await savePhone(this.database.db, {
      ...body,
      userId: auth.userId,
      sessionId: auth.sessionId,
    });
    return { data: { available: true, phone } };
  }

  /** Works with the switch off too: nobody is kept from leaving. */
  @Delete()
  @HttpCode(204)
  async forget(@CurrentUser() auth: AuthContext): Promise<void> {
    await forgetPhone(this.database.db, auth);
  }
}
