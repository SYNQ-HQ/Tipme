import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  givingLimitsChangeSchema,
  type ApiDataResponse,
  type GivingLimitSettings,
  type GivingLimitsChangeRequest,
  type OpsActedAlone,
  type OpsSeriousPending,
} from '@tipme/contracts';
import { withdrawalMinimumMinor } from '@tipme/domain';
import {
  GIVING_LIMITS_CHANGE_ACTION,
  givingLimitHistory,
  givingLimitsInForce,
  requestSeriousAction,
  waitingGivingLimitsRequest,
  type SeriousActionServices,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

/**
 * The limits on an organisation's gifts in admin (Giving slice 3a, Task 3), like the collect
 * settings screen: the daily limit, the first withdrawal limit, the no-wait allowance and the wait.
 * Reading them is `giving.fees` without a fresh code (amounts, hours, reasons and staff ids). A change
 * is the serious action `giving_limits.change`: a second person approves (or a lone admin acts alone
 * with an alert), audited, for gifts that settle after it. 404 unless the `giving` switch is on.
 */
@Controller('v1/ops/giving')
@UseGuards(GivingEnabledGuard)
export class OpsGivingLimitSettingsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
  ) {}

  private async read(): Promise<GivingLimitSettings> {
    const { db } = this.database;
    const [current, history, waitingRequestId] = await Promise.all([
      givingLimitsInForce(db),
      givingLimitHistory(db),
      waitingGivingLimitsRequest(db),
    ]);
    const row = history.find((entry) => entry.id === current.rowId);
    return {
      current: {
        dailyLimitMinor: String(current.dailyLimitMinor),
        firstWithdrawalCapMinor: String(current.firstWithdrawalCapMinor),
        allowanceMinor: String(current.allowanceMinor),
        delayHours: current.delayHours,
        source: current.rowId === null ? 'default' : 'setting',
        effectiveFrom: row?.effectiveFrom.toISOString() ?? null,
      },
      history: history.map((entry) => ({
        id: entry.id,
        dailyLimitMinor: String(entry.dailyLimitMinor),
        firstWithdrawalCapMinor: String(entry.firstWithdrawalCapMinor),
        allowanceMinor: String(entry.allowanceMinor),
        delayHours: entry.delayHours,
        effectiveFrom: entry.effectiveFrom.toISOString(),
        setBy: entry.setBy,
        approvedBy: entry.approvedBy,
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
      minWithdrawalMinor: String(withdrawalMinimumMinor()),
      waitingRequestId,
    };
  }

  @Get('limits')
  @RateLimit('ops_read')
  @OpsPermission('giving.fees')
  @Header('Cache-Control', 'private, no-store')
  async state(): Promise<ApiDataResponse<GivingLimitSettings>> {
    return { data: await this.read() };
  }

  @Post('limits')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.fees')
  @Header('Cache-Control', 'private, no-store')
  async change(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(givingLimitsChangeSchema))
    body: GivingLimitsChangeRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(GivingLimitSettings & OpsActedAlone) | OpsSeriousPending>
  > {
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: GIVING_LIMITS_CHANGE_ACTION,
        payload: {
          dailyLimitMinor: body.dailyLimitMinor,
          firstWithdrawalCapMinor: body.firstWithdrawalCapMinor,
          allowanceMinor: body.allowanceMinor,
          delayHours: body.delayHours,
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
}
