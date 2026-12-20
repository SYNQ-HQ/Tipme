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
  publicApiEventSchema,
  publicApiListQuerySchema,
  type PublicApiData,
  type PublicApiEvent,
  type PublicApiList,
  type PublicApiListQuery,
} from '@tipme/contracts';
import {
  findApiEvent,
  findTestEvent,
  listApiEvents,
  listTestEvents,
  renderLiveEvents,
  renderTestEvents,
  type ApiEventRecord,
  type TestEventRecord,
} from '@tipme/database';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  PublicAccess,
  PublicListResponse,
  PublicResponse,
  type PublicRequest,
} from './access.js';
import { callerOf, type PublicCaller } from './caller.js';
import { PublicApiException } from './errors.js';
import {
  badCursor,
  EVENT_WINDOW_MS,
  readableEventTypes,
  withMessages,
} from './reads.js';

/** An app's call sees checkout events only for its own grant's checkouts (fix round 1, M-2). */
const grantFilter = (key: PublicCaller): { checkoutsOfGrant?: string } =>
  key.type === 'app' ? { checkoutsOfGrant: key.app.grantUuid } : {};

/**
 * The last 30 days of the key owner's events (spec "First public routes"), for reconciling missed
 * webhooks and for accounts that poll. Each event carries its object as it stands now. A live key
 * reads `api_events`, a test key the test mode events; only the types whose objects the key may read.
 */
@Controller('v1')
export class PublicEventsController {
  private readonly webOrigin: string;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(API_CONFIG) config: ApiConfig,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  /** Events, newest first. */
  @Get('events')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['events:read'], kinds: ['secret'] })
  @PublicListResponse(publicApiEventSchema)
  async list(
    @Req() request: PublicRequest,
    @Query(new ZodValidationPipe(publicApiListQuerySchema))
    query: PublicApiListQuery,
  ): Promise<PublicApiList<PublicApiEvent>> {
    const key = callerOf(request);
    const options = {
      types: readableEventTypes(key.scopes),
      since: new Date(Date.now() - EVENT_WINDOW_MS),
      ...grantFilter(key),
      limit: listLimitOf(query),
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
    };
    const page =
      key.mode === 'test'
        ? await listTestEvents(this.database.db, key.userId, options)
        : await listApiEvents(this.database.db, key.userId, options);
    if (!page) throw badCursor();
    return {
      data: await this.bodies(key, page.items),
      next_cursor: page.nextCursor,
    };
  }

  /** One event by its id. */
  @Get('events/:id')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['events:read'], kinds: ['secret'] })
  @PublicResponse(publicApiEventSchema)
  async read(
    @Req() request: PublicRequest,
    @Param('id') id: string,
  ): Promise<PublicApiData<PublicApiEvent>> {
    const key = callerOf(request);
    const options = {
      types: readableEventTypes(key.scopes),
      since: new Date(Date.now() - EVENT_WINDOW_MS),
      ...grantFilter(key),
    };
    const event =
      key.mode === 'test'
        ? await findTestEvent(this.database.db, key.userId, id, options)
        : await findApiEvent(this.database.db, key.userId, id, options);
    const [body] = event ? await this.bodies(key, [event]) : [];
    if (!body) throw new PublicApiException('NOT_FOUND');
    return { data: body };
  }

  /**
   * Each event with its object as it stands now; an event whose object is gone is left out. The same
   * view renders every webhook body (for a key without `tips.messages:read`).
   */
  private async bodies(
    key: PublicCaller,
    events: (ApiEventRecord | TestEventRecord)[],
  ): Promise<PublicApiEvent[]> {
    const options = {
      withMessages: withMessages(key.scopes),
      webOrigin: this.webOrigin,
    };
    const views =
      key.mode === 'test'
        ? await renderTestEvents(
            this.database.db,
            key.userId,
            events as TestEventRecord[],
            options,
          )
        : await renderLiveEvents(
            this.database.db,
            key.userId,
            events as ApiEventRecord[],
            options,
          );
    return views.flatMap((view) => (view ? [view] : []));
  }
}
