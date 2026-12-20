import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Logger } from '@tipme/observability';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { HealthController } from '../health/health.controller.js';
import { ReadinessService } from '../health/readiness.service.js';
import { InfraModule } from '../infra/infra.module.js';
import { mailSealingProvider } from '../mail/mail-providers.provider.js';
import { LOGGER } from '../tokens.js';
import {
  DeveloperApiOpenGuard,
  PublicCallerGuard,
  PublicPermissionGuard,
} from './guards.js';
import { PublicBalanceController } from './balance.controller.js';
import { PublicCheckoutsController } from './checkouts.controller.js';
import { PublicEventsController } from './events.controller.js';
import { GITHUB_SCANNING_KEYS, GithubScanningKeys } from './github-keys.js';
import { GithubSecretScanningController } from './github-secret-scanning.controller.js';
import { KeyLeakAlerts } from './key-leak-alerts.js';
import { PublicOAuthController } from './oauth.controller.js';
import { LiveCheckoutsService } from './live-checkouts.service.js';
import { PublicMeController } from './me.controller.js';
import { PublicPagesController } from './pages.controller.js';
import { PublicPayoutsController } from './payouts.controller.js';
import {
  PublicAddressLimitGuard,
  PublicLimits,
  PublicRateLimitGuard,
} from './rate-limit.js';
import { RequestLogService } from './request-log.service.js';
import { TestModeSweepService } from './test-mode-sweep.service.js';
import { PublicTipsController } from './tips.controller.js';

/**
 * The public developer API (spec 2026-12-16-public-api-design, "Architecture"): its own Nest app on
 * its own host, sharing Postgres, Redis and domain operations with the app API but none of its
 * controllers, so no internal route can be served here by mistake. Guards run in this order: the
 * `developer_api` switch, the caller's address limit (before any database read), the key (or an
 * OAuth app's token, step 8), the account's limit (or the app's), then what the caller may do.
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
        PublicCheckoutsController,
        // Step 4: reads.
        PublicTipsController,
        PublicBalanceController,
        PublicPayoutsController,
        PublicEventsController,
        // Step 8: "Connect with TipMe" (OAuth token and revoke).
        PublicOAuthController,
        // Step 10: GitHub secret scanning reports (not part of the API; left out of its document).
        GithubSecretScanningController,
      ],
      providers: [
        { provide: API_CONFIG, useValue: config },
        { provide: LOGGER, useValue: logger },
        ReadinessService,
        PublicLimits,
        RequestLogService,
        TestModeSweepService,
        LiveCheckoutsService,
        mailSealingProvider,
        KeyLeakAlerts,
        {
          provide: GITHUB_SCANNING_KEYS,
          useValue: new GithubScanningKeys({
            url: config.GITHUB_SECRET_SCANNING_KEYS_URL,
            token: config.GITHUB_SECRET_SCANNING_TOKEN,
          }),
        },
        { provide: APP_GUARD, useClass: DeveloperApiOpenGuard },
        { provide: APP_GUARD, useClass: PublicAddressLimitGuard },
        { provide: APP_GUARD, useClass: PublicCallerGuard },
        { provide: APP_GUARD, useClass: PublicRateLimitGuard },
        { provide: APP_GUARD, useClass: PublicPermissionGuard },
      ],
      exports: [API_CONFIG, LOGGER],
      global: true,
    };
  }
}
