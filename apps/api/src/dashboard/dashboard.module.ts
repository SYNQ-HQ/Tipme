import { Module } from '@nestjs/common';
import { ServerEvents } from '../analytics/server-events.js';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { mailSealingProvider } from '../mail/mail-providers.provider.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardPreviewController } from './dashboard-preview.controller.js';
import { DashboardTrialController } from './dashboard-trial.controller.js';
import { DashboardTrial } from './dashboard-trial.js';
import { BrowserLockController } from './browser-lock.controller.js';
import { WithdrawalPinController } from './withdrawal-pin.controller.js';
import { WhatsNewController } from './whats-new.controller.js';

@Module({
  imports: [CheckoutModule],
  controllers: [
    DashboardController,
    WhatsNewController,
    DashboardPreviewController,
    DashboardTrialController,
    WithdrawalPinController,
    BrowserLockController,
  ],
  providers: [
    SessionGuard,
    CsrfGuard,
    ServerEvents,
    RateLimitGuard,
    DashboardTrial,
    mailSealingProvider,
  ],
})
export class DashboardModule {}
