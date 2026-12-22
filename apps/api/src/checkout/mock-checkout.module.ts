import { Module } from '@nestjs/common';
import { CheckoutModule } from './checkout.module.js';
import { MockCheckoutController } from './mock-checkout.controller.js';
import { MockOnboardingController } from './mock-onboarding.controller.js';
import { MockPaymentScriptController } from './mock-payment-script.controller.js';

/** Imported only when PAYMENT_PROVIDER is the mock (which is itself refused in production). */
@Module({
  imports: [CheckoutModule],
  controllers: [
    MockCheckoutController,
    MockOnboardingController,
    MockPaymentScriptController,
  ],
})
export class MockCheckoutModule {}
