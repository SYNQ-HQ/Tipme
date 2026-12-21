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
  featureOn,
  findTestCheckout,
  normaliseHandle,
  openGrantTestCheckoutsOf,
  openTestCheckoutsOf,
  pageHandleExists,
  publicTestCheckout,
  testCheckoutAppFee,
  testCheckoutPage,
  withIdempotency,
} from '@tipme/database';
import type { Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { PublicAccess, PublicResponse, type PublicRequest } from './access.js';
import { callerOf, ownerIdsOf } from './caller.js';
import { PublicApiException } from './errors.js';
import { idempotencyKeyOf, requestHash } from './idempotency.js';
import { LiveCheckoutsService } from './live-checkouts.service.js';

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
    const key = callerOf(request);
    const idempotencyKey = idempotencyKeyOf(request);
    if (key.mode === 'live')
      return this.live.create(key, body, idempotencyKey, response);
    const now = new Date();
    const owner = ownerIdsOf(key);
    const answer = await withIdempotency<PublicApiData<PublicApiCheckout>>(
      this.database.db,
      {
        // Per API key: a publishable key's holder can't claim a key its owner's server will send.
        // An app's (step 8) are per grant.
        keyId: owner.keyUuid,
        grantId: owner.grantUuid,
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
        // App fees (step 9): a key never asks for one, in either mode. An app's test checkout carries
        // its fee as test money (board F5, round 4), checked and priced as live.
        if (body.app_fee !== undefined && key.type === 'key')
          throw new PublicApiException('APP_FEE_UNAVAILABLE');
        const appFeeMinor = owner.grantUuid
          ? await testCheckoutAppFee(tx, {
              grantUuid: owner.grantUuid,
              profileId: page.profileId,
              amountMinor: amount,
              asked: body.app_fee ?? null,
              feesOn: await featureOn(tx, 'developer_app_fees'),
              now,
            })
          : null;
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
        const open =
          key.type === 'key'
            ? await openTestCheckoutsOf(tx, key.key.uuid, now)
            : await openGrantTestCheckoutsOf(tx, key.app.grantUuid, now);
        if (open >= allowed)
          throw new PublicApiException('TOO_MANY_OPEN_CHECKOUTS');
        const record = await createTestCheckout(tx, {
          userId: key.userId,
          keyUuid: owner.keyUuid,
          grantUuid: owner.grantUuid,
          profileId: page.profileId,
          amountMinor: amount,
          supporterName: body.supporter_name ?? null,
          message: body.message ?? null,
          returnUrl: body.return_url ?? null,
          metadata: body.metadata ?? {},
          appFeeMinor,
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
    const key = callerOf(request);
    // A live key reads the live table only, never the test tables.
    if (key.mode === 'live') return this.live.read(key, id);
    const record = await findTestCheckout(this.database.db, id, {
      userId: key.userId,
    });
    // An app reads only its own grant's checkouts (fix round 1, M-2).
    if (
      !record ||
      (key.type === 'app' && record.grantUuid !== key.app.grantUuid)
    )
      throw new PublicApiException('NOT_FOUND');
    return { data: publicTestCheckout(record, this.webOrigin) };
  }
}
