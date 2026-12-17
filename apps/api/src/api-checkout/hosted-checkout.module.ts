import { Module } from '@nestjs/common';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { HostedCheckoutController } from './hosted-checkout.controller.js';

/**
 * TipMe's hosted page for public API live checkouts (step 3), behind developer_api. Pay runs the
 * tip page's own checkout service (CheckoutModule), unchanged.
 */
@Module({ imports: [CheckoutModule], controllers: [HostedCheckoutController] })
export class HostedCheckoutModule {}
