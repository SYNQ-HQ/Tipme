import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from '@tipme/observability';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { bearerMatches } from '../http/bearer.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { LOGGER } from '../tokens.js';
import { SignInCheckStatus } from './sign-in-check-status.js';
import { signInCheckKeys, verifyTurnstile } from './turnstile-siteverify.js';

/**
 * The bot check on sign-in codes (Cloudflare Turnstile; owner, 22 Dec 2026), behind the
 * `sign_in_bot_check` switch. Off, it does nothing. On, a code is sent only with a passed check. When
 * Cloudflare gives no usable answer (a 429 and an error page included), or our own keys are wrong, the
 * request goes on under the ordinary limits, so nobody is locked out by a fault that isn't theirs; it is
 * logged, and SignInCheckStatus tells staff. The token is never logged.
 */
@Injectable()
export class SignInCheck {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(SignInCheckStatus) private readonly status: SignInCheckStatus,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Returns when a code may be sent; throws the refusal otherwise. */
  async assertPassed(
    token: string | undefined,
    authorization: string | undefined,
  ): Promise<void> {
    if (!(await this.switches.on('sign_in_bot_check'))) return;
    const keys = signInCheckKeys(this.config);
    if (!keys) {
      // Turned on, then a key was removed from the settings.
      this.logger.error({ event: 'auth.sign_in_check_not_set_up' });
      void this.status.saw('not_set_up');
      return;
    }
    // scripts/release-enrol.mjs signs in with no browser. Its token exists on test copies only.
    if (
      this.config.RELEASE_KIND === 'test' &&
      bearerMatches(authorization, this.config.RELEASE_CHECK_TOKEN)
    )
      return;
    // Its site key is held back until the pair is proven, so no page could run the check.
    if ((await this.status.siteKey()) === null) {
      this.logger.error({ event: 'auth.sign_in_check_keys_unproven' });
      return;
    }
    const verdict = await verifyTurnstile({
      url: this.config.TURNSTILE_VERIFY_URL,
      secret: keys.secret,
      token,
      hostname: new URL(this.config.WEB_ORIGIN).hostname,
    });
    switch (verdict.result) {
      case 'passed':
        void this.status.saw('working');
        return;
      case 'unreachable':
        this.logger.warn({
          event: 'auth.sign_in_check_unreachable',
          status: verdict.status,
        });
        void this.status.saw('unreachable');
        return;
      case 'misconfigured':
        this.logger.error({ event: 'auth.sign_in_check_secret_refused' });
        void this.status.saw('keys_refused');
        return;
      case 'refused':
        // Cloudflare took our secret and judged the token.
        void this.status.saw('working');
        this.logger.info({
          event: 'auth.sign_in_check_refused',
          reason: verdict.reason,
          codes: verdict.codes,
        });
        throw new CodedHttpException(
          403,
          verdict.reason === 'missing'
            ? 'SIGN_IN_CHECK_REQUIRED'
            : 'SIGN_IN_CHECK_FAILED',
        );
    }
  }
}
