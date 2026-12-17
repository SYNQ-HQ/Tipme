import { Controller, Get, Header, Inject, Query, Req } from '@nestjs/common';
import {
  listLimitOf,
  publicApiListQuerySchema,
  publicApiPayoutSchema,
  type PublicApiList,
  type PublicApiListQuery,
  type PublicApiPayout,
} from '@tipme/contracts';
import { listApiPayouts } from '@tipme/database';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  PublicAccess,
  PublicListResponse,
  type PublicRequest,
} from './access.js';
import { PublicApiException } from './errors.js';
import { badCursor, publicPayout } from './reads.js';

/**
 * The key owner's withdrawals, read only, for bookkeeping (spec "First public routes"; step 4). No
 * bank details. Test mode has no withdrawals: a test key reads an empty list and never a live one.
 */
@Controller('v1')
export class PublicPayoutsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  /** Withdrawals, newest first. */
  @Get('payouts')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['payouts:read'], kinds: ['secret'] })
  @PublicListResponse(publicApiPayoutSchema)
  async list(
    @Req() request: PublicRequest,
    @Query(new ZodValidationPipe(publicApiListQuerySchema))
    query: PublicApiListQuery,
  ): Promise<PublicApiList<PublicApiPayout>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    if (key.mode === 'test') {
      // No test payout exists, so any cursor names nothing.
      if (query.cursor !== undefined) throw badCursor();
      return { data: [], next_cursor: null };
    }
    const page = await listApiPayouts(this.database.db, key.userId, {
      limit: listLimitOf(query),
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
    });
    if (!page) throw badCursor();
    return {
      data: page.items.map(publicPayout),
      next_cursor: page.nextCursor,
    };
  }
}
