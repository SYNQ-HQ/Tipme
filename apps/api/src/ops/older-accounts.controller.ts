import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import {
  opsReasonSchema,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsOlderAccounts,
  type OpsReasonRequest,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  COLLECT_MOVE_ACTION,
  olderAccounts,
  requestSeriousAction,
  withdrawCollectMove,
  type SeriousActionServices,
} from '@tipme/database';
import type { Response } from 'express';
import { configuredRouting } from '../checkout/collection-mode.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

/**
 * Older accounts (owner, 1 Jan 2027; ADR-0016's amendment): the people whose tips still go to an
 * account of their own, and the offer to move them to You collect. Two people make an offer, one takes
 * it back, and only the person themselves can accept it. Nothing here moves money.
 */
@Controller('v1/ops/older-accounts')
export class OpsOlderAccountsController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
  ) {}

  private read(): Promise<OpsOlderAccounts> {
    return olderAccounts(
      this.database.db,
      configuredRouting(this.config.PAYMENT_PROVIDER),
    );
  }

  @Get()
  @RateLimit('ops_read')
  @OpsPermission('collect.view')
  @Header('Cache-Control', 'private, no-store')
  async list(): Promise<ApiDataResponse<OpsOlderAccounts>> {
    return { data: await this.read() };
  }

  /** Two people when possible (202 while it waits). The offer's email goes once it is approved. */
  @Post(':profileId/offer')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('collect.manage')
  @Header('Cache-Control', 'private, no-store')
  async offer(
    @CurrentOps() ops: OpsContext,
    @Param('profileId') profileId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsOlderAccounts & OpsActedAlone) | OpsSeriousPending>
  > {
    const answer = pendingOr<{ moveId: string }>(
      await requestSeriousAction(this.database.db, {
        name: COLLECT_MOVE_ACTION,
        payload: {
          profileId,
          ...configuredRouting(this.config.PAYMENT_PROVIDER),
        },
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
        ...(await this.read()),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /** One person: it only leaves things as they are. */
  @Post(':profileId/offer/:moveId/withdraw')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('collect.manage')
  @Header('Cache-Control', 'private, no-store')
  async withdraw(
    @CurrentOps() ops: OpsContext,
    @Param('profileId') profileId: string,
    @Param('moveId') moveId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsOlderAccounts>> {
    await withdrawCollectMove(this.database.db, {
      profileId,
      moveId,
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return { data: await this.read() };
  }
}
