import { Inject, Injectable } from '@nestjs/common';
import type {
  PublicApiCheckout,
  PublicApiCreateCheckout,
  PublicApiData,
} from '@tipme/contracts';
import {
  apiCheckoutPage,
  apiCheckoutsMadeSince,
  cardTestingPause,
  createApiCheckout,
  developerLimits,
  developerPlanOf,
  findApiCheckout,
  normaliseHandle,
  openApiCheckoutsOf,
  pageHandleExists,
  withIdempotency,
  type ApiCheckoutRecord,
  type ApiKeyRecord,
} from '@tipme/database';
import type { Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { PublicApiException } from './errors.js';
import { requestHash } from './idempotency.js';

const HOUR_MS = 3_600_000;

/** The public checkout object from a live checkout. */
export function publicLiveCheckout(
  record: ApiCheckoutRecord,
  webOrigin: string,
): PublicApiCheckout {
  return {
    object: 'checkout',
    id: record.publicId,
    mode: 'live',
    status: record.status,
    page: record.handle,
    amount: record.amountMinor.toString(),
    currency: 'NGN',
    supporter_name: record.supporterName,
    message: record.message,
    return_url: record.returnUrl,
    metadata: record.metadata,
    url: `${new URL(webOrigin).origin}/checkout/${record.publicId}`,
    expires_at: record.expiresAt.toISOString(),
    created_at: record.createdAt.toISOString(),
    tip: record.tipPublicId,
  };
}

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
    key: ApiKeyRecord,
    body: PublicApiCreateCheckout,
    idempotencyKey: string,
    response: Response,
  ): Promise<PublicApiData<PublicApiCheckout>> {
    const now = new Date();
    const db = this.database.db;
    // Before the idempotency store: a paused key's retry is refused like its first try.
    if (await cardTestingPause(db, key.uuid, now))
      throw new PublicApiException('KEY_PAUSED');
    const answer = await withIdempotency<PublicApiData<PublicApiCheckout>>(
      db,
      {
        keyId: key.uuid,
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
        if (
          body.return_url !== undefined &&
          !key.returnUrls.includes(body.return_url)
        )
          throw new PublicApiException('RETURN_URL_NOT_ALLOWED');
        // Read in the transaction, not the 60 s cache: a lowered limit applies to the next checkout.
        const limits = await developerLimits(
          tx,
          await developerPlanOf(tx, key.userId),
        );
        // Open checkouts count the key's roll chain under the chain's lock, the hour the account's
        // under the account's lock (step 6a), so racing checkouts can't both pass either cap.
        if (
          (await openApiCheckoutsOf(tx, key.uuid, now)) >= limits.open_checkouts
        )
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
        const record = await createApiCheckout(tx, {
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
          body: { data: publicLiveCheckout(record, this.webOrigin) },
        };
      },
    );
    response.status(answer.status);
    if (answer.replayed) response.setHeader('Idempotent-Replayed', 'true');
    return answer.body;
  }

  /** The account's own live checkout, or 404 (another account's reads the same as none). */
  async read(
    key: ApiKeyRecord,
    id: string,
  ): Promise<PublicApiData<PublicApiCheckout>> {
    const record = await findApiCheckout(this.database.db, id, {
      userId: key.userId,
    });
    if (!record) throw new PublicApiException('NOT_FOUND');
    return { data: publicLiveCheckout(record, this.webOrigin) };
  }
}
