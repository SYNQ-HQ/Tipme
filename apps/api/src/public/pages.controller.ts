import { Controller, Get, Header, Inject, Param, Req } from '@nestjs/common';
import {
  publicApiPageSchema,
  type PublicApiData,
  type PublicApiPage,
  type PublicProfile,
} from '@tipme/contracts';
import {
  featureOn,
  normaliseHandle,
  ownPageOf,
  pageHandleExists,
  publicProfile,
} from '@tipme/database';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { liveCheckoutOpenFor } from '@tipme/payments';
import { tipReadiness } from '../checkout/collection-mode.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { PublicAccess, PublicResponse, type PublicRequest } from './access.js';
import { PublicApiException } from './errors.js';

/**
 * A photo's absolute address: uploaded photos are served by the app API, the demo portraits by the
 * web app (as apps/web/src/lib/avatar-source.ts); anything else, or an unknown API address, is none.
 */
export function photoUrlOf(
  path: string | undefined,
  config: Pick<ApiConfig, 'API_PUBLIC_ORIGIN' | 'WEB_ORIGIN'>,
): string | null {
  if (!path) return null;
  if (/^\/v1\/avatars\/[0-9a-f-]+\/\d+\.webp$/.test(path))
    return config.API_PUBLIC_ORIGIN
      ? `${new URL(config.API_PUBLIC_ORIGIN).origin}${path}`
      : null;
  if (
    /^\/(portraits\/[a-z0-9-]+\.webp|illustrations\/[a-z0-9-]+\.svg)$/.test(
      path,
    )
  )
    return `${new URL(config.WEB_ORIGIN).origin}${path}`;
  return null;
}

@Controller('v1')
export class PublicPagesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  /**
   * A page's public tip details, enough to draw a custom button. A key reads only its own account's
   * page (owner, 16 Dec 2026): another page answers PAGE_NOT_YOURS; an unknown or not-live one
   * NOT_FOUND. Old handles are not followed: the current handle is the page's address here.
   */
  @Get('pages/:handle')
  @Header('Cache-Control', 'no-store')
  @PublicAccess({ scopes: ['pages:read'], kinds: ['secret', 'publishable'] })
  @PublicResponse(publicApiPageSchema)
  async page(
    @Req() request: PublicRequest,
    @Param('handle') raw: string,
  ): Promise<PublicApiData<PublicApiPage>> {
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const handle = normaliseHandle(raw);
    if (!handle) throw new PublicApiException('NOT_FOUND');
    const own = await ownPageOf(this.database.db, key.userId);
    if (own?.handleLower !== handle) {
      if (await pageHandleExists(this.database.db, handle))
        throw new PublicApiException('PAGE_NOT_YOURS');
      throw new PublicApiException('NOT_FOUND');
    }
    const db = this.database.db;
    const test = key.mode === 'test';
    const page = await publicProfile(db, handle, {
      adultLinks: await featureOn(db, 'adult_platform_links'),
      recognition: false,
      studio: false,
      // Test mode reads no live state: not the payout account's readiness (step 2, decision 2).
      ...(test ? {} : tipReadiness(db, this.config.PAYMENT_PROVIDER)),
    });
    if (!page) throw new PublicApiException('NOT_FOUND');
    return { data: await this.shape(page, test) };
  }

  /**
   * In test mode the page's public details are the same (anyone sees them on usetipme.xyz), but
   * `tipping_open` is the simulator's answer, always open for the key's own page: a test checkout
   * depends on no live state (readiness, the live checkout list, the live payments hold).
   */
  private async shape(
    page: PublicProfile,
    test: boolean,
  ): Promise<PublicApiPage> {
    const open =
      test ||
      (page.acceptingTips !== false &&
        liveCheckoutOpenFor(this.config, page.handle.toLowerCase()) &&
        // Closed during the live payments hold (spec 2026-12-14), as the tip page is.
        (await featureOn(this.database.db, 'live_payments')));
    return {
      object: 'page',
      handle: page.handle,
      name: page.displayName,
      photo_url: photoUrlOf(page.avatarPath, this.config),
      url: `${new URL(this.config.WEB_ORIGIN).origin}/${page.handle}`,
      currency: 'NGN',
      preset_amounts: page.tipAmounts?.presetsMinor ?? [],
      minimum_amount:
        page.tipAmounts?.minMinor ?? String(CURRENT_FEE_POLICY.minTipMinor),
      tipping_open: open,
    };
  }
}
