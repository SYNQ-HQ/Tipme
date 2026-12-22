import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { SIGN_IN_CHECK_ACTION } from '@tipme/contracts';
import type { Logger } from '@tipme/observability';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { bearerMatches } from '../http/bearer.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { LOGGER } from '../tokens.js';

/** One try's limit. Two tries at most, so a sign-in code waits 6 seconds for Cloudflare at worst. */
const TIMEOUT_MS = 3_000;

export type TurnstileVerdict =
  | { result: 'passed' }
  | {
      result: 'refused';
      reason: 'missing' | 'token' | 'hostname' | 'action';
      /** Cloudflare's error codes, for the log. */
      codes: string[];
    }
  /** No usable answer from Cloudflare, twice. */
  | { result: 'unreachable' }
  /** Cloudflare refused our own secret key, which says nothing about the visitor. */
  | { result: 'misconfigured' };

interface SiteverifyAnswer {
  success: boolean;
  hostname?: unknown;
  action?: unknown;
  codes: string[];
}

/** One question to siteverify; null when Cloudflare gave no answer to go on. */
async function askSiteverify(
  url: string,
  body: Record<string, string>,
  timeoutMs: number,
): Promise<SiteverifyAnswer | null> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    // A refusal may come as a 4xx with the usual body, so only a 5xx is judged by its status.
    if (response.status >= 500) return null;
    const answer = (await response.json()) as Record<string, unknown> | null;
    if (typeof answer?.['success'] !== 'boolean') return null;
    const given = answer['error-codes'];
    const codes = (Array.isArray(given) ? given : []).filter(
      (code): code is string =>
        typeof code === 'string' && /^[a-z-]{1,40}$/.test(code),
    );
    if (codes.includes('internal-error')) return null;
    return {
      success: answer['success'],
      hostname: answer['hostname'],
      action: answer['action'],
      codes,
    };
  } catch {
    // The error can quote the request, so it is never logged or passed on.
    return null;
  }
}

/**
 * Checks a Turnstile token with Cloudflare (developers.cloudflare.com/turnstile, siteverify): it must
 * be unused, under five minutes old, made on `hostname` and for our action. Without a token Cloudflare
 * is still asked: a browser can't get one while Cloudflare is down, and only this server's own failed
 * call proves that (the visitor's word would let any bot through).
 */
export async function verifyTurnstile({
  url,
  secret,
  token,
  hostname,
  timeoutMs = TIMEOUT_MS,
}: {
  url: string;
  secret: string;
  token: string | undefined;
  hostname: string;
  timeoutMs?: number;
}): Promise<TurnstileVerdict> {
  const body = {
    secret,
    response: token ?? 'none',
    // The same key on the second try, so a token whose first answer was lost isn't "already used".
    idempotency_key: randomUUID(),
  };
  const answer =
    (await askSiteverify(url, body, timeoutMs)) ??
    (await askSiteverify(url, body, timeoutMs));
  if (!answer) return { result: 'unreachable' };
  const { codes } = answer;
  if (
    codes.includes('invalid-input-secret') ||
    codes.includes('missing-input-secret')
  )
    return { result: 'misconfigured' };
  if (token === undefined)
    return { result: 'refused', reason: 'missing', codes: [] };
  if (!answer.success) return { result: 'refused', reason: 'token', codes };
  if (answer.hostname !== hostname)
    return { result: 'refused', reason: 'hostname', codes };
  if (answer.action !== SIGN_IN_CHECK_ACTION)
    return { result: 'refused', reason: 'action', codes };
  return { result: 'passed' };
}

type Keys = Pick<ApiConfig, 'TURNSTILE_SITE_KEY' | 'TURNSTILE_SECRET_KEY'>;

/** Both keys, or null: with one missing the check can't run, so it can't be turned on. */
export function signInCheckKeys(
  config: Keys,
): { siteKey: string; secret: string } | null {
  const siteKey = config.TURNSTILE_SITE_KEY;
  const secret = config.TURNSTILE_SECRET_KEY;
  return siteKey && secret ? { siteKey, secret } : null;
}

/**
 * The bot check on sign-in codes (Cloudflare Turnstile; owner, 22 Dec 2026), behind the
 * `sign_in_bot_check` switch. Off, it does nothing. On, a code is sent only with a passed check. When
 * Cloudflare can't be reached, or our own key is wrong, the request goes on under the ordinary limits
 * and is logged, so nobody is locked out by a fault that isn't theirs. The token is never logged.
 */
@Injectable()
export class SignInCheck {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Returns when a code may be sent; throws the refusal otherwise. */
  async assertPassed(
    token: string | undefined,
    authorization: string | undefined,
  ): Promise<void> {
    if (!(await this.switches.on('sign_in_bot_check'))) return;
    const keys = signInCheckKeys(this.config);
    if (!keys) {
      // Turned on, then a key was removed from the settings.
      this.logger.error({ event: 'auth.sign_in_check_not_set_up' });
      return;
    }
    // scripts/release-enrol.mjs signs in with no browser. Its token exists on test copies only.
    if (
      this.config.RELEASE_KIND === 'test' &&
      bearerMatches(authorization, this.config.RELEASE_CHECK_TOKEN)
    )
      return;
    const verdict = await verifyTurnstile({
      url: this.config.TURNSTILE_VERIFY_URL,
      secret: keys.secret,
      token,
      hostname: new URL(this.config.WEB_ORIGIN).hostname,
    });
    switch (verdict.result) {
      case 'passed':
        return;
      case 'unreachable':
        this.logger.warn({ event: 'auth.sign_in_check_unreachable' });
        return;
      case 'misconfigured':
        this.logger.error({ event: 'auth.sign_in_check_secret_refused' });
        return;
      case 'refused':
        this.logger.info({
          event: 'auth.sign_in_check_refused',
          reason: verdict.reason,
          codes: verdict.codes,
        });
        throw new CodedHttpException(
          403,
          verdict.reason === 'missing'
            ? 'SIGN_IN_CHECK_REQUIRED'
            : 'SIGN_IN_CHECK_FAILED',
        );
    }
  }
}
