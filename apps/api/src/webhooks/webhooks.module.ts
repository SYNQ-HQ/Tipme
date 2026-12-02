import { Module } from '@nestjs/common';
import { MockWebhookController } from './mock-webhook.controller.js';
import { WebhookService } from './webhook.service.js';
import { BachsWebhookController } from './bachs-webhook.controller.js';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { MailModule } from '../mail/mail.module.js';
import { giftCollectionProvider } from '../giving/gift-collection.provider.js';

@Module({
  imports: [CheckoutModule, MailModule, ProfilesModule],
  controllers: [MockWebhookController, BachsWebhookController],
  // The gift collection is stateless, so its own instance here (Giving's module has another).
  providers: [WebhookService, giftCollectionProvider],
})
export class WebhooksModule {}
