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
  collectionChosen,
  publicGivingPage,
  type GiftCollection,
} from '@tipme/database';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { GIFT_COLLECTION } from './gift-collection.provider.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

/**
 * TipMe Giving, Task 8 (spec §6.1): the public page read behind `/give/<org>`, `/give/<org>/<a>` and
 * `/give/<org>/<a>/<b>` on the web, which caches it (so `no-store` here, and no rate limit: a
 * Sunday rush is served from the web's cache). Only an unknown organisation is a 404; an address
 * that no longer resolves answers the organisation's page with `canonicalPath` naming what was
 * kept. A copy that can't collect gifts reads every organisation as not taking them. With the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/give')
@UseGuards(GivingEnabledGuard)
export class GivingPublicController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(GIFT_COLLECTION) private readonly collection: GiftCollection,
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
    const page = await publicGivingPage(
      this.database.db,
      org,
      path,
      collectionChosen(this.collection),
    );
    // Its own code, unlike the switch's plain NOT_FOUND: the web page then shows "We can't find
    // that organisation." only while Giving is on, and the site's generic not-found otherwise.
    if (!page)
      throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
    return { data: page };
  }
}
