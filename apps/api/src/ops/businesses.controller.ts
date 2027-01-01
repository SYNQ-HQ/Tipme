import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  opsBusinessDailyLimitSchema,
  opsBusinessListQuerySchema,
  opsNameRefusalSchema,
  opsReasonSchema,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsBusinessContact,
  type OpsBusinessDailyLimitRequest,
  type OpsBusinessDetail,
  type OpsBusinessListQuery,
  type OpsBusinessRow,
  type OpsCollectActed,
  type OpsNameRefusalRequest,
  type OpsReasonRequest,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  listOpsBusinesses,
  BUSINESS_DAILY_LIMIT_ACTION,
  BUSINESS_BANK_NAME_APPROVE_ACTION,
  BUSINESS_RENAME_ACTION,
  opsBusinessDetail,
  refuseBusinessBankNameReview,
  refuseBusinessName,
  requestSeriousAction,
  restoreBusiness,
  revealBusinessContact,
  staffBusinessLogo,
  suspendBusiness,
  type PhotoStore,
  type SeriousActionServices,
} from '@tipme/database';
import { BusinessEnabledGuard } from '../business/business-enabled.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { sendPrivateImage } from '../profiles/image-upload.js';
import { PHOTO_STORE } from '../profiles/photo-store.provider.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { signalBusiness } from '../business/business-live.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const businessIdOf = (value: string) => {
  if (!UUID.test(value))
    throw new CodedHttpException(404, 'BUSINESS_NOT_FOUND');
  return value;
};

/**
 * TipMe for businesses, lane B2: staff look businesses up with contacts masked, reveal a contact
 * with a reason (`private.view`), suspend and restore (`businesses.manage`, a reason, audited), and
 * verify one as a serious action (`business.verify`). Every change refreshes the public `/b/` pages.
 * Removing an owner is a serious action too (`business.owner_remove`), and so is raising one
 * business's daily withdrawal limit (`business.daily_limit`) and giving a verified business the new
 * name its owner asked for (`business.rename`, ADR-0030). One person can refuse a name: customers see
 * nothing change.
 *
 * A business's rows in the Bank names queue (listed by You collect's own route) are decided here, on
 * `bank_names.review` with a fresh code and a reason. Approving lets its withdrawals start, so it is a
 * serious action (a second person); refusing only stops money, so one person does it.
 */
