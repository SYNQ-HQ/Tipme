import {
  Body,
  Controller,
  Inject,
  Optional,
  Param,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  freeLimitChoiceSchema,
  type ApiDataResponse,
  type BusinessDetail,
  type FreeLimitChoiceInput,
} from '@tipme/contracts';
import {
  businessDetail,
  businessFreeLimitsOn,
  featureOn,
  saveFreeLimitChoice,
} from '@tipme/database';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { detailWithPlan } from './business-detail.js';
import { BusinessEnabledGuard } from './business-enabled.guard.js';
import { signalBusiness } from './business-live.js';

/**
 * Who keeps taking tips once Business Pro has ended (owner, 24 Dec 2026). Owners save it; owners and
 * managers read it as `freeLimits` in the business's detail. With the business_free_limits switch off
 * the route answers 404 as an unknown path does.
 */
@Controller('v1/me/businesses')
@UseGuards(BusinessEnabledGuard, SessionGuard, CsrfGuard)
export class BusinessFreeLimitsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    // Optional: integration tests may build this controller without the live module.
    @Optional()
    @Inject(LIVE_PUBLISHER)
    private readonly publishLive: PublishLive = async () => undefined,
  ) {}

  @Put(':id/free-limits')
  async choose(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(freeLimitChoiceSchema))
    body: FreeLimitChoiceInput,
  ): Promise<ApiDataResponse<BusinessDetail>> {
    const { db } = this.database;
    if (!(await businessFreeLimitsOn(db)))
      throw new CodedHttpException(404, 'NOT_FOUND');
    const saved = await saveFreeLimitChoice(db, auth.userId, id, body);
    if (saved.changed) {
      this.revalidator.revalidateBusiness(saved.businessSlug);
      signalBusiness(db, this.publishLive, { businessId: id });
    }
    return {
      data: await detailWithPlan(
        db,
        await businessDetail(db, auth.userId, id, {
          celebrate: await featureOn(db, 'business_signup'),
        }),
      ),
    };
  }
}
