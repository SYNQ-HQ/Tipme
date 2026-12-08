import { Module, type Provider } from '@nestjs/common';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  REFERRAL_KEYS,
  referralKeys,
  type ReferralKeys,
} from './referral-tokens.js';
import { MyReferralsController } from './my-referrals.controller.js';
import { ReferralCookies } from './referral-cookie.service.js';
import {
  ReferralLinkController,
  ReferralsController,
} from './referrals.controller.js';
import { ReferralsEnabledGuard } from './referrals-enabled.guard.js';

const referralKeysProvider: Provider = {
  provide: REFERRAL_KEYS,
  inject: [API_CONFIG],
  useFactory: (config: ApiConfig): ReferralKeys =>
    referralKeys(config.AUTH_CODE_SECRET),
};

/** Referral links: the HMAC keys (from AUTH_CODE_SECRET), shared by sign-in, and the public referral routes. */
@Module({
  controllers: [
    ReferralsController,
    ReferralLinkController,
    MyReferralsController,
  ],
  providers: [
    referralKeysProvider,
    ReferralCookies,
    ReferralsEnabledGuard,
    CsrfGuard,
    RateLimitGuard,
  ],
  exports: [REFERRAL_KEYS],
})
export class ReferralsModule {}
