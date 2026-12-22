import {
  Controller,
  Get,
  Header,
  Inject,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  API_KEY_KINDS,
  DEVELOPER_PLANS,
  developerModeQuerySchema,
  requestLogQuerySchema,
  TEST_MODE_REQUESTS_PER_MINUTE,
  TEST_MODE_WEBHOOK_ENDPOINTS,
  type ApiDataResponse,
  type ApiKeyMode,
  type DeveloperLimits,
  type DeveloperOverview,
  type DeveloperPlan,
  type DeveloperUsage,
  type KindCounts,
  type RequestLogPage,
  type RequestLogSummary,
} from '@tipme/contracts';
import {
  apiRequestSummary,
  developerLimits,
  developerOverview,
  developerPlanOf,
  developerUsageCounts,
  listApiRequests,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Redis } from 'ioredis';
import type { z } from 'zod';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DeveloperOpenGuard } from '../developer-webhooks/developer-open.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import {
  publicDayKey,
  publicMinuteKey,
  publicRateBase,
  RATE_DAY_MS,
} from '../public/rate-keys.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { LOGGER } from '../tokens.js';

/**
 * The developer dashboard's reads (public API step 6a): board D1's getting-started steps, D4's request
 * log and D5's usage against the plan. Signed in; the account's own rows only. A mode answers only
 * while its switch is on, as the key and webhook routes do; the overview answers while either is.
 */
@Controller('v1/me/developer')
@UseGuards(DeveloperOpenGuard, SessionGuard)
export class DeveloperReadsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Which modes are open, and the five getting-started steps from real data (board D1). */
  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  async overview(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<DeveloperOverview>> {
    const [test, live, oauthApps] = await Promise.all([
      this.switches.on('developer_test_mode'),
      this.switches.on('developer_api'),
      this.switches.on('oauth_apps'),
    ]);
    return {
      data: {
        ...(await developerOverview(this.database.db, auth.userId, {
          test,
          live,
        })),
        oauthApps,
      },
    };
  }

  /** The request log (board D4): newest first, filtered, by pages. No bodies are ever kept. */
  @Get('requests')
  @Header('Cache-Control', 'private, no-store')
  async requests(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodValidationPipe(requestLogQuerySchema))
    query: z.infer<typeof requestLogQuerySchema>,
  ): Promise<ApiDataResponse<RequestLogPage>> {
    await this.modeOpen(query.mode);
    return {
      data: await listApiRequests(this.database.db, auth.userId, query),
    };
  }

  /** The last 30 days' calls, refusals (4xx) and TipMe errors (5xx) in one mode (D4's stamps). */
  @Get('requests/summary')
  @Header('Cache-Control', 'private, no-store')
  async summary(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodValidationPipe(developerModeQuerySchema))
    query: z.infer<typeof developerModeQuerySchema>,
  ): Promise<ApiDataResponse<RequestLogSummary>> {
    await this.modeOpen(query.mode);
    return {
      data: await apiRequestSummary(this.database.db, auth.userId, query.mode),
    };
  }

  /**
   * Usage against the plan (board D5): every plan's limits (stored rows winning), the counts the
   * public app keeps in Redis, and the counts kept in Postgres. Redis unreadable: its counts are null.
   */
  @Get('usage')
  @Header('Cache-Control', 'private, no-store')
  async usage(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodValidationPipe(developerModeQuerySchema))
    query: z.infer<typeof developerModeQuerySchema>,
  ): Promise<ApiDataResponse<DeveloperUsage>> {
    const { mode } = query;
    await this.modeOpen(mode);
    const db = this.database.db;
    const now = Date.now();
    const [plan, limits, counts, redis] = await Promise.all([
      developerPlanOf(db, auth.userId),
      Promise.all(DEVELOPER_PLANS.map((p) => developerLimits(db, p))),
      developerUsageCounts(db, auth.userId, mode, new Date(now)),
      this.redisCounts(auth.userId, mode, now),
    ]);
    return {
      data: {
        mode,
        plan,
        plans: Object.fromEntries(
          DEVELOPER_PLANS.map((p, i) => [p, limits[i]!]),
        ) as Record<DeveloperPlan, DeveloperLimits>,
        testRequestsPerMinute: TEST_MODE_REQUESTS_PER_MINUTE,
        testWebhookEndpoints: TEST_MODE_WEBHOOK_ENDPOINTS,
        thisMinute: redis.minute,
        today: mode === 'live' ? redis.day : null,
        todayResetsAt:
          mode === 'live'
            ? new Date(
                (Math.floor(now / RATE_DAY_MS) + 1) * RATE_DAY_MS,
              ).toISOString()
            : null,
        ...counts,
      },
    };
  }

  /** This minute's and (live) today's calls per kind of key, as the public app counted them. */
  private async redisCounts(
    userId: string,
    mode: ApiKeyMode,
    now: number,
  ): Promise<{ minute: KindCounts; day: KindCounts }> {
    const bases = API_KEY_KINDS.map((kind) =>
      publicRateBase(this.config.QUEUE_PREFIX, mode, kind, userId),
    );
    try {
      const values = await this.redis.mget(
        ...bases.map((base) => publicMinuteKey(base, now)),
        ...bases.map((base) => publicDayKey(base, now)),
      );
      const at = (i: number) => Number(values[i] ?? 0) || 0;
      return {
        minute: { secret: at(0), publishable: at(1) },
        day: { secret: at(2), publishable: at(3) },
      };
    } catch {
      this.logger.warn({ event: 'developer.usage_counts_unavailable' });
      return { minute: null, day: null };
    }
  }

  private async modeOpen(mode: ApiKeyMode): Promise<void> {
    const open = await this.switches.on(
      mode === 'test' ? 'developer_test_mode' : 'developer_api',
    );
    if (!open) throw new CodedHttpException(404, 'NOT_FOUND');
  }
}
