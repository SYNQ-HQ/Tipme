import { Inject, Injectable, type CanActivate } from '@nestjs/common';
import { CodedHttpException } from '../http/coded.exception.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';

/** Off until staff turn on `tip_invites`: every route then answers 404 exactly as an unknown path. */
@Injectable()
export class TipInvitesEnabledGuard implements CanActivate {
  constructor(
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {}

  async canActivate(): Promise<boolean> {
    if (!(await this.switches.on('tip_invites')))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return true;
  }
}
