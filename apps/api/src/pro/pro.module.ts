import { Module } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { MailModule } from '../mail/mail.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { ProController } from './pro.controller.js';
import { proCheckoutProvider, PRO_CHECKOUT_TOKEN } from './pro-provider.js';
import { SuggestionsController } from './suggestions.controller.js';
import { storeReadersProvider } from './store-readers.js';

/** Paid Pro (ADR-0015): buying a month, and reading the page's Pro. */
@Module({
  imports: [CheckoutModule, MailModule, ProfilesModule],
  controllers: [ProController, SuggestionsController],
  providers: [
    SessionGuard,
    CsrfGuard,
    RateLimitGuard,
    proCheckoutProvider,
    storeReadersProvider,
  ],
  exports: [PRO_CHECKOUT_TOKEN],
})
export class ProModule {}
