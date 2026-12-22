import { Inject, Injectable } from '@nestjs/common';
import {
  validateRedirectUri,
  type PublicApiCheckout,
  type PublicApiCreateCheckout,
  type PublicApiData,
} from '@tipme/contracts';
import {
  apiCheckoutPage,
  appCardTestingPause,
  apiCheckoutsMadeSince,
  cardTestingPause,
  checkApiCheckoutAppFee,
  createApiCheckout,
  developerLimits,
  developerPlanOf,
  featureOn,
  findApiCheckout,
  normaliseHandle,
  openApiCheckoutsOf,
  openGrantApiCheckoutsOf,
  pageHandleExists,
  publicLiveCheckout,
  withIdempotency,
} from '@tipme/database';
import type { Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { ownerIdsOf, type PublicCaller } from './caller.js';
import { PublicApiException } from './errors.js';
import { requestHash } from './idempotency.js';

const HOUR_MS = 3_600_000;

/**
 * Live checkouts for the public app (spec "Checkouts: hosted pending checkout"; step 3): the same
 * shapes, idempotency, return URL rule and open-checkouts cap as test mode, on the live table. Making
 * one writes only that row: the quote and intent wait for the supporter's Pay on TipMe's page (app
 * API, hosted-checkout.controller.ts). Card testing: a key may make only its plan's checkouts an hour,
 * and a key whose checkouts saw too many failed payments is paused (spec "Abuse and security").
 */
@Injectable()
export class LiveCheckoutsService {
  private readonly webOrigin: string;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(API_CONFIG) config: ApiConfig,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  async create(
    key: PublicCaller,
    body: PublicApiCreateCheckout,
    idempotencyKey: string,
    response: Response,
  ): Promise<PublicApiData<PublicApiCheckout>> {
    const now = new Date();
    const db = this.database.db;
    const owner = ownerIdsOf(key);
    // Before the idempotency store: a paused key's retry is refused like its first try. An app (step
    // 8, fix round 1, I-4) is paused per connected account, counted the same way.
    if (key.type === 'key' && (await cardTestingPause(db, key.key.uuid, now)))
      throw new PublicApiException('KEY_PAUSED');
    if (
      key.type === 'app' &&
      (await appCardTestingPause(db, key.app.grantUuid, now))
    )
      throw new PublicApiException('APP_PAUSED');
    const answer = await withIdempotency<PublicApiData<PublicApiCheckout>>(
      db,
      {
        keyId: owner.keyUuid,
        grantId: owner.grantUuid,
        key: idempotencyKey,
        requestHash: requestHash('POST', '/v1/checkouts', body),
        now,
      },
      async (tx) => {
        const handle = normaliseHandle(body.page);
        const page = handle
          ? await apiCheckoutPage(tx, key.userId, handle)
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
        // An app may register http://localhost for its test connections; a live checkout never sends a
        // supporter there (decision 15; fix round 1, M-1), as keys' live return URLs can't be one.
        if (
          body.return_url !== undefined &&
          (!key.returnUrls.includes(body.return_url) ||
            validateRedirectUri(body.return_url, { allowLocalhost: false }) !==
              null)
        )
          throw new PublicApiException('RETURN_URL_NOT_ALLOWED');
        // Read in the transaction, not the 60 s cache: a lowered limit applies to the next checkout.
        const limits = await developerLimits(
          tx,
          await developerPlanOf(tx, key.userId),
        );
        // Open checkouts count the key's roll chain under the chain's lock, the hour the account's
        // under the account's lock (step 6a), so racing checkouts can't both pass either cap.
        const open =
          key.type === 'key'
            ? await openApiCheckoutsOf(tx, key.key.uuid, now)
            : await openGrantApiCheckoutsOf(tx, key.app.grantUuid, now);
        if (open >= limits.open_checkouts)
          throw new PublicApiException('TOO_MANY_OPEN_CHECKOUTS');
        const made = await apiCheckoutsMadeSince(
          tx,
          key.userId,
          new Date(now.getTime() - HOUR_MS),
        );
        if (made.count >= limits.checkouts_per_hour)
          throw new PublicApiException('RATE_LIMITED', {
            retryAfterSeconds: Math.max(
              1,
              Math.ceil(
                ((made.oldest?.getTime() ?? now.getTime()) +
                  HOUR_MS -
                  now.getTime()) /
                  1000,
              ),
            ),
          });
        // App fees (step 9): checked as the person allowed it, against the cap in force now. Only an
        // app's grant may ask; a key's checkout never carries one.
        if (body.app_fee !== undefined)
          await checkApiCheckoutAppFee(tx, {
            grantUuid: owner.grantUuid,
            profileId: page.profileId,
            amountMinor: amount,
            asked: body.app_fee,
            feesOn: await featureOn(tx, 'developer_app_fees'),
            now,
          });
        const record = await createApiCheckout(tx, {
          userId: key.userId,
          keyUuid: owner.keyUuid,
          grantUuid: owner.grantUuid,
          profileId: page.profileId,
          amountMinor: amount,
          supporterName: body.supporter_name ?? null,
          message: body.message ?? null,
          returnUrl: body.return_url ?? null,
          metadata: body.metadata ?? {},
          ...(body.app_fee !== undefined ? { appFee: body.app_fee } : {}),
          now,
        });
        return {
          status: 201,
          body: { data: publicLiveCheckout(record, this.webOrigin) },
        };
      },
    );
    response.status(answer.status);
    if (answer.replayed) response.setHeader('Idempotent-Replayed', 'true');
    return answer.body;
  }

  /**
   * The account's own live checkout, or 404 (another account's reads the same as none). An app reads
   * only the checkouts its grant made (fix round 1, M-2), as its webhooks get only those.
   */
  async read(
    key: PublicCaller,
    id: string,
  ): Promise<PublicApiData<PublicApiCheckout>> {
    const record = await findApiCheckout(this.database.db, id, {
      userId: key.userId,
    });
    if (
      !record ||
      (key.type === 'app' && record.grantUuid !== key.app.grantUuid)
    )
      throw new PublicApiException('NOT_FOUND');
    return { data: publicLiveCheckout(record, this.webOrigin) };
  }
}
