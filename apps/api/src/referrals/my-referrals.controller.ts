import { Controller, Get, Header, Inject, UseGuards } from '@nestjs/common';
import type { ApiDataResponse, MyReferrals } from '@tipme/contracts';
import { advanceReferralStages, myReferrals } from '@tipme/database';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { ReferralsEnabledGuard } from './referrals-enabled.guard.js';

/**
 * A signed-in person's referral link and counts (spec 2026-12-08-referral-links-design §8). The
 * first call makes their code. Stages are advanced for this person's referrals first, so the
 * counts are current. Names appear only for a BRM, and never amounts, flags, emails or excluded
 * referrals. Answers 404 while `referrals` is off.
 */
@Controller('v1/referrals')
// Class-level, as on ReferralsController: with `referrals` off it answers 404 before the rate limit.
// The session guard runs before the rate limit too, which counts per signed-in person.
@UseGuards(ReferralsEnabledGuard, SessionGuard)
export class MyReferralsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  @Get('me')
  @RateLimit('referral_me')
  @Header('Cache-Control', 'private, no-store')
  async mine(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<MyReferrals>> {
    const now = new Date();
    await advanceReferralStages(this.database.db, {
      now,
      referrerUserId: auth.userId,
      // The guard means the referrals switch is on, so the stages it moves are told.
      notices: true,
    });
    return {
      data: await myReferrals(
        this.database.db,
        auth.userId,
        now,
        new URL(this.config.WEB_ORIGIN).origin,
      ),
    };
  }
}
