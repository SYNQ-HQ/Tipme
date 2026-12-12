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
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  GIVING_FEE_MAX_BPS,
  GIVING_FEE_MIN_BPS,
  givingFeeChangeSchema,
  organisationFeeSetSchema,
  type ApiDataResponse,
  type GivingFeeChangeRequest,
  type GivingFeeSettings,
  type OpsActedAlone,
  type OpsSeriousPending,
  type OrganisationFee,
  type OrganisationFeeSetRequest,
} from '@tipme/contracts';
import {
  GIVING_FEE_SET_ACTION,
  GIVING_FEES_CHANGE_ACTION,
  givingFeeRateHistory,
  givingFeeRatesInForce,
  organisationCustomFee,
  requestSeriousAction,
  waitingGivingFeesRequest,
  type SeriousActionServices,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The Giving gift fee in admin (Giving slice 3a, Task 2), like the plan fees screen: the rates per
 * plan, and one organisation's own fee. Reading the rates is `giving.fees` without a fresh code (rates,
 * reasons and staff ids). Each change is a serious action, `giving_fees.change` and `giving_fee.set`:
 * a second person approves (or a lone admin acts alone with an alert), audited, for new gifts only.
 * A gift keeps the rate it started with. 404 unless the `giving` switch is on.
 */
@Controller('v1/ops/giving')
@UseGuards(GivingEnabledGuard)
export class OpsGivingFeeSettingsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
  ) {}

  private async read(): Promise<GivingFeeSettings> {
    const { db } = this.database;
    const [current, history, waitingRequestId] = await Promise.all([
      givingFeeRatesInForce(db),
      givingFeeRateHistory(db),
      waitingGivingFeesRequest(db),
    ]);
    const row = history.find((entry) => entry.id === current.rowId);
    return {
      current: {
        freeBps: Number(current.freeBps),
        proBps: Number(current.proBps),
        source: current.rowId === null ? 'default' : 'setting',
        effectiveFrom: row?.effectiveFrom.toISOString() ?? null,
      },
      history: history.map((entry) => ({
        id: entry.id,
        freeBps: entry.freeBps,
        proBps: entry.proBps,
        effectiveFrom: entry.effectiveFrom.toISOString(),
        setBy: entry.setBy,
        approvedBy: entry.approvedBy,
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
      limits: { minBps: GIVING_FEE_MIN_BPS, maxBps: GIVING_FEE_MAX_BPS },
      waitingRequestId,
    };
  }

  @Get('fees')
  @RateLimit('ops_read')
  @OpsPermission('giving.fees')
  @Header('Cache-Control', 'private, no-store')
  async state(): Promise<ApiDataResponse<GivingFeeSettings>> {
    return { data: await this.read() };
  }

  @Post('fees')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.fees')
  @Header('Cache-Control', 'private, no-store')
  async change(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(givingFeeChangeSchema))
    body: GivingFeeChangeRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(GivingFeeSettings & OpsActedAlone) | OpsSeriousPending>
  > {
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: GIVING_FEES_CHANGE_ACTION,
        payload: { freeBps: body.freeBps, proBps: body.proBps },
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

  /** Sets, or with `customBps: null` clears, one organisation's own fee. */
  @Post('organisations/:organisationId/fee')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.fees')
  @Header('Cache-Control', 'private, no-store')
  async setOrganisationFee(
    @CurrentOps() ops: OpsContext,
    @Param('organisationId') organisationId: string,
    @Body(new ZodValidationPipe(organisationFeeSetSchema))
    body: OrganisationFeeSetRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OrganisationFee & OpsActedAlone) | OpsSeriousPending>
  > {
    if (!UUID.test(organisationId))
      throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: GIVING_FEE_SET_ACTION,
        payload: { organisationId, customBps: body.customBps },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    const custom = await organisationCustomFee(
      this.database.db,
      organisationId,
    );
    return {
      data: {
        organisationId,
        customBps: custom === null ? null : String(custom),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }
}
