import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  approvalsChanged,
  opsApprovalListSchema,
  opsApproveSchema,
  opsReasonSchema,
  type ApiDataResponse,
  type OpsApproval,
  type OpsApprovalApproved,
  type OpsApprovalListQuery,
  type OpsApproveRequest,
  type OpsReasonRequest,
} from '@tipme/contracts';
import {
  approveOwnRequest,
  approveRequest,
  cancelRequest,
  listApprovals,
  rejectRequest,
  type SeriousActionServices,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { SERIOUS_SERVICES } from './serious-services.js';
import { uuidParam } from './actions.controller.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsAnyStaff } from './permission.decorator.js';

/**
 * Deciding serious actions. A request needs whichever permission its action names, so no one route
 * permission fits: the operations authorise each person against each request.
 */
@Controller('v1/ops/approvals')
export class OpsApprovalsController {
  private readonly key: Buffer;
  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Optional()
    @Inject(LIVE_PUBLISHER)
    private readonly publishLive: PublishLive = async () => undefined,
  ) {
    this.key = Buffer.from(config.OPS_TOTP_KEY, 'base64');
  }

  @Get()
  @OpsAnyStaff()
  async list(
    @CurrentOps() ops: OpsContext,
    @Query(new ZodValidationPipe(opsApprovalListSchema))
    query: OpsApprovalListQuery,
  ): Promise<ApiDataResponse<OpsApproval[]>> {
    return {
      data: await listApprovals(this.database.db, {
        actorId: ops.userId,
        testCopy: this.services.testCopy === true,
        ...(query.status ? { status: query.status } : {}),
      }),
    };
  }

  // No @FreshCode: the code in the body is the proof, and asking for a recent one as well would
  // mean entering two, 30 seconds apart. Budgeted per person, as for re-entering a code.
  @Post(':id/approve')
  @HttpCode(200)
  @RateLimit('ops_code')
  @OpsAnyStaff()
  async approve(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsApproveSchema)) body: OpsApproveRequest,
  ): Promise<ApiDataResponse<OpsApprovalApproved>> {
    const outcome = await approveRequest(this.database.db, {
      requestId: uuidParam(id),
      actorId: ops.userId,
      code: body.code,
      key: this.key,
      ...(body.reason ? { reason: body.reason } : {}),
      services: this.services,
    });
    switch (outcome.status) {
      case 'approved': {
        this.ran(outcome.result);
        return { data: { status: 'approved' } };
      }
      case 'stale':
        throw new CodedHttpException(409, 'APPROVAL_STALE', outcome.why);
      case 'expired':
        throw new CodedHttpException(409, 'APPROVAL_EXPIRED');
      case 'reused':
        throw new CodedHttpException(400, 'CODE_ALREADY_USED');
      case 'locked':
        throw new CodedHttpException(429, 'OPS_LOCKED');
      case 'invalid':
        throw new CodedHttpException(400, 'CODE_INVALID');
    }
  }

  /**
   * Staging only (owner, 26 Dec 2026): the person who asked approves it themselves. Anywhere else the
   * route isn't there, and the operation refuses too. The usual recent code, not a second one.
   */
  @Post(':id/approve-own')
  @HttpCode(200)
  @FreshCode()
  @OpsAnyStaff()
  async approveOwn(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsApprovalApproved>> {
    if (this.services.testCopy !== true)
      throw new CodedHttpException(404, 'NOT_FOUND');
    const outcome = await approveOwnRequest(this.database.db, {
      requestId: uuidParam(id),
      actorId: ops.userId,
      grantId: ops.grantId,
      services: this.services,
    });
    if (outcome.status === 'stale')
      throw new CodedHttpException(409, 'APPROVAL_STALE', outcome.why);
    if (outcome.status === 'expired')
      throw new CodedHttpException(409, 'APPROVAL_EXPIRED');
    this.ran(outcome.result);
    return { data: { status: 'approved' } };
  }

  /** After an approved action's commit: what every screen and public page has to hear. */
  private ran(result: unknown): void {
    // The request ran: the list moves on every staff screen (the worker's outbox signal is the backstop).
    void this.publishLive(approvalsChanged);
    // After the commit: a public page showing the old fee, as the route would refresh it.
    const {
      revalidateHandle,
      revalidateHandles,
      revalidateBusiness,
      revalidateGiving,
      featureSwitchChanged,
    } = (result ?? {}) as {
      revalidateHandle?: unknown;
      revalidateHandles?: unknown;
      revalidateBusiness?: unknown;
      revalidateGiving?: unknown;
      featureSwitchChanged?: unknown;
    };
    // A money switch turned on or off: this copy forgets its switches, the others hear it.
    if (featureSwitchChanged === true) this.switches.changed();
    if (typeof revalidateHandle === 'string')
      this.revalidator.revalidate(revalidateHandle);
    // A take-back that completes at once moves a page off one name onto another.
    if (Array.isArray(revalidateHandles))
      for (const handle of revalidateHandles)
        if (typeof handle === 'string') this.revalidator.revalidate(handle);
    // A business verified on approval: its `/b/` pages go live (PR B2).
    if (typeof revalidateBusiness === 'string')
      this.revalidator.revalidateBusiness(revalidateBusiness);
    // An organisation verified on approval: its `/give/` pages go live (Giving, Task 8).
    if (typeof revalidateGiving === 'string')
      this.revalidator.revalidateGiving(revalidateGiving);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @FreshCode()
  @OpsAnyStaff()
  async reject(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<{ status: 'rejected' }>> {
    await rejectRequest(this.database.db, {
      requestId: uuidParam(id),
      actorId: ops.userId,
      grantId: ops.grantId,
      reason: body.reason,
    });
    void this.publishLive(approvalsChanged);
    return { data: { status: 'rejected' } };
  }

  /** Open to the requester even if they have since lost the permission: it only stops something. */
  @Post(':id/cancel')
  @HttpCode(200)
  @OpsAnyStaff()
  async cancel(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<{ status: 'cancelled' }>> {
    await cancelRequest(this.database.db, {
      requestId: uuidParam(id),
      actorId: ops.userId,
    });
    void this.publishLive(approvalsChanged);
    return { data: { status: 'cancelled' } };
  }
}
