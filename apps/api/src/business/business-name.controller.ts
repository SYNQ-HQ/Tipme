import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  businessNameChangeSchema,
  type ApiDataResponse,
  type BusinessNameChangeInput,
  type BusinessNameState,
} from '@tipme/contracts';
import { askBusinessName, cancelBusinessName } from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { signalBusiness } from './business-live.js';
import { BusinessProExtrasGuard } from './business-pro-enabled.guard.js';

/**
 * Business Pro's new names (ADR-0030): an owner asks for one or takes it back. Owners only; another
 * business answers 404. Customers see nothing until staff approve it, under /v1/ops.
 */
@Controller('v1/me/businesses/:id/name-changes')
@UseGuards(BusinessProExtrasGuard, SessionGuard, CsrfGuard)
export class BusinessNameController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    // Optional: integration tests may build this controller without the live module.
    @Optional()
    @Inject(LIVE_PUBLISHER)
    private readonly publishLive: PublishLive = async () => undefined,
  ) {}

  @Post()
  @HttpCode(200)
  @RateLimit('handles')
  async ask(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Body(new ZodValidationPipe(businessNameChangeSchema))
    { name }: BusinessNameChangeInput,
  ): Promise<ApiDataResponse<BusinessNameState>> {
    const data = await askBusinessName(this.database.db, {
      userId: auth.userId,
      businessId,
      name,
    });
    signalBusiness(this.database.db, this.publishLive, { businessId });
    return { data };
  }

  /** Whatever the plan. One already decided changes nothing and answers where it stands. */
  @Post(':changeId/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Param('changeId') changeId: string,
  ): Promise<ApiDataResponse<BusinessNameState>> {
    const data = await cancelBusinessName(this.database.db, {
      userId: auth.userId,
      businessId,
      changeId,
    });
    signalBusiness(this.database.db, this.publishLive, { businessId });
    return { data };
  }
}
