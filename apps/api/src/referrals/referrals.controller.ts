import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  normaliseReferralCode,
  referralCheckSchema,
  referralForgetSchema,
  referralPendingSchema,
  referralVisitSchema,
  safeNextPath,
  usableDeviceSignals,
  type ApiDataResponse,
  type ReferralCheckRequest,
  type ReferralConfig,
  type ReferralForgetRequest,
  type ReferralPendingRequest,
  type ReferralVisitRequest,
} from '@tipme/contracts';
import {
  findLiveCode,
  forgetDeviceMarks,
  pendingCodeFor,
  recordDeviceMark,
} from '@tipme/database';
import type { Request, Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  RATE_LIMIT_ROUTE,
  RateLimit,
  RateLimitGuard,
} from '../checkout/rate-limit.guard.js';
import { OpenApiRedirect } from '../openapi/redirect.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { ReferralCookies } from './referral-cookie.service.js';
import { ReferralsEnabledGuard } from './referrals-enabled.guard.js';
import {
  deviceHashOf,
  REFERRAL_COOKIE_MS,
  REFERRAL_KEYS,
  type ReferralKeys,
} from './referral-tokens.js';

/**
 * Referral links (spec 2026-12-08-referral-links-design §4, §5): the public routes the web's
 * `/r/<code>` page and sign-up form use. This controller never logs a code, hash, cookie, signal or
 * address, and stores an address only as the rate-limit counter key in Redis (it expires within a
 * day). Request traces are system-wide: the link `/v1/referrals/r/<code>` makes none (see
 * packages/observability), and the privacy register says what other traces may hold. With the
 * `referrals` switch off, the guard answers 404 first, before the rate limit, exactly as an
 * unknown path.
 */
