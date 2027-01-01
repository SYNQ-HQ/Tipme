import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  businessPeopleQuerySchema,
  type ApiDataResponse,
  type BusinessPeopleQuery,
  type BusinessPersonMatch,
  type PublicBusiness,
  type PublicLocation,
  type PublicStaffTipPage,
  type StaffPageRedirect,
} from '@tipme/contracts';
import {
  businessFreeLimitsOn,
  featureOn,
  publicBusiness,
  publicLocation,
  publicStaffTipPage,
  searchBusinessPeople,
  type PublicReadOptions,
} from '@tipme/database';
import { liveCheckoutOpenFor } from '@tipme/payments';
import { CheckoutService } from '../checkout/checkout.service.js';
import { tipReadiness } from '../checkout/collection-mode.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { BusinessEnabledGuard } from './business-enabled.guard.js';

/**
 * PR B4: the public reads behind a location code and a staff code (`/b/<business>/<location>` and
 * `/b/<business>/<location>/<handle>` on the web, which caches them), and the business page
 * (`/b/<business>`). Only the search is rate-limited: it is the one a roster could be scraped
 * through; the business page names no people.
 */
@Controller('v1')
@UseGuards(BusinessEnabledGuard)
export class BusinessPublicController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(CheckoutService)
    private readonly checkout: Pick<CheckoutService, 'refundFeeBps'>,
  ) {}

  /**
   * The same rule as the person's own page: direct tips through Bachs need their own ready account,
   * and a staff member on You collect needs none (spec §11: option B's single leg).
   */
  private async options(): Promise<PublicReadOptions> {
    // Behind BusinessEnabledGuard: that one is on.
    const sharesOn = await featureOn(this.database.db, 'business_shares');
    const freeLimitsOn = await businessFreeLimitsOn(this.database.db);
    const extrasOn = await this.extrasOn();
    return {
      ...tipReadiness(this.database.db, this.config.PAYMENT_PROVIDER),
      refundFeeBps: (profileId) => this.checkout.refundFeeBps(profileId),
      ...(sharesOn ? { sharesOn } : {}),
      ...(freeLimitsOn ? { freeLimitsOn } : {}),
      ...(extrasOn ? { extrasOn } : {}),
    };
  }

  /** As BusinessProExtrasGuard: Business Pro's own look needs both switches. */
  private async extrasOn(): Promise<boolean> {
    return (
      (await featureOn(this.database.db, 'business_pro')) &&
      (await featureOn(this.database.db, 'business_pro_extras'))
    );
  }

  /** The business page: its open locations, no people. 404 unless verified with one open. */
  @Get('b/:business')
  @Header('Cache-Control', 'no-store')
  async business(
    @Param('business') business: string,
  ): Promise<ApiDataResponse<PublicBusiness>> {
    const page = await publicBusiness(this.database.db, business, {
      freeLimitsOn: await businessFreeLimitsOn(this.database.db),
      extrasOn: await this.extrasOn(),
    });
    if (!page) throw new NotFoundException();
    return { data: page };
  }

  // Declared before `:business/:location`, so `people` is never read as a location's slug.
  /** "I don't see them": at least 2 characters of a name, across the business's open locations. */
  @Get('b/:business/people')
  @RateLimit('business_public')
  @Header('Cache-Control', 'no-store')
  async search(
    @Param('business') business: string,
    @Query(new ZodValidationPipe(businessPeopleQuerySchema))
    query: BusinessPeopleQuery,
  ): Promise<ApiDataResponse<BusinessPersonMatch[]>> {
    return {
      data: await searchBusinessPeople(
        this.database.db,
        business,
        query.q,
        await this.options(),
      ),
    };
  }

  @Get('b/:business/:location')
  @Header('Cache-Control', 'no-store')
  async location(
    @Param('business') business: string,
    @Param('location') location: string,
  ): Promise<ApiDataResponse<PublicLocation>> {
    const page = await publicLocation(
      this.database.db,
      business,
      location,
      await this.options(),
    );
    if (!page) throw new NotFoundException();
    return { data: page };
  }

  /** A staff code. Someone no longer working here answers `{ redirectTo }`: their own page (M2). */
  @Get('b/:business/:location/:handle')
  @Header('Cache-Control', 'no-store')
  async staff(
    @Param('business') business: string,
    @Param('location') location: string,
    @Param('handle') handle: string,
  ): Promise<ApiDataResponse<PublicStaffTipPage | StaffPageRedirect>> {
    const page = await publicStaffTipPage(
      this.database.db,
      business,
      location,
      handle,
      await this.options(),
    );
    if (!page) throw new NotFoundException();
    if ('redirectTo' in page) return { data: page };
    return {
      data: {
        ...page,
        profile: {
          ...page.profile,
          // Closed during the live payments hold (spec 2026-12-14), as checkout is, on every copy.
          tippingOpen:
            liveCheckoutOpenFor(
              this.config,
              page.profile.handle.toLowerCase(),
            ) && (await featureOn(this.database.db, 'live_payments')),
        },
      },
    };
  }
}
