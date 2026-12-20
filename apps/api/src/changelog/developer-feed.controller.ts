import { Controller, Get, Header, Inject } from '@nestjs/common';
import type { ApiDataResponse, DeveloperFeed } from '@tipme/contracts';
import { developerFeedAnswer } from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { DatabaseProvider } from '../infra/database.js';

/**
 * The developer What's new feed (public API step 13), for anyone: the docs build reads it to write
 * docs.usetipme.xyz/whats-new, and the hourly docs check compares its version. Approved, live,
 * not-withdrawn developer notes only, newest first, at most 100. No session.
 */
@Controller('v1/changelog/developers')
export class DeveloperFeedController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get()
  @RateLimit('changelog_feed')
  @Header('Cache-Control', 'public, max-age=300')
  async feed(): Promise<ApiDataResponse<DeveloperFeed>> {
    return { data: await developerFeedAnswer(this.database.db) };
  }
}
