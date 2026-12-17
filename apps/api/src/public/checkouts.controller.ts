import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  publicApiCheckoutSchema,
  publicApiCreateCheckoutSchema,
  type PublicApiCheckout,
  type PublicApiCreateCheckout,
  type PublicApiData,
} from '@tipme/contracts';
import {
  createTestCheckout,
  developerLimits,
  developerPlanOf,
  findTestCheckout,
  normaliseHandle,
  openTestCheckoutsOf,
  pageHandleExists,
  testCheckoutPage,
  withIdempotency,
  type TestCheckoutRecord,
} from '@tipme/database';
import type { Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { PublicAccess, PublicResponse, type PublicRequest } from './access.js';
import { PublicApiException } from './errors.js';
import { idempotencyKeyOf, requestHash } from './idempotency.js';
import { LiveCheckoutsService } from './live-checkouts.service.js';

/** The public checkout object from a test checkout. */
export function publicTestCheckout(
  record: TestCheckoutRecord,
  webOrigin: string,
): PublicApiCheckout {
  return {
    object: 'checkout',
    id: record.publicId,
    mode: 'test',
    status: record.status,
    page: record.handle,
    amount: record.amountMinor.toString(),
    currency: 'NGN',
    supporter_name: record.supporterName,
    message: record.message,
    return_url: record.returnUrl,
    metadata: record.metadata,
    url: `${new URL(webOrigin).origin}/test-checkout/${record.publicId}`,
    expires_at: record.expiresAt.toISOString(),
    created_at: record.createdAt.toISOString(),
    tip: record.tipPublicId,
  };
}

/**
 * Hosted pending checkouts (spec "Checkouts: hosted pending checkout"). Test keys are served here on
 * the test tables (`developer-test` operations), so a test key can't reach a quote, an intent, the
 * ledger or the payment partner. Live keys (step 3) go to LiveCheckoutsService, on the live table
 * only: neither mode ever reads the other's checkouts.
 */
@Controller('v1')
export class PublicCheckoutsController {
  private readonly webOrigin: string;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(LiveCheckoutsService) private readonly live: LiveCheckoutsService,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  /** Makes a checkout for the key owner's own page; send the supporter to its `url`. */
  @Post('checkouts')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({
    scopes: ['checkouts:write'],
    kinds: ['secret', 'publishable'],
  })
  @PublicResponse(publicApiCheckoutSchema)
  async create(
    @Req() request: PublicRequest,
    @Res({ passthrough: true }) response: Response,
    @Body(new ZodValidationPipe(publicApiCreateCheckoutSchema))
    body: PublicApiCreateCheckout,
  ): Promise<PublicApiData<PublicApiCheckout>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const idempotencyKey = idempotencyKeyOf(request);
    if (key.mode === 'live')
      return this.live.create(key, body, idempotencyKey, response);
    const now = new Date();
    const answer = await withIdempotency<PublicApiData<PublicApiCheckout>>(
      this.database.db,
      {
        // Per API key: a publishable key's holder can't claim a key its owner's server will send.
        keyId: key.uuid,
        key: idempotencyKey,
        requestHash: requestHash('POST', '/v1/checkouts', body),
        now,
      },
      async (tx) => {
        const handle = normaliseHandle(body.page);
        const page = handle
          ? await testCheckoutPage(tx, key.userId, handle)
          : null;
        if (!page) {
          if (handle && (await pageHandleExists(tx, handle)))
            throw new PublicApiException('PAGE_NOT_YOURS');
          throw new PublicApiException('NOT_FOUND');
        }
        const amount = BigInt(body.amount);
        if (amount < page.minMinor)
          throw new PublicApiException('AMOUNT_BELOW_MINIMUM');
        // Exactly as registered: no normalising, so the browser opens what the key's owner listed.
        if (
          body.return_url !== undefined &&
          !key.returnUrls.includes(body.return_url)
        )
          throw new PublicApiException('RETURN_URL_NOT_ALLOWED');
        // Read in the transaction, not the 60 s cache: a lowered limit applies to the next checkout.
        const { open_checkouts: allowed } = await developerLimits(
          tx,
          await developerPlanOf(tx, key.userId),
        );
        if ((await openTestCheckoutsOf(tx, key.uuid, now)) >= allowed)
          throw new PublicApiException('TOO_MANY_OPEN_CHECKOUTS');
        const record = await createTestCheckout(tx, {
          userId: key.userId,
          keyUuid: key.uuid,
          profileId: page.profileId,
          amountMinor: amount,
          supporterName: body.supporter_name ?? null,
          message: body.message ?? null,
          returnUrl: body.return_url ?? null,
          metadata: body.metadata ?? {},
          now,
        });
        return {
          status: 201,
          body: { data: publicTestCheckout(record, this.webOrigin) },
        };
      },
    );
    response.status(answer.status);
    if (answer.replayed) response.setHeader('Idempotent-Replayed', 'true');
    return answer.body;
  }

  /** A checkout's status, read from TipMe rather than trusted from the return link. */
  @Get('checkouts/:id')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['checkouts:write'], kinds: ['secret'] })
  @PublicResponse(publicApiCheckoutSchema)
  async read(
    @Req() request: PublicRequest,
    @Param('id') id: string,
  ): Promise<PublicApiData<PublicApiCheckout>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    // A live key reads the live table only, never the test tables.
    if (key.mode === 'live') return this.live.read(key, id);
    const record = await findTestCheckout(this.database.db, id, {
      userId: key.userId,
    });
    if (!record) throw new PublicApiException('NOT_FOUND');
    return { data: publicTestCheckout(record, this.webOrigin) };
  }
}
