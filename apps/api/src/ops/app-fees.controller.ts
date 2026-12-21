import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  APP_FEE_CAP_CHANGE,
  APP_FEE_SANDBOX_CONFIRM,
  DEVELOPER_APP_RATE_CHANGE,
  opsAppFeeCapChangeSchema,
  opsAppFeeSandboxSchema,
  opsAppRateChangeSchema,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsAppEarnings,
  type OpsAppFees,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  opsAppEarnings,
  opsAppFees,
  requestSeriousAction,
  type SeriousActionServices,
} from '@tipme/database';
import type { z } from 'zod';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Ops → Developers → App fees (public API step 9, decisions 1, 9, 10; boards F8–F10). Reading needs
 * `developers.view` (or manage); an app's ledger lines also need `collect.view`, as You collect
 * money screens do. The cap with who pays processing on it, and an app's custom TipMe rate, are
 * serious actions needing `fees.manage` and a fresh code. Owners by handle, never an email. With no
 * cap stored the page reads Not set and shows no number.
 */
@Controller('v1/ops/developers')
export class OpsAppFeesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
  ) {}

  /** F8: the cap (or Not set), its history, a waiting request, and the apps with fees. */
  @Get('app-fees')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async list(
    @CurrentOps() ops: OpsContext,
  ): Promise<ApiDataResponse<OpsAppFees>> {
    return { data: await opsAppFees(this.database.db, ops.userId) };
  }

  /** F8: the cap and who pays processing, in one serious action. */
  @Post('app-fees/cap')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('fees.manage')
  async changeCap(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsAppFeeCapChangeSchema))
    body: z.infer<typeof opsAppFeeCapChangeSchema>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsAppFees & OpsActedAlone) | OpsSeriousPending>
  > {
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: APP_FEE_CAP_CHANGE,
        payload: { capBps: body.capBps, processingPayer: body.processingPayer },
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
        ...(await opsAppFees(this.database.db, ops.userId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /**
   * Approved default 9: record that the app fees sandbox test passed (who, when, a note), a serious
   * action as the cap. `developer_app_fees` can't turn on without it.
   */
  @Post('app-fees/sandbox')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('fees.manage')
  async recordSandbox(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsAppFeeSandboxSchema))
    body: z.infer<typeof opsAppFeeSandboxSchema>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsAppFees & OpsActedAlone) | OpsSeriousPending>
  > {
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: APP_FEE_SANDBOX_CONFIRM,
        payload: { note: body.note },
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
        ...(await opsAppFees(this.database.db, ops.userId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /** F10: one app's App earnings; its ledger lines only with `collect.view`. */
  @Get('app-fees/:appId')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async one(
    @CurrentOps() ops: OpsContext,
    @Param('appId') appId: string,
  ): Promise<ApiDataResponse<OpsAppEarnings>> {
    if (!UUID.test(appId)) throw new NotFoundException();
    const found = await opsAppEarnings(this.database.db, appId, {
      lines: ops.permissions.has('collect.view'),
    });
    if (!found) throw new NotFoundException();
    return { data: found };
  }

  /** F9: an app's custom TipMe rate (200–1000 bps, with its agreement), or back to the plan rate. */
  @Post('apps/:appId/rate')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('fees.manage')
  async changeRate(
    @CurrentOps() ops: OpsContext,
    @Param('appId') appId: string,
    @Body(new ZodValidationPipe(opsAppRateChangeSchema))
    body: z.infer<typeof opsAppRateChangeSchema>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<
      ({ customFeeBps: number | null } & OpsActedAlone) | OpsSeriousPending
    >
  > {
    if (!UUID.test(appId)) throw new NotFoundException();
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: DEVELOPER_APP_RATE_CHANGE,
        payload: {
          appId,
          bps: body.bps,
          agreement: body.bps === null ? null : body.agreement,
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
        customFeeBps: body.bps,
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }
}
