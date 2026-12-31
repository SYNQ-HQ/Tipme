import { createHash, randomBytes } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  deviceSignalsSchema,
  signInCodeRequestSchema,
  signInVerifySchema,
  usableDeviceSignals,
  type ApiDataResponse,
  type SessionView,
  type SignInCodeRequest,
  type SignInVerified,
  type SignInVerifyRequest,
} from '@tipme/contracts';
import {
  createSession,
  featureOn,
  hasProfile,
  managesBusiness,
  listSessions,
  activeMailProvider,
  mailSealing,
  requestEmailSignInCode,
  requestSignInCode,
  type MailSealing,
  verifyEmailSignInCode,
  resolveSessionOrLocked,
  revokeAllSessions,
  revokeSession,
  verifySignInCode,
} from '@tipme/database';
import type { Request, Response } from 'express';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { codesPerHourFor } from './code-limit.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException, codeRefused } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { sessionsChanged } from '@tipme/contracts';
import {
  deviceHashOf,
  readReferralCookie,
  REFERRAL_KEYS,
  type ReferralKeys,
} from '../referrals/referral-tokens.js';
import { TipInviteBrowser } from '../tip-invites/tip-invite-browser.service.js';
import {
  clearSessionCookie,
  DEVICE_COOKIE,
  readCookie,
  REFERRAL_COOKIE,
  SESSION_COOKIE,
  setDeviceCookie,
  setSessionCookie,
} from './cookies.js';
import { CsrfGuard } from './csrf.guard.js';
import {
  AllowWhenLocked,
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from './session.guard.js';
import { SignInCheck } from './sign-in-check.js';
import { SignInCodeSpikes } from './sign-in-code-spikes.js';

/** Recipient sign-in with an email and a one-time code (ADR-0003, ADR-0017). */
@Controller('v1')
@UseGuards(CsrfGuard)
export class AuthController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(LIVE_PUBLISHER) private readonly publishLive: PublishLive,
    @Inject(REFERRAL_KEYS) private readonly referralKeys: ReferralKeys,
    @Inject(SignInCodeSpikes) private readonly spikes: SignInCodeSpikes,
    @Inject(SignInCheck) private readonly check: SignInCheck,
    @Inject(TipInviteBrowser) private readonly invites: TipInviteBrowser,
  ) {
    this.sealing = mailSealing(Buffer.from(config.MAIL_SEAL_KEY, 'base64'));
  }

  private readonly sealing: MailSealing;

  /** Phone codes aren't built yet: phone sign-in exists only while messaging is pretend. */
  private async assertPhoneAllowed(): Promise<void> {
    const active = await activeMailProvider(
      this.database.db,
      this.config.MAIL_DEFAULT_PROVIDER,
    );
    if (active !== 'mock') throw new CodedHttpException(404, 'NOT_FOUND');
  }

  /**
   * 202 when the code is on its way. 429 SIGN_IN_LOCKED (after five wrong codes) or TOO_MANY_CODES
   * (three in the last hour) when none was sent, with how long to wait: both limits are per address,
   * account or not, so no answer reveals whether the address has an account.
   * While the `sign_in_bot_check` switch is on, 403 SIGN_IN_CHECK_REQUIRED or SIGN_IN_CHECK_FAILED
   * without a passed Turnstile check, decided before the address is looked at.
   */
  @Post('auth/code')
  @HttpCode(202)
  @RateLimit('auth_sign_in_code')
  async code(
    @Body(new ZodValidationPipe(signInCodeRequestSchema))
    body: SignInCodeRequest,
    @Headers('authorization') authorization: string | undefined,
  ): Promise<ApiDataResponse<{ sent: true }>> {
    if (!('email' in body)) await this.assertPhoneAllowed();
    await this.check.assertPassed(body.checkToken, authorization);
    if ('email' in body) {
      const answer = await requestEmailSignInCode(
        this.database.db,
        this.sealing,
        {
          email: body.email,
          secret: this.config.AUTH_CODE_SECRET,
          codesPerHour: codesPerHourFor(body.email, {
            releaseKind: this.config.RELEASE_KIND,
            pretendDomains: this.config.MAIL_PRETEND_DOMAINS,
            normal: this.config.RATE_LIMIT_CODES_PER_NUMBER_PER_HOUR,
          }),
        },
      );
      // Codes to addresses with no account, counted for staff's spike alert; never blocks. Not
      // awaited, so the answer takes no longer for an address with no account (it catches its own
      // errors).
      if (answer.status === 'sent' && answer.unowned)
        void this.spikes.sentToNoAccount();
      const refused = codeRefused(answer);
      if (refused) throw refused;
      return { data: { sent: true } };
    }
    await requestSignInCode(this.database.db, {
      phone: body.phone,
      secret: this.config.AUTH_CODE_SECRET,
      codesPerHour: this.config.RATE_LIMIT_CODES_PER_NUMBER_PER_HOUR,
    });
    return { data: { sent: true } };
  }

  @Post('auth/verify')
  @HttpCode(200)
  @RateLimit('auth_verify')
  async verify(
    @Body(new ZodValidationPipe(signInVerifySchema)) body: SignInVerifyRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<SignInVerified>> {
    const { db } = this.database;
    // Set on the first sign-in from this browser; only its hash is stored.
    const device =
      readCookie(request, DEVICE_COOKIE) ??
      randomBytes(32).toString('base64url');
    const deviceHash = createHash('sha256').update(device).digest('hex');
    if (!('email' in body)) await this.assertPhoneAllowed();
    const referralsOn = await featureOn(db, 'referrals');
    // Only while referrals and device matching are both on, and only the keyed hash: the raw signals are never kept.
    // Signals that don't parse are no signals: a referral error never fails sign-in.
    const parsed = deviceSignalsSchema.safeParse(body.deviceSignals);
    const signals = usableDeviceSignals(parsed.success ? parsed.data : null);
    const fingerprint =
      referralsOn && signals && (await featureOn(db, 'referral_device_match'))
        ? deviceHashOf(this.referralKeys.deviceKey, signals)
        : null;
    const result =
      'email' in body
        ? await verifyEmailSignInCode(db, this.sealing, {
            email: body.email,
            code: body.code,
            secret: this.config.AUTH_CODE_SECRET,
            deviceHash,
            ...(body.deviceLabel ? { deviceLabel: body.deviceLabel } : {}),
            webOrigin: this.config.WEB_ORIGIN,
            ...(referralsOn
              ? {
                  referral: {
                    cookieCode: this.signedReferralCode(request),
                    deviceHash: fingerprint,
                    typedCode: body.referralCode ?? null,
                    // The browser cookie's hash, kept apart from the signal hash above.
                    browserHash: deviceHash,
                  },
                }
              : {}),
          })
        : await verifySignInCode(db, {
            phone: body.phone,
            code: body.code,
            secret: this.config.AUTH_CODE_SECRET,
          });
    // An email lock carries when it ends (review of #550, m2); a phone lock still answers without.
    const locked = codeRefused(result);
    if (locked) throw locked;
    if (result.status === 'locked')
      throw new CodedHttpException(429, 'SIGN_IN_LOCKED');
    if (result.status === 'pending_recovery')
      throw new CodedHttpException(409, 'RECOVERY_PENDING');
    if (result.status === 'expired')
      throw new CodedHttpException(400, 'CODE_EXPIRED');
    if (result.status !== 'ok')
      throw new CodedHttpException(400, 'CODE_INVALID');
    // A new sign-in always gets a new token; any session this browser held is ended, locked or not.
    const previous = readCookie(request, SESSION_COOKIE);
    const old = previous
      ? await resolveSessionOrLocked(db, previous, new Date())
      : null;
    if (old) {
      await revokeSession(db, { userId: old.userId, sessionId: old.sessionId });
      void this.publishLive(sessionsChanged(old.userId));
    }
    // A phone recovery just took this account: its old sessions are gone, so are their streams.
    if ('endedSessions' in result && result.endedSessions)
      void this.publishLive(sessionsChanged(result.userId));
    const session = await createSession(db, {
      userId: result.userId,
      deviceLabel: body.deviceLabel ?? 'Browser',
      deviceHash,
      ...(fingerprint ? { deviceFingerprint: fingerprint } : {}),
    });
    setSessionCookie(response, this.config, session.token, session.expiresAt);
    setDeviceCookie(response, this.config, device);
    // Before `hasProfile`, which it never changes. An invite can't fail a sign-in.
    const tipInvite = await this.invites.afterSignIn(
      request,
      response,
      result.userId,
    );
    return {
      data: {
        userId: result.userId,
        isNew: result.created,
        hasProfile: await hasProfile(db, result.userId),
        // Only with business sign-up on: off, every login without a page goes to /sign-up.
        managesBusiness:
          (await featureOn(db, 'business')) &&
          (await featureOn(db, 'business_signup'))
            ? await managesBusiness(db, result.userId)
            : false,
        ...(tipInvite ? { tipInvite } : {}),
      },
    };
  }

  /** The code in a validly signed, unexpired `tipme_ref` cookie; anything else is no cookie at all. */
  private signedReferralCode(request: Request): string | null {
    const value = readCookie(request, REFERRAL_COOKIE);
    return value
      ? (readReferralCookie(this.referralKeys.cookieKey, value, Date.now())
          ?.code ?? null)
      : null;
  }

  @Post('auth/sign-out')
  @HttpCode(204)
  @AllowWhenLocked()
  @UseGuards(SessionGuard)
  async signOut(
    @CurrentUser() auth: AuthContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await revokeSession(this.database.db, auth);
    clearSessionCookie(response, this.config);
    // After the revoke commits: that user's open streams re-check their own sessions.
    void this.publishLive(sessionsChanged(auth.userId));
  }

  @Get('me/sessions')
  @UseGuards(SessionGuard)
  async sessions(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<SessionView[]>> {
    const sessions = await listSessions(this.database.db, auth.userId);
    return {
      data: sessions.map((session) => ({
        id: session.id,
        deviceLabel: session.deviceLabel,
        createdAt: session.createdAt.toISOString(),
        lastSeenAt: session.lastSeenAt.toISOString(),
        current: session.id === auth.sessionId,
      })),
    };
  }

  @Delete('me/sessions/:id')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async revoke(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<void> {
    if (!/^[0-9a-f-]{36}$/.test(id)) return;
    await revokeSession(this.database.db, {
      userId: auth.userId,
      sessionId: id,
    });
    void this.publishLive(sessionsChanged(auth.userId));
  }

  @Post('me/sessions/sign-out-others')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async signOutOthers(@CurrentUser() auth: AuthContext): Promise<void> {
    await revokeAllSessions(this.database.db, {
      userId: auth.userId,
      exceptSessionId: auth.sessionId,
    });
    void this.publishLive(sessionsChanged(auth.userId));
  }
}
