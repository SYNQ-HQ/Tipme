import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  UseGuards,
} from '@nestjs/common';
import type { ApiDataResponse, PublicGivingPage } from '@tipme/contracts';
import {
  featureOn,
  publicGivingPage,
  type GiftCollections,
} from '@tipme/database';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { GIFT_COLLECTIONS } from './gift-collection.provider.js';
import { givingReadinessNow } from './giving-readiness.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/**
 * TipMe Giving, Task 8 (spec §6.1): the public page read behind `/give/<org>`, `/give/<org>/<a>` and
 * `/give/<org>/<a>/<b>` on the web, which caches it (so `no-store` here, and no rate limit: a
 * Sunday rush is served from the web's cache). Only an unknown organisation is a 404; an address
 * that no longer resolves answers the organisation's page with `canonicalPath` naming what was
 * kept. A copy that can't take gifts on an organisation's route reads it as not taking them. With the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/give')
@UseGuards(GivingEnabledGuard)
export class GivingPublicController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(GIFT_COLLECTIONS) private readonly collections: GiftCollections,
  ) {}

  @Get(':org')
  @Header('Cache-Control', 'no-store')
  organisation(
    @Param('org') org: string,
  ): Promise<ApiDataResponse<PublicGivingPage>> {
    return this.page(org, []);
  }

  @Get(':org/:a')
  @Header('Cache-Control', 'no-store')
  one(
    @Param('org') org: string,
    @Param('a') a: string,
  ): Promise<ApiDataResponse<PublicGivingPage>> {
    return this.page(org, [a]);
  }

  @Get(':org/:a/:b')
  @Header('Cache-Control', 'no-store')
  two(
    @Param('org') org: string,
    @Param('a') a: string,
    @Param('b') b: string,
  ): Promise<ApiDataResponse<PublicGivingPage>> {
    return this.page(org, [a, b]);
  }

  private async page(
    org: string,
    path: string[],
  ): Promise<ApiDataResponse<PublicGivingPage>> {
    const page = await publicGivingPage(this.database.db, org, path, {
      ...(await givingReadinessNow(this.database.db, this.collections)),
      ownPage:
        this.collections.collect.ownPage !== undefined &&
        (await featureOn(this.database.db, 'own_checkout_gifts')),
    });
    // Its own code, unlike the switch's plain NOT_FOUND: the web page then shows "We can't find
    // that organisation." only while Giving is on, and the site's generic not-found otherwise.
    if (!page)
      throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
    // The live payments hold (spec 2026-12-14): no gift starts, so the page reads closed, marked as
    // the hold so the giver reads general words, not that the organisation isn't taking gifts.
    if (!(await featureOn(this.database.db, 'live_payments')))
      return {
        data: {
          ...page,
          organisation: {
            ...page.organisation,
            takingGifts: false,
            paymentsHeld: true,
          },
        },
      };
    return { data: page };
  }
}
