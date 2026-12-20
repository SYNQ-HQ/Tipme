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
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  API_KEY_PUBLIC_ID_PATTERN,
  DEVELOPER_LIMITS_CHANGE,
  opsDeveloperLimitsChangeSchema,
  opsKeyLookupQuerySchema,
  opsKeyRevokeSchema,
  opsDeveloperOverviewQuerySchema,
  opsKeyAlertHandledSchema,
  opsKeyAlertListQuerySchema,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsDeveloperLimits,
  type OpsDeveloperLimitsChangeRequest,
  type OpsDeveloperOverview,
  type OpsKeyLookupQuery,
  type OpsKeyRevokeRequest,
  type OpsKeyRow,
  type OpsSeriousPending,
  type OpsKeyAlertHandledRequest,
  type OpsKeyAlertList,
} from '@tipme/contracts';
import {
  findKeysForStaff,
  listKeyAlerts,
  markKeyAlertHandled,
  opsDeveloperLimits,
  opsDeveloperOverview,
  requestSeriousAction,
  staffRevokeApiKey,
  type MailSealing,
  type SeriousActionServices,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Redis } from 'ioredis';
import type { z } from 'zod';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { LOGGER } from '../tokens.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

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
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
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

  /** Board O2: by how a key starts and its last four, or by key id; at most 20, newest first. */
  @Get('keys')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async keys(
    @Query(new ZodValidationPipe(opsKeyLookupQuerySchema))
    query: OpsKeyLookupQuery,
  ): Promise<ApiDataResponse<OpsKeyRow[]>> {
    return { data: await findKeysForStaff(this.database.db, query) };
  }

  /** Decision 3: one person, a reason, a note and a fresh code; the owner is always emailed. */
  @Post('keys/:keyId/revoke')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('developers.manage')
  async revoke(
    @CurrentOps() ops: OpsContext,
    @Param('keyId') keyId: string,
    @Body(new ZodValidationPipe(opsKeyRevokeSchema)) body: OpsKeyRevokeRequest,
  ): Promise<ApiDataResponse<{ result: 'revoked' | 'already' }>> {
    if (!API_KEY_PUBLIC_ID_PATTERN.test(keyId))
      throw new CodedHttpException(404, 'API_KEY_NOT_FOUND');
    const result = await staffRevokeApiKey(this.database.db, this.sealing, {
      keyId,
      staffUserId: ops.userId,
      reason: body.reason,
      note: body.note,
    });
    if (result === 'not_found')
      throw new CodedHttpException(404, 'API_KEY_NOT_FOUND');
    return { data: { result } };
  }

  /** Board O3: every plan's limits, past changes and waiting requests. */
  @Get('limits')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async limits(
    @CurrentOps() ops: OpsContext,
  ): Promise<ApiDataResponse<OpsDeveloperLimits>> {
    return { data: await opsDeveloperLimits(this.database.db, ops.userId) };
  }

  /**
   * Decision 5: one limit of one plan, as the serious action `developer_limits.change` (a second
   * person approves; a lone holder acts alone with the alert). Reaches new calls within a minute.
   */
  @Post('limits')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('developers.manage')
  async changeLimit(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsDeveloperLimitsChangeSchema))
    body: OpsDeveloperLimitsChangeRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsDeveloperLimits & OpsActedAlone) | OpsSeriousPending>
  > {
    const answer = pendingOr(
      await requestSeriousAction(this.database.db, {
        name: DEVELOPER_LIMITS_CHANGE,
        payload: {
          plan: body.plan,
          name: body.name,
          value: body.value,
          ...(body.confirmLargeChange ? { confirmLargeChange: true } : {}),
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
        ...(await opsDeveloperLimits(this.database.db, ops.userId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }
}
