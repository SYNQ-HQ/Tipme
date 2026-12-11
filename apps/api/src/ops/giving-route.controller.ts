import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  opsGivingDefaultRouteSchema,
  type ApiDataResponse,
  type OpsGivingDefaultRoute,
  type OpsGivingDefaultRouteInput,
} from '@tipme/contracts';
import {
  givingDefaultRouteHistory,
  givingSettingsInForce,
  readFeatureSwitch,
  setGivingDefaultRoute,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';

/**
 * Giving phase 2, slice 2: staff and the route an organisation's gifts take. This task adds the
 * default for new organisations (P2-2); the route panel, the switch and the open-account actions
 * join it. Behind the `giving` switch, like the rest of Giving in admin.
 */
@Controller('v1/ops/giving')
@UseGuards(GivingEnabledGuard)
export class OpsGivingRouteController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  private async readDefault(): Promise<OpsGivingDefaultRoute> {
    const { db } = this.database;
    const [inForce, history, collectOn] = await Promise.all([
      givingSettingsInForce(db),
      givingDefaultRouteHistory(db),
      readFeatureSwitch(db, 'giving_collect'),
    ]);
    return {
      route: inForce.defaultRoute,
      collectOn,
      history: history.map((row) => ({
        route: row.route,
        at: row.effectiveFrom.toISOString(),
        reason: row.reason,
      })),
    };
  }

  /** The route a new organisation starts on, with its history. `collectOn` false means direct wins. */
  @Get('default-route')
  @RateLimit('ops_read')
  @OpsPermission('giving.manage')
  @Header('Cache-Control', 'private, no-store')
  async defaultRoute(): Promise<ApiDataResponse<OpsGivingDefaultRoute>> {
    return { data: await this.readDefault() };
  }

  /** In force at once, audited (`giving_settings.default_route`). One person: it moves no money. */
  @Post('default-route')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.route')
  @Header('Cache-Control', 'private, no-store')
  async changeDefaultRoute(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsGivingDefaultRouteSchema))
    body: OpsGivingDefaultRouteInput,
  ): Promise<ApiDataResponse<OpsGivingDefaultRoute>> {
    await setGivingDefaultRoute(this.database.db, {
      route: body.route,
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return { data: await this.readDefault() };
  }
}
