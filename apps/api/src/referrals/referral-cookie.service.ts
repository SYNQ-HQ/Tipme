import { Inject, Injectable } from '@nestjs/common';
import { normaliseReferralCode } from '@tipme/contracts';
import { findLiveCode } from '@tipme/database';
import type { Request, Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  clearReferralCookie,
  readCookie,
  REFERRAL_COOKIE,
  setReferralCookie,
} from '../auth/cookies.js';
import { DatabaseProvider } from '../infra/database.js';
import {
  readReferralCookie,
  REFERRAL_KEYS,
  signReferralCookie,
  type ReferralKeys,
} from './referral-tokens.js';

/** The signed `tipme_ref` cookie, read and written for both referral controllers. */
@Injectable()
export class ReferralCookies {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(REFERRAL_KEYS) private readonly keys: ReferralKeys,
  ) {}

  /** The request's signed, unexpired `tipme_ref`; a bad signature, or one past 30 days, is none. */
  valid(request: Request): { code: string; firstSeenMs: number } | null {
    const value = readCookie(request, REFERRAL_COOKIE);
    return value
      ? readReferralCookie(this.keys.cookieKey, value, Date.now())
      : null;
  }

  /** The signed cookie for a code already known to be live, written in its standard upper case. */
  set(response: Response, code: string): void {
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

  /** Takes the cookie away, whatever it holds. */
  clear(response: Response): void {
    clearReferralCookie(response, this.config);
  }

  /** Sets the cookie for a live code; an unknown or switched-off code sets nothing. */
  async setIfLive(response: Response, code: string): Promise<void> {
    if (await findLiveCode(this.database.db, code)) this.set(response, code);
  }
}
