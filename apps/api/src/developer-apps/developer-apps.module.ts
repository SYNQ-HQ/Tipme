import { Module } from '@nestjs/common';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { DeveloperOpenGuard } from '../developer-webhooks/developer-open.guard.js';
import { mailSealingProvider } from '../mail/mail-providers.provider.js';
import {
  AppLogosController,
  DeveloperAppsController,
} from './apps.controller.js';
import { AppEarningsController } from './app-earnings.controller.js';
import { ConnectedAppsController } from './connected-apps.controller.js';
import { OAuthAuthorizeController } from './oauth-authorize.controller.js';
import { OAuthAppsOpenGuard } from './oauth-apps-open.guard.js';

/**
 * "Connect with TipMe" on the app API (public API step 8): the consent screen's check and decide,
 * Developers → Apps, and Settings → Connected apps. The token endpoint lives on the public host.
 */
@Module({
  imports: [CheckoutModule],
  controllers: [
    OAuthAuthorizeController,
    DeveloperAppsController,
    ConnectedAppsController,
    AppLogosController,
    AppEarningsController,
  ],
  providers: [
    DeveloperOpenGuard,
    OAuthAppsOpenGuard,
    RateLimitGuard,
    mailSealingProvider,
  ],
})
export class DeveloperAppsModule {}
