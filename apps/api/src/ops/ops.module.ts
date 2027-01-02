import { Module } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { OpsAccessController } from './ops-access.controller.js';
import { OpsDeveloperAppsController } from './developer-apps.controller.js';
import { OpsAppFeesController } from './app-fees.controller.js';
import { OpsDevelopersController } from './developers.controller.js';
import { OAuthAppsOpenGuard } from '../developer-apps/oauth-apps-open.guard.js';
import { OpsIssuesController } from './issues.controller.js';
import { OpsActionsController } from './actions.controller.js';
import { OpsPayoutIssuesController } from './payout-issues.controller.js';
import { OpsMetricsController } from './metrics.controller.js';
import { OpsPagesController } from './pages.controller.js';
import { OpsDatabaseBudgetController } from './database-budget.controller.js';
import { OpsWithdrawalsSwitchController } from './withdrawals-switch.controller.js';
import { OpsPeopleController } from './people.controller.js';
import { OpsTransactionsController } from './transactions.controller.js';
import {
  OpsBusinessMoneyController,
  OpsMoneyReader,
  OpsUserMoneyController,
} from './money.controller.js';
import { OpsSearchController } from './search.controller.js';
import { OpsMarketController } from './market.controller.js';
import { OpsAccountRecoveryController } from './account-recovery.controller.js';
import { OpsEmailConsoleController } from './email-console.controller.js';
import { OpsProvidersController } from './providers.controller.js';
import { OpsStaffController } from './staff.controller.js';
import { OpsApprovalsController } from './approvals.controller.js';
import { OpsUsernamesController } from './usernames.controller.js';
import { OpsBusinessesController } from './businesses.controller.js';
import { OpsBusinessNotesController } from './business-notes.controller.js';
import { BusinessEnabledGuard } from '../business/business-enabled.guard.js';
import { giftCollectionProvider } from '../giving/gift-collection.provider.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { GivingModule } from '../giving/giving.module.js';
import { OpsGivingController } from './giving.controller.js';
import { OpsChangelogController } from './changelog.controller.js';
import { OpsProPaymentsController } from './pro-payments.controller.js';
import { OpsTipRefundsController } from './tip-refunds.controller.js';
import { OpsProPriceController } from './pro-price.controller.js';
import { OpsDollarTipsController } from './dollar-tips.controller.js';
import { OpsPlanFeesController } from './plan-fees.controller.js';
import { OpsFeeWaiversController } from './fee-waivers.controller.js';
import { OpsCardCostsController } from './card-costs.controller.js';
import { OpsCollectSettingsController } from './collect-settings.controller.js';
import { OpsCollectController } from './collect.controller.js';
import { OpsSwitchesController } from './switches.controller.js';
import { OpsSplitAccountsController } from './split-accounts.controller.js';
import { OpsOlderAccountsController } from './older-accounts.controller.js';
import { OpsBusinessProPriceController } from './business-pro-price.controller.js';
import { OpsGivingProPriceController } from './giving-pro-price.controller.js';
import { OpsGivingRouteController } from './giving-route.controller.js';
import { OpsGivingFeeSettingsController } from './giving-fee-settings.controller.js';
import { OpsGivingLimitSettingsController } from './giving-limit-settings.controller.js';
import { OpsGivingSettlementOpsController } from './giving-settlement-ops.controller.js';
import { OpsAnnouncementsController } from './announcements.controller.js';
import { OpsAccountResetController } from './account-reset.controller.js';
import { OpsReferralsController } from './referrals-ops.controller.js';
import { MailModule } from '../mail/mail.module.js';
import { CheckoutModule } from '../checkout/checkout.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { FreshCodeGuard } from './fresh-code.guard.js';
import { OpsGuard, StaffGuard } from './ops.guard.js';
import { seriousServicesProvider } from './serious-services.js';

/** The staff admin area (PR-009). */
@Module({
  imports: [CheckoutModule, ProfilesModule, MailModule, GivingModule],
  controllers: [
    OpsAccessController,
    OpsIssuesController,
    OpsActionsController,
    OpsPayoutIssuesController,
    OpsMetricsController,
    OpsMarketController,
    OpsPagesController,
    OpsWithdrawalsSwitchController,
    OpsDatabaseBudgetController,
    OpsSearchController,
    OpsPeopleController,
    OpsTransactionsController,
    OpsUserMoneyController,
    OpsBusinessMoneyController,
    OpsProvidersController,
    OpsStaffController,
    OpsApprovalsController,
    OpsEmailConsoleController,
    OpsAccountRecoveryController,
    OpsUsernamesController,
    // TipMe for businesses: B2 and B5 fill these.
    OpsBusinessesController,
    OpsBusinessNotesController,
    OpsChangelogController,
    OpsProPriceController,
    OpsPlanFeesController,
    OpsDollarTipsController,
    OpsFeeWaiversController,
    OpsCardCostsController,
    OpsCollectSettingsController,
    OpsCollectController,
    OpsBusinessProPriceController,
    OpsAnnouncementsController,
    OpsAccountResetController,
    OpsProPaymentsController,
    OpsTipRefundsController,
    OpsSwitchesController,
    OpsSplitAccountsController,
    OpsOlderAccountsController,
    // TipMe Giving (plan 2026-11-26, Task 5): behind the `giving` switch.
    OpsGivingController,
    // TipMe Giving (Task 13): the Giving Pro price, behind the `giving` switch.
    OpsGivingProPriceController,
    OpsGivingRouteController,
    // Referral links (plan 2026-12-08, Task 7): BRMs, flags and the rule; works while the switch is off.
    OpsReferralsController,
    // TipMe Giving slice 3 (Task 2): the gift fee rates and an organisation's own fee, behind the `giving` switch.
    OpsGivingFeeSettingsController,
    // TipMe Giving slice 3 (Task 3): the organisation limits and release wait, behind the `giving` switch.
    OpsGivingLimitSettingsController,
    // TipMe Giving slice 3 (Task 4): one organisation's money for staff, behind the `giving` switch.
    OpsGivingSettlementOpsController,
    // Public API step 8: the OAuth app review queue (Developers → Apps).
    OpsDeveloperAppsController,
    // Public API step 10: Developers → Overview, Key lookup, Limits and Leak alerts.
    OpsDevelopersController,
    OpsAppFeesController,
  ],
  providers: [
    OpsMoneyReader,
    CsrfGuard,
    RateLimitGuard,
    StaffGuard,
    OpsGuard,
    FreshCodeGuard,
    seriousServicesProvider,
    BusinessEnabledGuard,
    GivingEnabledGuard,
    OAuthAppsOpenGuard,
    // Stateless: staff read what this copy can take gifts on (Giving's module has another).
    giftCollectionProvider,
  ],
})
export class OpsModule {}
