import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  createErrorReporter,
  createLogger,
  type DestinationStream,
} from '@tipme/observability';
import type { ApiConfig } from '../config.js';
import { PublicExceptionFilter } from './errors.js';
import { githubRawBody } from './github-raw-body.js';
import { PublicApiModule } from './public-api.module.js';
import { RequestLogService } from './request-log.service.js';
import { publicRequestContext } from './request-id.js';

export const PUBLIC_SERVICE_NAME = 'tipme-public-api';

/** GitHub secret scanning's endpoint on the public host (step 10). */
export const GITHUB_SCANNING_PATH = '/github/secret-scanning';

export interface CreatePublicAppOptions {
  logDestination?: DestinationStream;
}

export async function createPublicApp(
  config: ApiConfig,
  options: CreatePublicAppOptions = {},
): Promise<INestApplication> {
  const logger = createLogger({
    service: PUBLIC_SERVICE_NAME,
    level: config.LOG_LEVEL,
    destination: options.logDestination,
  });
  const app = await NestFactory.create<NestExpressApplication>(
    PublicApiModule.forRoot(config, logger),
    { bodyParser: false, logger: false },
  );
  app.use(publicRequestContext(logger));
  app.use(app.get(RequestLogService).middleware());
  if (config.TRUST_PROXY_HOPS > 0)
    app.set('trust proxy', config.TRUST_PROXY_HOPS);
  // Browsers may call with publishable keys. No cookies ever: credentials stay off, and the key
  // guard decides which origins a key may be used from (and refuses secret keys from any).
  app.enableCors({
    origin: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['authorization', 'content-type', 'idempotency-key'],
    exposedHeaders: [
      'Request-Id',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
    ],
    credentials: false,
    maxAge: 600,
  });
  // GitHub signs the exact bytes it sends (step 10): its route keeps the raw body, read first.
  app.use(GITHUB_SCANNING_PATH, githubRawBody());
  app.useBodyParser('json', { limit: '16kb' });
  app.useGlobalFilters(
    new PublicExceptionFilter(
      logger,
      createErrorReporter({
        dsn: config.SENTRY_DSN,
        service: 'public-api',
        environment:
          config.SENTRY_ENVIRONMENT ??
          (config.DEPLOYMENT_MODE === 'preview' ? 'staging' : config.NODE_ENV),
        release: config.GIT_SHA,
      }),
    ),
  );
  const server = app.getHttpServer() as Server;
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return app;
}
