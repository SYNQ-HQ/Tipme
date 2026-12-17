import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import {
  listLimitOf,
  publicApiListQuerySchema,
  publicApiTipSchema,
  type PublicApiData,
  type PublicApiList,
  type PublicApiListQuery,
  type PublicApiTip,
} from '@tipme/contracts';
import {
  findApiTip,
  findTestTip,
  listApiTips,
  listTestTips,
} from '@tipme/database';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  PublicAccess,
  PublicListResponse,
  PublicResponse,
  type PublicRequest,
} from './access.js';
import { PublicApiException } from './errors.js';
import {
  badCursor,
  publicLiveTip,
  publicTestTip,
  withMessages,
} from './reads.js';

/**
 * The key owner's own paid tips (spec "First public routes"; step 4). A live key reads live tips
 * only, a test key the test tables only. Messages only with `tips.messages:read`; never a supporter's
 * email or phone.
 */
@Controller('v1')
export class PublicTipsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  /** Paid tips, newest first. */
  @Get('tips')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['tips:read'], kinds: ['secret'] })
  @PublicListResponse(publicApiTipSchema)
  async list(
    @Req() request: PublicRequest,
    @Query(new ZodValidationPipe(publicApiListQuerySchema))
    query: PublicApiListQuery,
  ): Promise<PublicApiList<PublicApiTip>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const messages = withMessages(key.scopes);
    const options = {
      limit: listLimitOf(query),
      withMessage: messages,
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
    };
    if (key.mode === 'test') {
      const page = await listTestTips(this.database.db, key.userId, options);
      if (!page) throw badCursor();
      return {
        data: page.items.map((tip) => publicTestTip(tip, messages)),
        next_cursor: page.nextCursor,
      };
    }
    const page = await listApiTips(this.database.db, key.userId, options);
    if (!page) throw badCursor();
    return {
      data: page.items.map((tip) => publicLiveTip(tip, messages)),
      next_cursor: page.nextCursor,
    };
  }

  /** One paid tip by its id. */
  @Get('tips/:id')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['tips:read'], kinds: ['secret'] })
  @PublicResponse(publicApiTipSchema)
  async read(
    @Req() request: PublicRequest,
    @Param('id') id: string,
  ): Promise<PublicApiData<PublicApiTip>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const messages = withMessages(key.scopes);
    if (key.mode === 'test') {
      const tip = await findTestTip(this.database.db, key.userId, id, {
        withMessage: messages,
      });
      if (!tip) throw new PublicApiException('NOT_FOUND');
      return { data: publicTestTip(tip, messages) };
    }
    const tip = await findApiTip(this.database.db, key.userId, id, {
      withMessage: messages,
    });
    if (!tip) throw new PublicApiException('NOT_FOUND');
    return { data: publicLiveTip(tip, messages) };
  }
}
