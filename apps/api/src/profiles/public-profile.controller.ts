import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Inject,
  NotFoundException,
  Param,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  profileReportSchema,
  type ApiDataResponse,
  type HandleStatus,
  type ProfileReportReason,
  type PublicCampaignPage,
  type PublicProfile,
} from '@tipme/contracts';
import {
  checkHandle,
  handleAliasTarget,
  normaliseHandle,
  pageIsAwaitingSetup,
  publicCampaignPage,
  publicProfile,
  reportProfile,
  featureOn,
} from '@tipme/database';
import { liveCheckoutOpenFor } from '@tipme/payments';
import { dollarOffer } from '../checkout/dollar-tips.js';
import { CheckoutService } from '../checkout/checkout.service.js';
import { tipReadiness } from '../checkout/collection-mode.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { FeatureFlags } from '../feature-flags.js';
import { DatabaseProvider } from '../infra/database.js';

@Controller('v1')
export class PublicProfileController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(FeatureFlags) private readonly flags: FeatureFlags,
    @Inject(CheckoutService)
    private readonly checkout: Pick<CheckoutService, 'refundFeeBps'>,
  ) {}

  /**
   * A live page's public details. Not live, deleted and unknown pages are all 404, except a page
   * reset and not set up again (404 PAGE_NOT_SET_UP, for its old handles too). An old handle of a
   * live page (PR-011) answers 308 with the current one, so the web can redirect to it.
   */
  @Get('profiles/:handle')
  @Header('Cache-Control', 'no-store')
  async profile(
    @Param('handle') handle: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<PublicProfile | { movedTo: string }>> {
    // New direct tips through Bachs need the owner's own ready account in this copy's environment;
    // checkout refuses them otherwise. A tip TipMe collects needs none (R3-C1), by the quote's mode.
    const page = await publicProfile(this.database.db, handle, {
      adultLinks: await featureOn(this.database.db, 'adult_platform_links'),
      recognition: await featureOn(this.database.db, 'supporter_recognition'),
      studio: await featureOn(this.database.db, 'page_studio'),
      ...tipReadiness(this.database.db, this.config.PAYMENT_PROVIDER),
      refundFeeBps: (profileId) => this.checkout.refundFeeBps(profileId),
      dollars: (profileId) =>
        dollarOffer(this.database.db, this.config, profileId),
    });
    if (page) {
      const { dollars, ...rest } = page;
      // Closed during the live payments hold (spec 2026-12-14), as checkout is, on every copy.
      const tippingOpen =
        liveCheckoutOpenFor(this.config, page.handle.toLowerCase()) &&
        (await featureOn(this.database.db, 'live_payments'));
      return {
        data: {
          ...rest,
          tippingOpen,
          ...(tippingOpen && dollars ? { dollars } : {}),
        },
      };
    }
    const movedTo = await handleAliasTarget(this.database.db, handle);
    if (!movedTo) {
      // A page reset and not live again (spec 2026-11-27 §7.3): "isn't set up yet" by its current
      // handle and by every old one alike. Owner decision 3 Dec 2026 (overrides §7.3): an old
      // handle no longer moves to the current one until the page goes live again, so an old link
      // or QR code never learns the new username first (and no browser caches a 308 to it).
      if (await pageIsAwaitingSetup(this.database.db, handle))
        throw new CodedHttpException(404, 'PAGE_NOT_SET_UP');
      throw new NotFoundException();
    }
    response.status(308).setHeader('Location', `/v1/profiles/${movedTo}`);
    return { data: { movedTo } };
  }

  /**
   * A campaign's own page (Pro): headline, description and cover, never the campaign's id, name or
   * results. 404 while campaign pages are switched off, and for a stopped, unknown or page-less
   * campaign, so the web shows the main page as before. The handle must be current: an old one
   * answers 404 too, and the web follows the main page's redirect first.
   */
  @Get('profiles/:handle/campaigns/:slug')
  @Header('Cache-Control', 'no-store')
  async campaignPage(
    @Param('handle') handle: string,
    @Param('slug') slug: string,
  ): Promise<ApiDataResponse<PublicCampaignPage>> {
    if (!(await this.flags.isOn('campaign_pages')))
      throw new NotFoundException();
    const page = await publicCampaignPage(this.database.db, handle, slug);
    if (!page) throw new NotFoundException();
    return { data: page };
  }

  /**
   * Reporting a page (PR-013): impersonation, a scam, abuse or other. Always 202, whether or
   * not such a page exists, so the answer reveals nothing. Rate-limited per address.
   */
  @Post('profiles/:handle/report')
  @HttpCode(202)
  @RateLimit('reports')
  async report(
    @Param('handle') handle: string,
    @Body(new ZodValidationPipe(profileReportSchema))
    body: { reason: ProfileReportReason },
  ): Promise<ApiDataResponse<{ accepted: true }>> {
    await reportProfile(this.database.db, { handle, reason: body.reason });
    return { data: { accepted: true } };
  }

  @Get('handles/:handle/availability')
  @RateLimit('handles')
  @Header('Cache-Control', 'no-store')
  async availability(
    @Param('handle') handle: string,
  ): Promise<ApiDataResponse<{ handle: string | null; status: HandleStatus }>> {
    return {
      data: {
        handle: normaliseHandle(handle),
        status: await checkHandle(this.database.db, handle, new Date()),
      },
    };
  }
}
