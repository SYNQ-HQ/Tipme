import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import {
  purgeApiRequestLog,
  recordApiRequest,
  touchApiKey,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { NextFunction, Response } from 'express';
import type { Redis } from 'ioredis';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';
import type { PublicRequest } from './access.js';
import { requestIdOf } from './request-id.js';

/** The developer's request log keeps 30 days (spec "Developer dashboard screens", 4). */
export const REQUEST_LOG_DAYS = 30;
const PURGE_EVERY_MS = 600_000;
/** Refusals (403) and limits (429) are kept as one row per key and answer each minute. */
const SAMPLED_STATUSES = new Set([403, 429]);
const SAMPLE_SECONDS = 60;

/**
 * One row per call made with a known key, written after the answer is sent: a failed write is logged
 * and never changes the answer. No bodies, headers, query strings or URLs: the route pattern only.
 * Refusals and 429s are sampled (one row per key and answer a minute, decided in Redis) and don't mark
 * the key used, so a flood of refused calls never becomes a flood of database writes.
 */
@Injectable()
export class RequestLogService implements OnModuleInit, OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  /** Whether this refusal is the first for its key and answer this minute (false if Redis fails). */
  private async sampled(keyUuid: string, status: number): Promise<boolean> {
    try {
      const set = await this.redis.set(
        `rl:${this.config.QUEUE_PREFIX}:public:logsample:${keyUuid}:${status}`,
        '1',
        'EX',
        SAMPLE_SECONDS,
        'NX',
      );
      return set === 'OK';
    } catch {
      return false;
    }
  }

  private async record(
    request: PublicRequest,
    response: Response,
  ): Promise<void> {
    const key = request.apiKey;
    if (!key) return;
    const started = response.locals['startedAt'];
    const now = new Date();
    const refused = SAMPLED_STATUSES.has(response.statusCode);
    if (refused && !(await this.sampled(key.uuid, response.statusCode))) return;
    await Promise.all([
      recordApiRequest(this.database.db, {
        at: now,
        keyId: key.uuid,
        userId: key.userId,
        mode: key.mode,
        method: request.method,
        route:
          (request.route as { path?: string } | undefined)?.path ?? 'unmatched',
        status: response.statusCode,
        requestId: requestIdOf(response),
        durationMs:
          typeof started === 'number'
            ? Math.round(performance.now() - started)
            : 0,
      }),
      refused ? undefined : touchApiKey(this.database.db, key.uuid, now),
    ]);
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.purge(), PURGE_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async purge(now = new Date()): Promise<number> {
    try {
      return await purgeApiRequestLog(
        this.database.db,
        new Date(now.getTime() - REQUEST_LOG_DAYS * 86_400_000),
      );
    } catch (error) {
      this.logger.warn({
        event: 'public_api.request_log_purge_failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
      return 0;
    }
  }

  middleware() {
    return (request: PublicRequest, response: Response, next: NextFunction) => {
      response.once('finish', () => {
        this.record(request, response).catch((error: unknown) =>
          this.logger.warn({
            event: 'public_api.request_log_failed',
            error: error instanceof Error ? error.name : 'unknown',
          }),
        );
      });
      next();
    };
  }
}
