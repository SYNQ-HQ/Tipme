import { Module } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { MailModule } from '../mail/mail.module.js';
import { ProModule } from '../pro/pro.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { GiftReceiptController } from './gift-receipt.controller.js';
import { GivingAdminsController } from './giving-admins.controller.js';
import { GivingBranchesController } from './giving-branches.controller.js';
import { GivingCategoriesController } from './giving-categories.controller.js';
import { GivingDashboardController } from './giving-dashboard.controller.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import { GivingImagesController } from './giving-images.controller.js';
import { GivingManageController } from './giving-manage.controller.js';
import { GivingPageRefresher } from './giving-page-refresher.js';
import { GivingProController } from './giving-pro.controller.js';
import { GivingPublicController } from './giving-public.controller.js';
import { GivingReportsController } from './giving-reports.controller.js';
import { GivingRolesController } from './giving-roles.controller.js';
import { GivingVerificationController } from './giving-verification.controller.js';

/**
 * TipMe Giving (plan 2026-11-26-tipme-giving-phase1). Behind the `giving` switch. Later tasks add
 * their controllers here; each puts `GivingEnabledGuard` first.
 */
@Module({
  // ProfilesModule: the photo store the logo and cover are kept in. MailModule: invitation emails
  // are sealed at rest. ProModule: Giving Pro is bought on Pro's checkout (Task 13).
  imports: [ProfilesModule, MailModule, ProModule],
  controllers: [
    GivingRolesController,
    GivingManageController,
    GivingImagesController,
    GivingAdminsController,
    GivingVerificationController,
    GivingCategoriesController,
    GivingBranchesController,
    GivingPublicController,
    GiftReceiptController,
    GivingDashboardController,
    GivingProController,
    GivingReportsController,
  ],
  providers: [
    GivingEnabledGuard,
    GivingPageRefresher,
    SessionGuard,
    CsrfGuard,
    RateLimitGuard,
  ],
  exports: [GivingEnabledGuard, GivingPageRefresher],
})
export class GivingModule {}
