import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import {
  OAUTH_APP_REQUESTS_PER_MINUTE,
  publicApiMeSchema,
  type PublicApiData,
  type PublicApiMe,
} from '@tipme/contracts';
import { accountPublicId, ownPageOf } from '@tipme/database';
import { DatabaseProvider } from '../infra/database.js';
import { PublicAccess, PublicResponse, type PublicRequest } from './access.js';
import { callerOf } from './caller.js';
import { PublicLimits } from './rate-limit.js';

@Controller('v1')
export class PublicMeController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PublicLimits) private readonly limits: PublicLimits,
  ) {}

  /**
   * The key in use, its account and its limits: the quick start's first call. Secret keys only. An
   * app's token (step 8) gets `key: null` and the app with its grant's scopes and account id; its
   * limits are the app's own window.
   */
  @Get('me')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ kinds: ['secret'] })
  @PublicResponse(publicApiMeSchema)
  async me(@Req() request: PublicRequest): Promise<PublicApiData<PublicApiMe>> {
    const caller = callerOf(request);
    const [limits, page] = await Promise.all([
      this.limits.of(caller),
      ownPageOf(this.database.db, caller.userId),
    ]);
    if (caller.type === 'app') {
      const { app } = caller;
      return {
        data: {
          object: 'me',
          mode: app.mode,
          key: null,
          app: {
            id: app.clientId,
            name: app.appName,
            grant: app.grantPublicId,
            scopes: app.scopes,
          },
          account: {
            handle: page?.handle ?? null,
            plan: limits.plan,
            id: accountPublicId(app.userId),
          },
          limits: {
            requests_per_minute:
              app.mode === 'test'
                ? OAUTH_APP_REQUESTS_PER_MINUTE.test
                : app.reviewState === 'reviewed'
                  ? OAUTH_APP_REQUESTS_PER_MINUTE.reviewed
                  : OAUTH_APP_REQUESTS_PER_MINUTE.unreviewed,
            requests_per_day: null,
          },
        },
      };
    }
    const { key } = caller;
    return {
      data: {
        object: 'me',
        mode: key.mode,
        key: {
          id: key.publicId,
          name: key.name,
          kind: key.kind,
          scopes: key.scopes,
          last4: key.last4,
        },
        account: { handle: page?.handle ?? null, plan: limits.plan },
        limits: {
          requests_per_minute: limits.requests_per_minute,
          requests_per_day: limits.requests_per_day,
        },
      },
    };
  }
}
