import { Inject, Injectable, type CanActivate } from '@nestjs/common';
import { CodedHttpException } from '../http/coded.exception.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';

/**
 * The developer routes answer only while either side of the public API is open (`developer_api` or
 * `developer_test_mode`, both off by default); otherwise 404 exactly as an unknown path, before any
 * session check. Each route then checks its own mode's switch.
 */
@Injectable()
export class DeveloperOpenGuard implements CanActivate {
  constructor(
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {}

  async canActivate(): Promise<boolean> {
    const [live, test] = await Promise.all([
      this.switches.on('developer_api'),
      this.switches.on('developer_test_mode'),
    ]);
    if (!live && !test) throw new CodedHttpException(404, 'NOT_FOUND');
    return true;
  }
}
