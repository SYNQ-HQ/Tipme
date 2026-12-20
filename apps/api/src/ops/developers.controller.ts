import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  opsDeveloperOverviewQuerySchema,
  opsKeyAlertHandledSchema,
  opsKeyAlertListQuerySchema,
  type ApiDataResponse,
  type OpsDeveloperOverview,
  type OpsKeyAlertHandledRequest,
  type OpsKeyAlertList,
} from '@tipme/contracts';
import {
  listKeyAlerts,
  markKeyAlertHandled,
  opsDeveloperOverview,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Redis } from 'ioredis';
import type { z } from 'zod';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { LOGGER } from '../tokens.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';

/** The overview is counted again at most once a minute (board O1: "Counted again every minute"). */
export const OVERVIEW_CACHE_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Ops → Developers (public API step 10, boards O1–O4): the overview and the key-leak alerts here;
 * key lookup, staff revoke and limits beside them. Reading needs `developers.view` (or manage);
 * marking an alert handled needs `developers.manage` and a fresh code. Works while the API is
 * closed: staff must see a leak whatever the switches say. Owners by handle, keys by start and
 * last four: never a whole key, never an email.
 */
@Controller('v1/ops/developers')
export class OpsDevelopersController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Board O1: one mode and window; the counts are kept a minute in Redis, the switch read live. */
  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async overview(
    @Query(new ZodValidationPipe(opsDeveloperOverviewQuerySchema))
    query: z.infer<typeof opsDeveloperOverviewQuerySchema>,
  ): Promise<ApiDataResponse<OpsDeveloperOverview>> {
    const open = await this.switches.on(
      query.mode === 'live' ? 'developer_api' : 'developer_test_mode',
    );
    const key = `${this.config.QUEUE_PREFIX}:ops:developers:overview:${query.mode}:${query.window}`;
    const cached = await this.redis.get(key).catch(() => null);
    if (cached) return { data: { ...JSON.parse(cached), open } };
    const counted = await opsDeveloperOverview(this.database.db, query);
    await this.redis
      .set(key, JSON.stringify(counted), 'EX', OVERVIEW_CACHE_SECONDS)
      .catch((error: unknown) =>
        this.logger.warn({
          event: 'ops_developers.cache_failed',
          error: String(error),
        }),
      );
    return { data: { ...counted, open } };
  }

  /** Board O4: newest first, 50 a page. */
  @Get('alerts')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async alerts(
    @Query(new ZodValidationPipe(opsKeyAlertListQuerySchema))
    query: z.infer<typeof opsKeyAlertListQuerySchema>,
  ): Promise<ApiDataResponse<OpsKeyAlertList>> {
    return {
      data: await listKeyAlerts(this.database.db, {
        show: query.show,
        ...(query.before ? { before: query.before } : {}),
      }),
    };
  }

  /** Decision 9: one person marks an alert handled, with an optional note; audited. */
  @Post('alerts/:id/handled')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('developers.manage')
  async handled(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsKeyAlertHandledSchema))
    body: OpsKeyAlertHandledRequest,
  ): Promise<ApiDataResponse<{ result: 'handled' | 'already' }>> {
    if (!UUID.test(id))
      throw new CodedHttpException(404, 'KEY_ALERT_NOT_FOUND');
    const result = await markKeyAlertHandled(this.database.db, {
      id,
      staffUserId: ops.userId,
      ...(body.note ? { note: body.note } : {}),
    });
    if (result === 'not_found')
      throw new CodedHttpException(404, 'KEY_ALERT_NOT_FOUND');
    return { data: { result } };
  }
}
