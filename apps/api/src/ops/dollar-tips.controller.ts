import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  opsDollarTipsChangeSchema,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsDollarTips,
  type OpsDollarTipsChangeRequest,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  DOLLAR_TIPS_CHANGE_ACTION,
  opsDollarTips,
  requestSeriousAction,
  type SeriousActionServices,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

/**
 * Tips from abroad (ADR-0018): what a dollar card costs, the smallest dollar tip and the cushion taken
 * off the rate, as the plan fees screen: reading is `fees.manage`; a change is the serious action
 * `dollar_tips.change`, a second person's to approve, for new quotes only. The rate itself is only
 * shown: it is read from the payment partner, and nobody can send one.
 */
@Controller('v1/ops/dollar-tips')
export class OpsDollarTipsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('ops_read')
  @OpsPermission('fees.manage')
  async state(): Promise<ApiDataResponse<OpsDollarTips>> {
    return { data: await opsDollarTips(this.database.db) };
  }

  @Post()
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('fees.manage')
  async change(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsDollarTipsChangeSchema))
    body: OpsDollarTipsChangeRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsDollarTips & OpsActedAlone) | OpsSeriousPending>
  > {
    const { reason, ...payload } = body;
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: DOLLAR_TIPS_CHANGE_ACTION,
        payload,
        actorId: ops.userId,
        grantId: ops.grantId,
        reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    return {
      data: {
        ...(await opsDollarTips(this.database.db)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }
}
