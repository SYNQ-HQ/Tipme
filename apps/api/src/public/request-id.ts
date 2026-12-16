import { randomBytes } from 'node:crypto';
import { base62 } from '@tipme/contracts';
import type { Logger } from '@tipme/observability';
import type { NextFunction, Request, Response } from 'express';

/** `req_` and 24 base62 characters: quoted by developers to support, shown in every error. */
export const newRequestId = (): string =>
  `req_${base62(randomBytes(18)).slice(-24)}`;

interface WithLocals {
  locals: Record<string, unknown>;
}

export function requestIdOf(response: WithLocals): string {
  const stored = response.locals['requestId'];
  return typeof stored === 'string' ? stored : newRequestId();
}

/**
 * Before the body parser: every request gets an id (header `Request-Id`) and exactly one log line.
 * Allowlist only: never headers (the key is one), bodies, query strings or raw URLs.
 */
export function publicRequestContext(logger: Logger) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const requestId = newRequestId();
    const started = performance.now();
    response.locals['requestId'] = requestId;
    response.locals['startedAt'] = started;
    response.setHeader('Request-Id', requestId);
    response.once('finish', () => {
      logger.info({
        event: 'public_api.request',
        method: request.method,
        route:
          (request.route as { path?: string } | undefined)?.path ?? 'unmatched',
        status: response.statusCode,
        duration_ms: Math.round(performance.now() - started),
        request_id: requestId,
      });
    });
    next();
  };
}
