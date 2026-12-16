import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Logger } from '@tipme/observability';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { HealthController } from '../health/health.controller.js';
import { ReadinessService } from '../health/readiness.service.js';
import { InfraModule } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';
import { ApiKeyGuard, DeveloperApiOpenGuard } from './guards.js';
import { PublicMeController } from './me.controller.js';
import { PublicPagesController } from './pages.controller.js';
import { PublicLimits, PublicRateLimitGuard } from './rate-limit.js';
import { RequestLogService } from './request-log.service.js';

/**
 * The public developer API (spec 2026-12-16-public-api-design, "Architecture"): its own Nest app on
 * its own host, sharing Postgres, Redis and domain operations with the app API but none of its
 * controllers, so no internal route can be served here by mistake. Guards run in this order: the
 * `developer_api` switch, the key, then the account's rate limit.
 */
@Module({})
export class PublicApiModule {
  static forRoot(config: ApiConfig, logger: Logger): DynamicModule {
    return {
      module: PublicApiModule,
      imports: [InfraModule],
      controllers: [
        HealthController,
        PublicMeController,
        PublicPagesController,
      ],
      providers: [
        { provide: API_CONFIG, useValue: config },
        { provide: LOGGER, useValue: logger },
        ReadinessService,
        PublicLimits,
        RequestLogService,
        { provide: APP_GUARD, useClass: DeveloperApiOpenGuard },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: PublicRateLimitGuard },
      ],
      exports: [API_CONFIG, LOGGER],
      global: true,
    };
  }
}
