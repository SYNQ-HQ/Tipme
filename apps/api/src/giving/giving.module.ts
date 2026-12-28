import { Module } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { MailModule } from '../mail/mail.module.js';
import { ProModule } from '../pro/pro.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { giftCollectionProvider } from './gift-collection.provider.js';
import { GiftController } from './gift.controller.js';
import { GiftRateLimit } from './gift-rate-limit.js';
import { GiftPaymentController } from './gift-payment.controller.js';
import { GiftReceiptController } from './gift-receipt.controller.js';
import { GivingAdminsController } from './giving-admins.controller.js';
import { GivingBranchesController } from './giving-branches.controller.js';
import { GivingCategoriesController } from './giving-categories.controller.js';
import { GivingDashboardController } from './giving-dashboard.controller.js';
import {
  GivingDirectAccountService,
  directAccountPortProvider,
} from './giving-direct-account.service.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import { GivingImagesController } from './giving-images.controller.js';
import { GivingManageController } from './giving-manage.controller.js';
import { GivingPageRefresher } from './giving-page-refresher.js';
import { GivingProController } from './giving-pro.controller.js';
import { GivingPublicController } from './giving-public.controller.js';
import { GivingReportsController } from './giving-reports.controller.js';
import { GivingRouteController } from './giving-route.controller.js';
import { GivingRolesController } from './giving-roles.controller.js';
import { GivingSettlementController } from './giving-settlement.controller.js';
import { GivingWithdrawController } from './giving-withdraw.controller.js';
import { GivingVerificationController } from './giving-verification.controller.js';

/**
 * TipMe Giving (plan 2026-11-26-tipme-giving-phase1). Behind the `giving` switch. Later tasks add
 * their controllers here; each puts `GivingEnabledGuard` first.
 */
@Module({
  // ProfilesModule: the photo store the logo and cover are kept in. MailModule: invitation emails
  // are sealed at rest. ProModule: Giving Pro is bought on Pro's checkout (Task 13). CheckoutModule:
  // the pretend provider a gift is collected on (Task 18).
  imports: [ProfilesModule, MailModule, ProModule, CheckoutModule],
  controllers: [
    GivingRolesController,
    GivingManageController,
    GivingImagesController,
    GivingAdminsController,
    GivingVerificationController,
    GivingCategoriesController,
    GivingBranchesController,
    GivingPublicController,
    GiftController,
    GiftPaymentController,
    GiftReceiptController,
    GivingDashboardController,
    GivingProController,
    GivingReportsController,
    GivingRouteController,
    // Slice 3a: an organisation's bank and receive-only account.
    GivingSettlementController,
    // Slice 3b: who may withdraw, and the organisation's withdrawal API.
    GivingWithdrawController,
  ],
  providers: [
    GivingEnabledGuard,
    GivingPageRefresher,
    SessionGuard,
    CsrfGuard,
    RateLimitGuard,
    GiftRateLimit,
    giftCollectionProvider,
    directAccountPortProvider,
    GivingDirectAccountService,
  ],
  exports: [
    GivingEnabledGuard,
    GivingPageRefresher,
    GivingDirectAccountService,
  ],
})
export class GivingModule {}
