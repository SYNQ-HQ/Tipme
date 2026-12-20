import { Inject, Injectable, type CanActivate } from '@nestjs/common';
import { CodedHttpException } from '../http/coded.exception.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';

/**
 * "Connect with TipMe" routes (public API step 8) answer only while `oauth_apps` is on (off by
 * default everywhere); otherwise 404 exactly as an unknown path, before any session check.
 */
@Injectable()
export class OAuthAppsOpenGuard implements CanActivate {
  constructor(
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {}

  async canActivate(): Promise<boolean> {
    if (!(await this.switches.on('oauth_apps')))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return true;
  }
}
