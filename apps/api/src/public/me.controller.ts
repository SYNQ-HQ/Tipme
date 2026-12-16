import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import {
  publicApiMeSchema,
  type PublicApiData,
  type PublicApiMe,
} from '@tipme/contracts';
import { ownPageOf } from '@tipme/database';
import { DatabaseProvider } from '../infra/database.js';
import { PublicAccess, PublicResponse, type PublicRequest } from './access.js';
import { PublicApiException } from './errors.js';
import { PublicLimits } from './rate-limit.js';

@Controller('v1')
export class PublicMeController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PublicLimits) private readonly limits: PublicLimits,
  ) {}

  /** The key in use, its account and its limits: the quick start's first call. Secret keys only. */
  @Get('me')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ kinds: ['secret'] })
  @PublicResponse(publicApiMeSchema)
  async me(@Req() request: PublicRequest): Promise<PublicApiData<PublicApiMe>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const [limits, page] = await Promise.all([
      this.limits.of(key),
      ownPageOf(this.database.db, key.userId),
    ]);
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
