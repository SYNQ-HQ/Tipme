import { Inject, Injectable, type CanActivate } from '@nestjs/common';
import { CodedHttpException } from '../http/coded.exception.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';

/**
 * TipMe Giving is off until staff turn on the `giving` switch: every Giving route then answers 404
 * exactly as an unknown path, before any session or rate-limit check, so nothing shows that the
 * feature exists. Put it first on each Giving controller, ops ones included.
 */
@Injectable()
export class GivingEnabledGuard implements CanActivate {
  constructor(
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {}

  async canActivate(): Promise<boolean> {
    if (!(await this.switches.on('giving')))
      throw new CodedHttpException(404, 'NOT_FOUND');
    return true;
  }
}