@Controller('v1/referrals')
@UseGuards(ReferralsEnabledGuard)
export class ReferralsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
    @Inject(REFERRAL_KEYS) private readonly keys: ReferralKeys,
    @Inject(ReferralCookies) private readonly cookies: ReferralCookies,
  ) {}

  @Get('config')
  @RateLimit('referral_config')
  @Header('Cache-Control', 'no-store')
  async configuration(
    @Req() request: Request,
  ): Promise<ApiDataResponse<ReferralConfig>> {
    const saved = this.cookies.valid(request);
    return {
      data: {
        deviceMatch: await this.switches.on('referral_device_match'),
        // The browser's own cookie, told back to it: a link is not asked about twice, and the
        // Privacy page can offer to remove it. Never which code it holds.
        ...(saved
          ? {
              savedUntil: new Date(
                saved.firstSeenMs + REFERRAL_COOKIE_MS,
              ).toISOString(),
            }
          : {}),
      },
    };
  }

  /** Called by the web page after it loads: the cookie again (first code wins) and the device mark. */
  @Post('visit')
  @HttpCode(200)
  // Above the CSRF guard on purpose: Nest runs the lower one first, so a cross-site post is refused
  // before it is counted and never uses up a shared address's allowance.
  @RateLimit('referral_visits')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async visit(
    @Body(new ZodValidationPipe(referralVisitSchema))
    body: ReferralVisitRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<{ ok: true }>> {
    // The same body for every code (only `check` says whether a code is live).
    const live = await findLiveCode(this.database.db, body.code);
    if (!live) return { data: { ok: true } };
    const existing = this.cookies.valid(request);
    if (!existing) this.cookies.set(response, body.code);
    const signals = usableDeviceSignals(body.signals);
    if (signals && (await this.switches.on('referral_device_match'))) {
      // First code wins on the device layer too: with a cookie for another code, that code is the
      // one marked, so both layers agree. A cookie whose code is no longer live marks nothing.
      const sameCode =
        !existing ||
        normaliseReferralCode(existing.code) ===
          normaliseReferralCode(body.code);
      const marked = sameCode
        ? live
        : await findLiveCode(this.database.db, existing.code);
      if (marked && (await this.limits.consumeDeviceMark(request.ip)))
        await recordDeviceMark(this.database.db, {
          deviceHash: deviceHashOf(this.keys.deviceKey, signals),
          codeId: marked.id,
          hadValidCookie: existing !== null,
          // The mark lasts as long as the cookie's 30 days, not 30 days from this visit.
          ...(existing ? { firstSeenAt: new Date(existing.firstSeenMs) } : {}),
          now: new Date(),
        });
    }
    return { data: { ok: true } };
  }

  /** "Remove it now": this browser's cookie and, with device matching on, this device's marks. */
  @Post('forget')
  @HttpCode(200)
  @RateLimit('referral_pending')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async forget(
    @Body(new ZodValidationPipe(referralForgetSchema))
    body: ReferralForgetRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<{ ok: true }>> {
    const signals = usableDeviceSignals(body.signals);
    if (signals)
      await forgetDeviceMarks(
        this.database.db,
        deviceHashOf(this.keys.deviceKey, signals),
      );
    this.cookies.clear(response);
    return { data: { ok: true } };
  }

  /** The code waiting for this visitor, for the sign-up form to fill in. */
  @Post('pending')
  @HttpCode(200)
  @RateLimit('referral_pending')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async pending(
    @Body(new ZodValidationPipe(referralPendingSchema))
    body: ReferralPendingRequest,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ code: string | null }>> {
    const signals = usableDeviceSignals(body.signals);
    const found = await pendingCodeFor(this.database.db, {
      cookieCode: this.cookies.valid(request)?.code ?? null,
      deviceHash:
        signals && (await this.switches.on('referral_device_match'))
          ? deviceHashOf(this.keys.deviceKey, signals)
          : null,
      now: new Date(),
    });
    return { data: { code: found?.code ?? null } };
  }

  /** Whether a typed code is a live one, so the form can say so before sign-in. */
  @Post('check')
  @HttpCode(200)
  @RateLimit('referrals')
  @UseGuards(CsrfGuard)
  @Header('Cache-Control', 'no-store')
  async check(
    @Body(new ZodValidationPipe(referralCheckSchema))
    body: ReferralCheckRequest,
  ): Promise<ApiDataResponse<{ valid: boolean }>> {
    return {
      data: {
        valid: (await findLiveCode(this.database.db, body.code)) !== null,
      },
    };
  }
}

/**
 * The link itself, apart from the controller above because it must still redirect with the
 * `referrals` switch off or past its rate limit (spec §4). It sets the cookie only for a real page
 * navigation (or old browsers that send no Sec-Fetch headers), so another site's `<img src>` cannot
 * plant a code (Review Focus 1), never for a prefetch or prerender, only for a live code, only with
 * the switch on, and only under the limit: past it the visitor is still sent on, without a cookie,
 * never a 429.
 */
@Controller('v1/referrals')
export class ReferralLinkController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
    @Inject(ReferralCookies) private readonly cookies: ReferralCookies,
  ) {}

  @Get('r/:code')
  @Header('Cache-Control', 'no-store')
  @OpenApiRedirect(
    'Plants the referral cookie and redirects to next (a path on this site) or the home page.',
    { next: 'A path on this site to land on; anything else is ignored.' },
  )
  // For the route docs only: counted in the handler (navigations only), not by RateLimitGuard.
  @SetMetadata(RATE_LIMIT_ROUTE, 'referral_visits (page loads only)')
  async link(
    @Param('code') code: string,
    @Query('next') next: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    // Only a real page load counts: another site's <img> or a prefetch never sets a cookie, so it
    // must not use up the allowance of everyone behind a shared address either.
    if (
      navigatesToDocument(request) &&
      (await this.limits.consumeReferralLink(request.ip)) &&
      (await this.switches.on('referrals')) &&
      !this.cookies.valid(request)
    )
      await this.cookies.setIfLive(response, code);
    response.redirect(
      302,
      new URL(this.config.WEB_ORIGIN).origin +
        safeNextPath(typeof next === 'string' ? next : null),
    );
  }
}

/**
 * A real page load: navigate to a document, or both headers absent (browsers without Sec-Fetch).
 * A prefetch or prerender (`Sec-Purpose`) is not one: nobody has opened the link yet.
 */
function navigatesToDocument(request: Request): boolean {
  if (/prefetch|prerender/i.test(String(request.headers['sec-purpose'] ?? '')))
    return false;
  const mode = request.headers['sec-fetch-mode'];
  const dest = request.headers['sec-fetch-dest'];
  if (mode === undefined && dest === undefined) return true;
  return mode === 'navigate' && dest === 'document';
}
