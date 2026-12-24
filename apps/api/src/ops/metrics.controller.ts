import { Controller, Get, Inject, Query } from '@nestjs/common';
import type {
  ApiDataResponse,
  OpsHealth,
  OpsLiveNow,
  OpsMetricsEnvelope,
  OpsVisibility,
} from '@tipme/contracts';
import {
  healthMetrics,
  recordAudit,
  visibilityMetrics,
  featureOn,
} from '@tipme/database';
import { isLiveProvider } from '@tipme/payments';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';

/**
 * Health and visibility numbers for staff (permission `analytics.view`, audited). Staff pages are
 * left out unless the request says `?staff=include`.
 */
@Controller('v1/ops/metrics')
export class OpsMetricsController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get('health')
  @OpsPermission('analytics.view')
  async health(
    @CurrentOps() ops: OpsContext,
    /** States this client knows beyond the first ones: `held` (the live payments hold). */
    @Query('states') states?: string,
    @Query('staff') staff?: string,
  ): Promise<ApiDataResponse<OpsMetricsEnvelope<OpsHealth>>> {
    await this.audit(ops, 'health');
    return {
      data: {
        collecting: await featureOn(this.database.db, 'analytics'),
        metrics: {
          ...(await healthMetrics(this.database.db, {
            now: new Date(),
            includeStaff: staff === 'include',
          })),
          liveNow: this.liveNow(
            await featureOn(this.database.db, 'live_payments'),
            typeof states === 'string' && states.split(',').includes('held'),
          ),
        },
      },
    };
  }

  /**
   * `livePayments`: the hold switch (spec 2026-12-14); off, checkout is held whatever the config. An
   * older web throws on a state it doesn't know, so `held` goes only to a client that asks for it
   * (`?states=held`); any other reads `closed`, which is true and which it knows.
   */
  private liveNow(livePayments: boolean, knowsHeld: boolean): OpsLiveNow {
    const { PAYMENT_PROVIDER, PAYMENTS_LIVE_ENABLED, LIVE_CHECKOUT_HANDLES } =
      this.config;
    const base = {
      live: PAYMENTS_LIVE_ENABLED,
      provider: PAYMENT_PROVIDER,
      handles: [] as string[],
    };
    if (!livePayments)
      return { ...base, checkout: knowsHeld ? 'held' : 'closed' };
    if (!isLiveProvider(PAYMENT_PROVIDER)) return { ...base, checkout: 'test' };
    if (!PAYMENTS_LIVE_ENABLED) return { ...base, checkout: 'closed' };
    if (LIVE_CHECKOUT_HANDLES === '*') return { ...base, checkout: 'everyone' };
    if (LIVE_CHECKOUT_HANDLES.length === 0)
      return { ...base, checkout: 'nobody' };
    return {
      ...base,
      checkout: 'named',
      handles: [...LIVE_CHECKOUT_HANDLES],
    };
  }

  @Get('visibility')
  @OpsPermission('analytics.view')
  async visibility(
    @CurrentOps() ops: OpsContext,
    @Query('staff') staff?: string,
  ): Promise<ApiDataResponse<OpsMetricsEnvelope<OpsVisibility>>> {
    await this.audit(ops, 'visibility');
    return {
      data: {
        collecting: await featureOn(this.database.db, 'analytics'),
        metrics: await visibilityMetrics(this.database.db, {
          now: new Date(),
          days: 28,
          includeStaff: staff === 'include',
        }),
      },
    };
  }

  private audit(ops: OpsContext, view: string) {
    return recordAudit(this.database.db, {
      staffUserId: ops.userId,
      action: 'analytics.viewed',
      permission: 'analytics.view',
      subjectType: 'metrics',
      subjectId: view,
    });
  }
}
