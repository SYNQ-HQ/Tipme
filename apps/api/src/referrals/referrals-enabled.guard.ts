import { Inject, Injectable, type CanActivate } from '@nestjs/common';
import { CodedHttpException } from '../http/coded.exception.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';

/**
 * Referral links are off until staff turn on the `referrals` switch: the config, visit, pending and
 * check routes then answer 404 exactly as an unknown path. The link redirect does not use this
 * guard: it still sends the visitor on, without a cookie. Put it first on each route.
 */
@Injectable()
export class ReferralsEnabledGuard implements CanActivate {
  constructor(
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {}

  async canActivate(): Promise<boolean> {
    if (!(await this.switches.on('referrals')))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return true;
  }
}
