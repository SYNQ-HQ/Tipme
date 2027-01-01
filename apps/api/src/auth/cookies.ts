import type { Request, Response } from 'express';
import type { ApiConfig } from '../config.js';

export const SESSION_COOKIE = 'tipme_session';
/** A long-lived random id per browser, to notice sign-ins from a new device. */
export const DEVICE_COOKIE = 'tipme_device';
const DEVICE_COOKIE_MS = 400 * 86_400_000;
/** The signed referral code a visitor arrived with (spec §5): 30 days, the first code wins. */
export const REFERRAL_COOKIE = 'tipme_ref';
const REFERRAL_COOKIE_LIFE_MS = 30 * 86_400_000;

/** Reads one cookie from the request header (no cookie-parser dependency). */
export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name)
      return part.slice(index + 1).trim();
  }
  return null;
}

/** `Secure` everywhere except plain-HTTP local development. */
const isLocalHttp = (config: ApiConfig) =>
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(config.WEB_ORIGIN);

export function setSessionCookie(
  response: Response,
  config: ApiConfig,
  token: string,
  expiresAt: Date,
): void {
  response.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
    expires: expiresAt,
  });
}

export function setDeviceCookie(
  response: Response,
  config: ApiConfig,
  value: string,
): void {
  response.cookie(DEVICE_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
    maxAge: DEVICE_COOKIE_MS,
  });
}

export function setReferralCookie(
  response: Response,
  config: ApiConfig,
  value: string,
): void {
  response.cookie(REFERRAL_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
    maxAge: REFERRAL_COOKIE_LIFE_MS,
  });
}

export function clearReferralCookie(
  response: Response,
  config: ApiConfig,
): void {
  response.clearCookie(REFERRAL_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
  });
}

/**
 * Invites to get a tip (28 Dec 2026). `tipme_invites`: a random secret that proves this browser made its
 * invites; only its hash is stored. It outlives the last one's 14 days waiting and 14 ready, and is set
 * only when an invite is made signed out. `tipme_invite_join`: the invite someone came to sign up with,
 * kept a day so the emailed code and a reload don't lose it.
 */
export const TIP_INVITES_COOKIE = 'tipme_invites';
const TIP_INVITES_COOKIE_LIFE_MS = 30 * 86_400_000;
export const TIP_INVITE_JOIN_COOKIE = 'tipme_invite_join';
const TIP_INVITE_JOIN_COOKIE_LIFE_MS = 86_400_000;

export function setTipInvitesCookie(
  response: Response,
  config: ApiConfig,
  secret: string,
): void {
  response.cookie(TIP_INVITES_COOKIE, secret, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
    maxAge: TIP_INVITES_COOKIE_LIFE_MS,
  });
}

export function setTipInviteJoinCookie(
  response: Response,
  config: ApiConfig,
  code: string,
): void {
  response.cookie(TIP_INVITE_JOIN_COOKIE, code, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
    maxAge: TIP_INVITE_JOIN_COOKIE_LIFE_MS,
  });
}

export function clearTipInviteJoinCookie(
  response: Response,
  config: ApiConfig,
): void {
  response.clearCookie(TIP_INVITE_JOIN_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
  });
}

/** Opens a business's reports for its accountant (ADR-0028), who has no account; only its hash is kept. */
export const REPORTS_COOKIE = 'tipme_reports';

export function setReportsCookie(
  response: Response,
  config: ApiConfig,
  token: string,
  expiresAt: Date,
): void {
  response.cookie(REPORTS_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
    expires: expiresAt,
  });
}

export function clearSessionCookie(
  response: Response,
  config: ApiConfig,
): void {
  response.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
  });
}

/** The admin grant (PR-009): only meaningful together with the session cookie it was opened on. */
export const OPS_COOKIE = 'tipme_ops';

export function setOpsCookie(
  response: Response,
  config: ApiConfig,
  token: string,
  expiresAt: Date,
): void {
  response.cookie(OPS_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
    expires: expiresAt,
  });
}

export function clearOpsCookie(response: Response, config: ApiConfig): void {
  response.clearCookie(OPS_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !isLocalHttp(config),
  });
}
