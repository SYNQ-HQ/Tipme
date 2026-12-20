import { Module } from '@nestjs/common';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { ChangelogWebhookController } from './changelog-webhook.controller.js';
import { DeveloperFeedController } from './developer-feed.controller.js';

@Module({
  controllers: [ChangelogWebhookController, DeveloperFeedController],
  providers: [RateLimitGuard],
})
export class ChangelogModule {}
