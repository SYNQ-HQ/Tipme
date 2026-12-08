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
  UseGuards,
} from '@nestjs/common';
import {
  referralCheckSchema,
  referralPendingSchema,
  referralVisitSchema,
  safeNextPath,
  type ApiDataResponse,
  type DeviceSignals,
  type ReferralCheckRequest,
  type ReferralConfig,
  type ReferralPendingRequest,
  type ReferralVisitRequest,
  normaliseReferralCode,
} from '@tipme/contracts';
import {
  findLiveCode,
  pendingCodeFor,
  recordDeviceMark,
} from '@tipme/database';
import type { Request, Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  readCookie,
  REFERRAL_COOKIE,
  setReferralCookie,
} from '../auth/cookies.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { RateLimit, RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { ReferralsEnabledGuard } from './referrals-enabled.guard.js';
import {
  deviceHashOf,
  readReferralCookie,
  REFERRAL_KEYS,
  signReferralCookie,
  type ReferralKeys,
} from './referral-tokens.js';

/**
 * Referral links (spec 2026-12-08-referral-links-design §4, §5): the public routes the web's
 * `/r/<code>` page and sign-up form use. Never logs or stores a code, hash, cookie, signal or
 * address; the only per-address state is the rate-limit counter in Redis.
 */
@Controller('v1/referrals')
export class ReferralsController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
    @Inject(REFERRAL_KEYS) private readonly keys: ReferralKeys,
  ) {}

  @Get('config')
  @UseGuards(ReferralsEnabledGuard)
  @RateLimit('referrals')
  @Header('Cache-Control', 'no-store')
  async configuration(): Promise<ApiDataResponse<ReferralConfig>> {
    return {
      data: {
        deviceMatch: await this.switches.on('referral_device_match'),
      },
    };
  }

  /**
   * The link itself. Always redirects (an unknown or switched-off code, or the switch off, records
   * nothing). The cookie is set only for a real page navigation (or old browsers that send no
   * Sec-Fetch headers), so another site's `<img src>` cannot plant a code (Review Focus 1).
   */
  @Get('r/:code')
  @RateLimit('referrals')
  @Header('Cache-Control', 'no-store')
  async link(
    @Param('code') code: string,
    @Query('next') next: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    if (
      (await this.switches.on('referrals')) &&
      navigatesToDocument(request) &&
      !this.validCookie(request)
    )
      await this.setCookieFor(response, code);
    response.redirect(
      302,
      new URL(this.config.WEB_ORIGIN).origin +
        safeNextPath(typeof next === 'string' ? next : null),
    );
  }

  /** Called by the web page after it loads: the cookie again (first code wins) and the device mark. */
  @Post('visit')
  @HttpCode(200)
  @UseGuards(ReferralsEnabledGuard, CsrfGuard)
  @RateLimit('referrals')
  @Header('Cache-Control', 'no-store')
  async visit(
    @Body(new ZodValidationPipe(referralVisitSchema))
    body: ReferralVisitRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<{ ok: true }>> {
    // The same answer for every code, so this cannot be used to find which codes exist.
    const live = await findLiveCode(this.database.db, body.code);
    if (!live) return { data: { ok: true } };
    const existing = this.validCookie(request);
    if (!existing) this.setCookie(response, body.code);
    if (
      body.signals &&
      (await this.switches.on('referral_device_match')) &&
      (await this.limits.consumeDeviceMark(request.ip))
    )
      await recordDeviceMark(this.database.db, {
        deviceHash: deviceHashOf(this.keys.deviceKey, body.signals),
        codeId: live.id,
        hadValidCookie: existing !== null,
        now: new Date(),
      });
    return { data: { ok: true } };
  }

  /** The code waiting for this visitor, for the sign-up form to fill in. */
  @Post('pending')
  @HttpCode(200)
  @UseGuards(ReferralsEnabledGuard, CsrfGuard)
  @RateLimit('referrals')
  @Header('Cache-Control', 'no-store')
  async pending(
    @Body(new ZodValidationPipe(referralPendingSchema))
    body: ReferralPendingRequest,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ code: string | null }>> {
    const signals: DeviceSignals | undefined = body.signals;
    const found = await pendingCodeFor(this.database.db, {
      cookieCode: this.validCookie(request)?.code ?? null,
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
  @UseGuards(ReferralsEnabledGuard, CsrfGuard)
  @RateLimit('referrals')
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

  /** The request's signed, unexpired `tipme_ref`; a bad signature, or one past 30 days, is none. */
  private validCookie(
    request: Request,
  ): { code: string; firstSeenMs: number } | null {
    const value = readCookie(request, REFERRAL_COOKIE);
    return value
      ? readReferralCookie(this.keys.cookieKey, value, Date.now())
      : null;
  }

  /** Sets the cookie for a live code; an unknown or switched-off code sets nothing. */
  private async setCookieFor(response: Response, code: string): Promise<void> {
    if (await findLiveCode(this.database.db, code))
      this.setCookie(response, code);
  }

  /** The signed cookie for a code already known to be live, written in its standard upper case. */
  private setCookie(response: Response, code: string): void {
    const normal = normaliseReferralCode(code);
    if (!normal) return;
    setReferralCookie(
      response,
      this.config,
      signReferralCookie(this.keys.cookieKey, {
        code: normal,
        firstSeenMs: Date.now(),
      }),
    );
  }
}

/** A real page load: navigate to a document, or both headers absent (browsers without Sec-Fetch). */
function navigatesToDocument(request: Request): boolean {
  const mode = request.headers['sec-fetch-mode'];
  const dest = request.headers['sec-fetch-dest'];
  if (mode === undefined && dest === undefined) return true;
  return mode === 'navigate' && dest === 'document';
}
