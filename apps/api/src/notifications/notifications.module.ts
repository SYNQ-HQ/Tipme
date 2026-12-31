import { Module } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { NotificationsController } from './notifications.controller.js';
import { PhoneAlertsController } from './phone-alerts.controller.js';
import { ProfilesModule } from '../profiles/profiles.module.js';

@Module({
  imports: [ProfilesModule],
  controllers: [NotificationsController, PhoneAlertsController],
  providers: [SessionGuard, CsrfGuard, RateLimitGuard],
})
export class NotificationsModule {}