@Controller('v1/ops/businesses')
@UseGuards(BusinessEnabledGuard)
export class OpsBusinessesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
    @Optional()
    @Inject(PHOTO_STORE)
    private readonly photos: PhotoStore | null = null,
    // Optional: integration tests may build this controller without the live module.
    @Optional()
    @Inject(LIVE_PUBLISHER)
    private readonly publishLive: PublishLive = async () => undefined,
  ) {}

  /** Approve a business's bank whose name doesn't clearly match the business's: a second person. */
  @Post('bank-name-reviews/:reviewId/approve')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('bank_names.review')
  @Header('Cache-Control', 'private, no-store')
  async approveBankName(
    @CurrentOps() ops: OpsContext,
    @Param('reviewId') reviewId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsCollectActed & OpsActedAlone) | OpsSeriousPending>
  > {
    if (!UUID.test(reviewId)) throw new CodedHttpException(404, 'NOT_FOUND');
    const answer = pendingOr<object>(
      await requestSeriousAction(this.database.db, {
        name: BUSINESS_BANK_NAME_APPROVE_ACTION,
        payload: { reviewId },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    return {
      data: {
        done: true,
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /** Refuse it: the bank is removed and an owner adds another. It only stops money, so one person does it. */
  @Post('bank-name-reviews/:reviewId/refuse')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('bank_names.review')
  @Header('Cache-Control', 'private, no-store')
  async refuseBankName(
    @CurrentOps() ops: OpsContext,
    @Param('reviewId') reviewId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsCollectActed>> {
    if (!UUID.test(reviewId)) throw new CodedHttpException(404, 'NOT_FOUND');
    await refuseBusinessBankNameReview(this.database.db, {
      reviewId,
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return { data: { done: true } };
  }

  @Get()
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Query(new ZodValidationPipe(opsBusinessListQuerySchema))
    query: OpsBusinessListQuery,
  ): Promise<ApiDataResponse<OpsBusinessRow[]>> {
    return { data: await listOpsBusinesses(this.database.db, query) };
  }

  @Get(':id')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async detail(
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsBusinessDetail>> {
    return {
      data: await opsBusinessDetail(this.database.db, businessIdOf(id)),
    };
  }

  /**
   * The business's logo, whatever its status: what the owners will show publicly once it's
   * verified. Never cached.
   */
  @Get(':id/logo')
  @OpsPermission('search.view')
  @Header('X-Content-Type-Options', 'nosniff')
  async logo(
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    sendPrivateImage(
      response,
      await staffBusinessLogo(
        this.database.db,
        businessIdOf(id),
        this.photos ?? undefined,
      ),
    );
  }

  /** The full contact and the managers' emails: audited with the reason (access-control rule 6). */
  @Post(':id/reveal')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('private.view')
  @Header('Cache-Control', 'private, no-store')
  async reveal(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsBusinessContact>> {
    return {
      data: await revealBusinessContact(this.database.db, {
        staffUserId: ops.userId,
        businessId: businessIdOf(id),
        reason: body.reason,
      }),
    };
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('businesses.manage')
  async suspend(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsBusinessDetail>> {
    const businessId = businessIdOf(id);
    const { slug, changed } = await suspendBusiness(this.database.db, {
      staffUserId: ops.userId,
      businessId,
      reason: body.reason,
    });
    // After the commit: the location and staff pages stop at once (M11).
    if (changed) {
      this.revalidator.revalidateBusiness(slug);
      signalBusiness(this.database.db, this.publishLive, { businessId });
    }
    return { data: await opsBusinessDetail(this.database.db, businessId) };
  }

  @Post(':id/restore')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('businesses.manage')
  async restore(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsBusinessDetail>> {
    const businessId = businessIdOf(id);
    const { slug, changed } = await restoreBusiness(this.database.db, {
      staffUserId: ops.userId,
      businessId,
      reason: body.reason,
    });
    if (changed) {
      this.revalidator.revalidateBusiness(slug);
      signalBusiness(this.database.db, this.publishLive, { businessId });
    }
    return { data: await opsBusinessDetail(this.database.db, businessId) };
  }

  /** Two people when possible (202 while it waits); a lone admin acts alone, with the alert. */
  @Post(':id/verify')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('businesses.manage')
  async verify(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsBusinessDetail & OpsActedAlone) | OpsSeriousPending>
  > {
    const businessId = businessIdOf(id);
    const answer = pendingOr<{ revalidateBusiness: string }>(
      await requestSeriousAction(this.database.db, {
        name: 'business.verify',
        payload: { businessId },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    this.revalidator.revalidateBusiness(answer.result.revalidateBusiness);
    signalBusiness(this.database.db, this.publishLive, { businessId });
    return {
      data: {
        ...(await opsBusinessDetail(this.database.db, businessId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /** The new name its owner asked for (ADR-0030): a second person, as for verifying it. */
  @Post(':id/name-changes/:changeId/approve')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('businesses.manage')
  async approveName(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Param('changeId') changeId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsBusinessDetail & OpsActedAlone) | OpsSeriousPending>
  > {
    const businessId = businessIdOf(id);
    if (!UUID.test(changeId)) throw new CodedHttpException(404, 'NOT_FOUND');
    const answer = pendingOr<{ revalidateBusiness: string }>(
      await requestSeriousAction(this.database.db, {
        name: BUSINESS_RENAME_ACTION,
        payload: { businessId, changeId },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    this.revalidator.revalidateBusiness(answer.result.revalidateBusiness);
    signalBusiness(this.database.db, this.publishLive, { businessId });
    return {
      data: {
        ...(await opsBusinessDetail(this.database.db, businessId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /** Refuse it, with one of our reasons for the owners to read. Nothing customers see changes. */
  @Post(':id/name-changes/:changeId/refuse')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('businesses.manage')
  async refuseName(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Param('changeId') changeId: string,
    @Body(new ZodValidationPipe(opsNameRefusalSchema))
    body: OpsNameRefusalRequest,
  ): Promise<ApiDataResponse<OpsBusinessDetail>> {
    const businessId = businessIdOf(id);
    if (!UUID.test(changeId)) throw new CodedHttpException(404, 'NOT_FOUND');
    await refuseBusinessName(this.database.db, {
      businessId,
      changeId,
      refusal: body.refusal,
      staffUserId: ops.userId,
      reason: body.reason,
      sealing: this.services.sealing,
    });
    signalBusiness(this.database.db, this.publishLive, { businessId });
    return { data: await opsBusinessDetail(this.database.db, businessId) };
  }

  /**
   * One business's daily withdrawal limit (owner, 28 Dec 2026): a higher one, or null for
   * everyone's. A serious action: a reason, a fresh code and a second person (202 while it waits).
   */
  @Post(':id/daily-limit')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('businesses.manage')
  async dailyLimit(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsBusinessDailyLimitSchema))
    body: OpsBusinessDailyLimitRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsBusinessDetail & OpsActedAlone) | OpsSeriousPending>
  > {
    const businessId = businessIdOf(id);
    const answer = pendingOr<object>(
      await requestSeriousAction(this.database.db, {
        name: BUSINESS_DAILY_LIMIT_ACTION,
        payload: { businessId, dailyLimitMinor: body.dailyLimitMinor },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    signalBusiness(this.database.db, this.publishLive, { businessId });
    return {
      data: {
        ...(await opsBusinessDetail(this.database.db, businessId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /**
   * Owner-change lock (owner, 14 Nov 2026): only TipMe removes a business owner, as a serious
   * action (`business.owner_remove`): a reason, a fresh code and a second person (202 while it
   * waits). Never the last owner; every owner is emailed once it runs.
   */
  @Post(':id/owners/:managerId/remove')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('businesses.manage')
  async removeOwner(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Param('managerId') managerId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsBusinessDetail & OpsActedAlone) | OpsSeriousPending>
  > {
    const businessId = businessIdOf(id);
    if (!UUID.test(managerId))
      throw new CodedHttpException(404, 'BUSINESS_NOT_FOUND');
    const answer = pendingOr<{ slug: string }>(
      await requestSeriousAction(this.database.db, {
        name: 'business.owner_remove',
        payload: { businessId, managerId },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    signalBusiness(this.database.db, this.publishLive, { businessId });
    return {
      data: {
        ...(await opsBusinessDetail(this.database.db, businessId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }
}
