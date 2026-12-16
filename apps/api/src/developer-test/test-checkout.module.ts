import { Module } from '@nestjs/common';
import { TestCheckoutController } from './test-checkout.controller.js';

/** The pretend pay page's routes for public API test checkouts (step 2), behind developer_test_mode. */
@Module({ controllers: [TestCheckoutController] })
export class TestCheckoutModule {}
