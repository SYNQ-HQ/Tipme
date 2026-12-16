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
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import type { PublicRequest } from './access.js';
import { requestIdOf } from './request-id.js';

/** The developer's request log keeps 30 days (spec "Developer dashboard screens", 4). */
export const REQUEST_LOG_DAYS = 30;
const PURGE_EVERY_MS = 600_000;

/**
 * One row per call made with a known key (refusals after the key was found included), written after
 * the answer is sent: a failed write is logged and never changes the answer. No bodies, headers,
 * query strings or URLs: the route pattern only.
 */
@Injectable()
export class RequestLogService implements OnModuleInit, OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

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
        const key = request.apiKey;
        if (!key) return;
        const started = response.locals['startedAt'];
        const now = new Date();
        void Promise.all([
          recordApiRequest(this.database.db, {
            at: now,
            keyId: key.uuid,
            userId: key.userId,
            mode: key.mode,
            method: request.method,
            route:
              (request.route as { path?: string } | undefined)?.path ??
              'unmatched',
            status: response.statusCode,
            requestId: requestIdOf(response),
            durationMs:
              typeof started === 'number'
                ? Math.round(performance.now() - started)
                : 0,
          }),
          touchApiKey(this.database.db, key.uuid, now),
        ]).catch((error: unknown) =>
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
