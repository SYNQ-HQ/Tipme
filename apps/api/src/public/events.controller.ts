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
  type PublicApiEventType,
  type PublicApiList,
  type PublicApiListQuery,
} from '@tipme/contracts';
import {
  apiCheckoutsByIds,
  apiPayoutsByIds,
  apiTipsByIds,
  findApiEvent,
  findTestEvent,
  listApiEvents,
  listTestEvents,
  testCheckoutsByPublicIds,
  testTipsByPublicIds,
  type ApiEventRecord,
  type ApiKeyRecord,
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
import { publicTestCheckout } from './checkouts.controller.js';
import { PublicApiException } from './errors.js';
import { publicLiveCheckout } from './live-checkouts.service.js';
import {
  badCursor,
  EVENT_WINDOW_MS,
  eventCheckout,
  publicEvent,
  publicLiveTip,
  publicPayout,
  publicTestTip,
  readableEventTypes,
  withMessages,
} from './reads.js';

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
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const options = {
      types: readableEventTypes(key.scopes),
      since: new Date(Date.now() - EVENT_WINDOW_MS),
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
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const options = {
      types: readableEventTypes(key.scopes),
      since: new Date(Date.now() - EVENT_WINDOW_MS),
    };
    const event =
      key.mode === 'test'
        ? await findTestEvent(this.database.db, key.userId, id, options)
        : await findApiEvent(this.database.db, key.userId, id, options);
    const [body] = event ? await this.bodies(key, [event]) : [];
    if (!body) throw new PublicApiException('NOT_FOUND');
    return { data: body };
  }

  /** Each event with its object as it stands now; an event whose object is gone is left out. */
  private bodies(
    key: ApiKeyRecord,
    events: (ApiEventRecord | TestEventRecord)[],
  ): Promise<PublicApiEvent[]> {
    return key.mode === 'test'
      ? this.testBodies(key, events as TestEventRecord[])
      : this.liveBodies(key, events as ApiEventRecord[]);
  }

  private async liveBodies(
    key: ApiKeyRecord,
    events: ApiEventRecord[],
  ): Promise<PublicApiEvent[]> {
    const db = this.database.db;
    const messages = withMessages(key.scopes);
    const ids = (pick: (e: ApiEventRecord) => string | null) =>
      events.flatMap((event) => {
        const id = pick(event);
        return id ? [id] : [];
      });
    const [tips, payouts, checkouts] = await Promise.all([
      apiTipsByIds(
        db,
        key.userId,
        ids((e) => e.tipId),
        {
          withMessage: messages,
        },
      ),
      apiPayoutsByIds(
        db,
        key.userId,
        ids((e) => e.payoutId),
      ),
      apiCheckoutsByIds(
        db,
        key.userId,
        ids((e) => e.checkoutId),
      ),
    ]);
    const tipOf = new Map(tips.map((tip) => [tip.uuid, tip]));
    const payoutOf = new Map(payouts.map((payout) => [payout.uuid, payout]));
    const checkoutOf = new Map(checkouts.map((c) => [c.uuid, c]));
    return events.flatMap((event) => {
      const tip = event.tipId ? tipOf.get(event.tipId) : undefined;
      const payout = event.payoutId ? payoutOf.get(event.payoutId) : undefined;
      const checkout = event.checkoutId
        ? checkoutOf.get(event.checkoutId)
        : undefined;
      const object = tip
        ? publicLiveTip(tip, messages)
        : payout
          ? publicPayout(payout)
          : checkout
            ? eventCheckout(
                publicLiveCheckout(checkout, this.webOrigin),
                messages,
              )
            : null;
      return object ? [publicEvent(event, 'live', object)] : [];
    });
  }

  private async testBodies(
    key: ApiKeyRecord,
    events: TestEventRecord[],
  ): Promise<PublicApiEvent[]> {
    const db = this.database.db;
    const messages = withMessages(key.scopes);
    const objectIds = (prefix: string) =>
      events.filter((e) => e.type.startsWith(prefix)).map((e) => e.objectId);
    const [tips, checkouts] = await Promise.all([
      testTipsByPublicIds(db, key.userId, objectIds('tip.'), {
        withMessage: messages,
      }),
      testCheckoutsByPublicIds(db, key.userId, objectIds('checkout.')),
    ]);
    const tipOf = new Map(tips.map((tip) => [tip.publicId, tip]));
    const checkoutOf = new Map(checkouts.map((c) => [c.publicId, c]));
    return events.flatMap((event) => {
      const type = event.type as PublicApiEventType;
      const tip = type.startsWith('tip.') ? tipOf.get(event.objectId) : null;
      const checkout = type.startsWith('checkout.')
        ? checkoutOf.get(event.objectId)
        : null;
      const object = tip
        ? publicTestTip(tip, messages)
        : checkout
          ? eventCheckout(
              publicTestCheckout(checkout, this.webOrigin),
              messages,
            )
          : null;
      return object ? [publicEvent({ ...event, type }, 'test', object)] : [];
    });
  }
}
