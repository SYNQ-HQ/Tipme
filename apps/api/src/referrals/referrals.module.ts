import { Module, type Provider } from '@nestjs/common';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { referralKeys } from './referral-tokens.js';

export const REFERRAL_KEYS = Symbol('REFERRAL_KEYS');
export type ReferralKeys = ReturnType<typeof referralKeys>;

const referralKeysProvider: Provider = {
  provide: REFERRAL_KEYS,
  inject: [API_CONFIG],
  useFactory: (config: ApiConfig): ReferralKeys =>
    referralKeys(config.AUTH_CODE_SECRET),
};

/** Referral links: the HMAC keys (from AUTH_CODE_SECRET), shared by sign-in and the referral routes. */
@Module({
  providers: [referralKeysProvider],
  exports: [REFERRAL_KEYS],
})
export class ReferralsModule {}
