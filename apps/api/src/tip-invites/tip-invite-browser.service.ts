import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { isTipInviteCode, type SignInVerified } from '@tipme/contracts';
import {
  featureOn,
  joinTipInviteAfterSignIn,
  mailSealing,
  OperationError,
  resolveSession,
  tipInviteBrowserHash,
  type MailSealing,
  type TipInviteCaller,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Request, Response } from 'express';
import {
  clearTipInviteJoinCookie,
  readCookie,
  SESSION_COOKIE,
  setTipInviteJoinCookie,
  setTipInvitesCookie,
  TIP_INVITE_JOIN_COOKIE,
  TIP_INVITES_COOKIE,
} from '../auth/cookies.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';

/** 32 random bytes in base64url. */
const SECRET = /^[A-Za-z0-9_-]{43}$/;

/**
 * Who a browser is to its invites: the signed-in account, the secret it holds, or both. The secret is
 * made here, only its hash is stored, and neither it nor an invite's code is ever logged.
 */
@Injectable()
export class TipInviteBrowser {
  readonly sealing: MailSealing;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.sealing = mailSealing(Buffer.from(config.MAIL_SEAL_KEY, 'base64'));
  }

  private secret(request: Request): string | null {
    const value = readCookie(request, TIP_INVITES_COOKIE);
    return value && SECRET.test(value) ? value : null;
  }

  browserHash(request: Request): string | null {
    const secret = this.secret(request);
    return secret ? tipInviteBrowserHash(secret) : null;
  }

  async caller(request: Request): Promise<TipInviteCaller> {
    const token = readCookie(request, SESSION_COOKIE);
    const session = token
      ? await resolveSession(this.database.db, token, new Date())
      : null;
    return {
      userId: session?.userId ?? null,
      browserHash: this.browserHash(request),
    };
  }

  /** The caller an invite can belong to: signed out, this browser gets (or keeps) its secret. */
  async maker(request: Request, response: Response): Promise<TipInviteCaller> {
    const caller = await this.caller(request);
    if (caller.userId) return caller;
    const secret =
      this.secret(request) ?? randomBytes(32).toString('base64url');
    setTipInvitesCookie(response, this.config, secret);
    return { userId: null, browserHash: tipInviteBrowserHash(secret) };
  }

  /** Remembers the invite through the emailed code and a reload. */
  remember(response: Response, code: string): void {
    setTipInviteJoinCookie(response, this.config, code);
  }

  /**
   * An invite this browser came to sign in with. It never fails the sign-in: any trouble leaves the
   * person signed in as usual, and the link still works.
   */
  async afterSignIn(
    request: Request,
    response: Response,
    userId: string,
  ): Promise<SignInVerified['tipInvite']> {
    const code = readCookie(request, TIP_INVITE_JOIN_COOKIE);
    if (!code) return undefined;
    try {
      if (!(await featureOn(this.database.db, 'tip_invites'))) return undefined;
      clearTipInviteJoinCookie(response, this.config);
      if (!isTipInviteCode(code)) return undefined;
      const outcome = await joinTipInviteAfterSignIn(
        this.database.db,
        this.sealing,
        {
          code,
          userId,
          browserHash: this.browserHash(request),
          now: new Date(),
        },
      );
      return { code, joined: outcome === 'joined' };
    } catch (error) {
      // Used, over or their own since: nothing to say here. Anything else is worth knowing about.
      if (!(error instanceof OperationError))
        this.logger.warn({
          event: 'tip_invites.after_sign_in_failed',
          error: error instanceof Error ? error.name : 'unknown',
        });
      return undefined;
    }
  }
}
